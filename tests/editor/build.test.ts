// A design's steps, made into a solid by the real kernel and checked against sums done by hand.
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Builder } from '../../src/cad/editor/build.ts'
import { Design } from '../../src/cad/editor/design.ts'
import { loadKernel, type OcctKernel } from '../../src/cad/kernel.ts'

let k: OcctKernel
let b: Builder
beforeAll(async () => {
  k = await loadKernel()
})
beforeEach(() => {
  b = new Builder(k)
})

const design = (...steps: object[]) => Design.parse({ format: 'roborig.design/1', units: 'mm', id: 'test', name: 'Test', steps })
const rect = (id: string, on: object, x: number, y: number, w: number, h: number) => ({
  type: 'sketch', id, on, sketch: {
    points: { a: [x, y], b: [x + w, y], c: [x + w, y + h], d: [x, y + h] },
    curves: [['ab', 'a', 'b'], ['bc', 'b', 'c'], ['cd', 'c', 'd'], ['da', 'd', 'a']].map(([id, a, b]) => ({ type: 'line', id, a, b })), rules: [],
  },
})
const floor = { plane: 'floor' }
const plate = { type: 'box', id: 'plate', size: [60, 40, 10] }
/** Builds it, and insists every step worked unless told which shouldn't. */
function make(d: Design, bad: string[] = []) {
  const { body, problems } = b.build(d)
  expect([...problems.keys()], [...problems.values()].join()).toEqual(bad)
  const names = body!.names.flat().sort()
  return { volume: k.getVolume(body!.solid), names, body: body!, problems, box: k.getBoundingBox(body!.solid) }
}

describe('plain shapes', () => {
  it('stand on the bench, with named faces', () => {
    const { volume, names, box } = make(design(plate))
    expect(volume).toBeCloseTo(24000, 6)
    expect([box.zmin, box.zmax, box.xmin]).toEqual([expect.closeTo(0, 5), expect.closeTo(10, 5), expect.closeTo(-30, 5)])
    expect(names).toEqual(['back', 'bottom', 'front', 'left', 'right', 'top'].map((n) => `plate.${n}`))
  })

  it('cylinders, cones and balls weigh what they should', () => {
    expect(make(design({ type: 'cylinder', id: 'c', diameter: 10, height: 20 })).volume).toBeCloseTo(Math.PI * 25 * 20, 6)
    expect(make(design({ type: 'cone', id: 'c', bottom: 20, top: 10, height: 12 })).volume).toBeCloseTo((Math.PI * 12 * (100 + 50 + 25)) / 3, 6)
    expect(make(design({ type: 'cone', id: 'c', bottom: 20, top: 0, height: 12 })).volume).toBeCloseTo((Math.PI * 12 * 100) / 3, 6)
    expect(make(design({ type: 'ball', id: 'c', diameter: 20 })).volume).toBeCloseTo((4 / 3) * Math.PI * 1000, 6)
  })

  it('can be moved, turned, added, cut out and kept where they overlap', () => {
    const post = { type: 'cylinder', id: 'post', diameter: 10, height: 30 }
    expect(make(design(plate, { ...post, how: 'cut' })).volume).toBeCloseTo(24000 - Math.PI * 25 * 10, 5)
    expect(make(design(plate, post)).volume).toBeCloseTo(24000 + Math.PI * 25 * 20, 5)
    expect(make(design(plate, { ...post, how: 'keep' })).volume).toBeCloseTo(Math.PI * 25 * 10, 5)
    // Turned about y, a cylinder standing up points along x.
    const { box } = make(design({ ...post, turn: [0, 90, 0], at: [5, 0, 0] }))
    expect([box.xmin, box.xmax]).toEqual([expect.closeTo(5, 4), expect.closeTo(35, 4)])
  })

  it('turn about z first, so a box can stand on its edge and then lean', () => {
    // A square bar on its edge is √2 wider. Leaning it 90° about x lays its length along -y.
    const { box } = make(design({ type: 'box', id: 'bar', size: [10, 10, 40], turn: [90, 0, 45] }))
    expect([box.xmax, box.zmax, box.ymin]).toEqual([expect.closeTo(Math.SQRT1_2 * 10, 4), expect.closeTo(Math.SQRT1_2 * 10, 4), expect.closeTo(-40, 4)])
  })

  it('say so when they do nothing', () => {
    const away = { type: 'cylinder', id: 'c', diameter: 10, height: 30, at: [100, 0, 0], how: 'cut' }
    expect(make(design(plate, away), ['c']).problems.get('c')).toContain('cuts nothing')
    expect(make(design(plate, { type: 'cylinder', id: 'c', diameter: 5, height: 5 }), ['c']).problems.get('c')).toContain('adds nothing')
    expect(make(design(plate, { type: 'box', id: 'c', size: [100, 100, 100], at: [0, 0, -5], how: 'cut' }), ['c']).problems.get('c')).toContain('cuts everything away')
  })
})

