// The whole of milestone 2: the shipped sketch finds a block it wasn't told about and puts it in the bin.
import { expect, it } from 'vitest'
import { RobotFile, TaskFile } from '../../src/core/format.ts'
import { LIBRARY } from '../../src/parts/library.ts'
import { Simulation } from '../../src/sim/simulation.ts'
import { program, readJson } from '../bench.ts'

const robot = RobotFile.parse(readJson('examples/pick-up-wood/robot.json'))
const task = TaskFile.parse(readJson('tasks/wood-in-bin.json'))

it('finds the block with a sensor that misses some echoes, carries it by friction and drops it in the bin', async () => {
  const sim = await Simulation.create({ robot, task, library: LIBRARY, programs: { uno: program('examples/pick-up-wood/pick-up-wood.hex') }, seed: 1 })
  // Real sensors miss an echo now and then, so every fifth ping here comes back empty.
  const ray = sim.physics.ray.bind(sim.physics)
  let pings = 0
  let at = -1
  sim.physics.ray = (...args) => {
    if (sim.now !== at) pings++
    at = sim.now
    return pings % 5 === 0 ? null : ray(...args)
  }
  const [x, y] = sim.task.objects.find((o) => o.id === 'block')!.pos
  let said = ''
  const carriedBy = new Set<string>()
  while (sim.goalReport.outcome === 'running') {
    sim.run(0.1)
    said += sim.takeSerial()
    const touching = sim.physics.touching('block')
    if (!touching.includes('floor') && !touching.includes('bin')) for (const t of touching) carriedBy.add(t)
  }
  expect(sim.goalReport.outcome, sim.goalReport.reason).toBe('passed')
  // In the air, only the two jaws ever touch it.
  expect([...carriedBy].sort()).toEqual(['gripper.left', 'gripper.right'])
  const [, angle, reach] = /Block at (-?[\d.]+) degrees, ([\d.]+) mm/.exec(said)!.map(Number)
  expect(Math.abs(angle! - (Math.atan2(y, x) * 180) / Math.PI)).toBeLessThan(2)
  expect(Math.abs(reach! - Math.hypot(x, y) * 1000)).toBeLessThan(5)
  expect(sim.events.filter((e) => e.severity !== 'info')).toEqual([])
  sim.dispose()
}, 180_000)
