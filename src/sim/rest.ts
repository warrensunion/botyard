// Works out what each thing that can move is standing on, so nothing starts inside anything else.
import type { Assembly } from '../core/assembly.ts'
import { boundsOf, type Solid } from '../core/bounds.ts'
import { cos, sin } from '../core/dmath.ts'
import type { Shape, TaskFile, Vec3 } from '../core/format.ts'
import { compose, rotate, type Pose } from '../core/math.ts'
import { rootPose } from '../physics/mjcf.ts'

type Thing = TaskFile['objects'][number]

/** Heights this close, in metres, are the same height. */
const NEAR = 1e-4
/** Things that overlap by less than this from side to side are side by side. It's far more than rounding adds up to. */
const SLIVER = 5e-5

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

/** How far a shape reaches in any direction from the world's middle. */
type Reach = (way: Vec3) => number
function reachOf(on: Pose, s: Shape): Reach {
  const { pos, quat } = compose(on, s)
  if (s.type === 'mesh') {
    const points = s.hulls.flat().map((p) => compose({ pos, quat }, { pos: p, quat: [1, 0, 0, 0] }).pos)
    return (way) => points.reduce((far, p) => Math.max(far, dot(p, way)), -Infinity)
  }
  if (s.type === 'sphere') return (way) => dot(pos, way) + s.radius * Math.sqrt(dot(way, way))
  const [x, y, z] = ([[1, 0, 0], [0, 1, 0], [0, 0, 1]] as Vec3[]).map((axis) => rotate(quat, axis)) as [Vec3, Vec3, Vec3]
  if (s.type === 'box') return (way) => dot(pos, way) + (Math.abs(dot(x, way)) * s.size[0] + Math.abs(dot(y, way)) * s.size[1] + Math.abs(dot(z, way)) * s.size[2]) / 2
  return (way) => dot(pos, way) + (Math.abs(dot(z, way)) * s.length) / 2 + s.radius * Math.sqrt(dot(x, way) ** 2 + dot(y, way) ** 2)
}

/** One solid piece of a thing. Each is on its own, so there's room inside a bin and under an arch. */
interface Piece { reach: Reach; low: Vec3; high: Vec3 }
const cut = new WeakMap<Solid, Piece[]>()
function piecesOf(o: Solid): Piece[] {
  let pieces = cut.get(o)
  if (!pieces) {
    pieces = [o.shape, ...o.more].filter((s) => s.collide)
      .flatMap((s): Shape[] => (s.type === 'mesh' ? s.hulls.map((hull) => ({ ...s, hulls: [hull] })) : [s]))
      .map((s) => {
        const reach = reachOf(o, s)
        return { reach, low: [-reach([-1, 0, 0]), -reach([0, -1, 0]), -reach([0, 0, -1])], high: [reach([1, 0, 0]), reach([0, 1, 0]), reach([0, 0, 1])] }
      })
    cut.set(o, pieces)
  }
  return pieces
}

const GOLDEN = (Math.sqrt(5) - 1) / 2
/** The least a function with a single dip gets to between two places. */
function least(f: (t: number) => number, low: number, high: number, close: number): number {
  let [a, b] = [high - GOLDEN * (high - low), low + GOLDEN * (high - low)]
  let [fa, fb] = [f(a), f(b)]
  while (high - low > close) {
    if (fa < fb) [high, b, fb, a] = [b, a, fa, b - GOLDEN * (b - low)], fa = f(a)
    else [low, a, fa, b] = [a, b, fb, a + GOLDEN * (high - a)], fb = f(b)
  }
  return Math.min(fa, fb)
}

/**
 * How far to raise one thing so it clears another that it overlaps from above. Two solid shapes are clear once some flat
 * sheet fits between them, so this tries sheets at every tilt and takes the one that asks for the least. Any sheet is
 * enough, so it can only come out a hair too high, never too low. Flat is tried by itself, so flat on flat is exact.
 */
function clearance(top: Reach, under: Reach): number {
  const tilt = (p: number) => p + p * p * p * p * p
  const lift = (x: number, y: number) => under([x, y, 1]) + top([-x, -y, -1])
  const across = (x: number) => Math.min(lift(x, 0), least((q) => lift(x, tilt(q)), -4.5, 4.5, 1e-4))
  return Math.min(across(0), least((p) => across(tilt(p)), -4.5, 4.5, 1e-4))
}

const LOOKS = 24
/** Whether one is over or under the other at all, and not just beside it: whether their shadows on the floor overlap. */
function overlap(a: Reach, b: Reach): boolean {
  const deep = (angle: number) => {
    const [x, y] = [cos(angle), sin(angle)]
    return a([x, y, 0]) + b([-x, -y, 0])
  }
  const step = (2 * Math.PI) / LOOKS
  const seen = Array.from({ length: LOOKS }, (_, i) => deep(i * step))
  if (seen.some((d) => d <= SLIVER)) return false
  return seen.every((d, i) => d > seen.at(i - 1)! || d > seen[(i + 1) % LOOKS]! || least(deep, (i - 1) * step, (i + 1) * step, 1e-5) > SLIVER)
}

