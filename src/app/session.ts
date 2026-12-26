// Everything the page knows about the current run. Owns the simulation worker.
import type { Diagnostic } from '../chips/compile/compile.ts'
import { parseHex } from '../chips/hex.ts'
import type { PartLibrary } from '../core/assembly.ts'
import type { PartFile, RobotFile, TaskFile } from '../core/format.ts'
import { LIBRARY, libraryWith } from '../parts/library.ts'
import type { GoalReport } from '../sim/goals.ts'
import type { FromWorker, ToWorker } from '../sim/protocol.ts'
import type { SimEvent } from '../sim/simulation.ts'
import { EXAMPLES, type Example } from './examples.ts'
import type { Arranging, BenchApi, Build, Setup } from './panel.ts'
import { Traces } from './traces.ts'

export interface State {
  example: Example
  robot: RobotFile
  /** The example's own, until someone changes the world. */
  task: TaskFile
  /** Parts the person made or imported. One that's on this robot is as it was put there, with its places marked on it. */
  custom: PartFile[]
  /** Shipped parts and theirs. */
  library: PartLibrary
  seed: number
  rate: number
  sketch: string
  /** The sketch now on the chip. Differs from `sketch` while there are edits to upload. */
  uploaded: string
  build: Build
  phase: 'loading' | 'ready' | 'failed'
  error: string | null
  playing: boolean
  time: number
  speed: number | null
  goal: GoalReport | null
  events: SimEvent[]
  serial: string
  traces: Traces
}

/** What a person can change about an example. */
type Changes = Pick<State, 'robot' | 'task' | 'custom' | 'sketch' | 'uploaded' | 'build' | 'seed'> & { hex: string }

export interface Loaded { robot: RobotFile; library: PartLibrary; task: TaskFile; bodies: string[]; poses: Float32Array }

const SERIAL_KEEP = 20_000
/** How often numbers on the page change. The 3D view and graphs update every frame regardless. */
const TEXT_MS = 100

const starting = (example: Example): State => ({
  example, robot: example.robot, task: example.task, custom: [], library: LIBRARY, seed: 0, rate: 1, sketch: example.sketch, uploaded: example.sketch, build: { state: 'shipped' },
  phase: 'loading', error: null, playing: false, time: 0, speed: null, goal: null, events: [], serial: '', traces: new Traces([]),
})

export class Session implements BenchApi {
  state: State
  onLoaded: ((loaded: Loaded) => void) | null = null
  onPoses: ((poses: Float32Array, traces: Traces) => void) | null = null
  onArrange: ((arranging: Arranging | null) => void) | null = null
  arranging: Arranging | null = null
  readonly drawHooks = new Set<() => void>()

  private readonly worker = new Worker(new URL('../sim/worker.ts', import.meta.url), { type: 'module' })
  private readonly listeners = new Set<() => void>()
  private run = 0
  private hex: string
  /** How each example was left, so looking at another doesn't lose anything. Reloading the page does. */
  private readonly left = new Map<string, Changes>()
  /** The newest of every part the person made, whichever example they made it in. */
  private readonly made = new Map<string, PartFile>()
  /** Goes up whenever something else goes on the bench. */
  private bench = 0
  /** How the last build went, for when one is dropped halfway. */
  private before: Build = { state: 'shipped' }
  private loaded: Loaded | null = null
  private lastText = 0
  private uploading: Promise<Build> | null = null
  /** Arrived since the page's text last changed. */
  private waiting: Partial<State> = {}

