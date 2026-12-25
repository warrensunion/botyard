// Watches a run and writes down what happened, in words. It only looks: nothing here can change the run.
import type { Severity } from '../../core/device.ts'
import type { Vec3 } from '../../core/format.ts'
import { compose, invert, rotate, type Pose } from '../../core/math.ts'
import type { Simulation, SimEvent } from '../../sim/simulation.ts'

export const LOOK_EVERY = 0.01
/** A supply under this share of its highest voltage counts as a dip. */
const DIP = 0.9
/** Dips closer together than this are one dip, so a motor's pulses don't make hundreds. */
const DIP_GAP = 0.1
const LET_GO_AFTER = 0.1
const SLIP = 0.003

interface Dip { source: string; label: string; read: () => number; top: number; from: number | null; last: number; seconds: number; lowest: number; pulling: string[] }
interface Thing {
  id: string
  loose: boolean
  startHeight: number
  /** When each robot part last touched it. */
  touched: Map<string, number>
  up: boolean
  highest: number
  held: { by: string; at: Pose; slipped: number; said: boolean } | null
}

const cm = (m: number) => `${(m * 100).toFixed(1)} cm`
const list = (items: string[]) => (items.length > 1 ? `${items.slice(0, -1).join(', ')} and ${items.at(-1)}` : (items[0] ?? ''))
const apart = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])

export class Watcher {
  private readonly sim: Simulation
  private readonly said: SimEvent[] = []
  private readonly dips: Dip[]
  private readonly motors: { id: string; stall: number; read: () => number }[]
  private readonly things: Thing[]
  private readonly poses: Float64Array
  private readonly root: string
  private readonly start: Pose
  private moving = false
  private movedFrom: Pose
  private stillSince: number | null = 0

  constructor(sim: Simulation) {
    this.sim = sim
    const { physics, assembly, task } = sim
    this.poses = new Float64Array(physics.bodies.length * 7)
    physics.readPoses(this.poses)
    this.root = assembly.bodies[0]!.name
    this.start = this.movedFrom = this.pose(this.root)
    this.dips = sim.probes.filter((p) => p.fast && p.unit === 'V').map((p) => ({ source: p.id.split('.')[0]!, label: p.label, read: p.read, top: 0, from: null, last: 0, seconds: 0, lowest: 0, pulling: [] }))
    this.motors = sim.probes.filter((p) => p.id.endsWith('.amps')).flatMap((p) => {
      const id = p.id.split('.')[0]!
      const stall = assembly.parts.get(id)?.model?.params.stallAmps?.value
      return stall ? [{ id, stall, read: p.read }] : []
    })
    this.things = task.objects.filter((o) => [o.shape, ...o.more].some((s) => s.collide)).map((o) => ({
      id: o.id, loose: o.mass !== undefined, startHeight: this.pose(o.id).pos[2], touched: new Map(), up: false, highest: 0, held: null,
    }))
  }

  private pose(body: string): Pose {
    const at = this.sim.physics.bodies.indexOf(body) * 7
    const [x, y, z, w, i, j, k] = this.poses.subarray(at, at + 7) as unknown as number[]
    return { pos: [x!, y!, z!], quat: [w!, i!, j!, k!] }
  }

  private say(time: number, source: string, message: string, severity: Severity = 'info'): void {
    this.said.push({ time, severity, source, message })
  }

  /** After every circuit slice of `dt` seconds, since a dip can last less than a physics step. */
  slice(dt: number): void {
    const { now } = this.sim
    for (const d of this.dips) {
      const volts = d.read()
      if (volts > d.top) d.top = volts
      if (volts < DIP * d.top) {
        if (d.from === null) Object.assign(d, { from: now, seconds: 0, lowest: Infinity })
        if (volts < d.lowest) {
          d.lowest = volts
          d.pulling = this.motors.filter((m) => Math.abs(m.read()) > 0.4 * m.stall).map((m) => `${m.id} drew ${Math.abs(m.read()).toFixed(1)} A`)
        }
        d.seconds += dt
        d.last = now
      } else if (d.from !== null && now - d.last > DIP_GAP) this.endDip(d)
    }
  }

  private endDip(d: Dip): void {
    const long = d.last - d.from! > 2 * d.seconds ? `, on and off until ${d.last.toFixed(2)} s` : ''
    this.say(d.from!, d.source, `${d.label} fell from ${d.top.toFixed(1)} to ${d.lowest.toFixed(1)} V, low for ${Math.max(1, Math.round(d.seconds * 1000))} ms${long}${d.pulling.length ? `, while ${list(d.pulling)}` : ''}`, 'warning')
    d.from = null
  }

  /** Every LOOK_EVERY seconds. */
  look(): void {
    this.sim.physics.readPoses(this.poses)
    this.followRobot()
    for (const t of this.things) this.follow(t)
  }

  private followRobot(): void {
    const { physics, now } = this.sim
    const at = this.pose(this.root)
    if (physics.speed(this.root) >= 0.01) {
      if (!this.moving && apart(at.pos, this.movedFrom.pos) > 0.005) {
        this.moving = true
        this.say(now, 'robot', 'Started moving')
      }
      this.stillSince = null
      return
    }
    this.stillSince ??= now
    if (this.moving && now - this.stillSince > 0.2) this.stopped(this.stillSince, 'Stopped')
  }

