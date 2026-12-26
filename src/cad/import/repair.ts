// Turns loose triangles into closed solids with a clear inside, and says what it had to change. Anything with more
// than one sensible answer is refused, because a wrong guess would give the part the wrong weight without a sign.
import { loopsIn } from '../loops.ts'
import { Problem } from '../problem.ts'
import type { TriMesh } from '../solid.ts'

export interface Repaired {
  /** Closed, facing outwards, and each with its own cavities. Two may still overlap. */
  solids: TriMesh[]
  /** What was wrong and is now fixed, in plain words. Empty if the file was fine. */
  fixes: string[]
}

/** A gap bigger than this share of the whole surface is more likely a missing side than a slip. */
const BIGGEST_GAP = 0.05
/** Points round one gap. Past this it's a tear, with no one right way to close it. */
const LONGEST_GAP = 3000

type Triangle = [number, number, number]
type Point = [number, number, number]

const some = (n: number, one: string, many = `${one}s`) => (n === 1 ? `one ${one}` : `${n.toLocaleString('en')} ${many}`)

export function repair({ positions, indices }: TriMesh): Repaired {
  const fixes: string[] = []
  const { points, corner } = join(positions)
  const at = (i: number): Point => [points[i * 3]!, points[i * 3 + 1]!, points[i * 3 + 2]!]

  let triangles: Triangle[] = []
  for (let t = 0; t + 2 < indices.length; t += 3) {
    const [a, b, c] = [corner[indices[t]!]!, corner[indices[t + 1]!]!, corner[indices[t + 2]!]!]
    if (a !== b && b !== c && a !== c) triangles.push([a, b, c])
  }
  if (triangles.length < 4) throw new Problem('This file has no solid shape in it')

  const kept = withoutCopies(triangles, points.length / 3)
  if (kept.length !== triangles.length) fixes.push(`Removed ${some(triangles.length - kept.length, 'triangle')} drawn more than once`)
  triangles = kept

  const flipped = faceOneWay(triangles, points.length / 3)
  if (flipped) fixes.push(`Turned round ${some(flipped, 'triangle')} facing the wrong way`)

  const { gaps, share } = closeGaps(triangles, at, points.length / 3)
  if (gaps) fixes.push(`Filled ${some(gaps, 'small gap')} in the surface${share < 0.01 ? '' : `, ${Math.round(share * 100)}% of it`}`)

  const { solids, turned } = shells(triangles, at, points.length / 3)
  if (turned) fixes.push('The surface was inside out, so it was turned the right way')
  return { solids, fixes }
}

/** Gives points in the same place one number. Points on a crack may be a hair apart, so those get a little slack. */
function join(positions: TriMesh['positions']): { points: number[]; corner: Uint32Array } {
  const lo = [Infinity, Infinity, Infinity]
  const hi = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < positions.length; i++) {
    lo[i % 3] = Math.min(lo[i % 3]!, positions[i]!)
    hi[i % 3] = Math.max(hi[i % 3]!, positions[i]!)
  }
  const slack = Math.max(hi[0]! - lo[0]!, hi[1]! - lo[1]!, hi[2]! - lo[2]!) * 1e-6 || 1
  const cells = new Map<number, number[]>()
  const points: number[] = []
  const corner = new Uint32Array(positions.length / 3)

  const cell = (x: number, y: number, z: number) => ((x * 73856093) ^ (y * 19349663) ^ (z * 83492791)) >>> 0
  for (let i = 0; i < corner.length; i++) {
    const p = [positions[i * 3]!, positions[i * 3 + 1]!, positions[i * 3 + 2]!]
    const c = p.map((v, k) => (v - lo[k]!) / slack / 2)
    const base = c.map(Math.floor)
    // The nearest cells are this one and, on each axis, the neighbour on the side the point is closer to.
    const side = c.map((v, k) => (v - base[k]! < 0.5 ? -1 : 1))
    let found = -1
    for (let n = 0; n < 8 && found < 0; n++) {
      const key = cell(base[0]! + (n & 1 ? side[0]! : 0), base[1]! + (n & 2 ? side[1]! : 0), base[2]! + (n & 4 ? side[2]! : 0))
      for (const q of cells.get(key) ?? []) {
        if (Math.abs(points[q * 3]! - p[0]!) <= slack && Math.abs(points[q * 3 + 1]! - p[1]!) <= slack && Math.abs(points[q * 3 + 2]! - p[2]!) <= slack) {
          found = q
          break
        }
      }
    }
    if (found < 0) {
      found = points.length / 3
      points.push(p[0]!, p[1]!, p[2]!)
      const key = cell(base[0]!, base[1]!, base[2]!)
      const there = cells.get(key)
      if (there) there.push(found)
      else cells.set(key, [found])
    }
    corner[i] = found
  }
  return { points, corner }
}

