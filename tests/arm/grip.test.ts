// The gripper holds things by squeezing, and by nothing else.
import { describe, expect, it } from 'vitest'
import { PartFile, RobotFile, TaskFile } from '../../src/core/format.ts'
import { LIBRARY } from '../../src/parts/library.ts'
import { Simulation } from '../../src/sim/simulation.ts'
import { program, readJson } from '../bench.ts'

const G = 9.81
const robot = RobotFile.parse(readJson('examples/pick-up-wood/robot.json'))
const task = TaskFile.parse(readJson('tasks/wood-in-bin.json'))
const gripper = LIBRARY.get('gripper-parallel')!

/** The arm with another gripper or a heavier block. By 3.4 s it has lifted the block and stopped, if it kept hold of it. */
async function lift(mass: number, change: (part: PartFile) => void = () => {}) {
  const part = structuredClone(gripper)
  change(part)
  const objects = task.objects.map((o) => (o.id === 'block' ? { ...o, mass } : o))
  const sim = await Simulation.create({ robot, task: { ...task, objects }, library: new Map([...LIBRARY, [part.id, PartFile.parse(part)]]), programs: { uno: program('tests/firmware/grip-and-lift.hex') }, seed: 0 })
  sim.run(3.4)
  return sim
}
const heightOf = (sim: Simulation, body: string) => {
  const poses = new Float64Array(sim.physics.bodies.length * 7)
  sim.physics.readPoses(poses)
  return poses[sim.physics.bodies.indexOf(body) * 7 + 2]!
}
const lifted = (sim: Simulation) => heightOf(sim, 'block') > 0.1
/** Sets how hard it squeezes. At full strength each jaw presses with 4.2 N, which the test below checks. */
const strength = (part: PartFile, share: number) => {
  part.model!.params.fullPowerError!.value /= share
}
/**
 * At half strength (2.17 N a jaw), friction can carry 2 x 0.6 x 2.17 N = 265 g on rubber and 155 g on bare plastic.
 * 200 g sits between the two.
 */
const HEAVY = 0.2

describe('the gripper', () => {
  it('holds a 30 g block with friction from its two jaws and nothing else', async () => {
    const sim = await lift(0.03)
    expect(lifted(sim)).toBe(true)
    expect(sim.physics.touching('block').sort()).toEqual(['gripper.left', 'gripper.right'])
    const before = heightOf(sim, 'block') - heightOf(sim, 'gripper.left')
    // What the jaws push up with has to be the block's whole weight. If anything else carried it, this would come up short.
    let up = 0
    for (let i = 0; i < 500; i++) {
      sim.step()
      for (const c of sim.physics.contacts('block')) up += c.force[2] / 500
    }
    expect(up / (0.03 * G)).toBeCloseTo(1, 1)
    expect(Math.abs(heightOf(sim, 'block') - heightOf(sim, 'gripper.left') - before)).toBeLessThan(0.0002)
    sim.dispose()
  })

  it('squeezes about as hard as its motor, pinion and racks say it should', async () => {
    const sim = await lift(0.03)
    const p = (name: string) => gripper.model!.params[name]!.value
    const ohms = p('ratedVolts') / p('stallAmps')
    const k = (p('ratedVolts') - p('noLoadAmps') * ohms) / p('noLoadSpeed')
    const efficiency = p('stallTorque') / (k * (p('stallAmps') - p('noLoadAmps')))
    const duty = (Math.abs(sim.probe('gripper.aim') - sim.probe('gripper.angle')) * (Math.PI / 180) - p('deadBand') / p('secondsPerRadian') / 2) / p('fullPowerError')
    // The same torque pushes both racks, on a 10 mm pinion. Friction in the gears and racks can add or take away a little.
    const push = (efficiency * k * ((duty * 5) / ohms)) / 0.01 / 2
    const slack = (efficiency * k * p('noLoadAmps')) / 0.01 / 2 + p('slideFriction')
    const squeeze = Math.hypot(...[0, 1, 2].map((axis) => sim.physics.contacts('block').filter((c) => c.other === 'gripper.left').reduce((sum, c) => sum + c.force[axis]!, 0)))
    expect(Math.abs(squeeze - push)).toBeLessThan(slack + 0.1)
    sim.dispose()
  })

  it('at half strength, lifts 200 g with rubber jaws', async () => {
    const sim = await lift(HEAVY, (part) => strength(part, 1 / 2))
    expect(lifted(sim)).toBe(true)
    sim.dispose()
  })

  it('drops the same block if its jaws are bare plastic', async () => {
    const sim = await lift(HEAVY, (part) => {
      strength(part, 1 / 2)
      for (const b of part.bodies) for (const s of b.shapes) delete s.material
    })
    expect(lifted(sim)).toBe(false)
    sim.dispose()
  })

  it('drops the same block if it squeezes half as hard again', async () => {
    const sim = await lift(HEAVY, (part) => strength(part, 1 / 4))
    expect(lifted(sim)).toBe(false)
    sim.dispose()
  })
})
