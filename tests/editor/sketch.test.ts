// Sketches: what the solver moves, what it refuses, and what they enclose.
import { beforeAll, describe, expect, it } from 'vitest'
import { Sketch, type Point, type Rule } from '../../src/cad/editor/design.ts'
import { regionsOf } from '../../src/cad/editor/outline.ts'
import { broken, movable } from '../../src/cad/editor/rules.ts'
import { SketchSolver, type Solved } from '../../src/cad/editor/solver.ts'

let solver: SketchSolver
beforeAll(async () => {
  solver = await SketchSolver.load()
})

type Loose = { [K in Rule['type']]: Omit<Extract<Rule, { type: K }>, 'id' | 'along'> & { along?: 'x' | 'y' } }[Rule['type']]
const sketch = (points: Record<string, Point>, curves: object[], rules: Loose[] = []): Sketch =>
  Sketch.parse({ points, curves, rules: rules.map((r, i) => ({ id: `r-${i + 1}`, ...r })) })
const line = (id: string, a: string, b: string) => ({ type: 'line', id, a, b })
/** Roughly 40 by 20, drawn by a shaky hand. */
const rough = (rules: Loose[] = []) => sketch(
  { a: [0.4, -0.3], b: [39, 1], c: [41, 19], d: [1, 21] },
  [line('ab', 'a', 'b'), line('bc', 'b', 'c'), line('cd', 'c', 'd'), line('da', 'd', 'a')],
  [{ type: 'level', a: 'a', b: 'b' }, { type: 'upright', a: 'b', b: 'c' }, { type: 'level', a: 'c', b: 'd' }, { type: 'upright', a: 'd', b: 'a' }, ...rules],
)
const good = (s: Solved): { sketch: Sketch; free: number } => {
  if (!s.ok) throw new Error(`It was refused: ${s.clashes.join(', ')}`)
  expect(broken(s.sketch)).toEqual([])
  return s
}
const between = (s: Sketch, a: string, b: string) => Math.hypot(s.points[a]![0] - s.points[b]![0], s.points[a]![1] - s.points[b]![1])

describe('solving a sketch', () => {
  it('squares up a rough rectangle, and says how much is still loose', () => {
    // Four corners are 8 numbers, and four rules leave 4: its place, its width and its height.
    expect(good(solver.solve(rough())).free).toBe(4)
    const pinned = good(solver.solve(rough([{ type: 'pin', point: 'a', at: [0, 0] }, { type: 'distance', a: 'a', b: 'b', value: 40 }, { type: 'distance', a: 'b', b: 'c', value: 20 }])))
    expect(pinned.free).toBe(0)
    expect(pinned.sketch.points.c![0]).toBeCloseTo(40, 7)
    expect(pinned.sketch.points.c![1]).toBeCloseTo(20, 7)
  })

  it('knows which points can still move', () => {
    const half = rough([{ type: 'pin', point: 'a', at: [0, 0] }, { type: 'distance', a: 'a', b: 'b', value: 40 }])
    const { sketch: s, free } = good(solver.solve(half))
    expect(movable(s).free).toBe(free)
    // Only its height is loose, so the bottom two corners are stuck and the top two aren't.
    expect([...movable(s).points].sort()).toEqual(['c', 'd'])
  })

  it('refuses a length that can’t be, and names what it clashes with', () => {
    const s = solver.solve(rough([{ type: 'distance', a: 'a', b: 'b', value: 40 }, { type: 'distance', a: 'c', b: 'd', value: 30 }]))
    expect(s.ok).toBe(false)
    if (!s.ok) expect(s.clashes).toEqual(expect.arrayContaining(['r-5', 'r-6']))
  })

  it('refuses a triangle whose sides can’t meet', () => {
    const s = solver.solve(sketch({ a: [0, 0], b: [10, 0], c: [5, 5] }, [line('ab', 'a', 'b'), line('bc', 'b', 'c'), line('ca', 'c', 'a')], [
      { type: 'distance', a: 'a', b: 'b', value: 40 }, { type: 'distance', a: 'b', b: 'c', value: 10 }, { type: 'distance', a: 'c', b: 'a', value: 10 },
    ]))
    expect(s.ok).toBe(false)
    if (!s.ok) expect(s.clashes.length).toBeGreaterThan(0)
  })

  it('says when something was true already', () => {
    const s = solver.solve(rough([{ type: 'distance', a: 'a', b: 'b', value: 40 }, { type: 'distance', a: 'd', b: 'c', value: 40 }]))
    expect(s).toMatchObject({ ok: true, already: ['r-6'] })
  })

  it('drags a corner, and the rest follows its rules', () => {
    const start = good(solver.solve(rough([{ type: 'pin', point: 'a', at: [0, 0] }]))).sketch
    const s = good(solver.solve(start, [{ point: 'c', to: [55, 32] }])).sketch
    expect(s.points.c![0]).toBeCloseTo(55, 4)
    expect(s.points.b![0]).toBeCloseTo(55, 4)
    expect(s.points.d![1]).toBeCloseTo(32, 4)
    expect(s.points.a).toEqual([0, 0])
  })

  it('stretches as far as the rules let it, and no further', () => {
    const start = good(solver.solve(rough([{ type: 'pin', point: 'a', at: [0, 0] }, { type: 'distance', a: 'a', b: 'b', value: 40 }]))).sketch
    const s = good(solver.solve(start, [{ point: 'c', to: [90, 32] }])).sketch
    expect(s.points.c![0]).toBeCloseTo(40, 6)
    expect(s.points.c![1]).toBeCloseTo(32, 2)
  })
})