/** Every triangle along each edge, whichever way it runs. */
function edgesOf(triangles: readonly Triangle[], count: number): Map<number, number[]> {
  const edges = new Map<number, number[]>()
  triangles.forEach(([a, b, c], t) => {
    for (const [p, q] of [[a, b], [b, c], [c, a]] as const) {
      const key = Math.min(p, q) * count + Math.max(p, q)
      const there = edges.get(key)
      if (there) there.push(t)
      else edges.set(key, [t])
    }
  })
  return edges
}

const runs = ([a, b, c]: Triangle, p: number, q: number) => (a === p && b === q) || (b === p && c === q) || (c === p && a === q)

function withoutCopies(triangles: Triangle[], count: number): Triangle[] {
  const crowds = [...edgesOf(triangles, count).values()].filter((ts) => ts.length > 2)
  const crowded = new Set(crowds.flat())
  const uneven = new Set(crowds.filter((ts) => ts.length % 2).flat())
  const seen = new Map<string, number>()
  const drop = new Set<number>()
  for (const t of crowded) {
    const key = triangles[t]!.toSorted((a, b) => a - b).join()
    const before = seen.get(key)
    if (before === undefined) seen.set(key, t)
    else if (runs(triangles[before]!, triangles[t]![0], triangles[t]![1])) drop.add(t)
    // Back to back is how two solids look where they touch. If it leaves an edge with a side too many, neither belongs.
    else if (uneven.has(t)) {
      drop.add(t).add(before)
      seen.delete(key)
    }
  }
  return drop.size ? triangles.filter((_, t) => !drop.has(t)) : triangles
}

/** Makes neighbours agree about which side is out, going with the majority. Changes `triangles`, and returns how many it turned. */
function faceOneWay(triangles: Triangle[], count: number): number {
  const edges = edgesOf(triangles, count)
  const turn = new Int8Array(triangles.length)
  let turned = 0
  for (let first = 0; first < triangles.length; first++) {
    if (turn[first]) continue
    turn[first] = 1
    const group = [first]
    for (let i = 0; i < group.length; i++) {
      const t = group[i]!
      const [a, b, c] = triangles[t]!
      for (const [p, q] of [[a, b], [b, c], [c, a]] as const) {
        const pair = edges.get(Math.min(p, q) * count + Math.max(p, q))!
        if (pair.length !== 2) continue
        const other = pair[0] === t ? pair[1]! : pair[0]!
        // Two that agree run along their shared edge in opposite directions.
        const want = runs(triangles[other]!, p, q) ? -turn[t]! : turn[t]!
        if (!turn[other]) {
          turn[other] = want
          group.push(other)
        } else if (turn[other] !== want) throw new Problem('This surface twists back on itself, so it has no inside. Check the shape in your CAD program')
      }
    }
    const wrong = group.filter((t) => turn[t]! < 0)
    const flip = wrong.length * 2 > group.length ? group.filter((t) => turn[t]! > 0) : wrong
    for (const t of flip) triangles[t]!.reverse()
    turned += flip.length
  }
  return turned
}

const minus = (a: Point, b: Point): Point => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const cross = (a: Point, b: Point): Point => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const dot = (a: Point, b: Point) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const size = (a: Point) => Math.sqrt(dot(a, a))

