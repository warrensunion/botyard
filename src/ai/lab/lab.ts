// Runs the AI's nine tools against the headless simulator. It can write firmware, run it and look. It never writes to the
// robot, its parts, the task or the simulator, and it won't score anything if one of those isn't the committed version.
import { createHash } from 'node:crypto'
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { compileSketch } from '../../chips/compile/compile.ts'
import { parseHex } from '../../chips/hex.ts'
import type { Pose } from '../../core/math.ts'
import { LIBRARY } from '../../parts/library.ts'
import { Simulation } from '../../sim/simulation.ts'
import { TOOLS, type ToolInput, type ToolName, type ToolResult, type ToolRunner } from '../tools.ts'
import { passRate } from '../trials/interval.ts'
import { runTrials, type TrialResult } from '../trials/pool.ts'
import { describeBuild, describePins } from './describe.ts'
import type { Drawn } from './picture.ts'
import { FRAME_EVERY, record, show, sum, type Channel, type Recording } from './record.ts'
import { sealLine, type Seal } from './seal.ts'
import type { Setup } from './setup.ts'
import { LOOK_EVERY, shorten } from './watch.ts'

const hash = (text: string) => createHash('sha256').update(text).digest('hex').slice(0, 12)
const no = (text: string): ToolResult => ({ ok: false, text })
const yes = (text: string): ToolResult => ({ ok: true, text })
const names = (all: Iterable<string>) => [...all].join(', ')

/** Runs whose details stay in memory. */
const KEEP = 20
const ROWS = 10
const POINTS = 60
const SERIAL_LINES = 80
/** Every supply climbs from nothing when the power comes on, which would look like a dip. */
const POWER_UP = 0.02

interface Program { source: string; hash: string; hex: string; bytes: Uint8Array }
interface Run extends Recording { id: string; seed: number; asked: number }

export interface LabOptions {
  setup: Setup
  seal: Seal
  /** Folder for this session's log, sketches and runs. Left out, nothing is saved. */
  save?: string
}

export class Lab implements ToolRunner {
  private readonly setup: Setup
  private readonly seal: Seal
  private readonly save: string | null
  private readonly sketches: Map<string, { source: string; hash: string }>
  private readonly programs = new Map<string, Program>()
  private readonly runs = new Map<string, Run>()
  private count = 0
  /** The robot standing still on the standard layout, for describing it. */
  private still: Promise<Simulation> | null = null

  constructor({ setup, seal, save }: LabOptions) {
    this.setup = setup
    this.seal = seal
    this.save = save ?? null
    this.sketches = new Map(Object.entries(setup.sketches).map(([board, source]) => [board, { source, hash: hash(source) }]))
    if (this.save) mkdirSync(this.save, { recursive: true })
  }

  async call(name: ToolName, input: unknown, onProgress?: (message: string) => void, signal?: AbortSignal): Promise<ToolResult> {
    const result = await this.answer(name, input, onProgress, signal)
    this.log({ tool: name, input, ok: result.ok, text: result.text, ...(result.png ? { png: result.png } : {}) })
    return result
  }

  private async answer(name: ToolName, input: unknown, onProgress?: (message: string) => void, signal?: AbortSignal): Promise<ToolResult> {
    if (!Object.hasOwn(TOOLS, name)) return no(`There is no tool called "${name}". The tools are: ${names(Object.keys(TOOLS))}`)
    const read = TOOLS[name].input.safeParse(input ?? {})
    if (!read.success) return no(read.error.issues.map((i) => `${i.path.join('.') || 'input'}: ${i.message}`).join('\n'))
    const given = read.data as never
    switch (name) {
      case 'read_build': return yes(describeBuild(this.setup, await this.standing(), this.sketches))
      case 'list_pins': return this.pins(given)
      case 'write_firmware': return this.write(given)
      case 'compile': return this.compile(given)
      case 'run': return this.run(given, onProgress, signal)
      case 'read_telemetry': return this.telemetry(given)
      case 'read_serial': return this.serial(given)
      case 'camera_frame': return this.camera(given)
      case 'check_goal': return this.goal(given, onProgress, signal)
    }
  }

