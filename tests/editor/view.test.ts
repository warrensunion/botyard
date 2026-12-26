// What the page is told about a solid: which triangles are which face, and which edges can be picked.
import { beforeAll, describe, expect, it } from 'vitest'
import { Builder } from '../../src/cad/editor/build.ts'
import { Design } from '../../src/cad/editor/design.ts'
import { STARTS } from '../../src/cad/editor/starts.ts'
import { behind, viewOf } from '../../src/cad/editor/view.ts'
import { finish, measured } from '../../src/cad/import/import.ts'
import { loadKernel, type OcctKernel } from '../../src/cad/kernel.ts'

let k: OcctKernel
beforeAll(async () => {
  k = await loadKernel()
})
const design = (...steps: object[]) => Design.parse({ format: 'roborig.design/1', units: 'mm', id: 'test', name: 'Test', steps })
const plate = { type: 'box', id: 'plate', size: [60, 40, 10] }
const hole = { type: 'hole', id: 'h', on: 'plate.top', at: [[-20, 0]], diameter: 5 }
const see = (d: Design) => {
  const { body, problems } = new Builder(k).build(d)
  expect([...problems]).toEqual([])
  return viewOf(k, body!)
}

describe('what the page draws', () => {
  it('knows which triangles are the top, and where a sketch on it goes', () => {
    const v = see(design(plate, hole))
    const top = v.faces.find((f) => f.names.includes('plate.top'))!
    expect(top.frame).toEqual({ at: [0, 0, 10], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] })
    for (let i = top.start; i < top.start + top.count; i++) expect(v.positions[v.indices[i]! * 3 + 2]).toBeCloseTo(10, 5)
    expect(v.faces.reduce((n, f) => n + f.count, 0)).toBe(v.indices.length)
    expect(v.faces.find((f) => f.names.includes('h.wall'))!.frame).toBeNull()
  })

  it('can name every real edge, and leaves out the seam down a round hole', () => {
    const v = see(design(plate, hole))
    // Twelve round the box and two rims.
    expect(v.edges.filter((e) => e.between)).toHaveLength(14)
    expect(v.edges.filter((e) => !e.between)).toHaveLength(1)
    // Each pair can be handed straight to a rounding step.
    const rim = v.edges.find((e) => e.between?.includes('h.wall') && e.between.includes('plate.top'))!
    expect(new Builder(k).build(design(plate, hole, { type: 'round', id: 'r', edges: [rim.between], radius: 1 })).problems.size).toBe(0)
  })

  it('draws each edge where it is, and nowhere else', () => {
    const long = ({ points: p }: { points: Float32Array }) => {
      let sum = 0
      for (let i = 3; i < p.length; i += 3) sum += Math.hypot(p[i]! - p[i - 3]!, p[i + 1]! - p[i - 2]!, p[i + 2]! - p[i - 1]!)
      return sum
    }
    for (const d of [design(plate), design(plate, hole)]) {
      const rims = d.steps.length === 2 ? 2 * Math.PI * 5 : 0
      expect(see(d).edges.filter((e) => e.between).reduce((s, e) => s + long(e), 0)).toBeCloseTo(4 * (60 + 40 + 10) + rims, 0)
    }
  })

  it('shows what is behind a sketch, flattened onto it', () => {
    const v = see(design(plate))
    const seen = behind(v, { at: [0, 0, 10], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }).flat()
    expect([Math.min(...seen.map((p) => p[0])), Math.max(...seen.map((p) => p[1]))]).toEqual([-30, 20])
  })
})

describe('starting shapes', () => {
  it.each(STARTS.map((s) => [s.name, s] as const))('%s builds with nothing wrong, and becomes a part', async (_, { design: d }) => {
    const { body, problems } = new Builder(k).build(d)
    expect([...problems]).toEqual([])
    const part = await finish(measured(k, k.getSubShapes(body!.solid, 'solid')), 1)
    expect(part.notes).toEqual([])
    expect(part.mass.volume).toBeCloseTo(k.getVolume(body!.solid) * 1e-9, 15)
  })
})
