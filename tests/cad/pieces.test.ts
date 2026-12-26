// What imported parts collide with: few enough pieces, close enough to the real surface, and holes that stay holes.
import { beforeAll, describe, expect, it } from 'vitest'
import { finish, openFile, type Imported } from '../../src/cad/import/import.ts'
import { loadKernel, meshOf, type OcctKernel, type ShapeHandle } from '../../src/cad/kernel.ts'
import { makePart } from '../../src/cad/make-part.ts'
import { TaskFile, type PartFile, type Vec3 } from '../../src/core/format.ts'
import { Simulation } from '../../src/sim/simulation.ts'
import { PARTS, binaryStl, busyPlate, plate, plateWithHole } from './shapes.ts'

let k: OcctKernel
beforeAll(async () => {
  k = await loadKernel()
})
const imported = async (shape: ShapeHandle, kind: 'step' | 'stl' = 'step', options = {}) => {
  const bytes = kind === 'step' ? new TextEncoder().encode(k.exportStep(shape)) : binaryStl(meshOf(k, shape, 2e-5, 0.1))
  const opened = await openFile(`a.${kind}`, bytes)
  return finish(opened, opened.metresPerUnit ?? 1e-3, {}, options)
}

describe('collision pieces', () => {
  it.each(Object.entries(PARTS))('%s', async (_, { make, most, gap }) => {
    for (const kind of ['step', 'stl'] as const) {
      const { collision } = await imported(make(k), kind)
      expect(collision.hulls.length).toBeGreaterThan(0)
      expect(collision.hulls.length).toBeLessThanOrEqual(most)
      expect(collision.gap * 1000).toBeLessThan(gap)
      for (const hull of collision.hulls) expect(hull.length).toBeLessThanOrEqual(64)
    }
  })
  it('knows a plain box, cylinder and ball when it sees one', async () => {
    const simple = await Promise.all(['box', 'cylinder', 'ball'].map(async (n) => (await imported(PARTS[n]!.make(k))).collision.simple))
    expect(simple[0]).toMatchObject({ type: 'box', pos: [0, 0, 0.005] })
    expect([...(simple[0] as { size: number[] }).size].sort((a, b) => a - b).map((v) => +v.toFixed(6))).toEqual([0.01, 0.04, 0.06])
    expect(simple[1]).toMatchObject({ type: 'cylinder' })
    expect((simple[1] as { radius: number }).radius).toBeCloseTo(0.01, 4)
    expect(simple[2]).toMatchObject({ type: 'sphere' })
  })
  it('says which holes it left out, and can be told to keep them', async () => {
    expect((await imported(PARTS.bracket!.make(k))).collision.filled.map((d) => +(d * 1000).toFixed(1))).toEqual([3.2, 3.2, 3.2, 3.2])
    const kept = (await imported(PARTS.countersunk!.make(k), 'step', { smallest: 0 })).collision
    expect(kept.filled).toEqual([])
    expect(kept.hulls.length).toBeGreaterThan(8)
  })
  it('gives up on detail, not on time, when a part has far too much', async () => {
    const opened = await openFile('a.step', new TextEncoder().encode(k.exportStep(busyPlate(k))))
    const before = process.cpuUsage()
    const { collision, features, surface } = await finish(opened, 1)
    const { user, system } = process.cpuUsage(before)
    expect((user + system) / 1e6).toBeLessThan(15)
    expect(collision.hulls.length).toBeLessThanOrEqual(32)
    // One big wrapping would fill space 17 mm from anything real. This fills some between the posts, and says so.
    expect(collision.gap * 1000).toBeLessThan(11)
    expect(collision.blocked).toBeCloseTo(collision.gap * 2, 6)
    expect(surface.indices.length / 3).toBeLessThanOrEqual(20_000)
    // Its surface is thinned for the screen, and its holes can still be picked: 96 below, 48 and 48 countersinks above.
    expect(features.holes.filter((h) => h.normal[2] < -0.9)).toHaveLength(96)
    expect(features.holes.filter((h) => h.normal[2] > 0.9 && h.radius > 0.003)).toHaveLength(48)
  })
})

describe('faces and holes', () => {
  it.each(['step', 'stl'] as const)('finds them in a drilled bracket from %s', async (kind) => {
    const { features } = await imported(PARTS.bracket!.make(k), kind)
    expect(features.faces).toHaveLength(8)
    const holes = features.holes.filter((h) => h.normal[2] > 0.9)
    expect(holes.map((h) => +(h.radius * 2000).toFixed(1)).sort((a, b) => a - b)).toEqual([3.2, 3.2, 10])
    const big = holes.find((h) => h.radius > 0.004)!
    expect(big.through).toBe(true)
    expect(big.depth * 1000).toBeCloseTo(3, 3)
    big.pos.forEach((v, i) => expect(v * 1000).toBeCloseTo([15, 15, 3][i]!, 3))
  })
  it('does not take a post for a hole', async () => {
    const { features } = await imported(PARTS.boss!.make(k))
    expect(features.holes.map((h) => +(h.radius * 1000).toFixed(2))).toEqual([5, 5])
  })
})

/** Drops a wooden peg from just above a plate that lies on the floor, and gives how high its middle ends up, in millimetres. */
async function dropPeg(collision: Imported, diameter: number): Promise<number> {
  const part: PartFile = makePart({ id: 'plate', name: 'Plate', material: 'steel', mass: collision.mass, surface: collision.surface, hulls: collision.collision.hulls, simple: collision.collision.simple })
  const pos: Vec3 = [0, 0, 0.034]
  const task = TaskFile.parse({
    format: 'botyard.task/1', id: 'peg', title: 'Peg', ask: 'Fall', start: { pos: [0, 0, 0] }, timeLimit: 10, goals: [{ type: 'moved', atLeast: 100 }],
    objects: [{ id: 'peg', shape: { type: 'cylinder', radius: diameter / 2000, length: 0.04 }, pos, mass: 0.006, material: 'wood' }],
  })
  const sim = await Simulation.create({
    robot: { format: 'botyard.robot/1', name: 'Plate', root: 'plate', parts: { plate: { part: 'plate' } }, mounts: [], wires: [], firmware: {} },
    task, library: new Map([['plate', part]]), programs: {}, seed: 0,
  })
  sim.run(1)
  const poses = new Float64Array(sim.physics.bodies.length * 7)
  sim.physics.readPoses(poses)
  sim.dispose()
  return poses[sim.physics.bodies.indexOf('peg') * 7 + 2]! * 1000
}

describe('a peg over a plate 10 mm thick', () => {
  // The peg is 40 mm long, so its middle ends at 20 mm on the floor, or 30 mm on top of the plate.
  it.each(['step', 'stl'] as const)('drops through a 16 mm hole, from %s', async (kind) => expect(await dropPeg(await imported(plateWithHole(k), kind), 15.8)).toBeCloseTo(20, 0))
  it('does not drop through when the hole is filled', async () => expect(await dropPeg(await imported(plate(k)), 15.8)).toBeCloseTo(30, 0))
  // A near miss overlaps the rim by a fifth of a millimetre a side, and soft contacts let it settle about half a millimetre.
  it.each([16.4, 18])('does not drop through when it is wider than the hole, at %d mm', async (d) => expect(await dropPeg(await imported(plateWithHole(k)), d)).toBeGreaterThan(29.3))
})