const crosses = (a: Pick<Piece, 'low' | 'high'>, b: Pick<Piece, 'low' | 'high'>) => [0, 1].every((i) => a.low[i]! < b.high[i]! && a.high[i]! > b.low[i]!)
const spread = (o: Solid) => {
  const [low, high] = boundsOf(o)
  return { low, high }
}

/** A piece of one thing over or under a piece of another. Raised by more than `from` and less than `to`, it would be inside it. */
interface Pair { of: string; from: () => number; to: () => number; /** Bounds on both, which cost nothing to know. */ least: number; most: number }

function once(f: () => number): () => number {
  let known: number | null = null
  return () => (known ??= f())
}
/** Every pair that could matter, with the highest first. */
function pairs(o: Solid, others: readonly Solid[]): Pair[] {
  const room = spread(o)
  return others.filter((other) => crosses(room, spread(other))).flatMap((other) => piecesOf(o).flatMap((a) => piecesOf(other).filter((b) => crosses(a, b)).map((b): Pair => ({
    of: other.id, least: b.low[2] - a.high[2], most: b.high[2] - a.low[2],
    to: once(() => (overlap(a.reach, b.reach) ? clearance(a.reach, b.reach) : -Infinity)),
    from: once(() => -clearance(b.reach, a.reach)),
  })))).sort((a, b) => b.most - a.most)
}
const isInside = (p: Pair, up: number) => p.most > up + NEAR && p.least < up - NEAR && p.to() > up + NEAR && p.from() < up - NEAR

/** Whether a thing is inside any of the others where it is, and not just touching. */
export const inside = (o: Solid, others: readonly Solid[]): boolean => pairs(o, others).some((p) => isInside(p, 0))

/** Where something ends up, and everything it's standing on. */
interface Rest { thing: Thing; on: string[] }

/** Lets go of a thing `up` metres above where it is. If it's inside something there, it goes on top of that first. */
function rest(o: Thing, others: readonly Solid[], up: number): Rest {
  const floor = -boundsOf(o)[0][2]
  const near = pairs(o, others)
  let from = Math.max(floor, up)
  for (let p; (p = near.find((p) => isInside(p, from)));) from = p.to()
  let by = floor
  for (const p of near) {
    if (p.most <= by) break
    if (p.to() <= from + NEAR) by = Math.max(by, p.to())
  }
  const on = [...(by - floor <= NEAR ? ['floor'] : []), ...near.filter((p) => p.most >= by - NEAR && Math.abs(p.to() - by) <= NEAR).map((p) => p.of)]
  return { thing: Math.abs(by) < 1e-6 ? o : { ...o, pos: [o.pos[0], o.pos[1], o.pos[2] + by] }, on }
}

/** The one thing a person changed. */
export interface Moved {
  id: string
  /** Everything as it was before. */
  was: TaskFile
  /** What it has taken the place of, if it has. */
  instead?: string
}

const isLoose = (o: Thing) => o.mass !== undefined
const top = (o: Solid) => boundsOf(o)[1][2]
/** Whether any of one thing is over any of the other. */
const over = (a: Solid, b: Solid) => pairs(a, [b]).some((p) => p.least <= NEAR && p.to() > -Infinity && p.to() <= NEAR)
/**
 * Whatever is under something else first, and then lowest first, to a tenth of a millimetre so that rounding can't change
 * the order. Lowest first isn't enough by itself, because a thing can hang down past what holds it up.
 */
function upwards(things: Thing[]): Thing[] {
  const left = things.map((o) => ({ o, level: Math.round(boundsOf(o)[0][2] / NEAR) })).sort((a, b) => a.level - b.level).map(({ o }) => o)
  const known = new Map<string, boolean>()
  const isOver = (a: Thing, b: Thing) => {
    const key = `${a.id} ${b.id}`
    if (!known.has(key)) known.set(key, over(a, b))
    return known.get(key)!
  }
  const out: Thing[] = []
  while (left.length) {
    const next = left.findIndex((o) => !left.some((x) => x !== o && isOver(o, x) && !isOver(x, o)))
    out.push(...left.splice(Math.max(0, next), 1))
  }
  return out
}

/** Everything standing on a thing, and on those. */
function carriedBy(base: Thing, task: TaskFile): Set<string> {
  const held = new Map([[base.id, base]])
  for (let before = 0; before !== held.size;) {
    before = held.size
    for (const o of task.objects) if (isLoose(o) && !held.has(o.id) && pairs(o, [...held.values()]).some((p) => p.most >= -2 * NEAR && Math.abs(p.to()) <= 2 * NEAR)) held.set(o.id, o)
  }
  held.delete(base.id)
  return new Set(held.keys())
}

