import { beforeAll, describe, expect, it } from 'vitest'
import { loadKernel, massOf, meshOf, type OcctKernel, type ShapeHandle } from './kernel.ts'
import { makePart, outline } from './make-part.ts'
import { massOfMesh, type MassProperties } from './solid.ts'

/** A lopsided L of two boxes, in millimetres, so a wrong sign or axis shows up. */
const BOXES = [[[0, 0, 0], [20, 10, 5]], [[0, 0, 5], [5, 10, 30]]] as const

/** The same L worked out by hand: each box about its own centre, then moved to the shared one. */
function byHand(): MassProperties {
  const parts = BOXES.map(([lo, hi]) => {
    const size = [0, 1, 2].map((k) => (hi[k]! - lo[k]!) / 1000)
    return { size, centre: [0, 1, 2].map((k) => (hi[k]! + lo[k]!) / 2000), volume: size[0]! * size[1]! * size[2]! }
  })
  const volume = parts.reduce((sum, p) => sum + p.volume, 0)
  const com = [0, 1, 2].map((k) => parts.reduce((sum, p) => sum + p.volume * p.centre[k]!, 0) / volume) as MassProperties['com']
  const sum = (f: (p: (typeof parts)[number], d: number[]) => number) => parts.reduce((total, p) => total + p.volume * f(p, p.centre.map((c, k) => c - com[k]!)), 0)
  const about = (a: number, b: number) => sum((p, d) => (p.size[a]! ** 2 + p.size[b]! ** 2) / 12 + d[a]! ** 2 + d[b]! ** 2)
  return { volume, com, inertia: [about(1, 2), about(0, 2), about(0, 1), sum((_, d) => -d[0]! * d[1]!), sum((_, d) => -d[0]! * d[2]!), sum((_, d) => -d[1]! * d[2]!)] }
}

function expectSame(got: MassProperties, want: MassProperties) {
  expect(got.volume / want.volume).toBeCloseTo(1, 9)
  got.com.forEach((c, i) => expect(c).toBeCloseTo(want.com[i]!, 9))
  got.inertia.forEach((v, i) => expect(v / want.inertia[0]).toBeCloseTo(want.inertia[i]! / want.inertia[0], 9))
}

let k: OcctKernel
let ell: ShapeHandle
beforeAll(async () => {
  k = await loadKernel()
  const [a, b] = BOXES.map(([lo, hi]) => k.makeBoxFromCorners({ x: lo[0], y: lo[1], z: lo[2] }, { x: hi[0], y: hi[1], z: hi[2] }))
  ell = k.fuse(a!, b!)
})

describe('mass properties', () => {
  it('from the exact solid match a hand calculation, signs included', () => expectSame(massOf(k, ell), byHand()))
  it('from its triangles match too', () => expectSame(massOfMesh(meshOf(k, ell)), byHand()))
  it('refuse a shape that is inside out', () => {
    const { positions, indices } = meshOf(k, ell)
    expect(() => massOfMesh({ positions, indices: indices.toReversed() })).toThrow('no inside')
  })
})

describe('a part made from a solid', () => {
  it('weighs its volume times the density, and carries its own inertia', () => {
    const part = makePart({ id: 'ell', name: 'Ell', material: 'pla', mass: massOf(k, ell), surface: meshOf(k, ell) })
    expect(part.bodies[0]!.mass.value).toBeCloseTo(2250e-9 * 1240, 12)
    expect(part.bodies[0]!.inertia).toHaveLength(6)
  })
  it('keeps to 64 points, all on the shape', () => {
    const points = outline(meshOf(k, k.makeCylinder(10, 5), 0.00001))
    expect(points.length).toBeGreaterThan(20)
    expect(points.length).toBeLessThanOrEqual(64)
    for (const [x, y] of points) expect(Math.hypot(x, y)).toBeLessThanOrEqual(0.01 + 1e-9)
  })
})