  constructor() {
    const asked = new URLSearchParams(location.search).get('example')
    const example = EXAMPLES.find((e) => e.id === asked) ?? EXAMPLES[0]!
    this.state = starting(example)
    this.hex = example.hex
    this.worker.onmessage = ({ data }: MessageEvent<FromWorker>) => this.receive(data)
    this.worker.onerror = (e) => this.set({ phase: 'failed', playing: false, error: e.message || 'The simulation could not start' })
    this.load(false)
  }

  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => void this.listeners.delete(listener)
  }
  readonly get = () => this.state

  private set(change: Partial<State>): void {
    this.state = { ...this.state, ...change }
    for (const l of this.listeners) l()
  }

  private send(message: ToWorker): void {
    this.worker.postMessage(message)
  }

  /** Puts the robot back at the start with the program now on the chip. */
  private load(play: boolean): void {
    this.waiting = {}
    this.set({ phase: 'loading', error: null, playing: false, time: 0, speed: null, goal: null, events: [], serial: '' })
    const { robot, custom, task, seed, example } = this.state
    this.send({ type: 'load', run: ++this.run, robot, custom, task, programs: { [example.board]: parseHex(this.hex) }, seed, play })
  }

  /** Lets the 3D view catch up if it was created after the robot loaded. */
  replayLoaded(): void {
    if (this.loaded) this.onLoaded?.(this.loaded)
  }

  private receive(m: FromWorker): void {
    if (m.run !== this.run) return
    if (m.type === 'failed') return this.set({ phase: 'failed', playing: false, error: m.message })
    if (m.type === 'ready') {
      this.loaded = { robot: this.state.robot, library: this.state.library, task: m.task, bodies: m.bodies, poses: m.poses }
      this.set({ phase: 'ready', traces: new Traces(m.probes, m.wires) })
      this.onLoaded?.(this.loaded)
      for (const draw of this.drawHooks) draw()
      return
    }
    const { traces } = this.state
    traces.push(m.samples)
    if (this.loaded) this.loaded.poses = m.poses
    this.onPoses?.(m.poses, traces)
    for (const draw of this.drawHooks) draw()

    const w = this.waiting
    w.time = m.time
    w.speed = m.speed
    w.goal = m.goal
    if (m.serial) w.serial = ((w.serial ?? this.state.serial) + m.serial).slice(-SERIAL_KEEP)
    if (m.events.length) w.events = [...(w.events ?? this.state.events), ...m.events].slice(-200)
    const now = performance.now()
    if (now - this.lastText < TEXT_MS && m.playing === this.state.playing && !m.events.length) return
    this.lastText = now
    this.waiting = {}
    this.set({ ...w, playing: m.playing })
  }

  toggle(): void {
    if (this.state.phase !== 'ready') return
    if (this.state.playing) this.send({ type: 'pause' })
    // After a verdict there is nothing left to watch, so running again means starting again.
    else if (this.state.goal && this.state.goal.outcome !== 'running') this.load(true)
    else this.send({ type: 'play' })
  }

  restart(): void {
    this.load(this.state.playing)
  }

  /** Goes past the 999 the AI can run, so layouts it was scored on can be watched here. */
  setSeed(seed: number): void {
    this.set({ seed: Math.max(0, Math.min(9999, Math.round(seed) || 0)) })
    this.load(this.state.playing)
  }

  setRate(rate: number): void {
    this.set({ rate })
    this.send({ type: 'rate', rate })
  }

  setRobot(robot: RobotFile, ...parts: PartFile[]): void {
    this.set({ robot, ...(parts.length ? this.partsWith(...parts) : {}) })
    this.load(false)
  }

  setTask(task: TaskFile): void {
    this.set({ task })
    this.load(false)
  }

  arrange(arranging: Arranging | null): void {
    this.arranging = arranging
    this.onArrange?.(arranging)
  }

  private partsWith(...parts: PartFile[]): Pick<State, 'custom' | 'library'> {
    for (const p of parts) this.made.set(p.id, p)
    const custom = [...this.state.custom.filter((p) => parts.every((q) => q.id !== p.id)), ...parts]
    return { custom, library: libraryWith(custom) }
  }

  /** The newest of everything, but for parts on this robot, which stay as they were put on it. */
  private partsOn(robot: RobotFile, own: PartFile[]): Pick<State, 'custom' | 'library'> {
    const used = new Set(Object.values(robot.parts).map((p) => p.part))
    const parts = new Map([...this.made, ...own.filter((p) => used.has(p.id)).map((p) => [p.id, p] as const)])
    const custom = [...parts.values()]
    return { custom, library: libraryWith(custom) }
  }

  addPart(...added: PartFile[]): void {
    const parts = added.filter((p) => JSON.stringify(p) !== JSON.stringify(this.state.custom.find((q) => q.id === p.id)))
    if (!parts.length) return
    this.set(this.partsWith(...parts))
    // A part already on the robot has just changed shape.
    if (Object.values(this.state.robot.parts).some((p) => parts.some((q) => q.id === p.part))) this.load(false)
  }

  /** Swaps one part for another with the same connections. */
  swap(instance: string, part: string): void {
    const { robot, playing } = this.state
    this.set({ robot: { ...robot, parts: { ...robot.parts, [instance]: { ...robot.parts[instance], part } } } })
    this.load(playing)
  }

  /** Clears the bench, keeping the person's own parts and speed. A program still compiling was for what's there now, so it's dropped. */
  private place(example: Example, { hex, ...changes }: Partial<Changes> = {}): void {
    const { rate, traces, robot, task, custom, sketch, uploaded, build, seed } = this.state
    this.left.set(this.state.example.id, { robot, task, custom, sketch, uploaded, build: build.state === 'building' ? this.before : build, seed, hex: this.hex })
    this.bench++
    this.uploading = null
    this.hex = hex ?? example.hex
    this.set({ ...starting(example), ...changes, rate, traces, ...this.partsOn(changes.robot ?? example.robot, changes.custom ?? []) })
    this.load(false)
  }

  /** Whether anything about the example is different from how it came. */
  get changed(): boolean {
    const { example, robot, task, sketch } = this.state
    return robot !== example.robot || task !== example.task || sketch !== example.sketch
  }
  startOver(): void {
    this.place(this.state.example)
  }

  open(setup: Setup): void {
    this.place({ id: '', name: setup.robot.name, ...setup }, { custom: this.state.custom })
  }

  choose(id: string): void {
    const example = EXAMPLES.find((e) => e.id === id)
    if (!example || example === this.state.example) return
    const url = new URL(location.href)
    url.searchParams.set('example', id)
    history.replaceState(null, '', url)
    this.place(example, this.left.get(id))
  }

  edit(sketch: string): void {
    this.set({ sketch })
  }

  sendSerial(text: string): void {
    this.send({ type: 'serial', text })
  }

  upload(): Promise<Build> {
    if (this.uploading) return this.uploading
    const mine = this.compile().finally(() => {
      if (this.uploading === mine) this.uploading = null
    })
    return (this.uploading = mine)
  }

  private async compile(): Promise<Build> {
    const { sketch, build: before } = this.state
    const { bench } = this
    this.before = before
    this.set({ build: { state: 'building' } })
    const { build, hex } = await compiled(sketch)
    if (this.bench !== bench) return failed('Something else is on the bench now, so the program was dropped.').build
    if (hex === undefined) this.set({ build })
    else {
      this.hex = hex
      this.set({ build, uploaded: sketch })
      this.load(true)
    }
    return build
  }

  dispose(): void {
    this.worker.terminate()
  }
}

interface Compiled { build: Build; hex?: string }
const failed = (message: string, diagnostics: Diagnostic[] = []): Compiled => ({ build: { state: 'failed', message, diagnostics } })

async function compiled(source: string): Promise<Compiled> {
  try {
    const response = await fetch('/api/compile', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ source }) })
    const isJson = response.headers.get('content-type')?.includes('application/json')
    if (!isJson) return failed('There is no compiler here. Run RoboRig on your own computer to change the code.')
    const result = await response.json()
    if (!response.ok) return failed(result.error)
    if (!result.ok) return failed(`${result.diagnostics.length === 1 ? 'One error' : `${result.diagnostics.length} errors`}. The robot still has the last program that worked.`, result.diagnostics)
    return { build: { state: 'built', flashBytes: result.flashBytes, ramBytes: result.ramBytes }, hex: result.hex }
  } catch {
    return failed('Could not reach the compiler. Is the RoboRig server still running?')
  }
}