/** Where every loose thing ends up. `order` is which to put down first, if that's known from another layout. */
function restAll(task: TaskFile, robot: readonly Solid[], { moved, order }: { moved?: Moved | undefined; order?: string[] } = {}): Map<string, Rest> {
  const out = new Map<string, Rest>()
  const down = task.objects.filter((o) => !isLoose(o))
  const place = (o: Thing, up = 0) => {
    const at = rest(o, [...robot, ...down], up)
    down.push(at.thing)
    out.set(o.id, at)
  }
  const loose = task.objects.filter(isLoose)
  if (!moved) {
    for (const o of order ? order.map((id) => loose.find((o) => o.id === id)!) : upwards(loose)) place(o)
    return out
  }

  const was = moved.was.objects.find((o) => o.id === (moved.instead ?? moved.id))
  const now = task.objects.find((o) => o.id === moved.id)
  const carried = was ? carriedBy(was, moved.was) : new Set<string>()
  // It may have been standing on what it takes the place of.
  if (now) carried.delete(now.id)
  // Everything else stays, unless something fixed has been put where it was. Then it goes up, with what it holds.
  const others = loose.filter((o) => o !== now && !carried.has(o.id))
  const solid = [...robot, ...down]
  const pushed = others.filter((o) => rest(o, [...solid, ...others.filter((x) => x !== o)], 0).thing !== o)
  const going = new Set(pushed.flatMap((o) => [o.id, ...carriedBy(o, { ...task, objects: others })]))
  down.push(...others.filter((o) => !going.has(o.id)))
  for (const o of upwards(others.filter((o) => going.has(o.id)))) place(o)
  if (now && isLoose(now)) {
    // Something dragged goes on top of whatever it's dragged to, unless it was under that already.
    const dragged = was?.id === now.id && (was.pos[0] !== now.pos[0] || was.pos[1] !== now.pos[1])
    const onto = dragged ? down.filter((o) => crosses(spread(now), spread(o)) && !over(o, was)) : []
    place(now, Math.max(0, ...onto.map((o) => top(o) - boundsOf(now)[0][2])))
  }
  // What it carries goes with it.
  const by = was && now ? [now.pos[0] - was.pos[0], now.pos[1] - was.pos[1], top(out.get(now.id)?.thing ?? now) - top(was)] as const : [0, 0, 0] as const
  for (const o of upwards(loose.filter((o) => carried.has(o.id)))) place(by[0] || by[1] ? { ...o, pos: [o.pos[0] + by[0], o.pos[1] + by[1], o.pos[2]] } : o, Math.max(0, by[2]))
  return out
}

/** Stands everything that can move on whatever is under it. Only what was changed, and what that holds up, should ever need it. */
export function settle(task: TaskFile, robot: readonly Solid[], moved?: Moved): TaskFile {
  const at = restAll(task, robot, { moved })
  const objects = task.objects.map((o) => at.get(o.id)?.thing ?? o)
  return objects.every((o, i) => o === task.objects[i]) ? task : { ...task, objects }
}

/**
 * For trying other layouts of a task. Gives back each with everything stood up again, or null if something would have to
 * climb onto something else or fall off it, or if the robot would start inside something fixed. Things that start in the
 * air stay as far up.
 */
export function layoutsOf(task: TaskFile, robot: Assembly): (next: TaskFile) => TaskFile | null {
  const order = upwards(task.objects.filter(isLoose)).map((o) => o.id)
  const stand = (t: TaskFile) => {
    const solids = robotAt(robot, t.start)
    return { at: restAll(t, solids, { order }), stuck: new Set(t.objects.filter((o) => !isLoose(o) && inside(o, solids)).map((o) => o.id)) }
  }
  const before = stand(task)
  return (next) => {
    const after = stand(next)
    if ([...after.stuck].some((id) => !before.stuck.has(id))) return null
    const objects = next.objects.map((o, i) => {
      const [a, b] = [before.at.get(o.id), after.at.get(o.id)]
      if (!a || !b) return o
      if (!b.on.some((id) => a.on.includes(id))) return null
      const up = b.thing.pos[2] - o.pos[2] - (a.thing.pos[2] - task.objects[i]!.pos[2])
      return Math.abs(up) < 1e-6 ? o : { ...o, pos: [o.pos[0], o.pos[1], o.pos[2] + up] as Vec3 }
    })
    return objects.every((o) => o !== null) ? { ...next, objects } : null
  }
}

/** Every body of the robot where it starts, as things to keep clear of. */
export function robotAt(robot: Assembly, start: TaskFile['start']): Solid[] {
  const poses = new Map<string, Pose>()
  return robot.bodies.flatMap(({ name, parent, pose, body }) => {
    const at = parent ? compose(poses.get(parent)!, pose) : rootPose(robot, start)
    poses.set(name, at)
    const [shape, ...more] = body.shapes.filter((s) => s.collide)
    return shape ? [{ id: name, shape, more, ...at }] : []
  })
}
