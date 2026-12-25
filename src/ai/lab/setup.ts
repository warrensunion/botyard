// A robot and its task, as files. Nothing here is ever written to.
import { readFileSync } from 'node:fs'
import { join, posix } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ExampleFile, RobotFile, TaskFile } from '../../core/format.ts'

export const REPO = fileURLToPath(new URL('../../..', import.meta.url))
export const BLANK = 'void setup() {\n}\n\nvoid loop() {\n}\n'

export interface Setup {
  /** Folder everything below is relative to. */
  root: string
  robotFile: string
  taskFile: string
  robot: RobotFile
  task: TaskFile
  /** The sketch each board starts with. */
  sketches: Record<string, string>
}

/** `folder` is an example, such as examples/wall-stopper. `sketch` replaces the one that comes with it. */
export function readSetup(folder: string, sketch?: string, root = REPO): Setup {
  const read = (file: string): string => readFileSync(join(root, file), 'utf8')
  const inside = (file: string) => posix.join(folder.replaceAll('\\', '/'), file)
  const robotFile = inside('robot.json')
  const taskFile = `tasks/${ExampleFile.parse(JSON.parse(read(inside('example.json')))).task}.json`
  const robot = RobotFile.parse(JSON.parse(read(robotFile)))
  const sketches = Object.fromEntries(Object.entries(robot.firmware).map(([board, file]) => [board, sketch ?? read(inside(file))]))
  return { root, robotFile, taskFile, robot, task: TaskFile.parse(JSON.parse(read(taskFile))), sketches }
}