/** Fills gaps small enough to have one obvious answer. Adds to `triangles`, and returns how many there were and their share of the surface. */
function closeGaps(triangles: Triangle[], at: (i: number) => Point, count: number): { gaps: number; share: number } {
  const next = new Map<number, number[]>()
  /** Which way the surface faces on the other side of each open edge. */
  const beside = new Map<number, Point>()
  let open = 0
  for (const [key, ts] of edgesOf(triangles, count)) {
    if (ts.length % 2 === 0) continue
    if (ts.length > 1) throw new Problem('Three or more faces meet along one edge here, so there is no telling what is inside. Join them into one solid in your CAD program')
    const [p, q] = [Math.floor(key / count), key % count]
    const [from, to] = runs(triangles[ts[0]!]!, p, q) ? [q, p] : [p, q]
    next.set(from, [...(next.get(from) ?? []), to])
    beside.set(key, facingOf(triangles[ts[0]!]!, at))
    open++
  }
  if (!open) return { gaps: 0, share: 0 }

  const whole = triangles.reduce((sum, [a, b, c]) => sum + size(cross(minus(at(b), at(a)), minus(at(c), at(a)))) / 2, 0)
  const loops = loopsIn(next)
  if (!loops) throw new Problem('The surface has a gap that doesn’t close up. Export it again as a solid')
  const besideOf = (p: number, q: number) => beside.get(Math.min(p, q) * count + Math.max(p, q))
  const gaps: Gap[] = []
  for (const loop of loops) {
    if (loop.length > LONGEST_GAP) throw new Problem('The surface has a long, ragged gap, and there is no telling how to close it. Export it again as a solid')
    const ring = loop.map(at)
    const facing = ring.reduce<Point>((sum, p, i) => {
      const c = cross(minus(p, ring[0]!), minus(ring[(i + 1) % ring.length]!, ring[0]!))
      return [sum[0] + c[0] / 2, sum[1] + c[1] / 2, sum[2] + c[2] / 2]
    }, [0, 0, 0])
    if (size(facing) > whole * BIGGEST_GAP) throw new Problem('A whole side of this shape is missing, so it isn’t a solid. Close it in your CAD program, then export it again')
    const middle = [0, 1, 2].map((i) => (ring.reduce((m, p) => Math.min(m, p[i]!), Infinity) + ring.reduce((m, p) => Math.max(m, p[i]!), -Infinity)) / 2) as Point
    // The surface beside the end of a rod faces away from the end's middle, fully or at a bevel. Beside the mouth of a hole it hardly does.
    let away = 0
    loop.forEach((p, i) => {
      const q = loop[(i + 1) % loop.length]!
      const [a, b] = [at(p), at(q)]
      const out = minus([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], middle)
      away += dot(besideOf(p, q)!, out) / (size(out) || 1) / loop.length
    })
    gaps.push({ loop, facing, middle, mouth: ring.length > 3 && away < 0.6 })
  }
  const mouths = gaps.filter((g) => g.mouth)
  if (mouths.some((a, i) => mouths.slice(i + 1).some((b) => endsOfOneHole(a, b, at)))) throw new Problem('A hole through this part has lost its wall, so there is no telling what is solid. Mend it in your CAD program, then export it again')
  for (const { loop, facing } of gaps) triangles.push(...patch(loop, at, facing, besideOf))
  return { gaps: gaps.length, share: gaps.reduce((sum, g) => sum + size(g.facing), 0) / whole }
}

/** `mouth` if it could be where a hole comes out. A single missing triangle is only ever a slip. */
interface Gap { loop: number[]; facing: Point; middle: Point; mouth: boolean }

/** Two gaps back to back, one straight behind the other or the very same shape, are the two ends of a hole. Closing them would fill it in. */
function endsOfOneHole(a: Gap, b: Gap, at: (i: number) => Point): boolean {
  const [d, sa, sb] = [minus(b.middle, a.middle), size(a.facing) || 1, size(b.facing) || 1]
  const along = dot(d, a.facing) / sa
  if (dot(a.facing, b.facing) > -0.7 * sa * sb || along >= 0) return false
  const aside = Math.sqrt(Math.max(0, dot(d, d) - along * along))
  if (aside < 0.25 * Math.sqrt(Math.min(sa, sb))) return true
  const near = Math.sqrt(sa) * 0.02
  const ends = b.loop.map((i) => minus(at(i), d))
  return a.loop.length >= 8 && Math.abs(sa / sb - 1) < 0.02 && a.loop.every((i) => ends.some((q) => size(minus(at(i), q)) < near))
}

