// Runs the AI's tools against the headless simulator. A first version: enough to write, compile, run and check.
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { compileSketch } from '../../chips/compile/compile.ts'
import { parseHex } from '../../chips/hex.ts'
import { RobotFile, TaskFile } from '../../core/format.ts'
import { LIBRARY } from '../../parts/library.ts'
import { Simulation } from '../../sim/simulation.ts'
import { TOOLS, type ToolInput, type ToolName, type ToolResult, type ToolRunner } from '../tools.ts'

const hash = (text: string) => createHash('sha256').update(text).digest('hex').slice(0, 12)
const no = (text: string): ToolResult => ({ ok: false, text })
const yes = (text: string): ToolResult => ({ ok: true, text })

export class Lab implements ToolRunner {
  private readonly robot: RobotFile
  private readonly task: TaskFile
  private readonly sketches = new Map<string, string>()
  private readonly programs = new Map<string, Uint8Array>()
  private last: { id: string; goals: string } | null = null
  private runs = 0

  /** `folder` holds robot.json and its sketches. Neither it nor the task file is ever written to. */
  constructor(folder: string, taskFile: string) {
    this.robot = RobotFile.parse(JSON.parse(readFileSync(join(folder, 'robot.json'), 'utf8')))
    this.task = TaskFile.parse(JSON.parse(readFileSync(taskFile, 'utf8')))
    for (const [board, file] of Object.entries(this.robot.firmware)) this.sketches.set(board, readFileSync(join(folder, file), 'utf8'))
  }

  async call(name: ToolName, input: unknown): Promise<ToolResult> {
    const read = TOOLS[name].input.safeParse(input)
    if (!read.success) return no(read.error.issues.map((i) => `${i.path.join('.') || 'input'}: ${i.message}`).join('\n'))
    switch (name) {
      case 'read_build': return this.build()
      case 'write_firmware': return this.write(read.data as ToolInput<'write_firmware'>)
      case 'compile': return this.compile(read.data as ToolInput<'compile'>)
      case 'run': return this.run(read.data as ToolInput<'run'>)
      case 'check_goal': return this.last ? yes(this.last.goals) : no('Nothing has run yet. Call run first.')
      default: return no(`${name} isn't built yet.`)
    }
  }

  private build(): ToolResult {
    const parts = Object.entries(this.robot.parts).map(([id, p]) => `- ${id}: ${LIBRARY.get(p.part)?.name ?? p.part}`)
    const wires = this.robot.wires.map((w) => `- ${w.from} to ${w.to}`)
    const boards = [...this.sketches].map(([board, text]) => `${board}, hash ${hash(text)}:\n${text}`)
    return yes([`Task: ${this.task.ask}`, 'Parts:', ...parts, 'Wires:', ...wires, 'Firmware:', ...boards].join('\n'))
  }

  private write({ board, source, baseHash }: ToolInput<'write_firmware'>): ToolResult {
    const now = this.sketches.get(board)
    if (now === undefined) return no(`There is no board called "${board}". The boards are: ${[...this.sketches.keys()].join(', ')}`)
    if (baseHash !== undefined && baseHash !== hash(now)) return no(`The sketch has changed since ${baseHash}. It is now ${hash(now)}. Call read_build to see it first.`)
    this.sketches.set(board, source)
    this.programs.delete(board)
    return yes(`Saved. Its hash is ${hash(source)}. Compile it next.`)
  }

  private async compile({ board }: ToolInput<'compile'>): Promise<ToolResult> {
    const source = this.sketches.get(board)
    if (source === undefined) return no(`There is no board called "${board}"`)
    const result = await compileSketch(source)
    if (!result.ok) return no(result.diagnostics.slice(0, 10).map((d) => `line ${d.line ?? '?'}: ${d.message}`).join('\n'))
    if (this.sketches.get(board) !== source) return no('The sketch changed while this was compiling, so nothing was loaded. Compile again.')
    this.programs.set(board, parseHex(result.hex))
    return yes(`Compiled: ${result.flashBytes} of 32256 bytes of flash, ${result.ramBytes} of 2048 of memory.`)
  }

  private async run({ seconds, seed }: ToolInput<'run'>): Promise<ToolResult> {
    const missing = [...this.sketches.keys()].filter((board) => !this.programs.has(board))
    if (missing.length) return no(`Compile first: ${missing.join(', ')} has no program.`)
    const sim = await Simulation.create({ robot: this.robot, task: this.task, library: LIBRARY, programs: Object.fromEntries(this.programs), seed })
    try {
      while (sim.goalReport.outcome === 'running' && sim.now < seconds) sim.run(0.1)
      const { outcome, time, reason, goals } = sim.goalReport
      const id = `run-${++this.runs}`
      this.last = { id, goals: goals.map((g) => `${g.met ? 'yes' : 'no'}: ${g.detail}`).join('\n') }
      const events = sim.events.slice(0, 20).map((e) => `${e.time.toFixed(2)} s ${e.severity.toUpperCase()} ${e.source}: ${e.message}`)
      return yes([`${id}: ${outcome} at ${time.toFixed(2)} s. ${reason}`, ...events, this.last.goals].join('\n'))
    } finally {
      sim.dispose()
    }
  }
}
