import { cos, sin } from './dmath.ts'
import type { Quat, Vec3 } from './format.ts'

export interface Pose { pos: Vec3; quat: Quat }

export const IDENTITY: Pose = { pos: [0, 0, 0], quat: [1, 0, 0, 0] }

export function quatMul(a: Quat, b: Quat): Quat {
  const [aw, ax, ay, az] = a
  const [bw, bx, by, bz] = b
  return [
    aw * bw - ax * bx - ay * by - az * bz,
    aw * bx + ax * bw + ay * bz - az * by,
    aw * by - ax * bz + ay * bw + az * bx,
    aw * bz + ax * by - ay * bx + az * bw,
  ]
}

export const quatConj = (q: Quat): Quat => [q[0], -q[1], -q[2], -q[3]]

export function quatNormalize(q: Quat): Quat {
  const n = Math.hypot(...q)
  if (n < 1e-9) throw new Error('Quaternion has no length')
  return [q[0] / n, q[1] / n, q[2] / n, q[3] / n]
}

export function rotate(q: Quat, v: Vec3): Vec3 {
  const [w, x, y, z] = q
  const tx = 2 * (y * v[2] - z * v[1])
  const ty = 2 * (z * v[0] - x * v[2])
  const tz = 2 * (x * v[1] - y * v[0])
  return [v[0] + w * tx + y * tz - z * ty, v[1] + w * ty + z * tx - x * tz, v[2] + w * tz + x * ty - y * tx]
}

/** a then b: the pose of b's frame when b is given relative to a. */
export function compose(a: Pose, b: Pose): Pose {
  const p = rotate(a.quat, b.pos)
  return { pos: [a.pos[0] + p[0], a.pos[1] + p[1], a.pos[2] + p[2]], quat: quatMul(a.quat, b.quat) }
}

export function invert(a: Pose): Pose {
  const quat = quatConj(a.quat)
  const p = rotate(quat, a.pos)
  return { pos: [-p[0], -p[1], -p[2]], quat }
}

export const aboutZ = (radians: number): Quat => [cos(radians / 2), 0, 0, sin(radians / 2)]

/**
 * Where a part's body sits when one of its ports is fixed to a port on another body.
 * The ports meet face to face: z axes opposed, x axes lined up, then `turn` about the parent's z.
 */
export function mountPose(parentPort: Pose, childPort: Pose, offset: readonly [number, number], turnDegrees: number): Pose {
  const slide: Pose = { pos: [offset[0], offset[1], 0], quat: aboutZ((turnDegrees * Math.PI) / 180) }
  const flip: Pose = { pos: [0, 0, 0], quat: [0, 1, 0, 0] }
  return compose(compose(compose(parentPort, slide), flip), invert(childPort))
}