const facingOf = ([a, b, c]: Triangle, at: (i: number) => Point): Point => {
  const n = cross(minus(at(b), at(a)), minus(at(c), at(a)))
  const s = size(n) || 1
  return [n[0] / s, n[1] / s, n[2] / s]
}

/**
 * Triangles across a loop of points, cutting off one ear at a time. A gap that runs over an edge of the part can be closed
 * in more than one way, so ears that carry on the flat faces beside them go first.
 */
function patch(loop: number[], at: (i: number) => Point, facing: Point, beside: (p: number, q: number) => Point | undefined): Triangle[] {
  const out: Triangle[] = []
  // Corners still to be cut, each knowing its neighbours.
  const next = loop.map((_, i) => (i + 1) % loop.length)
  const last = loop.map((_, i) => (i + loop.length - 1) % loop.length)
  const turnsLeft = (a: number, b: number, c: number) => dot(cross(minus(at(b), at(a)), minus(at(c), at(b))), facing)
  const ear = (i: number): Triangle => [loop[last[i]!]!, loop[i]!, loop[next[i]!]!]
  const worth = (i: number): number => {
    const [a, b, c] = ear(i)
    const own = facingOf([a, b, c], at)
    const flush = [beside(a, b), beside(b, c)].filter((n) => n && dot(n, own) > 0.9999).length
    if (flush === 2) return 3 + dot(own, facing) / size(facing)
    for (let j = next[next[i]!]!; j !== last[i]; j = next[j]!) {
      const p = loop[j]!
      if (turnsLeft(a, b, p) >= 0 && turnsLeft(b, c, p) >= 0 && turnsLeft(c, a, p) >= 0) return -1
    }
    return turnsLeft(a, b, c) / size(facing) ** 2
  }
  const score = loop.map((_, i) => worth(i))
  let looks = 20
  let start = 0
  for (let left = loop.length; left > 3; left--) {
    const pick = () => {
      let best = start
      for (let i = next[start]!; i !== start; i = next[i]!) if (score[i]! > score[best]!) best = i
      return best
    }
    let best = pick()
    if (score[best]! < 0 && looks-- > 0) {
      for (let i = start, n = 0; n < left; i = next[i]!, n++) score[i] = worth(i)
      best = pick()
    }
    out.push(ear(best))
    const [before, after] = [last[best]!, next[best]!]
    next[before] = after
    last[after] = before
    start = after
    // Cutting off an ear only changes the two beside it.
    score[before] = worth(before)
    score[after] = worth(after)
  }
  if (loop.length > 2) out.push(ear(start))
  return out
}

/**
 * The triangle that carries on the same solid past the edge from p to q. Where solids touch, more than two share an edge, and
 * the right one is the first met on the way round through the inside.
 */
function across(triangles: readonly Triangle[], t: number, p: number, q: number, sharing: readonly number[], at: (i: number) => Point): number | undefined {
  if (sharing.length === 2) return sharing.find((o) => o !== t)
  const edge = minus(at(q), at(p))
  const flat = (o: number): Point => {
    const v = minus(at(triangles[o]!.find((i) => i !== p && i !== q)!), at(p))
    const s = dot(v, edge) / dot(edge, edge)
    return minus(v, [edge[0] * s, edge[1] * s, edge[2] * s])
  }
  const own = flat(t)
  const inward = cross(own, edge)
  let best: number | undefined
  let least = Infinity
  for (const o of sharing) {
    if (o === t || runs(triangles[o]!, p, q)) continue
    const way = flat(o)
    const angle = Math.atan2(dot(way, inward) / size(inward), dot(way, own) / size(own))
    // One lying right against this belongs to the solid on the other side, so it comes last.
    const turn = angle < 1e-6 ? angle + 2 * Math.PI : angle
    if (turn < least) [least, best] = [turn, o]
  }
  return best
}

