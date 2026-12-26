// Drawing by hand: where the pointer means to go, what each tool adds, and which rules fit what is picked.
import { AXES, ORIGIN, nextId, type Curve, type Point, type Rule, type Sketch } from './design.ts'
import { arcOf, distanceTo, pointIn } from './outline.ts'
import { isAxis, isLine } from './rules.ts'

/** A place the pointer has settled on. */
export interface Spot {
  at: Point
  /** An existing point that's right there. */
  point: string | null
  /** A line or circle it lies on. */
  curve: string | null
  /** In line with where the line being drawn started. */
  inLine: 'level' | 'upright' | null
}

const apart = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1])
const round = (v: number, step: number) => +(Math.round(v / step) * step).toFixed(6) + 0
/** Enough digits for any drawing, without showing the solver's last wobble. */
const neat = (v: number) => +v.toFixed(3) + 0

/** `reach` is how near counts, and `grid` the spacing of round numbers, both in millimetres. */
export function snap(s: Sketch, p: Point, reach: number, grid: number, from: Point | null = null): Spot {
  const near = [ORIGIN, ...Object.keys(s.points)].map((id) => ({ id, far: apart(pointIn(s, id), p) })).filter((n) => n.far < reach).sort((a, b) => a.far - b.far)[0]
  if (near) return { at: pointIn(s, near.id), point: near.id, curve: null, inLine: null }
  const on = s.curves.map((c) => ({ c, far: distanceTo(s, c, p) })).filter((n) => n.far < reach * 0.8).sort((a, b) => a.far - b.far)[0]
  if (on) return { at: onto(s, on.c, p), point: null, curve: on.c.id, inLine: null }
  const at: Point = [round(p[0], grid), round(p[1], grid)]
  const spot: Spot = { at, point: null, curve: null, inLine: null }
  if (from) {
    if (Math.abs(p[1] - from[1]) < reach) return { ...spot, at: [at[0], from[1]], inLine: 'level' }
    if (Math.abs(p[0] - from[0]) < reach) return { ...spot, at: [from[0], at[1]], inLine: 'upright' }
  }
  if (Math.abs(p[1]) < reach * 0.8) return { ...spot, at: [at[0], 0], curve: 'x' }
  if (Math.abs(p[0]) < reach * 0.8) return { ...spot, at: [0, at[1]], curve: 'y' }
  return spot
}

function onto(s: Sketch, c: Curve, p: Point): Point {
  if (c.type === 'line') {
    const [a, b] = [pointIn(s, c.a), pointIn(s, c.b)]
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]]
    const t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)
    return [a[0] + t * dx, a[1] + t * dy]
  }
  const [middle, r] = c.type === 'circle' ? [pointIn(s, c.c), c.r] : [arcOf(s, c).middle, arcOf(s, c).radius]
  const d = apart(p, middle) || 1
  return [middle[0] + ((p[0] - middle[0]) * r) / d, middle[1] + ((p[1] - middle[1]) * r) / d]
}

/** Collects what one tool adds, giving everything a name of its own. */
class Pen {
  readonly s: Sketch
  constructor(s: Sketch) {
    this.s = structuredClone(s)
  }
  private id(kind: string): string {
    return nextId(kind, [...Object.keys(this.s.points), ...this.s.curves.map((c) => c.id), ...this.s.rules.map((r) => r.id)])
  }
  point(spot: Spot): string {
    if (spot.point) return spot.point
    const id = this.id('point')
    this.s.points[id] = spot.at
    if (spot.curve) this.rule({ type: 'on', point: id, curve: spot.curve })
    return id
  }
  curve(c: Bare<Curve>): string {
    const id = this.id(c.type)
    this.s.curves.push({ ...c, id } as Curve)
    return id
  }
  rule(r: Bare<Rule>): void {
    this.s.rules.push({ ...r, id: this.id(r.type) } as Rule)
  }
}
type Bare<T> = T extends unknown ? Omit<T, 'id'> : never

const joined = (s: Sketch, a: string, b: string) => s.curves.some((c) => c.type === 'line' && ((c.a === a && c.b === b) || (c.a === b && c.b === a)))

