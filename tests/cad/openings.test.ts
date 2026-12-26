// Whatever is open on the real part has to stay open, or the person has to be told. Checked with three's convex hulls, not our own.
import { Vector3 } from 'three'
import { ConvexHull } from 'three/addons/math/ConvexHull.js'
import { beforeAll, describe, expect, it } from 'vitest'
import { finish, openFile, type Imported } from '../../src/cad/import/import.ts'
import { loadKernel, meshOf, type OcctKernel, type ShapeHandle } from '../../src/cad/kernel.ts'
import type { Vec3 } from '../../src/core/format.ts'
import { bar, binaryStl, box, ell, post } from './shapes.ts'

let k: OcctKernel
beforeAll(async () => {
  k = await loadKernel()
})

async function imported(shape: ShapeHandle, kind: 'step' | 'stl' = 'step', options = {}): Promise<Imported> {
  const opened = await openFile(`a.${kind}`, kind === 'step' ? new TextEncoder().encode(k.exportStep(shape)) : binaryStl(meshOf(k, shape, 2e-5, 0.1)))
  return finish(opened, opened.metresPerUnit ?? 1e-3, {}, options)
}

/** Share of the points in a rod that are inside something it would hit. Millimetres. */
function blocked({ collision }: Imported, from: Vec3, to: Vec3, radius: number): number {
  const hulls = collision.hulls.map((h) => new ConvexHull().setFromPoints(h.map((p) => new Vector3(...p).multiplyScalar(1000))))
  const [a, b] = [new Vector3(...from), new Vector3(...to)]
  const way = b.clone().sub(a).normalize()
  const u = new Vector3(Math.abs(way.x) < 0.9 ? 1 : 0, Math.abs(way.x) < 0.9 ? 0 : 1, 0).cross(way).normalize()
  const v = way.clone().cross(u)
  let [hit, total] = [0, 0]
  for (let s = 0; s <= 20; s++) for (const r of [0, 0.5, 1]) for (let i = 0; i < 16; i++) {
    const turn = (i * Math.PI) / 8
    const p = a.clone().lerp(b, s / 20).addScaledVector(u, r * radius * Math.cos(turn)).addScaledVector(v, r * radius * Math.sin(turn))
    total++
    if (hulls.some((h) => h.faces.every((f) => f.normal.dot(p) - f.constant < -0.02))) hit++
  }
  return hit / total
}
const lone = (shape: ShapeHandle) => k.getSubShapes(shape, 'solid')[0]!
const slot = (x: number, y: number, r: number, w: number, l: number, h: number) => k.fuse(post(k, x, y, -1, r, h + 2), box(k, [x - w / 2, y, -1], [x + w / 2, y + l, h + 1]))

