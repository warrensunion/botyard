// Measures a sketch against its own rules, without the solver. It says which rules hold and what can still move, and
// it's how the solver's answers are checked before anyone sees them.
import { AXES, ORIGIN, type Curve, type Point, type Rule, type Sketch } from './design.ts'
import { pointIn } from './outline.ts'

/** Furthest a rule may be out, in millimetres, before it counts as broken. */
const SLACK = 1e-6

const minus = (a: Point, b: Point): Point => [a[0] - b[0], a[1] - b[1]]
const dot = (a: Point, b: Point) => a[0] * b[0] + a[1] * b[1]
const cross = (a: Point, b: Point) => a[0] * b[1] - a[1] * b[0]
const size = (a: Point) => Math.hypot(a[0], a[1])

type Straight = { a: Point; b: Point; ends: string[] }
type Round = { middle: Point; r: number; ends: string[]; c: string }

export const pointsOf = (c: Curve) => (c.type === 'line' ? [c.a, c.b] : c.type === 'arc' ? [c.c, c.a, c.b] : [c.c])
/** Every point and curve a rule names. */
export const usedBy = (r: Rule): string[] => {
  switch (r.type) {
    case 'diameter': return [r.curve]
    case 'on': return [r.point, r.curve]
    case 'middle': return [r.point, r.a, r.b]
    case 'mirror': return [r.a, r.b, r.line]
    case 'pin': return [r.point]
    default: return [r.a, r.b]
  }
}

export const isAxis = (id: string) => (AXES as readonly string[]).includes(id)
export const isLine = (s: Sketch, id: string) => isAxis(id) || s.curves.some((c) => c.id === id && c.type === 'line')

function straight(s: Sketch, id: string): Straight {
  if (id === 'x') return { a: [0, 0], b: [1, 0], ends: [] }
  if (id === 'y') return { a: [0, 0], b: [0, 1], ends: [] }
  const c = s.curves.find((c) => c.id === id)
  if (c?.type !== 'line') throw new Error(`${id} isn't a line`)
  return { a: pointIn(s, c.a), b: pointIn(s, c.b), ends: [c.a, c.b] }
}
function round(s: Sketch, id: string): Round {
  const c = s.curves.find((c) => c.id === id)
  if (!c || c.type === 'line') throw new Error(`${id} isn't round`)
  const middle = pointIn(s, c.c)
  return c.type === 'circle' ? { middle, r: c.r, ends: [], c: c.c } : { middle, r: size(minus(pointIn(s, c.a), middle)), ends: [c.a, c.b], c: c.c }
}

/** The end two curves share, if they do. */
export function sharedEnd(s: Sketch, a: string, b: string): string | null {
  const ends = (id: string) => (isLine(s, id) ? straight(s, id) : round(s, id)).ends
  return ends(a).find((e) => ends(b).includes(e)) ?? null
}

/** Half turns away from the nearest whole one, so 359 degrees and -1 are the same. */
const wrap = (radians: number) => radians - 2 * Math.PI * Math.round(radians / (2 * Math.PI))
const outward = (l: Straight) => minus(l.b, l.a)
const offLine = (l: Straight, p: Point) => cross(outward(l), minus(p, l.a)) / size(outward(l))

/** How far out a rule is. Every number is 0 when it holds: millimetres, or about that for a line 10 mm long. */
export function errors(s: Sketch, r: Rule): number[] {
  switch (r.type) {
    case 'level': return [pointIn(s, r.b)[1] - pointIn(s, r.a)[1]]
    case 'upright': return [pointIn(s, r.b)[0] - pointIn(s, r.a)[0]]
    case 'distance': {
      const d = minus(pointIn(s, r.b), pointIn(s, r.a))
      return [(r.along === 'x' ? d[0] : r.along === 'y' ? d[1] : size(d)) - r.value]
    }
    case 'diameter': return [2 * round(s, r.curve).r - r.value]
    case 'angle': {
      const [a, b] = [outward(straight(s, r.a)), outward(straight(s, r.b))]
      return [10 * wrap(Math.atan2(cross(a, b), dot(a, b)) - (r.value * Math.PI) / 180)]
    }
    case 'parallel': case 'square': {
      const [a, b] = [outward(straight(s, r.a)), outward(straight(s, r.b))]
      return [(10 * (r.type === 'parallel' ? cross(a, b) : dot(a, b))) / (size(a) * size(b))]
    }
    case 'equal': return isLine(s, r.a)
      ? [size(outward(straight(s, r.a))) - size(outward(straight(s, r.b)))]
      : [round(s, r.a).r - round(s, r.b).r]
    case 'touch': {
      const joined = sharedEnd(s, r.a, r.b)
      if (isLine(s, r.a) || isLine(s, r.b)) {
        const [l, o] = isLine(s, r.a) ? [straight(s, r.a), round(s, r.b)] : [straight(s, r.b), round(s, r.a)]
        if (joined) return [(10 * dot(outward(l), minus(pointIn(s, joined), o.middle))) / (size(outward(l)) * o.r)]
        return [Math.abs(offLine(l, o.middle)) - o.r]
      }
      const [p, q] = [round(s, r.a), round(s, r.b)]
      if (joined) return [(10 * cross(minus(pointIn(s, joined), p.middle), minus(pointIn(s, joined), q.middle))) / (p.r * q.r)]
      const apart = size(minus(p.middle, q.middle))
      const [beside, within] = [apart - p.r - q.r, apart - Math.abs(p.r - q.r)]
      return [Math.abs(beside) < Math.abs(within) ? beside : within]
    }
    case 'on': {
      const p = pointIn(s, r.point)
      if (isLine(s, r.curve)) return [offLine(straight(s, r.curve), p)]
      const o = round(s, r.curve)
      return [size(minus(p, o.middle)) - o.r]
    }
    case 'middle': {
      const [p, a, b] = [r.point, r.a, r.b].map((id) => pointIn(s, id)) as [Point, Point, Point]
      return [p[0] - (a[0] + b[0]) / 2, p[1] - (a[1] + b[1]) / 2]
    }
    case 'mirror': {
      const [a, b, l] = [pointIn(s, r.a), pointIn(s, r.b), straight(s, r.line)]
      return [offLine(l, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]), dot(minus(b, a), outward(l)) / size(outward(l))]
    }
    case 'pin': return minus(pointIn(s, r.point), r.at)
  }
}