/** Sorts the surface into solids and the cavities inside them, and turns any that are inside out. */
function shells(triangles: Triangle[], at: (i: number) => Point, count: number): { solids: TriMesh[]; turned: boolean } {
  const edges = edgesOf(triangles, count)
  const group = new Int32Array(triangles.length).fill(-1)
  const found: { triangles: Triangle[]; volume: number; lo: Point; hi: Point }[] = []
  for (let first = 0; first < triangles.length; first++) {
    if (group[first]! >= 0) continue
    group[first] = found.length
    const members = [first]
    for (let i = 0; i < members.length; i++) {
      const [a, b, c] = triangles[members[i]!]!
      for (const [p, q] of [[a, b], [b, c], [c, a]] as const) {
        const t = across(triangles, members[i]!, p, q, edges.get(Math.min(p, q) * count + Math.max(p, q))!, at)
        if (t !== undefined && group[t]! < 0) {
          group[t] = found.length
          members.push(t)
        }
      }
    }
    const lo: Point = [Infinity, Infinity, Infinity]
    const hi: Point = [-Infinity, -Infinity, -Infinity]
    const own = members.map((t) => triangles[t]!)
    for (const p of own.flat().map(at)) for (const k of [0, 1, 2] as const) {
      lo[k] = Math.min(lo[k], p[k])
      hi[k] = Math.max(hi[k], p[k])
    }
    found.push({ triangles: own, lo, hi, volume: own.reduce((sum, [a, b, c]) => sum + dot(at(a), cross(at(b), at(c))) / 6, 0) })
  }

  const whole = found.reduce((sum, s) => sum + Math.abs(s.volume), 0)
  // A flat scrap encloses nothing. It has no weight and nothing can touch it.
  const real = found.filter((s) => Math.abs(s.volume) > whole * 1e-9)
  if (!real.length) throw new Problem('This shape is a flat sheet with no thickness, so it isn’t a solid. Give it some thickness in your CAD program')
  const inside = (s: (typeof real)[number], o: (typeof real)[number]) => {
    if (s === o || Math.abs(s.volume) >= Math.abs(o.volume) || [0, 1, 2].some((k) => s.lo[k]! < o.lo[k]! || s.hi[k]! > o.hi[k]!)) return false
    return Math.abs(winding(at(s.triangles[0]![0]), o.triangles, at)) > 0.5
  }
  const around = real.map((s) => real.filter((o) => inside(s, o)))
  let turned = false
  // Flips are worked out first, because turning an outer shell turns everything inside it as well.
  const flips = real.map((s, i) => (around[i]!.find((o) => around[real.indexOf(o)]!.length === 0) ?? s).volume < 0)
  real.forEach((s, i) => {
    if (!flips[i]) return
    turned = true
    s.volume = -s.volume
    for (const t of s.triangles) t.reverse()
  })
  const solids = real.filter((s) => s.volume > 0)
  const cavities = new Map(solids.map((s) => [s, [] as Triangle[]]))
  real.forEach((s, i) => {
    if (s.volume > 0) return
    const owner = around[i]!.filter((o) => o.volume > 0).toSorted((a, b) => a.volume - b.volume)[0]
    if (owner) cavities.get(owner)!.push(...s.triangles)
  })
  return { turned, solids: solids.map((s) => compact([...s.triangles, ...cavities.get(s)!], at)) }
}

/** How many times a surface wraps around a point: 0 outside, 1 or -1 inside. */
function winding(p: Point, triangles: readonly Triangle[], at: (i: number) => Point): number {
  let sum = 0
  for (const t of triangles) {
    const [a, b, c] = t.map((i) => minus(at(i), p)) as [Point, Point, Point]
    const [la, lb, lc] = [size(a), size(b), size(c)]
    sum += 2 * Math.atan2(dot(a, cross(b, c)), la * lb * lc + dot(a, b) * lc + dot(b, c) * la + dot(c, a) * lb)
  }
  return sum / (4 * Math.PI)
}

function compact(triangles: readonly Triangle[], at: (i: number) => Point): TriMesh {
  const number = new Map<number, number>()
  const positions: number[] = []
  const indices = Uint32Array.from(triangles.flat(), (i) => {
    let n = number.get(i)
    if (n === undefined) {
      number.set(i, (n = number.size))
      positions.push(...at(i))
    }
    return n
  })
  return { positions: Float64Array.from(positions), indices }
}