  dispose(): void {
    void this.still?.then((sim) => sim.dispose())
    this.still = null
  }

  private log(entry: object): void {
    if (this.save) appendFileSync(join(this.save, 'session.jsonl'), `${JSON.stringify({ at: new Date().toISOString(), ...entry })}\n`)
  }

  private standing(): Promise<Simulation> {
    return (this.still ??= this.simulate({}, 0))
  }

  private simulate(programs: Record<string, Uint8Array>, seed: number): Promise<Simulation> {
    return Simulation.create({ robot: this.setup.robot, task: this.setup.task, library: LIBRARY, programs, seed })
  }

  private noBoard(board: string): ToolResult {
    return no(`There is no board called "${board}". The boards are: ${names(this.sketches.keys())}`)
  }

  private async pins({ board }: ToolInput<'list_pins'>): Promise<ToolResult> {
    return this.sketches.has(board) ? yes(describePins(await this.standing(), board)) : this.noBoard(board)
  }

  private write({ board, source, baseHash }: ToolInput<'write_firmware'>): ToolResult {
    const now = this.sketches.get(board)
    if (!now) return this.noBoard(board)
    if (baseHash !== undefined && baseHash !== now.hash) return no(`The sketch has changed since ${baseHash}. It is now ${now.hash}. Call read_build to see it first.`)
    this.sketches.set(board, { source, hash: hash(source) })
    this.programs.delete(board)
    if (this.save) writeFileSync(join(this.save, `${board}.ino`), source)
    return yes(`Saved. Its hash is ${hash(source)}. Compile it next.`)
  }

  private async compile({ board }: ToolInput<'compile'>): Promise<ToolResult> {
    const sketch = this.sketches.get(board)
    if (!sketch) return this.noBoard(board)
    const result = await compileSketch(sketch.source)
    if (!result.ok) {
      const { diagnostics } = result
      return no([...diagnostics.slice(0, 10).map((d) => `line ${d.line ?? '?'}: ${d.message}`), ...(diagnostics.length > 10 ? [`...and ${diagnostics.length - 10} more`] : [])].join('\n'))
    }
    if (this.sketches.get(board) !== sketch) return no('The sketch changed while this was compiling, so nothing was loaded. Compile again.')
    this.programs.set(board, { ...sketch, hex: result.hex, bytes: parseHex(result.hex) })
    return yes(`Compiled sketch ${sketch.hash}: ${result.flashBytes} of 32256 bytes of flash, ${result.ramBytes} of 2048 of memory. It's on the chip.`)
  }

  private missing(): ToolResult | null {
    const missing = [...this.sketches.keys()].filter((board) => !this.programs.has(board))
    return missing.length ? no(`Compile first: ${missing.join(', ')} has no program.`) : null
  }

  private loaded(): Record<string, Uint8Array> {
    return Object.fromEntries([...this.programs].map(([board, p]) => [board, p.bytes]))
  }

  private async run({ seconds, seed }: ToolInput<'run'>, onProgress?: (message: string) => void, signal?: AbortSignal): Promise<ToolResult> {
    const missing = this.missing()
    if (missing) return missing
    const programs = [...this.programs]
    const sim = await this.simulate(this.loaded(), seed)
    let run: Run
    try {
      run = { ...(await record(sim, seconds, { signal, onProgress })), id: `run-${++this.count}`, seed, asked: seconds }
    } catch (error) {
      if (signal?.aborted) return no('Stopped before the run ended, so there is nothing to look at.')
      throw error
    } finally {
      sim.dispose()
    }
    this.runs.set(run.id, run)
    if (this.runs.size > KEEP) this.runs.delete(this.runs.keys().next().value!)

    const refused = this.seal.problem()
    if (this.save) {
      const { id, goals, events, serial } = run
      const saved = { format: 'roborig.run/1', id, robot: this.setup.robotFile, task: this.setup.taskFile, seed, seconds: run.seconds, commit: this.seal.commit, hashes: this.seal.hashes, scored: !refused, ...goals, events, serial, firmware: Object.fromEntries(programs.map(([board, { source, hex }]) => [board, { source, hex }])) }
      writeFileSync(join(this.save, `${id}.json`), JSON.stringify(saved, null, 1))
    }
    return yes(this.report(run, refused))
  }

