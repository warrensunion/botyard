// Finds what a sketch encloses: closed outlines, and the holes inside them.
import { Problem } from '../problem.ts'
import { ORIGIN, type Curve, type Point, type Sketch } from './design.ts'

export interface Loop {
  /** In order round the outline. */
  curves: Curve[]
  /** The outline as short straight pieces, for checking what is inside what. */
  around: Point[]
}
export interface Region { outer: Loop; holes: Loop[] }

const FULL = 2 * Math.PI
export const pointIn = (s: Sketch, id: string): Point => (id === ORIGIN ? [0, 0] : s.points[id]!)
const angle = (from: Point, to: Point) => Math.atan2(to[1] - from[1], to[0] - from[0])

/** Where an arc starts, how far it turns, and its radius. */
export function arcOf(s: Sketch, c: Extract<Curve, { type: 'arc' }>): { middle: Point; radius: number; from: number; sweep: number } {
  const [middle, a, b] = [c.c, c.a, c.b].map((id) => pointIn(s, id)) as [Point, Point, Point]
  const from = angle(middle, a)
  const sweep = (((angle(middle, b) - from) % FULL) + FULL) % FULL
  return { middle, radius: Math.hypot(a[0] - middle[0], a[1] - middle[1]), from, sweep: sweep || FULL }
}

/** Points along a curve, from its start to its end. A circle starts and ends at its right-hand side. */
export function along(s: Sketch, c: Curve, pieces = 48): Point[] {
  if (c.type === 'line') return [pointIn(s, c.a), pointIn(s, c.b)]
  const { middle, radius, from, sweep } = c.type === 'arc' ? arcOf(s, c) : { middle: pointIn(s, c.c), radius: c.r, from: 0, sweep: FULL }
  const n = Math.max(2, Math.ceil((pieces * sweep) / FULL))
  return Array.from({ length: n + 1 }, (_, i) => {
    const t = from + (sweep * i) / n
    return [middle[0] + radius * Math.cos(t), middle[1] + radius * Math.sin(t)]
  })
}

/** How far a point is from the nearest part of a curve. */
export function distanceTo(s: Sketch, c: Curve, [x, y]: Point): number {
  if (c.type === 'line') {
    const [a, b] = [pointIn(s, c.a), pointIn(s, c.b)]
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]]
    const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1)))
    return Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy)
  }
  if (c.type === 'circle') return Math.abs(Math.hypot(x - pointIn(s, c.c)[0], y - pointIn(s, c.c)[1]) - c.r)
  const { middle, radius, from, sweep } = arcOf(s, c)
  const turned = (((angle(middle, [x, y]) - from) % FULL) + FULL) % FULL
  if (turned <= sweep) return Math.abs(Math.hypot(x - middle[0], y - middle[1]) - radius)
  return Math.min(...[c.a, c.b].map((id) => Math.hypot(x - pointIn(s, id)[0], y - pointIn(s, id)[1])))
}

export function inside(around: readonly Point[], [x, y]: Point): boolean {
  let is = false
  for (let i = 0, j = around.length - 1; i < around.length; j = i++) {
    const [[ax, ay], [bx, by]] = [around[i]!, around[j]!]
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) is = !is
  }
  return is
}

const near = ([x, y]: Point) => `${+x.toFixed(1)}, ${+y.toFixed(1)}`

function loopsOf(s: Sketch): Loop[] {
  const curves = s.curves.filter((c) => !c.guide)
  if (!curves.length) throw new Problem('There is nothing in this sketch yet')
  const at = new Map<string, Curve[]>()
  for (const c of curves) if (c.type !== 'circle') for (const id of [c.a, c.b]) at.set(id, [...(at.get(id) ?? []), c])
  for (const [id, meeting] of at) {
    if (meeting.length === 1) throw new Problem(`The outline is open at ${near(pointIn(s, id))}. Join that end to another one`)
    if (meeting.length > 2) throw new Problem(`More than two lines meet at ${near(pointIn(s, id))}. An outline goes in and out of each corner once`)
  }
  const used = new Set<string>()
  return curves.flatMap((first) => {
    if (used.has(first.id)) return []
    used.add(first.id)
    if (first.type === 'circle') return [{ curves: [first], around: along(s, first).slice(1) }]
    const loop: Loop = { curves: [first], around: along(s, first).slice(1) }
    for (let end = first.b, last: Curve = first; end !== first.a;) {
      const next = at.get(end)!.find((c) => c !== last) as Exclude<Curve, { type: 'circle' }>
      used.add(next.id)
      const points = along(s, next)
      if (next.b === end) points.reverse()
      loop.curves.push(next)
      loop.around.push(...points.slice(1))
      end = next.b === end ? next.a : next.b
      last = next
    }
    return [loop]
  })
}

const side = (a: Point, b: Point, p: Point) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])

function refuseCrossings(s: Sketch): void {
  const curves = s.curves.filter((c) => !c.guide).map((c) => {
    const points = along(s, c)
    const [xs, ys] = [points.map((p) => p[0]), points.map((p) => p[1])]
    return { c, points, box: [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)] as const, ends: new Set(c.type === 'circle' ? [] : [c.a, c.b]) }
  })
  curves.forEach((p, i) => curves.slice(i + 1).forEach((q) => {
    if (p.box[0] > q.box[1] || q.box[0] > p.box[1] || p.box[2] > q.box[3] || q.box[2] > p.box[3]) return
    const size = Math.hypot(p.box[1] - p.box[0], p.box[3] - p.box[2], q.box[1] - q.box[0], q.box[3] - q.box[2])
    const shared = [...p.ends].filter((e) => q.ends.has(e)).map((e) => pointIn(s, e))
    for (let a = 1; a < p.points.length; a++) for (let b = 1; b < q.points.length; b++) {
      const [p0, p1, q0, q1] = [p.points[a - 1]!, p.points[a]!, q.points[b - 1]!, q.points[b]!]
      const [s0, s1, t0, t1] = [side(p0, p1, q0), side(p0, p1, q1), side(q0, q1, p0), side(q0, q1, p1)]
      if (s0 * s1 > 0 || t0 * t1 > 0 || (s0 === s1 && t0 === t1)) continue
      const t = t0 / (t0 - t1 || 1)
      const where: Point = [p0[0] + t * (p1[0] - p0[0]), p0[1] + t * (p1[1] - p0[1])]
      // Neighbours meet where they join, which is fine.
      if (shared.some((e) => Math.hypot(e[0] - where[0], e[1] - where[1]) < size * 1e-6)) continue
      throw new Problem(`Two lines cross at ${near(where)}. Trim them so the outline only meets itself at its corners`)
    }
  }))
}

/** Every area the sketch encloses. An outline inside another is a hole, and one inside that hole is solid again. */
export function regionsOf(s: Sketch): Region[] {
  const loops = loopsOf(s)
  refuseCrossings(s)
  const holding = loops.map((l) => loops.filter((o) => o !== l && inside(o.around, l.around[0]!)))
  return loops.flatMap((outer, i) => (holding[i]!.length % 2 ? [] : [{
    outer, holes: loops.filter((_, j) => holding[j]!.length === holding[i]!.length + 1 && holding[j]!.includes(outer)),
  }]))
}
