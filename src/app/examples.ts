import { RobotFile, TaskFile } from '../core/format.ts'
import wallTask from '../../tasks/stop-before-wall.json' with { type: 'json' }
import brownOutHex from '../../examples/brown-out/brown-out.hex?raw'
import brownOutSketch from '../../examples/brown-out/brown-out.ino?raw'
import brownOutRobot from '../../examples/brown-out/robot.json' with { type: 'json' }
import wallStopperRobot from '../../examples/wall-stopper/robot.json' with { type: 'json' }
import wallStopperHex from '../../examples/wall-stopper/wall-stopper.hex?raw'
import wallStopperSketch from '../../examples/wall-stopper/wall-stopper.ino?raw'

export interface Example {
  id: string
  name: string
  robot: RobotFile
  task: TaskFile
  /** The board the sketch is for. */
  board: string
  sketch: string
  /** The sketch already compiled, so the example runs without the Arduino toolchain. */
  hex: string
}

const example = (id: string, name: string, robot: unknown, sketch: string, hex: string): Example => {
  const parsed = RobotFile.parse(robot)
  return { id, name, robot: parsed, task: TaskFile.parse(wallTask), board: Object.keys(parsed.firmware)[0]!, sketch: sketch.replaceAll('\r\n', '\n'), hex }
}

export const EXAMPLES: Example[] = [
  example('wall-stopper', 'Wall stopper', wallStopperRobot, wallStopperSketch, wallStopperHex),
  example('brown-out', 'Brown-out', brownOutRobot, brownOutSketch, brownOutHex),
]
