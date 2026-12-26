// Runs one robot in one task's world. The same class runs in a browser worker, in tests and headless.
//
// Time is a whole number of chip cycles, never a sum of fractions, so nothing drifts or rounds.
// Within each physics step the chip runs until a pin changes, a part has something due, or
// 100 µs pass.
// The circuit then catches up to that exact moment, so no edge is ever missed or rounded.
import { Circuit, type Element } from '../circuits/solver.ts'
import { Wiring } from '../circuits/wiring.ts'
import { assemble, type Assembly, type PartLibrary } from '../core/assembly.ts'
import type { Device, DeviceContext, JointTraits, Probe, Severity } from '../core/device.ts'
import { param, type RobotFile, type TaskFile, type Vec3 } from '../core/format.ts'
import type { PhysicsEngine } from '../core/physics.ts'
import { Random } from '../core/random.ts'
import { MODELS } from '../parts/library.ts'
import { MujocoEngine, loadEngine } from '../physics/mujoco-engine.ts'
import { writeModel } from '../physics/mjcf.ts'
import { GoalTracker, type GoalReport } from './goals.ts'
import { layoutsOf } from './rest.ts'

export const PHYSICS_STEP = 0.001
/** Longest the circuit goes without being solved, in seconds. */
const MAX_SLICE = 1e-4
/** Slice just after a pin changes, when currents move fastest. It doubles from here to MAX_SLICE. */
const MIN_SLICE = 1.25e-5
/** Clock for robots with no programmable board. */
const DEFAULT_HZ = 16_000_000
/** Physics steps between goal checks. */
const GOAL_EVERY = 10

export interface SimEvent {
  time: number
  severity: Severity
  /** Part instance, or "sim". */
  source: string
  message: string
}

export interface SimulationOptions {
  robot: RobotFile
  task: TaskFile
  library: PartLibrary
  /** Compiled program for each board, by instance. */
  programs: Record<string, Uint8Array>
  seed: number
  wasmUrl?: string
}

/** Pins joined together, and the voltage on them. */
export interface Wire { pins: readonly string[]; volts(): number }

/** A part's ground pin is called GND, or - on a battery or a bare sensor. */
const GROUND_PINS = ['GND', '-']

interface Due { cycle: number; run: () => void }

export class Simulation {
  readonly assembly: Assembly
  readonly probes: Probe[] = []
  /** Every group of two or more pins that are wired together. */
  readonly wires: readonly Wire[]
  readonly events: SimEvent[] = []
  readonly physics: PhysicsEngine
  readonly task: TaskFile
  readonly seed: number
  steps = 0
  /** Chip cycles so far. May sit a few past the last physics step, since instructions aren't split. */
  cycle = 0

  private readonly devices: { id: string; device: Device }[] = []
  private readonly circuit: Circuit
  private readonly wiring: Wiring
  private readonly due: Due[] = []
  private readonly board: Device | null
  private readonly goals: GoalTracker
  private readonly hz: number
  private readonly cyclesPerStep: number
  /** Called after every circuit slice, for graphs that must not miss a brief dip. */
  onSlice: (() => void) | null = null
  private slice = 0
  private started = false

  static async create(options: SimulationOptions): Promise<Simulation> {
    return new Simulation(options, await loadEngine(options.wasmUrl))
  }

