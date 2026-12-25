import type { Shape, Vec3 } from '../../core/format.ts'
import { compose, rotate, type Pose } from '../../core/math.ts'
import { along } from '../vec.ts'

export interface Box { min: Vec3; max: Vec3 }

/** Points that box a shape in. */
function corners(s: Shape): Vec3[] {
  if (s.type === 'mesh') return s.hulls.flat()
  const [x, y, z] = s.type === 'box' ? s.size.map((v) => v / 2) as Vec3 : [s.radius, s.radius, s.type === 'cylinder' ? s.length / 2 : s.radius]
  return [-x, x].flatMap((i) => [-y, y].flatMap((j) => [-z, z].map((k): Vec3 => [i, j, k])))
}

/** A box round these shapes, once they are moved to `pose`. */
export function boxRound(shapes: Shape[], pose: Pose): Box {
  const box: Box = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] }
  for (const s of shapes) {
    const at = compose(pose, s)
    for (const c of corners(s)) {
      const p = along(at.pos, rotate(at.quat, c), 1)
      for (let i = 0; i < 3; i++) {
        box.min[i] = Math.min(box.min[i]!, p[i]!)
        box.max[i] = Math.max(box.max[i]!, p[i]!)
      }
    }
  }
  return box
}
