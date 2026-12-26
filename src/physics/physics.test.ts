import { describe, expect, it } from 'vitest'
import { assemble } from '../core/assembly.ts'
import { PartFile, RobotFile, TaskFile, type Shape } from '../core/format.ts'
import { frictionBetween } from '../core/materials.ts'
import { MujocoEngine, loadEngine } from './mujoco-engine.ts'
import { writeModel } from './mjcf.ts'

const est = (value: number) => ({ value, source: 'estimate', note: 'Test equipment' })
const G = 9.81

/** A heavy stand with two rubber pads that slide towards each other, geared so they move together. Pads meet the block at ±15 mm. */
const clamp = PartFile.parse({
  format: 'roborig.part/1', id: 'clamp', name: 'Clamp', category: 'gripper', summary: 'Test clamp', sources: {},
  bodies: [
    { id: 'stand', mass: est(50), shapes: [{ type: 'box', size: [0.1, 0.3, 0.1], pos: [-0.2, 0, 0.05] }] },
    ...['left', 'right'].map((id, i) => ({
      id, mass: est(0.02), material: 'rubber',
      shapes: [0.125, 0.135].map((z) => ({ type: 'box', size: [0.02, 0.004, 0.01], pos: [0, i ? -0.017 : 0.017, z] })),
    })),
  ],
  joints: [
    { id: 'left', type: 'slide', parent: 'stand', child: 'left', axis: [0, -1, 0] },
    { id: 'right', type: 'slide', parent: 'stand', child: 'right', axis: [0, 1, 0] },
  ],
  gears: [{ joint: 'right', follows: 'left', ratio: 1 }],
})
const box: Shape = { type: 'box', size: [0.03, 0.03, 0.05], pos: [0, 0, 0], quat: [1, 0, 0, 0], color: '#c49a6c', finish: 'plastic', collide: true }
const corners = [-1, 1].flatMap((x) => [-1, 1].flatMap((y) => [-1, 1].map((z): [number, number, number] => [x * 0.015, y * 0.015, z * 0.025])))
const MASS = 0.03

const room = { format: 'roborig.task/1', id: 'hold', title: '', ask: '', timeLimit: 1, start: { pos: [0, 0, 0] }, goals: [{ type: 'moved', atLeast: 1 }] }

async function scene(blockAt: [number, number, number], also: object[] = []) {
  const robot = RobotFile.parse({ format: 'roborig.robot/1', name: 'Clamp', root: 'clamp', parts: { clamp: { part: 'clamp' } }, mounts: [], wires: [] })
  const assembly = assemble(robot, new Map([['clamp', clamp]]))
  const { objects } = TaskFile.parse({ ...room, objects: [{ id: 'block', shape: box, mass: MASS, material: 'wood', pos: blockAt }, ...also] })
  const xml = writeModel(assembly, new Map(), { timestep: 0.001, start: { pos: [0, 0, 0], yaw: 0 }, objects })
  return new MujocoEngine(await loadEngine(), xml, assembly.bodies.map((b) => b.name), objects.map((o) => o.id), ['clamp.left', 'clamp.right'])
}

const heightOf = (e: MujocoEngine, body: string) => {
  const poses = new Float64Array(e.bodies.length * 7)
  e.readPoses(poses)
  return poses[e.bodies.indexOf(body) * 7 + 2]!
}
/** Squeezes with `newtons` on each jaw. The gears share one push between both. */
function squeeze(e: MujocoEngine, newtons: number, seconds: number) {
  for (let i = 0; i < seconds * 1000; i++) {
    e.push('clamp.left', 2 * newtons)
    e.step()
  }
}

