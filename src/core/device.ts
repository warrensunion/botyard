// How a part behaves. One Device is made for each part that has a `model` in its file.
import type { Element } from '../circuits/solver.ts'
import type { Chip, PinDrive } from './chip.ts'
import type { PartFile } from './format.ts'
import type { PhysicsEngine } from './physics.ts'
import type { Random } from './random.ts'

/** Extra properties a motor or bearing gives a joint in the physics model. */
export interface JointTraits {
  /** Inertia of the rotor seen from this side of the gears, kg·m² (kg for a slide). */
  armature: number
  /** Friction that must be overcome before it moves, N·m (N for a slide). */
  dryFriction: number
}

export interface Probe {
  /** "instance.name" */
  id: string
  label: string
  unit: string
  /** Suggested graph range. */
  range: [number, number]
  /** A level worth drawing on the graph, such as a reset threshold. */
  mark?: { value: number; label: string }
  /** True if it can change within a physics step, so graphs should read it after every circuit slice. */
  fast?: boolean
  /** True if the robot's own code can read this value. Everything else is only for people and tests. */
  sensed?: boolean
  read(): number
}

export type Severity = 'info' | 'warning' | 'fault'

export interface SignalOut {
  set(drive: PinDrive, volts: number): void
}

export interface DeviceContext {
  readonly id: string
  readonly part: PartFile
  /** Datasheet number from the part file. */
  param(name: string): number
  /** Circuit node a power or analog pin is wired to. */
  node(pin: string): number
  add<T extends Element>(element: T): T
  /** Voltage of a pin against another, after the last circuit slice. */
  volts(pin: string, reference: string): number
  /** Drives a digital wire. Pins float until the first `set`. */
  output(pin: string): SignalOut
  /** Watches a digital wire. `threshold` is the voltage that counts as high. */
  input(pin: string, threshold: () => number, onChange: (high: boolean) => void): { readonly high: boolean }
  /** True if anything else is wired to this pin. */
  connected(pin: string): boolean
  /** True if the wire on this pin carries only digital signals, so it needs no circuit solving. */
  digital(pin: string): boolean
  /** Full name of one of this part's joints or bodies. */
  name(local: string): string
  readonly random: Random
  /** Simulated time in seconds, exact to one chip cycle. */
  readonly now: number
  after(seconds: number, run: () => void): void
  report(severity: Severity, message: string): void
  probe(name: string, label: string, unit: string, range: [number, number], read: () => number, extra?: Pick<Probe, 'mark' | 'fast' | 'sensed'>): void
  /** Only usable once the run has started, not while the device is being made. */
  readonly physics: PhysicsEngine
}

export interface Device {
  /** Traits for this part's joints, by local joint id. Read once, before the physics model is built. */
  readonly joints?: Record<string, JointTraits>
  /** Set on boards that run firmware. */
  readonly chip?: Chip
  /** Tells the wires about pins the firmware has changed. Called when `chip.run` stops for a pin. */
  syncPins?(): void
  /** Bytes the firmware printed since the last call. */
  takeSerial?(): string
  /** Start of a physics step: read joint speeds. */
  beginStep?(): void
  /** After each circuit slice of `dt` seconds. */
  afterSlice?(dt: number): void
  /** End of a physics step, just before the bodies move: push on joints. */
  endStep?(): void
}

export type DeviceFactory = (context: DeviceContext, program: Uint8Array | null) => Device