  private stopped(time: number, word: string): void {
    this.moving = false
    const at = (this.movedFrom = this.pose(this.root))
    const [forward, left] = rotate(invert(this.start).quat, [at.pos[0] - this.start.pos[0], at.pos[1] - this.start.pos[1], 0])
    const ahead = rotate(invert(this.start).quat, rotate(at.quat, [1, 0, 0]))
    const turned = Math.round((Math.atan2(ahead[1], ahead[0]) * 180) / Math.PI)
    const where = [`${cm(Math.abs(forward))} ${forward < 0 ? 'behind' : 'ahead of'} its start`]
    if (Math.abs(left) > 0.02) where.push(`${cm(Math.abs(left))} to the ${left > 0 ? 'left' : 'right'}`)
    if (Math.abs(turned) > 3) where.push(`turned ${Math.abs(turned)}° ${turned > 0 ? 'left' : 'right'}`)
    const gaps = this.things.filter((t) => !t.loose).map((t) => [t.id, this.sim.physics.gap(t.id, 1)] as const).filter(([, gap]) => gap < 1)
    this.say(time, 'robot', `${word} ${where.join(', ')}${gaps.length ? `. ${gaps.map(([id, gap]) => `${cm(Math.max(0, gap))} from the ${id}`).join(', ')}` : ''}`)
  }

  private follow(t: Thing): void {
    const { physics, now } = this.sim
    const touching = physics.touching(t.id)
    // Robot bodies are named "instance.body". Nothing else has a dot.
    const robot = touching.filter((name) => name.includes('.'))
    const fresh = robot.filter((name) => !t.touched.has(name))
    if (fresh.length) this.say(now, t.id, `Touched by ${list(fresh)}${t.loose ? '' : `, which was moving at ${physics.speed(fresh[0]!).toFixed(2)} m/s`}`)
    for (const name of robot) t.touched.set(name, now)
    const had = t.touched.size
    for (const [name, last] of t.touched) if (now - last > LET_GO_AFTER) t.touched.delete(name)
    if (!t.loose) return

    const at = this.pose(t.id)
    const rise = at.pos[2] - t.startHeight
    const up = !touching.some((name) => !name.includes('.')) && (t.up || rise > 0.002)
    if (up && !t.up) {
      t.highest = 0
      const grip = new Map<string, Vec3>()
      for (const { other, force } of physics.contacts(t.id)) grip.set(other, (grip.get(other) ?? [0, 0, 0]).map((f, i) => f + force[i]!) as Vec3)
      this.say(now, t.id, `Lifted off, pushed on by ${list([...grip].map(([name, force]) => `${name} with ${Math.hypot(...force).toFixed(1)} N`)) || 'nothing'}`)
    }
    if (up) t.highest = Math.max(t.highest, rise)
    if (!up && t.up) this.say(now, t.id, `Came down on ${list(touching.filter((name) => !name.includes('.'))) || 'nothing'} after being ${cm(t.highest)} up`)
    if (had && !t.touched.size) this.say(now, t.id, `Let go of${up ? `, ${cm(rise)} up` : ''}`)
    t.up = up
    this.followGrip(t, at)
  }

  /** How far it has slid against whatever is carrying it. */
  private followGrip(t: Thing, at: Pose): void {
    if (!t.up || !t.touched.size) {
      if (t.held?.said) this.say(this.sim.now, t.id, `Slipped ${(t.held.slipped * 1000).toFixed(0)} mm in all while it was held`)
      t.held = null
      return
    }
    const by = t.held?.by ?? [...t.touched.keys()][0]!
    const relative = compose(invert(this.pose(by)), at)
    t.held ??= { by, at: relative, slipped: 0, said: false }
    t.held.slipped = Math.max(t.held.slipped, apart(relative.pos, t.held.at.pos))
    if (t.held.slipped < SLIP || t.held.said) return
    t.held.said = true
    this.say(this.sim.now, t.id, `Slipping: it has moved ${(t.held.slipped * 1000).toFixed(0)} mm against ${by}`, 'warning')
  }

  /** Everything that happened, in order, with what the parts reported. */
  finish(): SimEvent[] {
    for (const d of this.dips) if (d.from !== null) this.endDip(d)
    if (this.moving) this.stopped(this.sim.now, 'Still moving at the end,')
    return [...this.sim.events, ...this.said].sort((a, b) => a.time - b.time)
  }
}

/** Repeats of one message, whatever its numbers, become a single line. */
export function shorten(events: readonly SimEvent[], most = 25): string[] {
  const groups = new Map<string, SimEvent[]>()
  for (const e of events) {
    const key = `${e.source} ${e.message.replace(/-?\d+(\.\d+)?/g, '#')}`
    groups.set(key, [...(groups.get(key) ?? []), e])
  }
  const line = (e: SimEvent) => `${e.time.toFixed(2)} s  ${e.severity === 'info' ? '' : `${e.severity.toUpperCase()} `}${e.source}: ${e.message}`
  const lines = [...groups.values()].flatMap((same) => {
    if (same.length <= 3) return same.map((e) => ({ time: e.time, text: line(e) }))
    return [{ time: same[0]!.time, text: `${line(same[0]!)} (and ${same.length - 1} more like it, the last at ${same.at(-1)!.time.toFixed(2)} s)` }]
  }).sort((a, b) => a.time - b.time).map((l) => l.text)
  return lines.length > most ? [...lines.slice(0, most), `...and ${lines.length - most} more kinds of event`] : lines
}
