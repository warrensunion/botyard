// Gears made here, turned against each other by geometry alone: how far one tooth can go before it meets the other.
import { beforeAll, describe, expect, it } from 'vitest'
import { Builder } from '../../src/cad/editor/build.ts'
import { Design, type Point } from '../../src/cad/editor/design.ts'
import { circlesOf, gearOutline } from '../../src/cad/editor/gear.ts'
import { inside } from '../../src/cad/editor/outline.ts'
import { loadKernel, type OcctKernel } from '../../src/cad/kernel.ts'

const placed = (outline: Point[], turn: number, x = 0): Point[] => outline.map(([px, py]) => [x + px * Math.cos(turn) - py * Math.sin(turn), px * Math.sin(turn) + py * Math.cos(turn)])
/** Points on each flank. */
const POINTS = 24
const overlap = (a: Point[], b: Point[]) => a.some((p) => inside(b, p)) || b.some((p) => inside(a, p))

/** Turns the first gear, and follows how far the second has to turn to keep out of its way. */
function follow(a: { teeth: number; module: number }, b: { teeth: number; module: number }, steps: number) {
  const teethOf = (g: typeof a) => {
    const outline = gearOutline(g, POINTS)
    return Array.from({ length: g.teeth }, (_, i) => outline.slice(i * outline.length / g.teeth, (i + 1) * outline.length / g.teeth))
  }
  const [pa, pb] = [teethOf(a), teethOf(b)]
  const pitch = circlesOf(a).pitch
  const apart = pitch + circlesOf(b).pitch
  /** Only the few teeth near where they meet matter. */
  const near = (teeth: Point[][], turn: number, x: number) => teeth.map((o) => placed(o, turn, x)).filter((o) => o.some(([px, py]) => Math.hypot(px - pitch, py) < 4 * a.module))
  const clash = (ta: number, tb: number) => {
    const [first, second] = [near(pa, ta, 0), near(pb, tb, apart)]
    return first.some((p) => second.some((q) => overlap(p, q)))
  }
  // Start with a tooth of one facing a gap of the other.
  let tb = Math.PI + Math.PI / b.teeth
  if (clash(0, tb)) throw new Error('They overlap before they turn')
  const out: number[] = []
  for (let i = 0; i <= steps; i++) {
    const ta = (i * 2 * Math.PI) / a.teeth / 20
    // The first gear turns anticlockwise, so it pushes the second clockwise. Find where they only just touch.
    let [free, stuck] = [tb - 0.2 / b.teeth, tb + 0.2 / b.teeth]
    while (clash(ta, free)) free -= 0.05 / b.teeth
    while (!clash(ta, stuck)) stuck += 0.05 / b.teeth
    for (let n = 0; n < 22; n++) {
      const mid = (free + stuck) / 2
      if (clash(ta, mid)) stuck = mid
      else free = mid
    }
    tb = free
    out.push(tb)
  }
  return out
}

describe('gears', () => {
  it('turn together at the ratio of their teeth, to within 0.5%', () => {
    const [a, b] = [{ teeth: 20, module: 1 }, { teeth: 30, module: 1 }]
    const steps = 24
    const angles = follow(a, b, steps)
    const each = (2 * Math.PI) / a.teeth / 20
    const ratio = (angles[0]! - angles[steps]!) / (each * steps)
    expect(Math.abs(ratio / (20 / 30) - 1)).toBeLessThan(0.005)
    // Not only on average: over any quarter of a tooth the second gear is within 0.5% of where it should be.
    const pitch = (2 * Math.PI) / b.teeth
    angles.forEach((t, i) => expect(Math.abs(angles[0]! - t - i * each * (20 / 30)) / pitch).toBeLessThan(0.005))
  })

  it('don’t overlap at the right distance, and do if pushed 0.5 mm closer', () => {
    const [a, b] = [gearOutline({ teeth: 20, module: 1 }), gearOutline({ teeth: 30, module: 1 })]
    expect(overlap(a, placed(b, Math.PI + Math.PI / 30, 25))).toBe(false)
    expect(overlap(a, placed(b, Math.PI + Math.PI / 30, 24.5))).toBe(true)
  })
})

describe('gears as solids', () => {
  let k: OcctKernel
  beforeAll(async () => {
    k = await loadKernel()
  })
  const gear = (over: object) => {
    const { body, problems } = new Builder(k).build(Design.parse({ format: 'roborig.design/1', units: 'mm', id: 'g', name: 'g', steps: [{ type: 'gear', id: 'g', teeth: 20, module: 1, width: 6, bore: 5, ...over }] }))
    return { body, problem: problems.get('g') }
  }
  const area = (o: Point[]) => Math.abs(o.reduce((sum, [x, y], i) => sum + x * o[(i + 1) % o.length]![1] - y * o[(i + 1) % o.length]![0], 0)) / 2

  it.each([[20, 1], [30, 1], [12, 2], [50, 0.5], [60, 1]])('%i teeth of module %d make the shape the outline says', (teeth, module) => {
    const { body } = gear({ teeth, module, bore: 0 })
    // The outline has straight tips and roots where the solid has arcs, so they differ a little.
    expect(Math.abs(k.getVolume(body!.solid) / (6 * area(gearOutline({ teeth, module }))) - 1)).toBeLessThan(0.01)
    const b = k.getBoundingBox(body!.solid)
    expect(b.xmax).toBeCloseTo(circlesOf({ teeth, module }).tip, 2)
  })

  it('have a bore, and refuse one that leaves no metal', () => {
    const [plain, bored] = [gear({ bore: 0 }), gear({})]
    expect(k.getVolume(plain.body!.solid) - k.getVolume(bored.body!.solid)).toBeCloseTo(Math.PI * 6.25 * 6, 4)
    expect(bored.body!.names.flat()).toEqual(expect.arrayContaining(['g.top', 'g.bottom', 'g.bore', 'g.teeth']))
    expect(gear({ bore: 17 }).problem).toContain('leaves no metal')
  })
})