describe('openings stay open', () => {
  it.each(['step', 'stl'] as const)('one small hole in a big plate, from %s', async (kind) => {
    const got = await imported(k.cut(box(k, [-100, -100, 0], [100, 100, 5]), post(k, 30, 0, -1, 7, 7)), kind)
    expect(got.collision.simple).toBeNull()
    expect(blocked(got, [30, 0, -1], [30, 0, 6], 6.8)).toBe(0)
    expect(got.collision.blocked).toBe(0)
  })
  it('a small square window in a big plate', async () => {
    const got = await imported(k.cut(box(k, [-100, -100, 0], [100, 100, 5]), box(k, [10, 10, -1], [22, 22, 6])))
    expect(got.collision.simple).toBeNull()
    expect(blocked(got, [16, 16, -1], [16, 16, 6], 5.9)).toBe(0)
  })
  it.each(['step', 'stl'] as const)('a round hole beside keyholes, from %s', async (kind) => {
    const got = await imported(k.cutAll(box(k, [0, 0, 0], [100, 50, 4]), [slot(20, 18, 5, 5, 14, 4), slot(80, 18, 5, 5, 14, 4), post(k, 50, 25, -1, 4, 6)]), kind)
    expect(blocked(got, [50, 25, -1], [50, 25, 5], 3.9)).toBe(0)
    for (const x of [20, 80]) {
      // The curve of a keyhole is cut coarsely, so allow it a little.
      expect(blocked(got, [x, 18, -1], [x, 18, 5], 4.4)).toBe(0)
      expect(blocked(got, [x, 29, -1], [x, 29, 5], 2.3)).toBe(0)
    }
    expect(got.collision.blocked).toBe(0)
  })
  it.each(['step', 'stl'] as const)('a bore with a set screw hole running into it, from %s', async (kind) => {
    const got = await imported(k.cutAll(box(k, [-15, -15, 0], [15, 15, 20]), [post(k, 0, 0, -1, 5, 22), bar(k, 0, 0, 10, 1.5, 20)]), kind)
    expect(blocked(got, [0, 0, -1], [0, 0, 21], 4.9)).toBe(0)
    expect(got.collision.filled.map((d) => +(d * 1000).toFixed(1))).toEqual([3])
  })
  describe('one ordinary hole in a part with walls, however big the part is', () => {
    /** An open box with 3 mm walls. */
    const tray = () => k.cut(box(k, [0, 0, 0], [100, 70, 40]), box(k, [3, 3, 3], [97, 67, 41]))
    const barY = (x: number, y: number, z: number, r: number, h: number) => k.transform(k.makeCylinder(r, h), [1, 0, 0, x, 0, 0, 1, y, 0, 1, 0, z])
    it('a cable hole in a box', async () => {
      const got = await imported(k.cut(tray(), bar(k, -1, 35, 20, 4, 5)))
      expect(blocked(got, [-1, 35, 20], [4, 35, 20], 3.9)).toBe(0)
      expect(got.collision.blocked).toBe(0)
    })
    it('and in all four of its walls', async () => {
      const got = await imported(k.cutAll(tray(), [bar(k, -1, 35, 20, 4, 102), barY(50, -1, 20, 4, 72)]))
      expect(blocked(got, [-1, 35, 20], [101, 35, 20], 3.9)).toBe(0)
      expect(blocked(got, [50, -1, 20], [50, 71, 20], 3.9)).toBe(0)
      expect(got.collision.blocked).toBe(0)
      expect(got.collision.hulls.length).toBeLessThanOrEqual(32)
    })
    it('in the foot of a bracket', async () => {
      const got = await imported(k.cut(lone(k.fuse(box(k, [0, 0, 0], [100, 60, 5]), box(k, [0, 0, 0], [5, 60, 60]))), post(k, 60, 30, -1, 3.5, 7)))
      expect(blocked(got, [60, 30, -1], [60, 30, 6], 3.4)).toBe(0)
      expect(got.collision.blocked).toBe(0)
    })
    it('in a deck with raised edges', async () => {
      const deck = lone(k.fuse(lone(k.fuse(box(k, [0, 0, 0], [150, 100, 4]), box(k, [0, 0, 0], [150, 4, 20]))), box(k, [0, 96, 0], [150, 100, 20])))
      const got = await imported(k.cut(deck, post(k, 75, 50, -1, 4, 6)))
      expect(blocked(got, [75, 50, -1], [75, 50, 5], 3.9)).toBe(0)
      expect(got.collision.blocked).toBe(0)
    })
    it('and the middle of a plain ring', async () => {
      const got = await imported(k.makeTorus(15, 4))
      expect(blocked(got, [0, 0, -4], [0, 0, 4], 10)).toBe(0)
      expect(got.collision.blocked).toBe(0)
    })
  })
  it('nothing reaches across a channel from one wall to the other', async () => {
    const walls = lone(k.fuse(k.fuse(box(k, [0, 0, 0], [61, 71, 8]), box(k, [0, 0, 0], [6, 71, 49])), box(k, [55, 0, 0], [61, 71, 49])))
    const got = await imported(k.cutAll(walls, [post(k, 39, 10, -1, 6, 10), post(k, 15, 27, -1, 8, 10), post(k, 23, 37, -1, 3, 10), bar(k, -1, 14.1, 36, 3.1, 63), bar(k, -1, 21, 32, 3.6, 63)]))
    for (const x of [15, 23, 30, 39, 46]) expect(blocked(got, [x, 1, 30], [x, 70, 30], 7), `x = ${x}`).toBe(0)
    expect(got.collision.blocked * 1000).toBeLessThan(8)
  })
  it('and a slot stays about as narrow as it is', async () => {
    const got = await imported(k.cut(box(k, [0, 0, 0], [60, 50, 4]), slot(30, 18, 5, 5, 14, 4)))
    expect(blocked(got, [30, 29, -1], [30, 29, 5], 2.4)).toBe(0)
    // The metal either side of it, half a millimetre in.
    for (const x of [27, 33]) expect(blocked(got, [x, 25, 1], [x, 31, 3], 0.01)).toBe(1)
  })
  it('a hole of exactly the size that may be filled below', async () => {
    const got = await imported(k.cut(k.makeCylinder(11, 10), post(k, 0, 0, -1, 3, 12)))
    expect(blocked(got, [0, 0, -1], [0, 0, 11], 2.9)).toBe(0)
  })
  it('keeps random plates open where their holes run into each other, or says it could not', async () => {
    let seed = 7
    const random = (from: number, to: number) => from + (to - from) * ((seed = (seed * 16807) % 2147483647) / 2147483647)
    for (let i = 0; i < 10; i++) {
      const holes = Array.from({ length: 4 }, () => ({ x: random(20, 80), y: random(20, 60), r: random(4, 9) }))
      const got = await imported(k.cutAll(box(k, [0, 0, 0], [100, 80, 5]), holes.map((h) => post(k, h.x, h.y, -1, h.r, 7))))
      const worst = Math.max(...holes.map((h) => blocked(got, [h.x, h.y, 1], [h.x, h.y, 4], h.r * 0.85)))
      if (!got.collision.blocked) expect(worst, JSON.stringify(holes)).toBe(0)
    }
  })
})