/** `end` is the point it finished on, for the next line to start from. Null if there was no line to draw. */
export function drawLine(s: Sketch, from: Spot, to: Spot, guide = false): { sketch: Sketch; end: string } | null {
  if (apart(from.at, to.at) < 1e-6) return null
  const pen = new Pen(s)
  const [a, b] = [pen.point(from), pen.point(to)]
  if (joined(s, a, b)) return null
  pen.curve({ type: 'line', a, b, guide })
  if (to.inLine) pen.rule({ type: to.inLine, a, b })
  return { sketch: pen.s, end: b }
}

export function drawRectangle(s: Sketch, from: Spot, to: Spot, guide = false): Sketch | null {
  if (Math.abs(from.at[0] - to.at[0]) < 1e-6 || Math.abs(from.at[1] - to.at[1]) < 1e-6) return null
  const pen = new Pen(s)
  const plain = (at: Point): Spot => ({ at, point: null, curve: null, inLine: null })
  const [a, b, c, d] = [pen.point(from), pen.point(plain([to.at[0], from.at[1]])), pen.point(to), pen.point(plain([from.at[0], to.at[1]]))]
  for (const [p, q, type] of [[a, b, 'level'], [b, c, 'upright'], [d, c, 'level'], [a, d, 'upright']] as const) {
    pen.curve({ type: 'line', a: p, b: q, guide })
    pen.rule({ type, a: p, b: q })
  }
  return pen.s
}

export function drawCircle(s: Sketch, middle: Spot, edge: Spot, guide = false): Sketch | null {
  const r = neat(apart(middle.at, edge.at))
  if (r < 0.05) return null
  const pen = new Pen(s)
  const id = pen.curve({ type: 'circle', c: pen.point(middle), r, guide })
  if (edge.point) pen.rule({ type: 'on', point: edge.point, curve: id })
  return pen.s
}

/** From one end to the other, bulging out to a third place. */
export function drawArc(s: Sketch, from: Spot, to: Spot, through: Point, guide = false): Sketch | null {
  const [[ax, ay], [bx, by], [px, py]] = [from.at, to.at, through]
  const turn = (bx - ax) * (py - ay) - (by - ay) * (px - ax)
  if (Math.abs(turn) < 1e-6 * (apart(from.at, to.at) ** 2 + 1e-9)) return null
  const [a2, b2, p2] = [ax * ax + ay * ay, bx * bx + by * by, px * px + py * py]
  const d = 2 * (ax * (by - py) + bx * (py - ay) + px * (ay - by))
  const c: Point = [(a2 * (by - py) + b2 * (py - ay) + p2 * (ay - by)) / d, (a2 * (px - bx) + b2 * (ax - px) + p2 * (bx - ax)) / d]
  const pen = new Pen(s)
  const [a, b] = [pen.point(from), pen.point(to)]
  const middle = pen.point({ at: c, point: null, curve: null, inLine: null })
  // Arcs go anticlockwise, so one that bulges to the right of its ends starts at the first.
  pen.curve({ type: 'arc', c: middle, a: turn < 0 ? a : b, b: turn < 0 ? b : a, guide })
  return pen.s
}

const pointsOf = (c: Curve) => (c.type === 'line' ? [c.a, c.b] : c.type === 'arc' ? [c.c, c.a, c.b] : [c.c])
const usedBy = (r: Rule): string[] => {
  switch (r.type) {
    case 'diameter': return [r.curve]
    case 'on': return [r.point, r.curve]
    case 'middle': return [r.point, r.a, r.b]
    case 'mirror': return [r.a, r.b, r.line]
    case 'pin': return [r.point]
    default: return [r.a, r.b]
  }
}

/** Takes things out, with whatever can't exist without them, and any point left with nothing on it. */
export function remove(s: Sketch, ids: readonly string[]): Sketch {
  const gone = new Set(ids)
  const curves = s.curves.filter((c) => !gone.has(c.id) && !pointsOf(c).some((p) => gone.has(p)))
  const used = new Set(curves.flatMap(pointsOf))
  const points = Object.fromEntries(Object.entries(s.points).filter(([id]) => used.has(id)))
  const left = new Set([ORIGIN, ...AXES, ...used, ...curves.map((c) => c.id)])
  return { points, curves, rules: s.rules.filter((r) => !gone.has(r.id) && usedBy(r).every((id) => left.has(id))) }
}

