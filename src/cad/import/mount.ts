// Puts a new part on a robot: which places are free, a sensible way round to start with, and how to take it off again.
import type { z } from 'zod'
import { assemble, type PartLibrary } from '../../core/assembly.ts'
import type { PartFile, Port, Quat, RobotFile, Vec3 } from '../../core/format.ts'
import { compose, invert, quatMul, rotate, type Pose } from '../../core/math.ts'
import { flipPose } from '../make-part.ts'
import { minus, size } from '../vec.ts'
import { boxRound, type Box } from './boxes.ts'

type Mount = RobotFile['mounts'][number]

/** A face or hole that was clicked on the new part. z points out of it. */
export interface Spot { pos: Vec3; quat: Quat }

export interface Base { spot: Spot; /** The robot's side, as "instance.port". */ to: string }
/** Something already on the robot that moves onto the new part. */
export interface Held { spot: Spot; instance: string }

export interface Way {
  /** Degrees, about the place it sits on. */
  turn: number
  /** Metres along that place. */
  slide: [number, number]
  /** Degrees, for what it holds. */
  heldTurn: number
}

/** What putting a part on changed, so it can be undone. */
export interface Placed {
  instance: string
  /** Where the thing it holds was before. */
  was: Mount | null
}

const TURNS = [0, 90, 180, 270]
const lower = (name: string) => (/^[A-Z][a-z]/.test(name) ? name[0]!.toLowerCase() + name.slice(1) : name)
const words = (id: string) => id.replace(/([A-Z0-9]+)/g, ' $1').toLowerCase().trim()
const instanceOf = (ref: string) => ref.slice(0, ref.indexOf('.'))
const partOf = (robot: RobotFile, library: PartLibrary, instance: string) => library.get(robot.parts[instance]?.part ?? '')

/** What a person calls it. Two of the same part are told apart by where they are, such as "left wheel". */
export function nameOf(robot: RobotFile, library: PartLibrary, instance: string): string {
  const plain = (i: string) => robot.parts[i]?.label ?? partOf(robot, library, i)?.name ?? i
  const name = plain(instance)
  return Object.keys(robot.parts).some((i) => i !== instance && plain(i) === name) ? `${name} (${words(instance)})` : name
}

function portAt(robot: RobotFile, library: PartLibrary, ref: string) {
  const port = partOf(robot, library, instanceOf(ref))?.ports.find((p) => `${instanceOf(ref)}.${p.id}` === ref)
  if (!port) throw new Error(`There is no ${ref} on this robot`)
  return port
}

/** This part and everything that hangs from it. */
export function branch(robot: RobotFile, instance: string): Set<string> {
  const out = new Set([instance])
  for (let before = 0; before !== out.size;) {
    before = out.size
    for (const m of robot.mounts) if (out.has(instanceOf(m.to))) out.add(instanceOf(m.port))
  }
  return out
}

/** What a new part would take the place of there: only something of the person's own, with nothing hanging from it. */
function replaceable(robot: RobotFile, library: PartLibrary, ref: string): Mount | null {
  const mount = robot.mounts.find((m) => m.to === ref)
  if (!mount || portAt(robot, library, ref).area) return null
  const instance = instanceOf(mount.port)
  return partOf(robot, library, instance)?.category === 'custom' && branch(robot, instance).size === 1 ? mount : null
}

/** Where a new part can go, free places first. If it's to hold something, the place that thing is in now is free too. */
export function placesOn(robot: RobotFile, library: PartLibrary, holding: string | null = null): { ref: string; label: string }[] {
  const moving = holding ? branch(robot, holding) : new Set<string>()
  const own = new Set(robot.mounts.map((m) => m.port))
  const taken = new Set(robot.mounts.filter((m) => instanceOf(m.port) !== holding).map((m) => m.to))
  const places = Object.keys(robot.parts).filter((i) => !moving.has(i)).flatMap((instance) => (partOf(robot, library, instance)?.ports ?? []).flatMap((p) => {
    const ref = `${instance}.${p.id}`
    const label = `${nameOf(robot, library, instance)}: ${words(p.id)}`
    const old = own.has(ref) ? null : replaceable(robot, library, ref)
    if (old && instanceOf(old.port) !== holding) return [{ ref, label: `${label}, instead of the ${lower(nameOf(robot, library, instanceOf(old.port)))}`, free: false }]
    // A place with room to slide on can take several things.
    return own.has(ref) || (taken.has(ref) && !p.area) ? [] : [{ ref, label, free: true }]
  }))
  return [...places.filter((p) => p.free), ...places.filter((p) => !p.free)].map(({ ref, label }) => ({ ref, label }))
}

/** What could move onto the new part: anything but the part everything hangs from, or something another part of theirs already holds. */
export function movable(robot: RobotFile, library: PartLibrary): { instance: string; label: string }[] {
  return robot.mounts.filter((m) => partOf(robot, library, instanceOf(m.to))?.category !== 'custom')
    .map((m) => ({ instance: instanceOf(m.port), label: nameOf(robot, library, instanceOf(m.port)) }))
}