describe('says how far out the pieces are', () => {
  it('when there are too many windows to leave open', async () => {
    const windows = Array.from({ length: 64 }, (_, i) => box(k, [5 + (i % 8) * 12, 5 + Math.floor(i / 8) * 12, -1], [14 + (i % 8) * 12, 14 + Math.floor(i / 8) * 12, 4]))
    const { collision } = await imported(k.cutAll(box(k, [0, 0, 0], [104, 104, 3]), windows))
    expect(collision.hulls.length).toBeLessThanOrEqual(32)
    // The middle of a 9 mm window is 4.5 mm from anything real.
    expect(collision.gap * 1000).toBeGreaterThan(4)
    expect(collision.gap * 1000).toBeLessThan(5)
    expect(collision.blocked * 1000).toBeGreaterThan(8)
    expect(collision.filled).toEqual([])
  })
  it('when round holes over the limit had to be filled, without calling them small', async () => {
    const { collision } = await imported(k.cutAll(box(k, [0, 0, 0], [140, 140, 4]), Array.from({ length: 81 }, (_, i) => post(k, 10 + (i % 9) * 15, 10 + Math.floor(i / 9) * 15, -1, 4, 6))))
    expect(collision.filled).toEqual([])
    expect(collision.blocked * 1000).toBeGreaterThan(7)
  })
  it('and not that a pointed drill hole is far out, when it is not', async () => {
    const drilled = [[15, 15], [30, 15]].flatMap(([x, y]) => [post(k, x!, y!, 5, 2, 10), k.translate(k.makeCone(0, 2, 1.2), x!, y!, 3.8)])
    const thick = k.fuse(box(k, [0, 0, 0], [40, 30, 10]), box(k, [0, 0, 0], [10, 30, 25]))
    const { collision } = await imported(k.cutAll(k.getSubShapes(thick, 'solid')[0]!, drilled))
    expect(collision.gap * 1000).toBeLessThan(1)
    expect(collision.blocked).toBe(0)
  })
  it('and nothing of a hollow that is sealed, because nothing could get in', async () => {
    const { collision, mass } = await imported(k.cut(box(k, [0, 0, 0], [40, 40, 40]), box(k, [10, 10, 10], [30, 30, 30])))
    expect(mass.volume * 1e9).toBeCloseTo(56000, 3)
    expect(collision).toMatchObject({ simple: { type: 'box' }, blocked: 0 })
    expect(collision.hulls).toHaveLength(1)
  })
  it('an L-bracket exactly', async () => expect((await imported(ell(k))).collision).toMatchObject({ blocked: 0, filled: [] }))
})
