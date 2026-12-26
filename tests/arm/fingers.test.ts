// Milestone 5: fingers designed in the Shapes tab pick up something the standard gripper can't.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { Design } from '../../src/cad/editor/design.ts'
import { fingersFrom } from '../../src/cad/editor/shipped.ts'
import type { PartFile } from '../../src/core/format.ts'
import { RobotFile, TaskFile } from '../../src/core/format.ts'
import { LIBRARY } from '../../src/parts/library.ts'
import { Simulation } from '../../src/sim/simulation.ts'
import { program, readJson } from '../bench.ts'

const G = 9.81
const WEIGHT = 0.35 * G
const robot = RobotFile.parse(readJson('examples/pick-up-can/robot.json'))
const task = TaskFile.parse(readJson('tasks/lift-can.json'))
const design = Design.parse(JSON.parse(readFileSync('parts/finger-notched/design.json', 'utf8')))
/** The same finger before its notch was cut. */
const flat: Design = { ...design, steps: design.steps.filter((s) => !('how' in s) || s.how !== 'cut') }
const can = task.objects[0]!

/** With no friction figure for its material, the can's own number counts: half what steel on plastic is taken as. */
const slippery = { ...can, friction: 0.15, material: undefined, shape: { ...can.shape, material: undefined }, more: can.more.map((s) => ({ ...s, material: undefined })) }

async function lift({ on = robot, fingers = [], object = can }: { on?: RobotFile; fingers?: PartFile[]; object?: typeof can }) {
  const sim = await Simulation.create({ robot: on, task: { ...task, objects: [object] }, library: new Map([...LIBRARY, ...fingers.map((f) => [f.id, f] as const)]), programs: { uno: program('examples/pick-up-can/pick-up-can.hex') }, seed: 0 })
  while (sim.goalReport.outcome === 'running' && sim.now < 5.5) sim.run(0.1)
  return sim
}

/** How hard one body presses on the can, in newtons. */
const squeeze = (sim: Simulation, by: string) => Math.hypot(...[0, 1, 2].map((axis) => sim.physics.contacts('can').filter((c) => c.other === by).reduce((sum, c) => sum + c.force[axis]!, 0)))

describe('fingers made in the Shapes tab', () => {
  it('are what their design says they are', async () => {
    for (const made of await fingersFrom(design)) expect(LIBRARY.get(made.id)).toEqual(made)
  })

  it('lift a can by the notch, with nothing else touching it', async () => {
    const sim = await lift({})
    expect(sim.goalReport.outcome, sim.goalReport.reason).toBe('passed')
    expect(sim.physics.touching('can').sort()).toEqual(['left.body', 'right.body'])
    let up = 0
    for (let i = 0; i < 500; i++) {
      sim.step()
      for (const c of sim.physics.contacts('can')) up += c.force[2] / 500
    }
    expect(up / WEIGHT).toBeCloseTo(1, 1)
    // Well short of the 11 N it can manage, so the motor isn't stalled.
    expect(squeeze(sim, 'left.body')).toBeLessThan(8)
    sim.dispose()
  })

  it('still lift it with half the friction, because the notch reaches under it', async () => {
    const sim = await lift({ object: slippery })
    expect(sim.goalReport.outcome, sim.goalReport.reason).toBe('passed')
    sim.dispose()
  })

  it('need twice the squeeze to hold it without the notch', async () => {
    const [notched, plain] = [await lift({}), await lift({ fingers: await fingersFrom(flat) })]
    for (const sim of [notched, plain]) expect(sim.goalReport.outcome, sim.goalReport.reason).toBe('passed')
    expect(squeeze(plain, 'left.body') / squeeze(notched, 'left.body')).toBeGreaterThan(2)
    for (const sim of [notched, plain]) sim.dispose()
  })

  it('drop a slippery one without the notch, though they squeeze it harder', async () => {
    const sim = await lift({ fingers: await fingersFrom(flat), object: slippery })
    expect(sim.goalReport.outcome).not.toBe('passed')
    // The flat faces meet the can sooner, so the same sketch squeezes until the motor stalls. That still isn't enough:
    // friction carries at most twice 0.15 times this, and the can weighs 3.4 N.
    expect(squeeze(sim, 'left.body')).toBeGreaterThan(10)
    expect(2 * 0.15 * squeeze(sim, 'left.body')).toBeLessThan(WEIGHT)
    sim.dispose()
  })
})

describe('the standard gripper', () => {
  it('doesn’t open wide enough for the can', async () => {
    const gripper = LIBRARY.get('gripper-parallel')!
    const pads = ['left', 'right'].map((id) => gripper.bodies.find((b) => b.id === id)!.shapes.at(-1)!)
    const between = Math.abs(pads[0]!.pos[1] - pads[1]!.pos[1]) - 0.002
    const shaft = gripper.joints.find((j) => j.id === 'shaft')!
    const widest = between + 2 * shaft.range![1] * gripper.gears![0]!.ratio
    expect(widest).toBeCloseTo(0.0634, 4)
    expect(widest).toBeLessThan(2 * (can.shape as { radius: number }).radius)

    const { left: _, right: __, ...parts } = robot.parts
    const standard = { ...robot, parts: { ...parts, gripper: { part: 'gripper-parallel' } }, mounts: robot.mounts.filter((m) => !/^(left|right)\./.test(m.port)) }
    const sim = await lift({ on: standard })
    expect(sim.goalReport.outcome).not.toBe('passed')
    sim.dispose()
  })
})
