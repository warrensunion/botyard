// Finds where collision pieces fill in space that is open on the real part. A part can look perfect and still have a hole
// that nothing fits through, so this is measured, never assumed.
import type { Vec3 } from '../core/format.ts'
import { countSolids, type Manifold, type ManifoldToplevel } from './manifold.ts'
import { along, cross, dot, minus, size } from './vec.ts'

/** Points to try altogether, shared out by volume. */
const TRIES = 800
/** Past this many, they're searched as one, because splitting them up takes too much memory. */
const MOST_LUMPS = 200

type Triangle = [Vec3, Vec3, Vec3]

/** The distance from the deepest wrongly filled point to the nearest real surface, about. In the solids' own units. */
export function intrusion(lib: ManifoldToplevel, pieces: readonly Manifold[], body: Manifold): number {
  const all = lib.Manifold.union([...pieces])
  const extra = all.subtract(body)
  all.delete()
  const split = extra.numTri() < 4 * MOST_LUMPS || countSolids(extra) + countSolids(body) < MOST_LUMPS
  const lumps = (split ? extra.decompose() : [extra]).map((m) => ({ m, volume: m.volume() })).filter((l) => l.volume > 0).toSorted((a, b) => b.volume - a.volume)
  if (split) extra.delete()
  const total = lumps.reduce((sum, l) => sum + l.volume, 0)
  const real = trianglesOf(body)
  const middles = real.map(([a, b, c]): Vec3 => [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3])
  const reaches = real.map((t, i) => Math.max(...t.map((p) => size(minus(p, middles[i]!)))))
  const away = (p: Vec3) => {
    let near = Infinity
    for (let i = 0; i < real.length; i++) if (size(minus(p, middles[i]!)) - reaches[i]! < near) near = Math.min(near, toTriangle(p, real[i]!))
    return near
  }

  let worst = 0
  for (const { m, volume } of lumps) {
    // The widest ball that fits in this lump can't be bigger than the lump.
    if (Math.cbrt((volume * 3) / (4 * Math.PI)) > worst) {
      const own = trianglesOf(m)
      const { min, max } = m.boundingBox()
      const inside = (p: Vec3) => p.every((v, i) => v > min[i]! && v < max[i]!) && crossings(p, own) % 2 === 1 && crossings(p, real) % 2 === 0
      const tries = Math.max(24, Math.round((TRIES * volume) / total))
      let best: { p: Vec3; far: number } | null = null
      for (let i = 1; i <= tries; i++) {
        const p = [halton(i, 2), halton(i, 3), halton(i, 5)].map((h, a) => min[a]! + (max[a]! - min[a]!) * h) as Vec3
        const far = inside(p) ? away(p) : 0
        if (far > (best?.far ?? 0)) best = { p, far }
      }
      // Then walk from there to the deepest point nearby.
      for (let step = best ? best.far : 0; best && step > best.far * 0.02; ) {
        const from: { p: Vec3; far: number } = best
        for (const d of WAYS) {
          const p = along(from.p, d, step)
          const far = inside(p) ? away(p) : 0
          if (far > best.far * 1.001) best = { p, far }
        }
        if (best === from) step /= 2
      }
      worst = Math.max(worst, best?.far ?? 0)
    }
    m.delete()
  }
  return worst
}

const WAYS: Vec3[] = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]

/** Numbers from 0 to 1 that spread evenly, the same every time. */
function halton(i: number, base: number): number {
  let [out, share] = [0, 1]
  for (let n = i; n > 0; n = Math.floor(n / base)) {
    share /= base
    out += share * (n % base)
  }
  return out
}

function trianglesOf(m: Manifold): Triangle[] {
  const { vertProperties: p, numProp: n, triVerts: t } = m.getMesh()
  const at = (i: number): Vec3 => [p[i * n]!, p[i * n + 1]!, p[i * n + 2]!]
  return Array.from({ length: t.length / 3 }, (_, i) => [at(t[i * 3]!), at(t[i * 3 + 1]!), at(t[i * 3 + 2]!)])
}

/** How many triangles lie straight above a point. Odd means it is inside. */
function crossings([x, y, z]: Vec3, triangles: readonly Triangle[]): number {
  let count = 0
  for (const [a, b, c] of triangles) {
    const area = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])
    if (!area) continue
    const s = ((x - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (y - a[1])) / area
    const t = ((b[0] - a[0]) * (y - a[1]) - (x - a[0]) * (b[1] - a[1])) / area
    if (s >= 0 && t >= 0 && s + t < 1 && a[2] + s * (b[2] - a[2]) + t * (c[2] - a[2]) > z) count++
  }
  return count
}

function toTriangle(p: Vec3, [a, b, c]: Triangle): number {
  const [ab, ac, ap] = [minus(b, a), minus(c, a), minus(p, a)]
  const n = cross(ab, ac)
  const nn = dot(n, n)
  if (nn > 0) {
    const t = dot(cross(ab, ap), n) / nn
    const s = dot(cross(ap, ac), n) / nn
    if (s >= 0 && t >= 0 && s + t <= 1) return Math.abs(dot(ap, n)) / Math.sqrt(nn)
  }
  const toEdge = (q: Vec3, r: Vec3) => {
    const e = minus(r, q)
    const s = Math.max(0, Math.min(1, dot(minus(p, q), e) / (dot(e, e) || 1)))
    return size(minus(p, along(q, e, s)))
  }
  return Math.min(toEdge(a, b), toEdge(b, c), toEdge(c, a))
}