  private verdict(run: Run, refused: string | null): string {
    const { outcome, time, reason } = run.goals
    if (refused) return refused
    if (outcome !== 'running') return `${outcome.toUpperCase()} at ${time.toFixed(2)} s. ${reason}`
    return `NOT FINISHED. The run was only ${run.asked} s long and the task allows ${this.setup.task.timeLimit} s`
  }

  private goalLines(run: Run): string[] {
    return run.goals.goals.map((g) => `- ${g.met ? 'yes' : 'no'}: ${g.detail}`)
  }

  private report(run: Run, refused: string | null): string {
    const events = shorten(run.events)
    const idle = run.probes.filter((c) => c.id.endsWith('.amps') && /motor|servo|gripper/.test(LIBRARY.get(this.setup.robot.parts[c.id.split('.')[0]!]!.part)!.category) && Math.max(...c.high) < 0.02 && Math.min(...c.low) > -0.02)
    const deaf = run.probes.filter((c) => c.sensed && Math.max(...c.high) === 0)
    const last = run.serial.at(-1)
    const quiet = [
      ...(idle.length ? [`No current ever reached ${names(idle.map((c) => c.id.split('.')[0]!))}.`] : []),
      ...(deaf.length ? [`${names(deaf.map((c) => c.id.split('.')[0]!))} never took a reading.`] : []),
      last ? `It printed ${run.serial.length} ${run.serial.length > 1 ? 'lines, the last' : 'line,'} at ${last.time.toFixed(2)} s: ${JSON.stringify(last.text.slice(0, 120))}` : 'It printed nothing.',
    ]
    return [
      `${run.id}, seed ${run.seed}: ${this.verdict(run, refused)}`,
      '',
      'What happened, as seen by test equipment and not by the robot:',
      ...(events.length ? events : ['Nothing worth noting.']),
      ...quiet,
      '',
      `Goals at ${run.seconds.toFixed(2)} s:`,
      ...this.goalLines(run),
      '',
      `Lowest / mean / highest, leaving out the first ${POWER_UP} s while the power comes on. The sketch can read those marked *, and no others:`,
      ...run.probes.map((c) => {
        const { low, mean, high } = sum(c, Math.min(POWER_UP, run.seconds / 2), run.seconds)
        return `${c.sensed ? '*' : '-'} ${c.id}: ${show(low)} / ${show(mean)} / ${show(high)}${c.unit ? ` ${c.unit}` : ''}`
      }),
      '',
      sealLine(this.seal),
    ].join('\n')
  }

  /** The run, or why there isn't one. */
  private find(id: string): Run | ToolResult {
    const run = this.runs.get(id)
    if (run) return run
    if (!this.count) return no('Nothing has run yet. Call run first.')
    return no(`There is no run called "${id}". ${this.count > KEEP ? `Only the last ${KEEP} are kept: ` : 'The runs are: '}${names(this.runs.keys())}`)
  }

  private span(run: Run, from: number, to: number | undefined): [number, number] | ToolResult {
    const end = Math.min(to ?? run.seconds, run.seconds)
    if (from >= run.seconds || end <= from) return no(`${run.id} lasted ${run.seconds.toFixed(2)} s. Ask for a stretch inside that, with "to" after "from".`)
    return [from, end]
  }