  private constructor(options: SimulationOptions, mj: Awaited<ReturnType<typeof loadEngine>>) {
    const { robot, library, programs, seed } = options
    this.seed = seed
    this.assembly = assemble(robot, library)
    const { nets, netOf, parts } = this.assembly

    const ground = (id: string) => GROUND_PINS.map((pin) => netOf.get(`${id}.${pin}`)?.id).find((net) => net !== undefined)
    const groundOf = (pin: string) => ground(pin.slice(0, pin.indexOf('.'))) ?? -1
    this.wiring = new Wiring(this.assembly, groundOf, (pins) => this.report('fault', 'sim', `Short circuit: ${pins.join(' and ')} are driving one wire high and low at once`))

    const elements: Element[] = []
    const traits = new Map<string, JointTraits>()
    for (const [id, part] of parts) {
      if (!part.model) continue
      const make = MODELS.get(part.model.type)
      if (!make) throw new Error(`${part.id}: nothing here knows how to run a "${part.model.type}"`)
      const device = make(this.contextFor(id, elements), programs[id] ?? null)
      this.devices.push({ id, device })
      for (const [joint, t] of Object.entries(device.joints ?? {})) traits.set(`${id}.${joint}`, t)
    }
    const boards = this.devices.filter((d) => d.device.chip)
    if (boards.length > 1) throw new Error('Only one programmable board per robot works so far')
    this.board = boards[0]?.device ?? null
    this.hz = this.board?.chip?.hz ?? DEFAULT_HZ
    this.cyclesPerStep = Math.round(this.hz * PHYSICS_STEP)
    const grounds = [...parts.keys()].map(ground).filter((g) => g !== undefined)
    this.circuit = new Circuit(nets.length, elements, grounds)
    this.wires = nets.filter((net) => net.pins.length > 1).map(({ id, pins, logicOnly }) => ({ pins, volts: logicOnly ? () => this.wiring.shown(id) : () => this.circuit.v[id]! }))

    this.task = vary(options.task, seed, this.assembly)
    const xml = writeModel(this.assembly, traits, { timestep: PHYSICS_STEP, start: this.task.start, objects: this.task.objects })
    const joints = this.assembly.bodies.filter((b) => b.joint).map((b) => `${b.instance}.${b.joint!.id}`)
    this.physics = new MujocoEngine(mj, xml, this.assembly.bodies.map((b) => b.name), this.task.objects.map((o) => o.id), joints)
    this.goals = new GoalTracker(this.task, this.physics, this.assembly.bodies[0]!.name)
    this.started = true
    for (const problem of this.wiring.groundProblems()) this.report('warning', 'sim', problem)
  }

  /** Seconds since the start, exact to one chip cycle. */
  get now(): number {
    return this.cycle / (this.hz ?? DEFAULT_HZ)
  }

  private report(severity: Severity, source: string, message: string): void {
    this.events.push({ time: this.now, severity, source, message })
  }

  private contextFor(id: string, elements: Element[]): DeviceContext {
    const sim = this
    const part = this.assembly.parts.get(id)!
    const node = (pin: string) => sim.wiring.net(`${id}.${pin}`).id
    return {
      id,
      part,
      node,
      param: (name) => param(part, name),
      add(element) {
        elements.push(element)
        return element
      },
      volts: (pin, reference) => (sim.started ? sim.circuit.v[node(pin)]! - sim.circuit.v[node(reference)]! : 0),
      output: (pin) => sim.wiring.output(`${id}.${pin}`),
      input: (pin, threshold, onChange) => sim.wiring.input(`${id}.${pin}`, threshold, onChange),
      connected: (pin) => sim.wiring.net(`${id}.${pin}`).pins.length > 1,
      digital: (pin) => sim.wiring.net(`${id}.${pin}`).logicOnly,
      name: (local) => `${id}.${local}`,
      random: Random.named(this.seed, id),
      get now() {
        return sim.now
      },
      after(seconds, run) {
        sim.schedule(sim.cycle + Math.max(0, Math.round(seconds * sim.hz)), run)
      },
      report: (severity, message) => sim.report(severity, id, message),
      probe: (name, label, unit, range, read, extra) => sim.probes.push({ id: `${id}.${name}`, label, unit, range, read, ...extra }),
      get physics() {
        return sim.physics
      },
    }
  }

  /** Things due at the same cycle run in the order they were scheduled. */
  private schedule(cycle: number, run: () => void): void {
    let i = this.due.length
    while (i > 0 && this.due[i - 1]!.cycle > cycle) i--
    this.due.splice(i, 0, { cycle, run })
  }

