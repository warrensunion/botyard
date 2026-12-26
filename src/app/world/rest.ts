// Works out what each thing that can move is standing on, so nothing starts inside anything else.
import type { Shape, TaskFile, Vec3 } from '../../core/format.ts'
import { compose, rotate, type Pose } from '../../core/math.ts'
import { boundsOf, stand, type Thing } from './things.ts'

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

/** How far a shape reaches in any direction from the world's middle. */
type Reach = (way: Vec3) => number
function reachOf(on: Pose, s: Shape): Reach {
  const { pos, quat } = compose(on, s)
  if (s.type === 'mesh') {
    const points = s.hulls.flat().map((p) => compose({ pos, quat }, { pos: p, quat: [1, 0, 0, 0] }).pos)
    return (way) => points.reduce((far, p) => Math.max(far, dot(p, way)), -Infinity)
  }
  if (s.type === 'sphere') return (way) => dot(pos, way) + s.radius * Math.hypot(...way)
  const [x, y, z] = ([[1, 0, 0], [0, 1, 0], [0, 0, 1]] as Vec3[]).map((axis) => rotate(quat, axis)) as [Vec3, Vec3, Vec3]
  if (s.type === 'box') return (way) => dot(pos, way) + (Math.abs(dot(x, way)) * s.size[0] + Math.abs(dot(y, way)) * s.size[1] + Math.abs(dot(z, way)) * s.size[2]) / 2
  return (way) => dot(pos, way) + (Math.abs(dot(z, way)) * s.length) / 2 + s.radius * Math.hypot(dot(x, way), dot(y, way))
}
/** Each piece on its own, so there's room inside a bin. */
const piecesOf = (o: Thing): Reach[] => [o.shape, ...o.more].filter((s) => s.collide)
  .flatMap((s): Shape[] => (s.type === 'mesh' ? s.hulls.map((hull) => ({ ...s, hulls: [hull] })) : [s])).map((s) => reachOf(o, s))

const GOLDEN = (Math.sqrt(5) - 1) / 2
/** The least a function with a single dip gets to between -8 and 8. */
function least(f: (t: number) => number): number {
  let [low, high] = [-8, 8]
  let [a, b] = [high - GOLDEN * (high - low), low + GOLDEN * (high - low)]
  let [fa, fb] = [f(a), f(b)]
  while (high - low > 1e-4) {
    if (fa < fb) [high, b, fb, a] = [b, a, fa, b - GOLDEN * (b - low)], fa = f(a)
    else [low, a, fa, b] = [a, b, fb, a + GOLDEN * (high - a)], fb = f(b)
  }
  return Math.min(fa, fb)
}

/**
 * How far to raise one thing so it clears another. Two solid shapes are clear once some flat sheet fits between them, so
 * this tries sheets at every tilt and takes the one that asks for the least. Any sheet is enough, so it can only come out
 * a hair too high, never too low. It's negative if they're side by side.
 */
const clearance = (top: Reach, under: Reach) => least((p) => least((q) => {
  const [x, y] = [Math.sinh(p), Math.sinh(q)]
  return under([x, y, 1]) + top([-x, -y, -1])
}))

/** Stood on the highest of what's under it, or on the floor. A hollow underneath is taken as filled. */
function rest(o: Thing, others: Thing[]): Thing {
  const down = stand(o)
  const [low, high] = boundsOf(down)
  const pieces = piecesOf(down)
  const top: Reach = (way) => Math.max(...pieces.map((reach) => reach(way)))
  const near = others.filter((other) => {
    const [p, q] = boundsOf(other)
    return p[0] < high[0] && q[0] > low[0] && p[1] < high[1] && q[1] > low[1]
  })
  const lift = Math.max(0, ...near.flatMap(piecesOf).map((under) => clearance(top, under)))
  const next = lift ? stand(o, lift) : down
  return Math.abs(next.pos[2] - o.pos[2]) < 1e-6 ? o : next
}

/** Stands everything that can move on whatever is under it now. The thing just moved goes on top. */
export function settle(task: TaskFile, moved?: string): TaskFile {
  const bottom = (o: Thing) => boundsOf(o)[0][2]
  const down = task.objects.filter((o) => o.mass === undefined)
  const settled = new Map<string, Thing>()
  for (const o of task.objects.filter((o) => o.mass !== undefined).sort((a, b) => Number(a.id === moved) - Number(b.id === moved) || bottom(a) - bottom(b))) {
    const next = rest(o, down)
    down.push(next)
    if (next !== o) settled.set(o.id, next)
  }
  return settled.size ? { ...task, objects: task.objects.map((o) => settled.get(o.id) ?? o) } : task
}
