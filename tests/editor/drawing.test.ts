// What the drawing tools add, and how fast a point can be dragged.
import { beforeAll, describe, expect, it } from 'vitest'
import { Sketch, type Point } from '../../src/cad/editor/design.ts'
import { drawArc, drawCircle, drawLine, drawRectangle, offers, remove, snap, withRule, type Spot } from '../../src/cad/editor/drawing.ts'
import { arcOf, regionsOf } from '../../src/cad/editor/outline.ts'
import { broken } from '../../src/cad/editor/rules.ts'
import { SketchSolver } from '../../src/cad/editor/solver.ts'

const EMPTY: Sketch = { points: {}, curves: [], rules: [] }
const at = (x: number, y: number): Spot => ({ at: [x, y], point: null, curve: null, inLine: null })
let solver: SketchSolver
beforeAll(async () => {
  solver = await SketchSolver.load()
})

describe('snapping', () => {
  const s = drawLine(EMPTY, at(10, 10), at(40, 20))!.sketch
  it('prefers a point, then a line, then round numbers', () => {
    expect(snap(s, [10.6, 9.5], 2, 1)).toMatchObject({ at: [10, 10], point: 'point-1' })
    expect(snap(s, [0.5, -0.4], 2, 1)).toMatchObject({ at: [0, 0], point: 'o' })
    expect(snap(s, [25.3, 15.9], 2, 1)).toMatchObject({ curve: 'line-1' })
    expect(snap(s, [30.4, 40.7], 2, 1)).toMatchObject({ at: [30, 41], point: null, curve: null })
    expect(snap(s, [30.4, 0.7], 2, 1)).toMatchObject({ at: [30, 0], curve: 'x' })
  })
  it('lines up with where the line started', () => {
    expect(snap(s, [70.2, 21.1], 2, 1, [40, 20])).toMatchObject({ at: [70, 20], inLine: 'level' })
    expect(snap(s, [41.2, 55.3], 2, 1, [40, 20])).toMatchObject({ at: [40, 55], inLine: 'upright' })
  })
})