  /** Advances everything by one physics step. */
  step(): void {
    this.steps++
    const end = this.steps * this.cyclesPerStep
    const longest = Math.round(MAX_SLICE * this.hz)
    const shortest = Math.round(MIN_SLICE * this.hz)
    this.slice ||= shortest
    const chip = this.board?.chip
    for (const { device } of this.devices) device.beginStep?.()

    while (this.cycle < end) {
      const from = this.cycle
      const target = Math.min(end, from + this.slice, this.due[0]?.cycle ?? Infinity)
      let pinChanged = false
      if (chip && target > from) {
        pinChanged = chip.run(target)
        this.cycle = chip.cycle
      } else this.cycle = target

      // The circuit spent this slice with the pins as they were before the change.
      if (this.cycle > from) {
        const dt = (this.cycle - from) / this.hz
        this.circuit.advance(dt)
        for (const { device } of this.devices) device.afterSlice?.(dt)
        this.wiring.poll(this.circuit.v)
        this.onSlice?.()
      }
      this.slice = pinChanged ? shortest : Math.min(longest, this.slice * 2)
      if (pinChanged) this.board!.syncPins!()
      while (this.due.length && this.due[0]!.cycle <= this.cycle) this.due.shift()!.run()
    }

    for (const { device } of this.devices) device.endStep?.()
    this.physics.step()
    if (this.steps % GOAL_EVERY === 0) this.goals.check(GOAL_EVERY * PHYSICS_STEP)
    if (this.steps % 100 === 0) this.checkHealth()
  }

  run(seconds: number): void {
    for (let i = Math.round(seconds / PHYSICS_STEP); i > 0; i--) this.step()
  }

  private healthy = true
  private checkHealth(): void {
    if (!this.healthy) return
    const problems = this.physics.warnings()
    if (this.circuit.unsettled) problems.push(`circuit did not settle ×${this.circuit.unsettled}`)
    const broken = this.probes.filter((p) => !Number.isFinite(p.read())).map((p) => p.id)
    if (broken.length) problems.push(`no real value for ${broken.join(', ')}`)
    if (!problems.length) return
    this.healthy = false
    this.report('fault', 'sim', `The simulation itself had trouble, so don't trust this run: ${problems.join(', ')}`)
  }

  get goalReport(): GoalReport {
    return this.goals.report()
  }

  takeSerial(): string {
    return this.board?.takeSerial?.() ?? ''
  }

  sendSerial(text: string): void {
    this.board?.chip?.sendSerial(new TextEncoder().encode(text))
  }

  probe(id: string): number {
    const p = this.probes.find((x) => x.id === id)
    if (!p) throw new Error(`No probe called "${id}"`)
    return p.read()
  }

  dispose(): void {
    this.physics.dispose()
  }
}

/** How much of the task's own limits each try may use. */
const TRIES = [1, 1, 1, 1, 1, 1, 1, 1, 0.5, 0.5, 0.25, 0.25, 0.1, 0.1]

/**
 * Moves the start and objects a little, by the task's own limits. Layout 0 leaves them alone. If that would put something
 * inside or on top of something else, it tries again, in the end with less. With no room at all, it's Layout 0 again.
 */
export function vary(task: TaskFile, seed: number, robot: Assembly): TaskFile {
  if (!task.vary || seed === 0) return task
  const random = Random.named(seed, 'task')
  const { startPos, startYaw, objects } = task.vary
  const layout = layoutsOf(task, robot)
  for (const share of TRIES) {
    const nudge = (at: Vec3, by: Vec3): Vec3 => [at[0] + share * random.spread(by[0]), at[1] + share * random.spread(by[1]), at[2] + share * random.spread(by[2])]
    const next = layout({
      ...task,
      start: { pos: nudge(task.start.pos, startPos), yaw: task.start.yaw + share * random.spread(startYaw) },
      objects: task.objects.map((o) => {
        const pos = nudge(o.pos, objects[o.id] ?? [0, 0, 0])
        return objects[o.id] ? { ...o, pos } : o
      }),
    })
    if (next) return next
  }
  return task
}