/** The rules that don't hold. An arc whose ends are unequally far from its middle counts under its own name. */
export function broken(s: Sketch): string[] {
  const off = (e: number[]) => e.some((v) => !(Math.abs(v) <= SLACK))
  return [...s.rules.filter((r) => off(errors(s, r))).map((r) => r.id), ...s.curves.filter((c) => c.type === 'arc' && off(arcError(s, c))).map((c) => c.id)]
}
const arcError = (s: Sketch, c: { c: string; a: string; b: string }) => [size(minus(pointIn(s, c.b), pointIn(s, c.c))) - size(minus(pointIn(s, c.a), pointIn(s, c.c)))]

/**
 * What can still move while every rule holds: how many independent ways, and which points and circles. It nudges each
 * number in turn to see which rules feel it, then works out what's left over.
 */
export function movable(s: Sketch): { free: number; points: Set<string>; circles: Set<string> } {
  const trial = structuredClone(s)
  const knobs = [
    ...Object.keys(trial.points).filter((id) => id !== ORIGIN).flatMap((id) => [0, 1].map((axis) => ({ id, circle: false, add: (by: number) => void (trial.points[id]![axis]! += by) }))),
    ...trial.curves.flatMap((c) => (c.type === 'circle' ? [{ id: c.id, circle: true, add: (by: number) => void (c.r += by) }] : [])),
  ]
  const points = new Map(trial.curves.map((c) => [c.id, pointsOf(c)]))
  const checks = [
    ...trial.rules.map((r) => ({ about: usedBy(r).flatMap((id) => [id, ...(points.get(id) ?? [])]), measure: () => errors(trial, r) })),
    ...trial.curves.flatMap((c) => (c.type === 'arc' ? [{ about: pointsOf(c), measure: () => arcError(trial, c) }] : [])),
  ].map(({ about, measure }) => ({ about, measure, rows: measure().map((): Row => ({ v: new Float64Array(knobs.length), column: 0, size: 0 })) }))
  /** Only what depends on a number is measured again when that number is nudged. */
  const felt = new Map<string, typeof checks>()
  for (const c of checks) for (const id of new Set(c.about)) felt.set(id, [...(felt.get(id) ?? []), c])
  const step = 1e-5
  knobs.forEach(({ id, add }, k) => {
    const near = felt.get(id) ?? []
    add(step)
    const up = near.map((c) => c.measure())
    add(-2 * step)
    const down = near.map((c) => c.measure())
    add(step)
    near.forEach((c, n) => c.rows.forEach((row, i) => (row.v[k] = (up[n]![i]! - down[n]![i]!) / (2 * step))))
  })
  // Gauss-Jordan elimination, always on the largest number left.
  const rows = checks.flatMap((c) => c.rows)
  rows.forEach(measureRow)
  const lead = new Map<number, Float64Array>()
  for (const left = new Set(rows); left.size;) {
    const best = [...left].reduce((a, b) => (b.size > a.size ? b : a))
    if (best.size < 1e-6) break
    left.delete(best)
    const { v, column } = best
    const by = v[column]!
    const filled: number[] = []
    v.forEach((x, i) => x && (filled.push(i), (v[i] = x / by)))
    for (const other of rows) {
      const times = other === best ? 0 : other.v[column]!
      if (!times) continue
      for (const i of filled) other.v[i]! -= times * v[i]!
      if (left.has(other)) measureRow(other)
    }
    lead.set(column, v)
  }
  const loose = knobs.map((_, i) => i).filter((i) => !lead.has(i))
  const moves = knobs.filter((_, i) => !lead.has(i) || loose.some((l) => Math.abs(lead.get(i)![l]!) > 1e-6))
  return { free: loose.length, points: new Set(moves.filter((k) => !k.circle).map((k) => k.id)), circles: new Set(moves.filter((k) => k.circle).map((k) => k.id)) }
}

/** How much one measurement feels each number, and which it feels most. */
interface Row { v: Float64Array; column: number; size: number }
function measureRow(row: Row): void {
  row.size = 0
  row.v.forEach((x, i) => {
    if (Math.abs(x) > row.size) [row.column, row.size] = [i, Math.abs(x)]
  })
}