describe('each kind of rule', () => {
  const two = (rules: Loose[]) => sketch({ a: [0, 0], b: [30, 4], c: [2, 12], d: [25, 30] }, [line('p', 'a', 'b'), line('q', 'c', 'd')], rules)
  const slope = (s: Sketch, a: string, b: string) => (Math.atan2(s.points[b]![1] - s.points[a]![1], s.points[b]![0] - s.points[a]![0]) * 180) / Math.PI

  it('parallel, square and at an angle', () => {
    const parallel = good(solver.solve(two([{ type: 'parallel', a: 'p', b: 'q' }]))).sketch
    expect(slope(parallel, 'a', 'b')).toBeCloseTo(slope(parallel, 'c', 'd'), 6)
    const square = good(solver.solve(two([{ type: 'square', a: 'p', b: 'q' }]))).sketch
    expect(Math.abs(slope(square, 'a', 'b') - slope(square, 'c', 'd'))).toBeCloseTo(90, 6)
    const angled = good(solver.solve(two([{ type: 'angle', a: 'p', b: 'q', value: 30 }]))).sketch
    expect(slope(angled, 'c', 'd') - slope(angled, 'a', 'b')).toBeCloseTo(30, 6)
    const fromAxis = good(solver.solve(two([{ type: 'angle', a: 'x', b: 'q', value: -20 }]))).sketch
    expect(slope(fromAxis, 'c', 'd')).toBeCloseTo(-20, 6)
  })

  it('distances along one axis keep their direction', () => {
    const s = good(solver.solve(two([{ type: 'distance', a: 'o', b: 'b', along: 'x', value: -12 }, { type: 'distance', a: 'a', b: 'c', along: 'y', value: 7 }]))).sketch
    expect(s.points.b![0]).toBeCloseTo(-12, 6)
    expect(s.points.c![1] - s.points.a![1]).toBeCloseTo(7, 6)
  })

  it('equal lengths, middles and mirror images', () => {
    const s = good(solver.solve(two([{ type: 'equal', a: 'p', b: 'q' }, { type: 'middle', point: 'c', a: 'a', b: 'b' }]))).sketch
    expect(between(s, 'a', 'b')).toBeCloseTo(between(s, 'c', 'd'), 6)
    expect(s.points.c![0]).toBeCloseTo((s.points.a![0] + s.points.b![0]) / 2, 6)
    const mirrored = good(solver.solve(two([{ type: 'mirror', a: 'b', b: 'd', line: 'y' }]))).sketch
    expect(mirrored.points.b![0]).toBeCloseTo(-mirrored.points.d![0], 6)
    expect(mirrored.points.b![1]).toBeCloseTo(mirrored.points.d![1], 6)
  })

  it('round things: size, equal, touching and points on them', () => {
    const start = sketch({ a: [-20, 0.5], b: [25, -1], m: [3, 14], n: [30, 20], p: [12, 10] }, [line('l', 'a', 'b'), { type: 'circle', id: 'k', c: 'm', r: 9 }, { type: 'circle', id: 'j', c: 'n', r: 6 }], [
      { type: 'diameter', curve: 'k', value: 20 }, { type: 'equal', a: 'k', b: 'j' }, { type: 'touch', a: 'l', b: 'k' }, { type: 'touch', a: 'k', b: 'j' }, { type: 'on', point: 'p', curve: 'k' },
    ])
    const s = good(solver.solve(start)).sketch
    const [k, j] = ['k', 'j'].map((id) => s.curves.find((c) => c.id === id)!) as { r: number }[]
    expect([k!.r, j!.r]).toEqual([expect.closeTo(10, 6), expect.closeTo(10, 6)])
    expect(between(s, 'm', 'n')).toBeCloseTo(20, 6)
    expect(between(s, 'm', 'p')).toBeCloseTo(10, 6)
  })

  it('a line running smoothly into an arc', () => {
    const s = good(solver.solve(sketch({ a: [0, 0], b: [20, 1], e: [29, 11], m: [21, 10] }, [line('l', 'a', 'b'), { type: 'arc', id: 'k', c: 'm', a: 'b', b: 'e' }], [
      { type: 'level', a: 'a', b: 'b' }, { type: 'touch', a: 'l', b: 'k' }, { type: 'diameter', curve: 'k', value: 16 },
    ]))).sketch
    // Where a level line meets the arc, the arc's middle is straight above.
    expect(s.points.m![0]).toBeCloseTo(s.points.b![0], 6)
    expect(between(s, 'm', 'e')).toBeCloseTo(8, 6)
  })

  it('counts what is loose the same way the solver does', () => {
    const s = sketch({ a: [0, 0], b: [20, 1], e: [29, 11], m: [21, 10] }, [line('l', 'a', 'b'), { type: 'arc', id: 'k', c: 'm', a: 'b', b: 'e' }], [{ type: 'level', a: 'a', b: 'b' }, { type: 'touch', a: 'l', b: 'k' }])
    const solved = good(solver.solve(s))
    // Eight numbers, less one for the arc's ends being equally far out, one for level and one for touching.
    expect(solved.free).toBe(5)
    expect(movable(solved.sketch).free).toBe(5)
  })
})