describe('sketches made solid', () => {
  it('pulls an outline up, with a face named after each line', () => {
    const { volume, names } = make(design(rect('s', floor, 0, 0, 20, 10), { type: 'pull', id: 'p', sketch: 's', distance: 5 }))
    expect(volume).toBeCloseTo(1000, 6)
    expect(names).toEqual(['ab', 'bc', 'cd', 'da', 'end', 'start'].map((n) => `p.${n}`))
  })

  it('pulls downwards too, and leaves holes in', () => {
    const s = rect('s', floor, -10, -10, 20, 20)
    s.sketch.points = { ...s.sketch.points, m: [0, 0] } as never
    s.sketch.curves.push({ type: 'circle', id: 'k', c: 'm', r: 4 } as never)
    const { volume, box, names } = make(design(s, { type: 'pull', id: 'p', sketch: 's', distance: -5 }))
    expect(volume).toBeCloseTo((400 - Math.PI * 16) * 5, 5)
    expect(box.zmin).toBeCloseTo(-5, 5)
    expect(names).toContain('p.k')
  })

  it('draws on a face, and cuts right through', () => {
    const { volume } = make(design(plate, rect('s', { face: 'plate.top' }, -5, -5, 10, 10), { type: 'pull', id: 'p', sketch: 's', distance: 1, through: true, how: 'cut' }))
    expect(volume).toBeCloseTo(24000 - 1000, 5)
  })

  it('spins an outline round a line', () => {
    // A ring: 4 by 6, its middle 12 out. Pappus: area times the way its middle travels.
    const steps = [rect('s', { plane: 'front' }, 10, 0, 4, 6), { type: 'spin', id: 'p', sketch: 's', about: 'y' }]
    expect(make(design(...steps)).volume).toBeCloseTo(24 * 2 * Math.PI * 12, 5)
    expect(make(design(steps[0]!, { ...steps[1], degrees: 90 })).volume).toBeCloseTo((24 * 2 * Math.PI * 12) / 4, 5)
    const across = [rect('s', { plane: 'front' }, -2, 0, 14, 6), steps[1]!]
    expect(b.build(design(...across)).problems.get('p')).toContain('goes through the shape')
  })

  it('stands sketches the way they look from the front and the side', () => {
    const front = make(design(rect('s', { plane: 'front' }, 0, 0, 20, 10), { type: 'pull', id: 'p', sketch: 's', distance: 3 })).box
    expect([front.xmax, front.zmax, front.ymin]).toEqual([expect.closeTo(20, 4), expect.closeTo(10, 4), expect.closeTo(-3, 4)])
    const side = make(design(rect('s', { plane: 'side' }, 0, 0, 20, 10), { type: 'pull', id: 'p', sketch: 's', distance: 3 })).box
    expect([side.ymax, side.zmax, side.xmax]).toEqual([expect.closeTo(20, 4), expect.closeTo(10, 4), expect.closeTo(3, 4)])
  })
})

describe('a sketch with several outlines', () => {
  const two = (x: number) => ({ type: 'sketch', id: 's', on: { plane: 'floor' }, sketch: { points: { a: [-15, 0], b: [x, 0] }, curves: [{ type: 'circle', id: 'left', c: 'a', r: 5 }, { type: 'circle', id: 'right', c: 'b', r: 5 }], rules: [] } })
  const rods = (how: string) => ({ type: 'pull', id: 'rods', sketch: 's', distance: 10, how })
  const rod = Math.PI * 25 * 10

  it('keeps the overlap with all of them', () => {
    expect(make(design(plate, two(15), rods('keep'))).volume).toBeCloseTo(2 * rod, 5)
  })

  it('cuts with the ones that reach', () => {
    expect(make(design(plate, two(15), rods('cut'))).volume).toBeCloseTo(24000 - 2 * rod, 5)
    expect(make(design(plate, two(200), rods('cut'))).volume).toBeCloseTo(24000 - rod, 5)
  })
})