  private telemetry({ runId, channels, from, to, as }: ToolInput<'read_telemetry'>): ToolResult {
    const run = this.find(runId)
    if ('ok' in run) return run
    const span = this.span(run, from, to)
    if ('ok' in span) return span
    const found = channels.map((id) => run.probes.find((c) => c.id === id) ?? run.pins.get(id))
    const unknown = channels.filter((_, i) => !found[i])
    if (unknown.length) return no(`There is no channel called ${unknown.map((id) => `"${id}"`).join(' or ')}. The probes are: ${names(run.probes.map((c) => c.id))}. Any wired pin works too, such as ${run.pins.keys().next().value}.`)
    const [start, end] = span
    const steps = Math.max(1, Math.round((end - start) / LOOK_EVERY))
    const rows = Math.min(as === 'stats' ? ROWS : POINTS, steps)
    const edge = (i: number) => start + (Math.round((i * steps) / rows) * (end - start)) / steps
    // Otherwise every supply seems to dip to nothing at the start. Someone looking that closely still gets to see it.
    const skipped = as === 'stats' && start < POWER_UP && edge(1) > 2 * POWER_UP
    const cell = (c: Channel, i: number) => {
      const { low, mean, high } = sum(c, skipped ? Math.max(edge(i), POWER_UP) : edge(i), edge(i + 1))
      return as === 'stats' ? `${show(low)} / ${show(mean)} / ${show(high)}` : show(mean)
    }
    return yes([
      as === 'stats' ? 'Lowest / mean / highest in each stretch. "-" means nothing was driving the wire.' + (skipped ? ` Leaves out the first ${POWER_UP} s, while the power comes on.` : '') : `The mean over each ${(((end - start) / rows) * 1000).toFixed(0)} ms, from the time shown. Ask for a shorter stretch to see more detail.`,
      ...found.map((c, i) => `${channels[i]}: ${c!.label}${c!.unit ? `, ${c!.unit}` : ''}${c!.sensed ? '. The sketch can read this' : '. Test equipment only'}`),
      '',
      `seconds | ${channels.join(' | ')}`,
      ...Array.from({ length: rows }, (_, i) => `${edge(i).toFixed(2)}${as === 'stats' ? `-${edge(i + 1).toFixed(2)}` : ''} | ${found.map((c) => cell(c!, i)).join(' | ')}`),
    ].join('\n'))
  }

  private serial({ runId, from, to, contains }: ToolInput<'read_serial'>): ToolResult {
    const run = this.find(runId)
    if ('ok' in run) return run
    if (!run.serial.length) return yes(`${run.id} printed nothing.`)
    const span = this.span(run, from, to)
    if ('ok' in span) return span
    const lines = run.serial.filter((l) => l.time >= span[0] - 1e-9 && l.time <= span[1] + 1e-9 && (!contains || l.text.includes(contains)))
    if (!lines.length) return yes(`${run.id} printed ${run.serial.length} lines, but none ${contains ? `with "${contains}" ` : ''}between ${span[0].toFixed(2)} and ${span[1].toFixed(2)} s.`)
    const text = (l: (typeof lines)[number]) => `${l.time.toFixed(2)} s  ${l.text.length > 200 ? `${l.text.slice(0, 200)}...` : l.text}`
    if (lines.length <= SERIAL_LINES) return yes(lines.map(text).join('\n'))
    return yes([...lines.slice(0, SERIAL_LINES / 2).map(text), `...${lines.length - SERIAL_LINES} lines left out. Narrow it with from, to or contains.`, ...lines.slice(-SERIAL_LINES / 2).map(text)].join('\n'))
  }

