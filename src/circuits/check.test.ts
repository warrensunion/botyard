import { expect, it } from 'vitest'
import { assemble } from '../core/assembly.ts'
import { RobotFile } from '../core/format.ts'
import { LIBRARY } from '../parts/library.ts'
import wallStopper from '../../examples/wall-stopper/robot.json' with { type: 'json' }
import { checkWiring } from './check.ts'

it('finds nothing wrong with the example robot', () => {
  expect(checkWiring(assemble(RobotFile.parse(wallStopper), LIBRARY))).toEqual([])
})

it('names both ends of a shorted battery', () => {
  const robot = RobotFile.parse({ ...wallStopper, wires: [...wallStopper.wires, { from: 'uno.VIN', to: 'uno.GND2' }] })
  expect(checkWiring(assemble(robot, LIBRARY))).toMatchObject([{ severity: 'fault', pins: ['battery.+', 'battery.-'] }])
})
