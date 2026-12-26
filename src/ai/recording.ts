// A saved conversation between a model and the tools, which can be played back for nothing.
import type { ChatEvent } from './chat/model.ts'

export interface Recording {
  format: 'roborig.recording/1'
  title: string
  /** What the person asked for. */
  ask: string
  /** Folder name in examples/, for the robot and its task. */
  example: string
  /** Who played it, and how, so nobody takes it for something it isn't. */
  made: string
  events: ChatEvent[]
  /** What was on each board in each run, so a run can be replayed without a compiler. The seed is in the `run` call. */
  programs: Record<string, Record<string, { source: string; hex: string }>>
}