describe('contacts', () => {
  it('hold a resting block up with exactly its weight', async () => {
    const e = await scene([0.3, 0, 0.025])
    for (let i = 0; i < 1000; i++) e.step()
    const contacts = e.contacts('block')
    expect(contacts.every((c) => c.other === 'floor')).toBe(true)
    expect(contacts.reduce((sum, c) => sum + c.force[2], 0)).toBeCloseTo(MASS * G, 3)
    expect(e.speed('block')).toBeLessThan(1e-4)
    e.dispose()
  })

  it('squeeze from both sides with the force asked for, through the gears', async () => {
    const e = await scene([0, 0, 0.13])
    squeeze(e, 1, 0.5)
    const from = (jaw: string) => e.contacts('block').filter((c) => c.other === `clamp.${jaw}`).reduce((sum, c) => sum + c.force[1], 0)
    expect(from('left')).toBeCloseTo(-1, 1)
    expect(from('right')).toBeCloseTo(1, 1)
    // Closer than the play in any real gears.
    expect(Math.abs(e.jointPosition('clamp.right') - e.jointPosition('clamp.left'))).toBeLessThan(0.00003)
    e.dispose()
  })
})

describe('grip', () => {
  /** Force per jaw at which friction just equals the block's weight. */
  const needed = (MASS * G) / (2 * frictionBetween('rubber', 'wood').value)

  it('holds a block with a quarter more force than friction needs', async () => {
    const e = await scene([0, 0, 0.13])
    squeeze(e, 1.25 * needed, 2)
    expect(0.13 - heightOf(e, 'block')).toBeLessThan(0.0005)
    e.dispose()
  })

  it('drops it with a fifth less', async () => {
    const e = await scene([0, 0, 0.13])
    squeeze(e, 0.8 * needed, 0.5)
    expect(0.13 - heightOf(e, 'block')).toBeGreaterThan(0.05)
    e.dispose()
  })
})

describe('a mesh made of points', () => {
  it('stands exactly as the same shape made from a box does', async () => {
    const part = (shape: unknown) => PartFile.parse({
      format: 'roborig.part/1', id: 'brick', name: 'Brick', category: 'custom', summary: 'Test shape', sources: {},
      bodies: [{ id: 'body', mass: est(0.1), com: [0, 0, 0], inertia: [3e-5, 3e-5, 2e-5, 0, 0, 0], shapes: [shape] }],
    })
    const heights: number[] = []
    for (const shape of [box, { type: 'mesh', hulls: [corners] }]) {
      const robot = RobotFile.parse({ format: 'roborig.robot/1', name: 'Brick', root: 'brick', parts: { brick: { part: 'brick' } }, mounts: [], wires: [] })
      const assembly = assemble(robot, new Map([['brick', part(shape)]]))
      const e = new MujocoEngine(await loadEngine(), writeModel(assembly, new Map(), { timestep: 0.001, start: { pos: [0, 0, 0.02], yaw: 0 }, objects: [] }), ['brick.body'], [], [])
      for (let i = 0; i < 1000; i++) e.step()
      heights.push(heightOf(e, 'brick.body'))
      e.dispose()
    }
    expect(heights[0]).toBeCloseTo(0.025, 4)
    expect(heights[1]).toBeCloseTo(heights[0]!, 5)
  })
})

describe('things in the world', () => {
  const wedge = [[0, 0], [0.3, 0], [0.3, 0.05]].flatMap(([x, z]) => [-0.1, 0.1].map((y) => [x, y, z]))

  it('weigh what they say, whatever they are made of', async () => {
    const e = await scene([0.3, 0, 0.025], [{ id: 'odd', shape: { type: 'mesh', hulls: [corners] }, mass: 0.2, inertia: [5e-5, 5e-5, 3e-5], pos: [0.5, 0, 0.025] }])
    for (let i = 0; i < 1000; i++) e.step()
    expect(e.contacts('odd').reduce((sum, c) => sum + c.force[2], 0)).toBeCloseTo(0.2 * G, 3)
    e.dispose()
  })

  it('roll down a ramp as fast as a solid ball should', async () => {
    const slope = Math.atan(0.05 / 0.3)
    const r = 0.01
    // Resting on the slope, 20 cm along its base.
    const at = [0.8 - r * Math.sin(slope), 0, (0.2 * 0.05) / 0.3 + r * Math.cos(slope)]
    const ball = (inertia: object) => ({ id: 'ball', shape: { type: 'sphere', radius: r }, mass: 0.03, ...inertia, pos: at })
    const ramp = { id: 'ramp', shape: { type: 'mesh', hulls: [wedge] }, pos: [0.6, 0, 0] }
    const speedAfter = async (inertia: object) => {
      const e = await scene([0.3, 0, 0.025], [ramp, ball(inertia)])
      for (let i = 0; i < 300; i++) e.step()
      const v = e.speed('ball')
      e.dispose()
      return v
    }
    // Rolling without slipping: a = g sin(slope) / (1 + I / m r²), which is 5/7 for a solid ball and 1/2 for a hoop.
    const g = G * Math.sin(slope) * 0.3
    const solid = await speedAfter({})
    expect(solid / ((5 / 7) * g)).toBeGreaterThan(0.97)
    expect(solid / ((5 / 7) * g)).toBeLessThan(1.03)
    const hoop = 0.03 * r * r
    const hollow = await speedAfter({ inertia: [hoop, hoop, hoop] })
    expect(hollow / (g / 2)).toBeGreaterThan(0.97)
    expect(hollow / (g / 2)).toBeLessThan(1.03)
  })
})

