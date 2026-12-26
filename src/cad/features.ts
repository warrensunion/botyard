// Finds the places on a part where something could be fixed: flat faces, and round holes that open onto one.
// It works from triangles, so a STEP file and an STL of the same part give the same answer.
import type { Quat, Vec3 } from '../core/format.ts'
import { loopsIn } from './loops.ts'
import type { TriMesh } from './solid.ts'
import { along, cross, dot, frame, minus, size, turnTo, unit } from './vec.ts'

export interface FlatFace {
  /** The middle of the face. Metres. */
  pos: Vec3
  /** z points out of the part, and x runs along the face's longest straight edge. */
  quat: Quat
  normal: Vec3
  /** Along its own x and y. */
  size: [number, number]
  area: number
  /** Which triangles of the mesh it is made of. */
  triangles: number[]
}

export interface Hole {
  /** The middle of its rim. */
  pos: Vec3
  /** Out of the hole. */
  normal: Vec3
  quat: Quat
  radius: number
  /** How far the round wall goes down. 0 if it isn't straight, as in a countersink. */
  depth: number
  /** How far down the wall is whole all the way round. Less than `depth` where it runs into another hole. */
  whole: number
  /** Comes out of a flat face on the other side. */
  through: boolean
}

export interface Features { faces: FlatFace[]; holes: Hole[] }

const degrees = (d: number) => Math.cos((d * Math.PI) / 180)
const SAME_WAY = degrees(0.5)
/** Neighbours that turn less than this are taken to be steps of one curve. */
const SMOOTH = degrees(35)

/** The mesh must be closed, with neighbours sharing points. */
export function featuresOf({ positions, indices }: TriMesh): Features {
  const count = positions.length / 3
  const at = (i: number): Vec3 => [positions[i * 3]!, positions[i * 3 + 1]!, positions[i * 3 + 2]!]
  const total = indices.length / 3
  const normals: Vec3[] = []
  const areas = new Float64Array(total)
  const lo: Vec3 = [Infinity, Infinity, Infinity]
  const hi: Vec3 = [-Infinity, -Infinity, -Infinity]
  /** The triangle that runs p to q. Its neighbour runs q to p. */
  const side = new Map<number, number>()
  for (let t = 0; t < total; t++) {
    const [i, j, k] = [indices[t * 3]!, indices[t * 3 + 1]!, indices[t * 3 + 2]!]
    const [a, b, c] = [at(i), at(j), at(k)]
    const n = cross(minus(b, a), minus(c, a))
    areas[t] = size(n) / 2
    normals.push(unit(n))
    for (const [p, q] of [[i, j], [j, k], [k, i]] as const) side.set(p * count + q, t)
    for (const v of [a, b, c]) for (const m of [0, 1, 2] as const) {
      lo[m] = Math.min(lo[m], v[m])
      hi[m] = Math.max(hi[m], v[m])
    }
  }
  const slack = size(minus(hi, lo)) * 1e-4
  const edges = (t: number) => [0, 1, 2].map((e) => [indices[t * 3 + e]!, indices[t * 3 + ((e + 1) % 3)]!] as const)
  const neighbour = (p: number, q: number) => side.get(q * count + p)

  // Spread out from the biggest triangles, always measuring against the first one, so a gentle curve can't creep in.
  const patch = new Int32Array(total).fill(-1)
  const patches: { normal: Vec3; triangles: number[]; area: number }[] = []
  for (const first of Array.from(areas.keys()).sort((a, b) => areas[b]! - areas[a]!)) {
    if (patch[first]! >= 0) continue
    const normal = normals[first]!
    const height = dot(normal, at(indices[first * 3]!))
    const level = (t: number) => [0, 1, 2].every((e) => Math.abs(dot(normal, at(indices[t * 3 + e]!)) - height) <= slack)
    patch[first] = patches.length
    const triangles = [first]
    for (let i = 0; i < triangles.length; i++) for (const [p, q] of edges(triangles[i]!)) {
      const t = neighbour(p, q)
      if (t === undefined || patch[t]! >= 0 || !level(t)) continue
      // A sliver's direction is mostly rounding, so where it lies is enough.
      if (dot(normals[t]!, normal) < SAME_WAY && areas[t]! > slack * slack) continue
      patch[t] = patches.length
      triangles.push(t)
    }
    patches.push({ normal, triangles, area: triangles.reduce((sum, t) => sum + areas[t]!, 0) })
  }

  const surface = patches.reduce((sum, p) => sum + p.area, 0)
  const faces: FlatFace[] = []
  const holes: Hole[] = []
  patches.forEach((own, id) => {
    if (own.area < surface * 0.003) return
    const rim = new Map<number, number[]>()
    let border = 0
    let smooth = 0
    let longest = 0
    let x: Vec3 = frame(own.normal)[0]
    for (const t of own.triangles) for (const [p, q] of edges(t)) {
      const other = neighbour(p, q)
      if (other !== undefined && patch[other] === id) continue
      rim.set(p, [...(rim.get(p) ?? []), q])
      const edge = minus(at(q), at(p))
      const length = size(edge)
      border += length
      const next = other === undefined ? undefined : patches[patch[other]!]
      if (next && next.area > own.area / 4 && dot(next.normal, own.normal) > SMOOTH) smooth += length
      if (length > longest * 1.001) [longest, x] = [length, unit(edge)]
    }
    // One facet of a tessellated curve has others much like it alongside.
    if (smooth > border * 0.4) return

    const z = own.normal
    // A round face has no longest edge worth following.
    const [u, v] = longest > border / 12 ? frame(z, x) : frame(z)
    const corners = [...rim.keys()].map(at)
    const spread = (d: Vec3) => corners.reduce<[number, number]>(([a, b], p) => [Math.min(a, dot(p, d)), Math.max(b, dot(p, d))], [Infinity, -Infinity])
    const [[u0, u1], [v0, v1]] = [spread(u), spread(v)]
    const h = dot(z, corners[0]!)
    const quat = turnTo(u, v, z)
    faces.push({ pos: along(along(along([0, 0, 0], u, (u0 + u1) / 2), v, (v0 + v1) / 2), z, h), quat, normal: z, size: [u1 - u0, v1 - v0], area: own.area, triangles: own.triangles })

    for (const loop of loopsIn(rim) ?? []) {
      const ring = loop.map(at)
      const circle = roundness(ring, u, v)
      if (!circle || circle.turn > 0) continue // The outline runs one way round, and holes in it run the other.
      const pos = along(along(along([0, 0, 0], u, circle.x), v, circle.y), z, h)
      const r = circle.radius
      const radiusOf = (p: Vec3) => {
        const d = minus(p, pos)
        return size(along(d, z, -dot(d, z)))
      }
      // Follow the wall for as long as it keeps to the same circle.
      const seen = new Set<number>()
      const wallTriangles = new Set<number>()
      const wall = loop.flatMap((p, i) => neighbour(p, loop[(i + 1) % loop.length]!) ?? [])
      let low = 0
      let high = 0
      for (let i = 0; i < wall.length; i++) {
        const t = wall[i]!
        if (seen.has(t) || patch[t] === id) continue
        seen.add(t)
        const ends = edges(t).map(([p]) => at(p))
        if (!ends.every((p) => Math.abs(radiusOf(p) - r) < r * 0.01 + slack)) continue
        wallTriangles.add(t)
        for (const p of ends) {
          const up = dot(minus(p, pos), z)
          low = Math.min(low, up)
          high = Math.max(high, up)
        }
        // Not across the far rim, whose face also touches the circle.
        for (const [p, q] of edges(t)) {
          const n = neighbour(p, q)
          if (n !== undefined && Math.abs(dot(normals[n]!, z)) < 0.5) wall.push(n)
        }
      }
      const outward = wall[0] === undefined ? 0 : Math.max(...edges(wall[0]).map(([p]) => dot(minus(at(p), pos), z)))
      if (high > slack || outward > slack) continue // A post standing on the face, not a hole in it.
      let whole = -low
      for (const t of wallTriangles) for (const [p, q] of edges(t)) {
        const n = neighbour(p, q)
        if (n !== undefined && (wallTriangles.has(n) || patch[n] === id)) continue
        for (const e of [p, q]) whole = Math.min(whole, -dot(minus(at(e), pos), z))
      }
      holes.push({ pos, normal: z, quat, radius: r, depth: -low, whole: Math.max(0, whole), through: false })
    }
  })
  for (const a of holes) a.through = a.depth > 0 && holes.some((b) => dot(a.normal, b.normal) < -0.99 && size(minus(along(a.pos, a.normal, -a.depth), b.pos)) < slack * 10)
  return { faces, holes }
}