describe('tools', () => {
  it('a rectangle is closed, squared up, and shares the middle point when it starts there', () => {
    const s = Sketch.parse(drawRectangle(EMPTY, snap(EMPTY, [0.2, 0.1], 2, 1), at(40, 20)))
    expect(Object.keys(s.points)).toHaveLength(3)
    expect(regionsOf(s)).toHaveLength(1)
    const solved = solver.solve(s)
    expect(solved).toMatchObject({ ok: true, free: 2 })
  })

  it('a chain of lines closes on its first point', () => {
    const one = drawLine(EMPTY, at(0, 10), { ...at(20, 10), inLine: 'level' })!
    const two = drawLine(one.sketch, snap(one.sketch, [20, 10], 1, 1), at(20, 30))!
    const three = drawLine(two.sketch, snap(two.sketch, [20, 30], 1, 1), snap(two.sketch, [0.3, 10.2], 1, 1))!
    expect(regionsOf(Sketch.parse(three.sketch))[0]!.outer.curves).toHaveLength(3)
    expect(three.sketch.rules.map((r) => r.type)).toEqual(['level'])
    // The same line twice, or one of no length, isn't drawn.
    expect(drawLine(three.sketch, snap(three.sketch, [0, 10], 1, 1), snap(three.sketch, [20, 10], 1, 1))).toBeNull()
    expect(drawLine(EMPTY, at(5, 5), at(5, 5))).toBeNull()
  })

  it.each([[[10, 10], 'above'], [[10, -10], 'below'], [[10, 3], 'gently above'], [[14, -30], 'well below']] as [Point, string][])('an arc goes through %j, %s its ends', (through) => {
    const s = Sketch.parse(drawArc(EMPTY, at(0, 0.5), at(20, 0.5), through))
    const arc = arcOf(s, s.curves[0] as never)
    const angle = Math.atan2(through[1] - arc.middle[1], through[0] - arc.middle[0])
    expect(Math.hypot(through[0] - arc.middle[0], through[1] - arc.middle[1])).toBeCloseTo(arc.radius, 9)
    expect((((angle - arc.from) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)).toBeLessThan(arc.sweep)
  })

  it('taking out a line takes its rules and loose ends with it', () => {
    const s = drawRectangle(EMPTY, at(5, 5), at(40, 20))!
    const less = Sketch.parse(remove(s, [s.curves[0]!.id, s.curves[1]!.id]))
    expect(less.curves).toHaveLength(2)
    expect(Object.keys(less.points)).toHaveLength(3)
    expect(less.rules).toHaveLength(2)
  })
})

describe('rules on offer', () => {
  it('fit what is picked, and change a size instead of adding a second one', () => {
    const s = drawCircle(drawRectangle(EMPTY, at(5, 5), at(40, 20))!, at(20, 40), at(26, 40))!
    const labels = (ids: string[]) => offers(s, ids).map((o) => o.label)
    expect(labels(['line-1'])).toEqual(['Length', 'Upright'])
    expect(labels(['line-1', 'line-2'])).toEqual(['Parallel', 'Square', 'Same length', 'Angle'])
    expect(labels(['circle-1', 'line-1'])).toEqual(['Touching'])
    expect(labels(['point-1', 'point-2', 'y'])).toEqual(['Mirror images'])
    const size = offers(s, ['line-1'])[0]!
    if (size.kind !== 'size') throw new Error('Not a size')
    expect(size).toMatchObject({ now: 35, set: null })
    const first = withRule(s, size.rule(50), size.set)
    const again = offers(first.sketch, ['line-1'])[0]!
    expect(again).toMatchObject({ set: first.id })
    const second = withRule(first.sketch, size.rule(60), first.id)
    expect(second.sketch.rules).toHaveLength(first.sketch.rules.length)
    const solved = solver.solve(second.sketch)
    expect(solved.ok && offers(solved.sketch, ['line-1'])[0]).toMatchObject({ now: 60 })
  })


  it('changes the size that is there, when a line is measured across or up', () => {
    const s = drawRectangle(EMPTY, at(5, 5), at(40, 20))!
    const across = offers(s, ['point-1', 'point-2']).find((o) => o.label === 'Across')!
    if (across.kind !== 'size') throw new Error('Not a size')
    const sized = withRule(s, across.rule(30), null)
    const out = solver.solve(sized.sketch)
    if (!out.ok) throw new Error('No answer')
    // A length as well would only say the same thing, so another number for it could never be true.
    const [size, ...others] = offers(out.sketch, ['line-1'])
    expect(size).toMatchObject({ kind: 'size', label: 'Across', now: 30, set: sized.id })
    expect(others.map((o) => o.label)).toEqual(['Upright'])
    if (size!.kind !== 'size') throw new Error('Not a size')
    expect(solver.solve(withRule(out.sketch, size!.rule(40), size!.set).sketch).ok).toBe(true)
    // On a slope the two are different, and both can be set.
    const slope = drawLine(EMPTY, at(0, 0), at(30, 20), false)!.sketch
    const wide = withRule(slope, { type: 'distance', a: 'point-1', b: 'point-2', along: 'x', value: 30 }, null).sketch
    expect(offers(wide, ['line-1']).map((o) => o.label)).toEqual(['Across', 'Length', 'Level', 'Upright'])
  })

  it('swaps level for upright, and doesn’t offer what is already true', () => {
    const level = drawLine(EMPTY, at(0, 0), { ...at(20, 0), inLine: 'level' }, false)!.sketch
    const labels = offers(level, ['line-1']).map((o) => o.label)
    expect(level.rules.map((r) => r.type)).toEqual(['level'])
    expect(labels).toEqual(['Length', 'Upright'])
    const upright = offers(level, ['line-1'])[1]!
    expect(withRule(level, upright.rule as Exclude<typeof upright, { kind: 'size' }>['rule'], upright.set).sketch.rules.map((r) => r.type)).toEqual(['upright'])
  })
  it('every offer for every pair in a busy sketch can be solved or is refused by name', () => {
    let s = drawRectangle(EMPTY, at(5, 5), at(40, 20))!
    s = drawCircle(s, at(20, 40), at(26, 40))!
    s = drawArc(s, at(-20, 10), at(-20, 30), [-32, 20])!
    s = drawLine(s, at(-40, -10), at(-5, -22))!.sketch
    const ids = ['o', 'x', 'y', ...Object.keys(s.points), ...s.curves.map((c) => c.id)]
    let solved = 0
    for (const a of ids) for (const b of ids) if (a <= b) for (const o of offers(s, a === b ? [a] : [a, b])) {
      const { sketch, id } = withRule(s, o.kind === 'rule' ? o.rule : o.rule(o.now * 1.1 + 1), o.set)
      const out = solver.solve(Sketch.parse(sketch))
      if (out.ok) {
        expect(broken(out.sketch), `${o.label} on ${a} and ${b}`).toEqual([])
        solved++
      } else if (!out.squashed.length) expect(out.clashes, `${o.label} on ${a} and ${b}`).toContain(id)
    }
    expect(solved).toBeGreaterThan(100)
  })
})

/** A comb of rectangles tied together, with at least 30 rules and one long chain through all of them. */
export function comb(): Sketch {
  let s = EMPTY
  for (let i = 0; i < 6; i++) s = drawRectangle(s, at(i * 20 + 2, 3), at(i * 20 + 14, 20 + i))!
  const pointAt = (x: number, y: number) => Object.entries(s.points).find(([, p]) => p[0] === x && p[1] === y)![0]
  for (let i = 1; i < 6; i++) {
    s = withRule(s, { type: 'level', a: pointAt((i - 1) * 20 + 14, 3), b: pointAt(i * 20 + 2, 3) }, null).sketch
    s = withRule(s, { type: 'distance', a: pointAt((i - 1) * 20 + 14, 3), b: pointAt(i * 20 + 2, 3), along: 'x', value: 6 }, null).sketch
  }
  return s
}

describe('dragging', () => {
  it('a point in a sketch of 30 rules, many times a second', () => {
    const s = comb()
    expect(s.rules.length).toBeGreaterThanOrEqual(30)
    const first = solver.solve(s)
    if (!first.ok) throw new Error(first.clashes.join())
    let now = first.sketch
    const id = Object.keys(now.points).at(-2)!
    const start = process.cpuUsage()
    const moves = 100
    for (let i = 0; i < moves; i++) {
      const out = solver.solve(now, [{ point: id, to: [120 + i * 0.3, 30 + 10 * Math.sin(i / 8)] }])
      if (!out.ok) throw new Error(out.clashes.join())
      now = out.sketch
    }
    const { user, system } = process.cpuUsage(start)
    const each = (user + system) / 1000 / moves
    console.log(`${each.toFixed(1)} ms of CPU a move, with ${s.rules.length} rules`)
    // 30 a second leaves 33 ms, and the page needs most of that to draw.
    expect(each).toBeLessThan(15)
  })
})