/** How far something may slide on this place, each way from its middle. */
export const roomAt = (robot: RobotFile, library: PartLibrary, ref: string): [number, number] => portAt(robot, library, ref).area ?? [0, 0]

/** The robot with `part` on it, and the part with the ports that needed. Throws if the two don't go together. */
export function putOn(from: RobotFile, library: PartLibrary, part: PartFile, base: Base, held: Held | null, way: Way): { robot: RobotFile; part: PartFile; placed: Placed } {
  const old = replaceable(from, library, base.to)
  const robot = old && instanceOf(old.port) !== held?.instance ? without(from, instanceOf(old.port)) : from
  let instance = part.id
  for (let n = 2; robot.parts[instance]; n++) instance = `${part.id}-${n}`
  // A clicked face has no kind of its own, so it takes the kind of whatever it meets.
  const face = (id: string, spot: Spot, kind: string): z.infer<typeof Port> => ({ id, body: part.bodies[0]!.id, kind, pos: spot.pos, quat: spot.quat })
  // A part that was on before still has its old places marked.
  const ports = [...part.ports.filter((p) => p.id !== 'base' && p.id !== 'holds'), face('base', base.spot, portAt(robot, library, base.to).kind)]
  const was = held && robot.mounts.find((m) => instanceOf(m.port) === held.instance)
  if (held && !was) throw new Error(`${nameOf(robot, library, held.instance)} isn’t mounted on anything, so it can’t move`)
  if (held && was) ports.push(face('holds', held.spot, portAt(robot, library, was.port).kind))
  const next: RobotFile = {
    ...robot,
    parts: { ...robot.parts, [instance]: { part: part.id, label: part.name } },
    mounts: [
      ...robot.mounts.map((m) => (held && m === was ? { port: m.port, to: `${instance}.holds`, offset: [0, 0] as [number, number], turn: way.heldTurn } : m)),
      { port: `${instance}.base`, to: base.to, offset: way.slide, turn: way.turn },
    ],
  }
  const file = { ...part, ports }
  assemble(next, new Map([...library, [part.id, file]]))
  return { robot: next, part: file, placed: { instance, was: was ?? null } }
}

/** The other jaw of a gripper, if a finger could go there too. */
export function otherJaw(robot: RobotFile, library: PartLibrary, to: string): string | null {
  if (portAt(robot, library, to).kind !== 'finger') return null
  const other = partOf(robot, library, instanceOf(to))!.ports.map((p) => ({ ...p, ref: `${instanceOf(to)}.${p.id}` })).find((p) => p.kind === 'finger' && p.ref !== to)
  return other && (!robot.mounts.some((m) => m.to === other.ref) || replaceable(robot, library, other.ref)) ? other.ref : null
}

/** A finger on one jaw and its mirror image on the other. */
export function putPair(robot: RobotFile, library: PartLibrary, [part, twin]: [PartFile, PartFile], base: Base, way: Way): { robot: RobotFile; parts: [PartFile, PartFile]; placed: [Placed, Placed] } {
  const to = otherJaw(robot, library, base.to)
  if (!to) throw new Error('There is no other jaw free for its mirror image')
  const one = putOn(robot, library, part, base, null, way)
  const two = putOn(one.robot, new Map([...library, [part.id, one.part]]), twin, { spot: flipPose(base.spot), to }, null, { turn: (360 - way.turn) % 360, slide: [way.slide[0], 0 - way.slide[1]], heldTurn: 0 })
  return { robot: two.robot, parts: [one.part, two.part], placed: [one.placed, two.placed] }
}

/** Whether any of it is on this robot. Starting over takes it off, and another part can take its place. */
export const stillOn = (robot: RobotFile, placed: Placed[], part: PartFile, twin?: PartFile): boolean =>
  placed.some(({ instance }) => robot.parts[instance] && [part, twin].some((p) => p?.id === robot.parts[instance]!.part))

/** Without a part that nothing hangs from. */
function without(robot: RobotFile, instance: string): RobotFile {
  const { [instance]: _, ...parts } = robot.parts
  return { ...robot, parts, mounts: robot.mounts.filter((m) => instanceOf(m.port) !== instance) }
}

/**
 * The robot without the part, keeping every other change made since. What it held goes back where it was. Then anything
 * the robot `came` with that had made way for a part of the person's own goes back too, once its place is free.
 * With another of their parts still standing on this one, what comes out doesn't go together.
 */