describe('holes and edges', () => {
  it('drills the holes that reach, though one misses or is there twice', () => {
    const holes = (...at: number[][]) => ({ type: 'hole', id: 'h', on: 'plate.top', at, diameter: 6 })
    const one = Math.PI * 9 * 10
    expect(make(design(plate, holes([0, 0], [300, 0]))).volume).toBeCloseTo(24000 - one, 5)
    expect(make(design(plate, holes([0, 0], [10, 0], [0, 0]))).volume).toBeCloseTo(24000 - 2 * one, 5)
    expect(b.build(design(plate, holes([300, 0]))).problems.get('h')).toContain('cuts nothing')
  })

  const holes = { type: 'hole', id: 'h', on: 'plate.top', at: [[-20, 0], [20, 0]], diameter: 5 }

  it('drills through, or to a depth', () => {
    expect(make(design(plate, holes)).volume).toBeCloseTo(24000 - 2 * Math.PI * 6.25 * 10, 5)
    const { volume, names } = make(design(plate, { ...holes, depth: 4 }))
    expect(volume).toBeCloseTo(24000 - 2 * Math.PI * 6.25 * 4, 5)
    expect(names).toEqual(expect.arrayContaining(['h.wall-1', 'h.wall-2', 'h.floor-1']))
  })

  it('rounds and bevels one edge', () => {
    const edge = { type: 'round', id: 'r', edges: [['plate.top', 'plate.right']], radius: 3 }
    expect(make(design(plate, edge)).volume).toBeCloseTo(24000 - (9 - (Math.PI * 9) / 4) * 40, 5)
    const bevel = make(design(plate, { ...edge, shape: 'bevel' }))
    expect(bevel.volume).toBeCloseTo(24000 - 4.5 * 40, 5)
    expect(bevel.names).toContain('r.edge-1')
    expect(b.build(design(plate, { ...edge, radius: 30 })).problems.get('r')).toBe('30 mm is too big for that edge. Try less')
  })
})

describe('going back into the history', () => {
  const steps = (width: number) => design(
    { type: 'box', id: 'plate', size: [width, 40, 10] },
    { type: 'hole', id: 'h', on: 'plate.top', at: [[-10, 0]], diameter: 5 },
    { type: 'box', id: 'wall', size: [5, 40, 30], at: [12, 0, 0] },
    { type: 'round', id: 'r', edges: [['plate.left', 'plate.top']], radius: 2 },
  )

  it('follows a changed length, and gives what starting afresh would', () => {
    make(steps(60))
    const changed = make(steps(75.5)).volume
    b = new Builder(k)
    expect(changed).toBeCloseTo(make(steps(75.5)).volume, 9)
    expect(changed).toBeCloseTo(75.5 * 400 + 5 * 40 * 20 - Math.PI * 62.5 - (4 - Math.PI) * 40, 5)
  })

  it('says which step broke, and keeps the rest', () => {
    const d = steps(60)
    // Without the plate's top there is nothing for the hole or the rounded edge to be on.
    d.steps[0] = { ...(d.steps[2] as object), id: 'other' } as never
    const { volume, problems } = make(d, ['h', 'wall', 'r'])
    expect(problems.get('h')).toContain('isn’t there any more')
    expect(volume).toBeCloseTo(5 * 40 * 30, 6)
  })

  it('keeps a face’s name when it is cut, and when two become one', () => {
    const { names, body } = make(design(plate, { type: 'box', id: 'more', size: [60, 40, 10], at: [40, 0, 0] }))
    expect(names).toEqual(expect.arrayContaining(['plate.top', 'more.top', 'more.right', 'plate.left']))
    expect(body.names).toHaveLength(6)
    expect(body.names.find((n) => n.includes('plate.top'))).toContain('more.top')
    // A slot across the middle leaves two pieces of the top. Both are still the top.
    const split = make(design(plate, { type: 'box', id: 'slot', size: [10, 50, 5], at: [0, 0, 5], how: 'cut' }))
    expect(split.body.names.filter((n) => n.includes('plate.top'))).toHaveLength(2)
    expect(split.names).toContain('slot.bottom')
  })

  it('holds onto no more memory after a hundred changes than after ten', { timeout: 100_000 }, () => {
    for (let i = 0; i < 10; i++) b.build(steps(60 + i))
    const before = k.shapeCount
    for (let i = 0; i < 100; i++) b.build(steps(60 + i / 10))
    expect(k.shapeCount).toBeLessThanOrEqual(before)
  })

  it('opens again as the same solid, to nine digits', () => {
    const d = steps(61.234567)
    const [first, com] = [make(d).volume, k.getCenterOfMass(make(d).body.solid)]
    b = new Builder(k)
    const again = make(Design.parse(JSON.parse(JSON.stringify(d))))
    expect(Math.abs(again.volume / first - 1)).toBeLessThan(1e-9)
    expect(Math.abs(k.getCenterOfMass(again.body.solid).x - com.x)).toBeLessThan(1e-9)
  })
})

describe('designs that make no sense', () => {
  it('are refused with a reason', () => {
    const bad = (...steps: object[]) => Design.safeParse({ format: 'roborig.design/1', units: 'mm', id: 'x', name: 'x', steps }).error?.issues.map((i) => i.message).join()
    expect(bad({ type: 'pull', id: 'p', sketch: 's', distance: 4 })).toContain('needs a sketch called "s" before it')
    expect(bad(plate, plate)).toContain('two steps are both called "plate"')
    expect(bad({ type: 'sketch', id: 's', on: floor, sketch: { points: {}, curves: [{ type: 'line', id: 'l', a: 'p', b: 'q' }], rules: [] } })).toContain('no point called "p"')
    expect(Design.safeParse({ ...design(plate), units: 'in' }).success).toBe(false)
  })
})