/** The circle through a ring of points, or null if they aren't on one. `turn` is positive if they run anticlockwise. */
function roundness(ring: Vec3[], u: Vec3, v: Vec3): { x: number; y: number; radius: number; turn: number } | null {
  const flat = ring.map((p) => [dot(p, u), dot(p, v)] as [number, number])
  return circleThrough(flat)
}

export function circleThrough(flat: readonly (readonly [number, number])[]): { x: number; y: number; radius: number; turn: number } | null {
  const n = flat.length
  if (n < 8) return null
  const mx = flat.reduce((s, p) => s + p[0], 0) / n
  const my = flat.reduce((s, p) => s + p[1], 0) / n
  // Least squares for x² + y² = 2ax + 2by + c, about the middle of the points.
  let [xx, xy, yy, xz, yz, zz] = [0, 0, 0, 0, 0, 0]
  for (const p of flat) {
    const [x, y] = [p[0] - mx, p[1] - my]
    const z = x * x + y * y
    xx += x * x
    xy += x * y
    yy += y * y
    xz += x * z
    yz += y * z
    zz += z
  }
  const det = xx * yy - xy * xy
  if (!(det > 1e-12 * zz * zz)) return null
  const a = (xz * yy - yz * xy) / det / 2
  const b = (yz * xx - xz * xy) / det / 2
  const radius = Math.sqrt(zz / n + a * a + b * b)
  const [x, y] = [mx + a, my + b]
  let turn = 0
  for (let i = 0; i < n; i++) {
    const [p, q] = [flat[i]!, flat[(i + 1) % n]!]
    if (Math.abs(Math.hypot(p[0] - x, p[1] - y) - radius) > radius * 0.01) return null
    const step = Math.atan2((p[0] - x) * (q[1] - y) - (p[1] - y) * (q[0] - x), (p[0] - x) * (q[0] - x) + (p[1] - y) * (q[1] - y))
    if (Math.abs(step) > 0.9) return null // Too big a jump to call it round.
    turn += step
  }
  return Math.abs(Math.abs(turn) - 2 * Math.PI) < 0.01 ? { x, y, radius, turn } : null
}