describe('surfaces', () => {
  /** A block on a tilted robot plate that says nothing about its material, or on the floor. */
  const slide = async (friction: number, on: 'floor' | 'robot') => {
    const plate = PartFile.parse({
      format: 'roborig.part/1', id: 'plate', name: 'Plate', category: 'structure', summary: 'Test plate', sources: {},
      bodies: [{ id: 'plate', mass: est(50), shapes: [{ type: 'box', size: [1, 1, 0.1], pos: [0, 0, 0.05] }] }],
    })
    const robot = RobotFile.parse({ format: 'roborig.robot/1', name: 'Plate', root: 'plate', parts: { plate: { part: 'plate' } }, mounts: [], wires: [] })
    const assembly = assemble(robot, new Map([['plate', plate]]))
    const { objects } = TaskFile.parse({ ...room, objects: [{ id: 'block', shape: box, mass: MASS, friction, pos: on === 'robot' ? [0, 0, 0.125] : [2, 0, 0.025] }] })
    // A sideways pull of a fifth of gravity, by tilting gravity itself.
    const xml = writeModel(assembly, new Map(), { timestep: 0.001, start: { pos: [0, 0, 0], yaw: 0 }, objects }).replace('<option ', '<option gravity="1.962 0 -9.81" ')
    const e = new MujocoEngine(await loadEngine(), xml, ['plate.plate'], ['block'], [])
    for (let i = 0; i < 500; i++) e.step()
    const speed = e.speed('block')
    e.dispose()
    return speed
  }
  it.each(['floor', 'robot'] as const)('use an object\'s own friction on the %s, not the grippier side\'s', async (on) => {
    // Coulomb: it speeds up at (0.2 - 0.1) g and not at all once friction passes 0.2.
    expect(await slide(0.1, on)).toBeCloseTo(0.1 * G * 0.5, 1)
    expect(await slide(0.3, on)).toBeLessThan(0.01)
  })

  it('send back light by colour, and marks can be seen but not touched', async () => {
    const e = await scene([0.5, 0, 0.025], [
      { id: 'paper', shape: { type: 'box', size: [0.4, 0.4, 0.001], color: '#ffffff', collide: false }, pos: [0.5, 0, 0.001] },
      { id: 'tape', shape: { type: 'box', size: [0.02, 0.4, 0.001], color: '#101010', collide: false }, pos: [0.6, 0, 0.002] },
    ])
    for (let i = 0; i < 300; i++) e.step()
    // The block sits on the floor, as if the paper weren't there.
    expect(heightOf(e, 'block')).toBeCloseTo(0.025, 4)
    const below = (x: number) => e.ray('clamp.stand', [x, 0, 0.2], [0, 0, -1], 1)!
    expect(below(0.55)).toMatchObject({ body: 'paper', shade: 1 })
    expect(below(0.6).body).toBe('tape')
    expect(below(0.6).shade).toBeLessThan(0.01)
    expect(below(1).body).toBe('floor')
    e.dispose()
  })
})