/** One thing that could be made true of what is picked. `set` is the rule it would take the place of. */
export type Offer =
  | { kind: 'rule'; label: string; rule: Bare<Rule>; set: string | null }
  /** `now` is what it measures. Typing another number makes it a rule. */
  | { kind: 'size'; label: string; unit: 'mm' | '°'; now: number; rule: (value: number) => Bare<Rule>; set: string | null }

export function offers(s: Sketch, picked: readonly string[]): Offer[] {
  const says = (r: Bare<Rule>) => Object.entries(r).filter(([k]) => k !== 'id').map(([, v]) => `${v}`).sort().join()
  const had = new Set(s.rules.map(says))
  return possible(s, picked).filter((o) => o.kind === 'size' || !had.has(says(o.rule)))
}

function possible(s: Sketch, picked: readonly string[]): Offer[] {
  const points = picked.filter((id) => id === ORIGIN || s.points[id])
  const lines = picked.filter((id) => isLine(s, id))
  const rounds = picked.filter((id) => s.curves.some((c) => c.id === id && c.type !== 'line'))
  const count = `${points.length} ${lines.length} ${rounds.length}`
  const rule = (label: string, r: Bare<Rule>): Offer => {
    // A line can't be both, so asking for one gives up the other.
    const other = r.type === 'level' ? 'upright' : r.type === 'upright' ? 'level' : null
    return { kind: 'rule', label, rule: r, set: other && setBy((o) => o.type === other && 'a' in r && 'b' in r && [o.a, o.b].sort().join() === [r.a, r.b].sort().join()) }
  }
  /** The rule already setting this size, so a new number changes it and doesn't add another. */
  const setBy = (test: (r: Rule) => boolean) => s.rules.find(test)?.id ?? null
  const between = (label: string, a: string, b: string, along: 'x' | 'y' | null): Offer => {
    const [p, q] = [pointIn(s, a), pointIn(s, b)]
    const same = setBy((r) => r.type === 'distance' && r.along === along && ((r.a === a && r.b === b) || (r.a === b && r.b === a)))
    // Points at the left or bottom come first, so every size on show is positive.
    const back = along === 'x' ? p[0] > q[0] : along === 'y' ? p[1] > q[1] : false
    const [from, to] = back ? [b, a] : [a, b]
    const now = along === 'x' ? Math.abs(p[0] - q[0]) : along === 'y' ? Math.abs(p[1] - q[1]) : apart(p, q)
    return { kind: 'size', label, unit: 'mm', now: neat(now), set: same, rule: (value) => ({ type: 'distance', a: from, b: to, along, value }) }
  }
  const [a, b] = [...points, ...lines, ...rounds] as [string, string]
  const drawn = (id: string) => s.curves.find((c) => c.id === id) as Extract<Curve, { type: 'line' }>
  switch (count) {
    case '1 0 0': {
      const pin = setBy((r) => r.type === 'pin' && r.point === a)
      if (a === ORIGIN) return []
      return [between('Across from the middle', ORIGIN, a, 'x'), between('Up from the middle', ORIGIN, a, 'y'), ...(pin ? [] : [rule('Fix it here', { type: 'pin', point: a, at: pointIn(s, a) })])]
    }
    case '2 0 0': return [between('Apart', a, b, null), between('Across', a, b, 'x'), between('Up', a, b, 'y'), rule('Level', { type: 'level', a, b }), rule('Upright', { type: 'upright', a, b })]
    case '0 1 0': {
      if (isAxis(a)) return []
      const { a: from, b: to } = drawn(a)
      return [between('Length', from, to, null), rule('Level', { type: 'level', a: from, b: to }), rule('Upright', { type: 'upright', a: from, b: to })]
    }
    case '0 0 1': {
      const c = s.curves.find((c) => c.id === a)!
      const r = c.type === 'circle' ? c.r : c.type === 'arc' ? arcOf(s, c).radius : 0
      return [{ kind: 'size', label: 'Diameter', unit: 'mm', now: neat(2 * r), set: setBy((r) => r.type === 'diameter' && r.curve === a), rule: (value) => ({ type: 'diameter', curve: a, value }) }]
    }
    case '1 1 0': {
      const [point, line] = [points[0]!, lines[0]!]
      const on = rule('On the line', { type: 'on', point, curve: line })
      if (isAxis(line) || point === ORIGIN) return [on]
      return [on, rule('In its middle', { type: 'middle', point, a: drawn(line).a, b: drawn(line).b })]
    }
    case '1 0 1': return [rule('On the edge', { type: 'on', point: points[0]!, curve: rounds[0]! })]
    case '0 2 0': {
      if (isAxis(a) && isAxis(b)) return []
      const way = (id: string) => (id === 'x' ? 0 : id === 'y' ? Math.PI / 2 : Math.atan2(pointIn(s, drawn(id).b)[1] - pointIn(s, drawn(id).a)[1], pointIn(s, drawn(id).b)[0] - pointIn(s, drawn(id).a)[0]))
      let turned = ((way(b) - way(a)) * 180) / Math.PI
      turned -= 360 * Math.round(turned / 360)
      // Always shown the short way round, from whichever line that makes positive.
      const [from, to] = turned < 0 ? [b, a] : [a, b]
      return [
        rule('Parallel', { type: 'parallel', a, b }), rule('Square', { type: 'square', a, b }),
        ...(isAxis(a) || isAxis(b) ? [] : [rule('Same length', { type: 'equal', a, b })]),
        { kind: 'size', label: 'Angle', unit: '°', now: neat(Math.abs(turned)), set: setBy((r) => r.type === 'angle' && [r.a, r.b].sort().join() === [a, b].sort().join()), rule: (value) => ({ type: 'angle', a: from, b: to, value }) },
      ]
    }
    case '0 1 1': return [rule('Touching', { type: 'touch', a: lines[0]!, b: rounds[0]! })]
    case '0 0 2': return [rule('Touching', { type: 'touch', a, b }), rule('Same size', { type: 'equal', a, b })]
    case '2 1 0': return [rule('Mirror images', { type: 'mirror', a, b, line: lines[0]! })]
    default: return []
  }
}

