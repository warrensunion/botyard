// Plays one run from start to finish and keeps what the tools may be asked about afterwards.
import type { GoalReport } from '../../sim/goals.ts'
import type { SimEvent, Simulation } from '../../sim/simulation.ts'
import { LOOK_EVERY, Watcher } from './watch.ts'

export const FRAME_EVERY = 0.02
/** Longest text kept from one run's serial output. */
const SERIAL_KEEP = 400_000

export interface Channel {
  id: string
  label: string
  unit: string
  /** True if the robot's own code can read it. */
  sensed: boolean
  /** Lowest, mean and highest in each LOOK_EVERY of the run. NaN where nothing drives a wire. */
  low: number[]
  mean: number[]
  high: number[]
}

export interface Recording {
  seconds: number
  /** What the parts measure and do, in the order the robot lists them. */
  probes: Channel[]
  /** The voltage on each wire, under the name of every pin on it. */
  pins: Map<string, Channel>
  /** One entry per printed line, with the time it began. */
  serial: { time: number; text: string }[]
  /** Every body's pose, each FRAME_EVERY. */
  frames: Float32Array[]
  bodies: readonly string[]
  events: SimEvent[]
  goals: GoalReport
}

/** Lets messages in and out while a long run is going. */
export const breathe = () => new Promise<void>((done) => setImmediate(done))

/** Keeps the time-weighted mean of a value, and its extremes. */
class Meter {
  readonly channel: Channel
  private readonly read: () => number
  private low = Infinity
  private high = -Infinity
  private sum = 0
  private seconds = 0
  constructor(channel: Omit<Channel, 'low' | 'mean' | 'high'>, read: () => number) {
    this.channel = { ...channel, low: [], mean: [], high: [] }
    this.read = read
  }
  add(dt: number): void {
    const value = this.read()
    if (Number.isNaN(value)) return
    if (value < this.low) this.low = value
    if (value > this.high) this.high = value
    this.sum += value * dt
    this.seconds += dt
  }
  close(): void {
    const seen = this.seconds > 0
    this.channel.low.push(seen ? this.low : NaN)
    this.channel.mean.push(seen ? this.sum / this.seconds : NaN)
    this.channel.high.push(seen ? this.high : NaN)
    this.low = Infinity
    this.high = -Infinity
    this.sum = this.seconds = 0
  }
}

export async function record(sim: Simulation, seconds: number, options: { signal?: AbortSignal; onProgress?: (message: string) => void } = {}): Promise<Recording> {
  const watcher = new Watcher(sim)
  const probes = sim.probes.map((p) => new Meter({ id: p.id, label: p.label, unit: p.unit, sensed: p.sensed ?? false }, p.read))
  const wires = sim.wires.map((w) => new Meter({ id: w.pins.join(' = '), label: 'Voltage', unit: 'V', sensed: false }, () => w.volts()))
  const quick = [...probes.filter((_, i) => sim.probes[i]!.fast), ...wires]
  const slow = probes.filter((_, i) => !sim.probes[i]!.fast)
  let before = sim.now
  sim.onSlice = () => {
    const dt = sim.now - before
    before = sim.now
    for (const m of quick) m.add(dt)
    watcher.slice(dt)
  }

  const serial: Recording['serial'] = []
  let printed = 0
  let open = false
  const listen = () => {
    const text = sim.takeSerial().replaceAll('\r', '')
    if (!text || printed > SERIAL_KEEP) return
    printed += text.length
    text.split('\n').forEach((piece, i, all) => {
      if (open) serial.at(-1)!.text += piece
      else if (piece || i < all.length - 1) serial.push({ time: sim.now, text: piece })
      open = i === all.length - 1 && (open ? i === 0 || piece !== '' : piece !== '')
    })
  }

  const frames: Float32Array[] = []
  const frame = () => {
    const poses = new Float32Array(sim.physics.bodies.length * 7)
    sim.physics.readPoses(poses)
    frames.push(poses)
  }
  frame()

  const every = Math.round(LOOK_EVERY / sim.physics.timestep)
  const perFrame = Math.round(FRAME_EVERY / sim.physics.timestep)
  const last = Math.round(seconds / sim.physics.timestep)
  let rested = performance.now()
  while (sim.steps < last && sim.goalReport.outcome === 'running') {
    options.signal?.throwIfAborted()
    sim.step()
    for (const m of slow) m.add(sim.physics.timestep)
    if (sim.steps % every === 0) {
      for (const m of probes) m.close()
      for (const m of wires) m.close()
      watcher.look()
      listen()
    }
    if (sim.steps % perFrame === 0) frame()
    if (sim.steps % every === 0 && performance.now() - rested > 200) {
      options.onProgress?.(`${sim.now.toFixed(1)} s of the run done`)
      await breathe()
      rested = performance.now()
    }
  }
  sim.onSlice = null
  const pins = new Map(sim.wires.flatMap((w, i) => w.pins.map((pin) => [pin, wires[i]!.channel] as const)))
  return { seconds: sim.steps * sim.physics.timestep, probes: probes.map((m) => m.channel), pins, serial, frames, bodies: [...sim.physics.bodies], events: watcher.finish(), goals: sim.goalReport }
}

/** Short, and never more exact than the reading is. */
export function show(value: number): string {
  if (!Number.isFinite(value)) return '-'
  const size = Math.abs(value)
  return (Math.abs(value) < 0.0005 ? 0 : value).toFixed(size >= 100 ? 0 : size >= 10 ? 1 : size >= 1 ? 2 : 3)
}

/** Lowest, mean and highest over part of a run. */
export function sum(c: Channel, from: number, to: number): { low: number; mean: number; high: number } {
  const first = Math.min(Math.floor(from / LOOK_EVERY + 1e-6), c.mean.length - 1)
  const end = Math.max(first + 1, Math.ceil(to / LOOK_EVERY - 1e-6))
  let [low, high, total, count] = [Infinity, -Infinity, 0, 0]
  for (let i = first; i < Math.min(end, c.mean.length); i++) {
    if (Number.isNaN(c.mean[i]!)) continue
    low = Math.min(low, c.low[i]!)
    high = Math.max(high, c.high[i]!)
    total += c.mean[i]!
    count++
  }
  return count ? { low, mean: total / count, high } : { low: NaN, mean: NaN, high: NaN }
}
