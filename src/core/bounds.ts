// How much room a thing takes up in the world.
import type { TaskFile, Vec3 } from './format.ts'
import { compose, rotate } from './math.ts'

/** Shapes held together, at a place. */
export type Solid = Pick<TaskFile['objects'][number], 'id' | 'shape' | 'more' | 'pos' | 'quat'>

/** The lowest and highest corners of the box it takes up in the world. */
export function boundsOf(o: Solid): [Vec3, Vec3] {
  const low: Vec3 = [Infinity, Infinity, Infinity]
  const high: Vec3 = [-Infinity, -Infinity, -Infinity]
  for (const s of [o.shape, ...o.more]) {
    const at = compose(o, s)
    const reach = (p: Vec3, by: Vec3) => [0, 1, 2].forEach((a) => {
      low[a] = Math.min(low[a]!, p[a]! - by[a]!)
      high[a] = Math.max(high[a]!, p[a]! + by[a]!)
    })
    const [x, y, z] = [rotate(at.quat, [1, 0, 0]), rotate(at.quat, [0, 1, 0]), rotate(at.quat, [0, 0, 1])]
    const each = (f: (a: number) => number) => [f(0), f(1), f(2)] as Vec3
    if (s.type === 'mesh') for (const p of s.hulls.flat()) reach(compose(at, { pos: p, quat: [1, 0, 0, 0] }).pos, [0, 0, 0])
    else if (s.type === 'sphere') reach(at.pos, each(() => s.radius))
    else if (s.type === 'box') reach(at.pos, each((a) => (Math.abs(x[a]!) * s.size[0] + Math.abs(y[a]!) * s.size[1] + Math.abs(z[a]!) * s.size[2]) / 2))
    else reach(at.pos, each((a) => (Math.abs(z[a]!) * s.length) / 2 + s.radius * Math.sqrt(Math.max(0, 1 - z[a]! ** 2))))
  }
  return [low, high]
}

/** Puts its lowest point on the floor, or this far above it. */
export function stand<T extends Solid>(o: T, lift = 0): T {
  return { ...o, pos: [o.pos[0], o.pos[1], o.pos[2] - boundsOf(o)[0][2] + lift] }
}