/** The sketch with this rule in it, taking the place of one that set the same size. */
export function withRule(s: Sketch, r: Bare<Rule>, instead: string | null): { sketch: Sketch; id: string } {
  if (instead) return { id: instead, sketch: { ...s, rules: s.rules.map((old) => (old.id === instead ? ({ ...r, id: instead } as Rule) : old)) } }
  const pen = new Pen(s)
  pen.rule(r)
  return { sketch: pen.s, id: pen.s.rules.at(-1)!.id }
}

const NUMBER = (v: number) => `${+v.toFixed(2)}`
/** What a rule says, short enough for a list. */
export function ruleText(r: Rule): string {
  switch (r.type) {
    case 'level': return 'Level'
    case 'upright': return 'Upright'
    case 'distance': return `${r.along === 'x' ? 'Across' : r.along === 'y' ? 'Up' : 'Length'} ${NUMBER(r.value)} mm`
    case 'diameter': return `Diameter ${NUMBER(r.value)} mm`
    case 'angle': return `Angle ${NUMBER(r.value)}°`
    case 'parallel': return 'Parallel'
    case 'square': return 'Square'
    case 'equal': return 'Same size'
    case 'touch': return 'Touching'
    case 'on': return isAxis(r.curve) ? 'On the middle line' : 'On the line'
    case 'middle': return 'In the middle'
    case 'mirror': return 'Mirror images'
    case 'pin': return 'Fixed in place'
  }
}
/** Everything a rule is about, for lighting it up. */
export function partsOf(s: Sketch, r: Rule): string[] {
  const ids = usedBy(r)
  const line = (r.type === 'level' || r.type === 'upright' || r.type === 'distance') && s.curves.find((c) => c.type === 'line' && ids.includes(c.a) && ids.includes(c.b))
  return line ? [...ids, line.id] : ids
}