  private async camera({ runId, time, view }: ToolInput<'camera_frame'>): Promise<ToolResult> {
    const run = this.find(runId)
    if ('ok' in run) return run
    if (time > run.seconds + 1e-9) return no(`${run.id} lasted ${run.seconds.toFixed(2)} s, so there is nothing to see at ${time} s.`)
    const sim = await this.standing()
    const holds = (instance: string) => sim.assembly.parts.get(instance)!.category === 'gripper'
    if (view === 'gripper' && !sim.assembly.bodies.some((b) => holds(b.instance))) return no('This robot has no gripper. Use side or top.')
    const index = Math.min(Math.round(time / FRAME_EVERY), run.frames.length - 1)
    const poses = run.frames[index]!
    const pose = (body: string): Pose => {
      const [x, y, z, w, i, j, k] = poses.subarray(run.bodies.indexOf(body) * 7)
      return { pos: [x!, y!, z!], quat: [w!, i!, j!, k!] }
    }
    const things: Drawn[] = [
      ...sim.assembly.bodies.map((b) => ({ shapes: b.body.shapes, pose: pose(b.name), framed: view !== 'gripper' || holds(b.instance) })),
      ...this.setup.task.objects.map((o) => ({ shapes: [o.shape, ...o.more], pose: pose(o.id), framed: view !== 'gripper' })),
    ]
    const { picture } = await import('./picture.ts')
    const root = pose(sim.assembly.bodies[0]!.name).pos
    const where = (name: string, p: readonly number[]) => `${name} (${p.map((v) => (Math.round(v * 1000) / 10 + 0).toFixed(1)).join(', ')})`
    return {
      ok: true,
      text: [
        `${run.id} at ${(index * FRAME_EVERY).toFixed(2)} s, ${view} view. ${view === 'top' ? 'Forward is to the right and left is up.' : "Seen from the robot's right at the start, so forward is to the right."} The grid is 10 cm.`,
        `In cm (forward, left, up): ${[where('robot', root), ...this.setup.task.objects.map((o) => where(o.id, pose(o.id).pos))].join(', ')}`,
      ].join('\n'),
      png: picture(things, view).toString('base64'),
    }
  }

  private async goal({ runId, trials }: ToolInput<'check_goal'>, onProgress?: (message: string) => void, signal?: AbortSignal): Promise<ToolResult> {
    if (runId !== undefined && trials !== undefined) return no('Give runId to look at one run, or trials to try many layouts, not both.')
    const refused = this.seal.problem()
    if (trials === undefined) {
      const run = this.find(runId ?? `run-${this.count}`)
      if ('ok' in run) return run
      if (refused) return no(refused)
      return yes([`${run.id}, seed ${run.seed}: ${this.verdict(run, null)}`, ...this.goalLines(run), sealLine(this.seal)].join('\n'))
    }
    const missing = this.missing()
    if (missing) return missing
    if (refused) return no(refused)
    const { robot, task } = this.setup
    let done = 0
    let passed = 0
    try {
      const results = await runTrials({ robot, task, programs: this.loaded() }, Array.from({ length: trials }, (_, i) => i + 1), {
        signal,
        onResult: (r) => {
          passed += +(r.outcome === 'passed')
          onProgress?.(`${++done} of ${trials} layouts done, ${passed} passed`)
        },
      })
      const after = this.seal.problem()
      return after ? no(after) : yes([...describeTrials(results), sealLine(this.seal)].join('\n'))
    } catch (error) {
      if (signal?.aborted) return no(`Stopped after ${done} of ${trials} layouts, so there is no score.`)
      throw error
    }
  }
}

export function describeTrials(results: readonly TrialResult[]): string[] {
  const n = results.length
  const failed = results.filter((r) => r.outcome === 'failed')
  const kinds = new Map<string, { text: string; runs: number }>()
  for (const r of results) for (const e of r.events) {
    const key = `${e.source} ${e.message.replace(/-?\d+(\.\d+)?/g, '#')}`
    const seen = kinds.get(key)
    if (seen) seen.runs++
    else kinds.set(key, { text: `${e.severity.toUpperCase()} ${e.source}: ${e.message}`, runs: 1 })
  }
  return [
    `${passRate(n - failed.length, n)}.`,
    'Each goal, at the end of each run:',
    ...results[0]!.goals.map((_, i) => `- met on ${results.filter((r) => r.goals[i]!.met).length} of ${n}. On seed ${results[0]!.seed}: ${results[0]!.goals[i]!.detail}`),
    ...(failed.length ? [`Failed on ${failed.length > 1 ? 'seeds' : 'seed'} ${names(failed.slice(0, 12).map((r) => String(r.seed)))}${failed.length > 12 ? ' and more' : ''}. Run one of those to see why. Seed ${failed[0]!.seed}: ${failed[0]!.reason}`] : []),
    kinds.size ? 'Reported by the parts:' : 'The parts reported no faults or warnings on any of them.',
    ...[...kinds.values()].slice(0, 8).map((k) => `- on ${k.runs} of ${n} runs, such as ${k.text}`),
  ]
}