export function takeOff(robot: RobotFile, library: PartLibrary, { instance, was }: Placed, came: RobotFile): RobotFile {
  if (!robot.parts[instance]) return robot
  let out = without(robot, instance)
  const free = (ref: string) => portAt(out, library, ref).area !== undefined || !out.mounts.some((m) => m.to === ref)
  const held = out.mounts.find((m) => instanceOf(m.to) === instance)
  if (held) {
    const back = was?.port === held.port ? was : null
    // One of the person's parts may be there now. A finger can wait for that to come off, but not something that's in use.
    const spare = back && !free(back.to) && partOf(out, library, instanceOf(held.port))?.category === 'custom' && branch(out, instanceOf(held.port)).size === 1
    if (spare) out = without(out, instanceOf(held.port))
    else out = { ...out, mounts: out.mounts.flatMap((m) => (m !== held ? [m] : back && free(back.to) ? [back] : [])) }
  }
  for (const m of came.mounts) {
    const id = instanceOf(m.port)
    if (!out.parts[id] && out.parts[instanceOf(m.to)] && free(m.to)) out = { ...out, parts: { ...out.parts, [id]: came.parts[id]! }, mounts: [...out.mounts, m] }
  }
  return out
}

/** Where each body is with the robot standing still, from its root. */
export function posesOf(robot: RobotFile, library: PartLibrary): Map<string, Pose> {
  const out = new Map<string, Pose>()
  for (const b of assemble(robot, library).bodies) {
    const parent = b.parent && out.get(b.parent)
    out.set(b.name, parent ? compose(parent, b.pose) : b.pose)
  }
  return out
}

/** A box round every body, as seen from a place on the robot: x and y along it, z up out of it. */
export function boxesFrom(robot: RobotFile, library: PartLibrary, ref: string): Map<string, Box> {
  const poses = posesOf(robot, library)
  const seat = portAt(robot, library, ref)
  const from = invert(compose(poses.get(`${instanceOf(ref)}.${seat.body}`)!, seat))
  return new Map(assemble(robot, library).bodies.map(({ name, body }) => [name, boxRound(body.shapes, compose(from, poses.get(name)!))]))
}

/** The clear spot nearest the middle, or the middle if there isn't one. */
function clearSpot(robot: RobotFile, library: PartLibrary, part: PartFile, base: Base, plain: Way): Way {
  const [roomX, roomY] = roomAt(robot, library, base.to)
  const step = 0.004
  let best = { way: plain, far: Infinity }
  for (const turn of [0, 90]) {
    const tried = putOn(robot, library, part, base, null, { ...plain, turn })
    const boxes = boxesFrom(tried.robot, new Map([...library, [part.id, tried.part]]), base.to)
    const own = boxes.get(`${tried.placed.instance}.${part.bodies[0]!.id}`)!
    const inTheWay = [...boxes].filter(([name, b]) => ![tried.placed.instance, instanceOf(base.to)].includes(instanceOf(name)) && b.max[2] > 0.001 && b.min[2] < own.max[2]).map(([, b]) => b)
    for (let x = -Math.floor(roomX / step) * step; x <= roomX; x += step) for (let y = -Math.floor(roomY / step) * step; y <= roomY; y += step) {
      const far = Math.hypot(x, y)
      const hits = (b: Box) => own.min[0] + x < b.max[0] && own.max[0] + x > b.min[0] && own.min[1] + y < b.max[1] && own.max[1] + y > b.min[1]
      if (far < best.far - 1e-9 && !inTheWay.some(hits)) best = { way: { ...plain, turn, slide: [Math.round(x * 1000) / 1000, Math.round(y * 1000) / 1000] }, far }
    }
  }
  return best.way
}

/** A good way to start with: what it holds stays facing as it did, as near as it can be to where it was. Holding nothing, it goes somewhere clear. */
export function bestWay(robot: RobotFile, library: PartLibrary, part: PartFile, base: Base, held: Held | null): Way {
  const plain: Way = { turn: 0, slide: [0, 0], heldTurn: 0 }
  if (!held) return clearSpot(robot, library, part, base, plain)
  const at = (r: RobotFile, l: PartLibrary) => posesOf(r, l).get(`${held.instance}.${partOf(robot, library, held.instance)!.bodies[0]!.id}`)!
  const home = at(robot, library)
  const seat = portAt(robot, library, base.to)
  const side = compose(posesOf(robot, library).get(`${instanceOf(base.to)}.${seat.body}`)!, seat)
  const room = seat.area ?? [0, 0]
  let best = { way: plain, cost: Infinity }
  for (const turn of TURNS) for (const heldTurn of TURNS) {
    const tried = putOn(robot, library, part, base, held, { turn, slide: [0, 0], heldTurn })
    const now = at(tried.robot, new Map([...library, [part.id, tried.part]]))
    const off = rotate(invert(side).quat, minus(home.pos, now.pos))
    const slide = [0, 1].map((i) => Math.max(-room[i]!, Math.min(room[i]!, Math.round(off[i]! * 1000) / 1000))) as [number, number]
    const facing = 2 * Math.acos(Math.min(1, Math.abs(quatMul(invert(home).quat, now.quat)[0])))
    // Facing the right way matters more than any distance across a robot this size.
    const cost = Math.round(facing * 100) * 10 + size([off[0] - slide[0], off[1] - slide[1], off[2]])
    if (cost < best.cost - 1e-9) best = { way: { turn, slide, heldTurn }, cost }
  }
  return best.way
}