describe('what a sketch encloses', () => {
  const square = (id: string, x: number, y: number, size: number) => ({
    points: { [`${id}a`]: [x, y], [`${id}b`]: [x + size, y], [`${id}c`]: [x + size, y + size], [`${id}d`]: [x, y + size] } as Record<string, Point>,
    curves: ['ab', 'bc', 'cd', 'da'].map(([p, q]) => line(`${id}${p}${q}`, `${id}${p}`, `${id}${q}`)),
  })
  const all = (...parts: ReturnType<typeof square>[]) => sketch(Object.assign({}, ...parts.map((p) => p.points)), parts.flatMap((p) => p.curves))

  it('a hole inside an outline, and an island inside the hole', () => {
    const regions = regionsOf(all(square('p', 0, 0, 40), square('q', 10, 10, 20), square('r', 15, 15, 5), square('s', 60, 0, 5)))
    expect(regions.map((r) => [r.outer.curves[0]!.id, r.holes.map((h) => h.curves[0]!.id)])).toEqual([['pab', ['qab']], ['rab', []], ['sab', []]])
  })

  it('goes round however the lines were drawn', () => {
    const s = sketch({ a: [0, 0], b: [10, 0], c: [10, 10] }, [line('p', 'b', 'a'), line('q', 'b', 'c'), line('r', 'a', 'c')])
    expect(regionsOf(s)[0]!.outer.around).toHaveLength(3)
  })

  it('ignores guides', () => {
    const s = all(square('p', 0, 0, 40))
    s.curves.push({ type: 'line', id: 'g', a: 'pa', b: 'pc', guide: true })
    expect(regionsOf(s)).toHaveLength(1)
  })

  it('says what is wrong, and where', () => {
    const open = all(square('p', 0, 0, 40))
    open.curves.pop()
    expect(() => regionsOf(open)).toThrow('The outline is open at 0, 0')
    expect(() => regionsOf(all(square('p', 0, 0, 40), square('q', 30, 30, 20)))).toThrow('Two lines cross at')
    const branch = all(square('p', 0, 0, 40))
    branch.curves.push({ type: 'line', id: 'g', a: 'pa', b: 'pc', guide: false })
    expect(() => regionsOf(branch)).toThrow('More than two lines meet at')
    expect(() => regionsOf(sketch({}, []))).toThrow('nothing in this sketch')
  })
})

it('works out what can move in the biggest sketch there can be, without the page stopping', () => {
  // Every point is tied to others all over the sketch, which is the slowest kind.
  const n = 120
  const at = (i: number): Point => [(i * 37) % 200, (i * 91) % 170]
  const points = Object.fromEntries(Array.from({ length: n }, (_, i) => [`p${i}`, at(i)]))
  const rules = Array.from({ length: n }, (_, i): Rule => {
    const [a, b] = [i, (i * 7 + 13) % n]
    return { type: 'distance', id: `r${i}`, a: `p${a}`, b: `p${b === a ? (b + 1) % n : b}`, along: null, value: 10 }
  })
  const start = process.cpuUsage()
  const { free } = movable(Sketch.parse({ points, curves: [], rules }))
  const { user, system } = process.cpuUsage(start)
  expect(free).toBeGreaterThan(n - 1)
  expect((user + system) / 1e6).toBeLessThan(2)
})

it('drags a point of the longest chain there can be without the page freezing', () => {
  // Every line has a length, so moving one point moves them all.
  const n = 120
  const at = (i: number): Point => [i, i % 2 ? 2 : 0]
  const points = Object.fromEntries(Array.from({ length: n + 1 }, (_, i) => [`p${i}`, at(i)]))
  const curves = Array.from({ length: n }, (_, i) => ({ type: 'line' as const, id: `l${i}`, a: `p${i}`, b: `p${i + 1}` }))
  const rules = curves.map(({ a, b }, i): Rule => ({ type: 'distance', id: `r${i}`, a, b, along: null, value: Math.hypot(1, 2) }))
  const s = Sketch.parse({ points, curves, rules })
  const start = process.cpuUsage()
  const out = solver.solve(s, [{ point: 'p60', to: [60.5, 0.5] }])
  const { user, system } = process.cpuUsage(start)
  expect(out.ok && out.sketch.points.p60).toEqual([60.5, 0.5])
  expect((user + system) / 1e6).toBeLessThan(1.5)
})
