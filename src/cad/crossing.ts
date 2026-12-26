// A closed surface can still run through itself, and then the part where it does counts twice in its volume.
import type { Vec3 } from '../core/format.ts'
import type { Manifold } from './manifold.ts'

const SLICES = 9
/** Turns x and then y upwards, as well as z. */
const TURNS: Vec3[] = [[0, 0, 0], [0, 90, 0], [90, 0, 0]]

/**
 * About how far out the volume is, as a share of it. Compares the area of some thin slices as the surface goes round them
 * with the area they really cover.
 */
export function countedWrong(solid: Manifold): number {
  let worst = 0
  for (const turn of TURNS) {
    const up = solid.rotate(turn)
    const { min, max } = up.boundingBox()
    const { vertProperties: p, numProp: n, triVerts: t } = up.getMesh()
    let [all, wrong] = [0, 0]
    for (let i = 0; i < SLICES; i++) {
      // Not quite evenly spread, so they miss the flat faces, which tend to be at round numbers.
      const height = min[2] + (max[2] - min[2]) * ((i + 0.5 + 0.21 * Math.sin(i * 2.4 + 1)) / SLICES)
      const slice = up.slice(height)
      const covered = slice.area()
      slice.delete()
      all += covered
      wrong += Math.abs(areaWithin(p, n, t, height) - covered)
    }
    up.delete()
    if (all > 0) worst = Math.max(worst, wrong / all)
  }
  return worst
}

/** The area a surface goes round at one height, counting anything it goes round twice as double. */
function areaWithin(p: ArrayLike<number>, n: number, t: ArrayLike<number>, height: number): number {
  let sum = 0
  for (let i = 0; i < t.length; i += 3) {
    const [a, b, c] = [t[i]! * n, t[i + 1]! * n, t[i + 2]! * n]
    const [za, zb, zc] = [p[a + 2]! - height, p[b + 2]! - height, p[c + 2]! - height]
    if (za > 0 === zb > 0 && zb > 0 === zc > 0) continue
    // Goes in where the triangle's edge comes down through the slice, and out where one goes back up.
    let [inX, inY, outX, outY] = [0, 0, 0, 0]
    for (const [u, v, zu, zv] of [[a, b, za, zb], [b, c, zb, zc], [c, a, zc, za]] as const) {
      if (zu > 0 === zv > 0) continue
      const s = zu / (zu - zv)
      const x = p[u]! + (p[v]! - p[u]!) * s
      const y = p[u + 1]! + (p[v + 1]! - p[u + 1]!) * s
      if (zu > 0) [inX, inY] = [x, y]
      else [outX, outY] = [x, y]
    }
    sum += (outX * inY - inX * outY) / 2
  }
  return Math.abs(sum)
}
