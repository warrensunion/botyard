// What the app gives a panel, and what a panel gives the app. Import, Shapes and AI each plug in through this.
import type { ComponentType } from 'react'
import type { PartLibrary } from '../core/assembly.ts'
import type { PartFile, RobotFile, TaskFile } from '../core/format.ts'
import type { GoalReport } from '../sim/goals.ts'
import type { SimEvent } from '../sim/simulation.ts'

export interface BenchState {
  readonly robot: RobotFile
  /** Every part that can be used right now, the person's own included. */
  readonly library: PartLibrary
  readonly example: { readonly task: TaskFile; /** Which part runs the sketch. */ readonly board: string }
  readonly sketch: string
  readonly phase: 'loading' | 'ready' | 'failed'
  readonly playing: boolean
  readonly time: number
  readonly goal: GoalReport | null
  readonly events: readonly SimEvent[]
  readonly serial: string
}

export interface BenchApi {
  /** Both are safe to hand straight to React's useSyncExternalStore. */
  readonly subscribe: (listener: () => void) => () => void
  readonly get: () => BenchState
  /** Puts a changed robot on the bench, back at the start. */
  setRobot(robot: RobotFile): void
  /** Adds a part to the library, or replaces one of the person's own. Shipped parts can't be replaced. */
  addPart(part: PartFile): void
  edit(sketch: string): void
  upload(): Promise<void>
  toggle(): void
  restart(): void
}

export interface PanelProps { bench: BenchApi }

export interface Panel {
  id: string
  /** One word, for its tab. */
  title: string
  /** Until this is true, only ?panels in the address shows it. */
  ready: boolean
  load: () => Promise<{ default: ComponentType<PanelProps> }>
}
