// What the app gives a panel, and what a panel gives the app. Import, Shapes and AI each plug in through this.
import type { ComponentType } from 'react'
import type { Diagnostic } from '../chips/compile/compile.ts'
import type { PartLibrary } from '../core/assembly.ts'
import type { PartFile, RobotFile, TaskFile } from '../core/format.ts'
import type { GoalReport } from '../sim/goals.ts'
import type { SimEvent } from '../sim/simulation.ts'

export type Build =
  /** The program that came with the example, or with `open`. */
  | { state: 'shipped' }
  | { state: 'building' }
  | { state: 'built'; flashBytes: number; ramBytes: number }
  | { state: 'failed'; message: string; diagnostics: Diagnostic[] }

/** Everything needed to put a robot on the bench and run it, with no compiler. */
export interface Setup {
  robot: RobotFile
  task: TaskFile
  /** Which part runs the sketch. */
  board: string
  sketch: string
  /** The sketch, compiled. */
  hex: string
}

export interface BenchState {
  readonly robot: RobotFile
  /** Every part that can be used right now, the person's own included. */
  readonly library: PartLibrary
  /** The world and the goals as they are now, with whatever the person changed. */
  readonly task: TaskFile
  /** How it all came. */
  readonly example: { readonly robot: RobotFile; readonly task: TaskFile; /** Which part runs the sketch. */ readonly board: string }
  readonly sketch: string
  /** The sketch now on the chip. */
  readonly uploaded: string
  readonly build: Build
  /** Which layout of the task. 0 is the one drawn, and others move things a little. */
  readonly seed: number
  readonly phase: 'loading' | 'ready' | 'failed'
  readonly playing: boolean
  readonly time: number
  /** Null until the current run has something to say. */
  readonly goal: GoalReport | null
  readonly events: readonly SimEvent[]
  readonly serial: string
}

/** Things in the world can be picked on the bench, and dragged about on the floor. */
export interface Arranging {
  chosen: string | null
  /** Things only move while the robot waits at the start. */
  movable: boolean
  onChoose: (id: string | null) => void
  /** How far it was dragged, in metres. False if it has to stay where it was. */
  onMove: (id: string, by: [number, number]) => boolean
}

export interface BenchApi {
  /** Both are safe to hand straight to React's useSyncExternalStore. */
  readonly subscribe: (listener: () => void) => () => void
  readonly get: () => BenchState
  /** Clears the bench and puts this on it, at the start. */
  open(setup: Setup): void
  /** Puts a changed robot on the bench, back at the start. `parts` are added first, as `addPart` would. */
  setRobot(robot: RobotFile, ...parts: PartFile[]): void
  /** Puts a changed world on the bench, with the robot back at the start. */
  setTask(task: TaskFile): void
  /** Until it's given null. */
  arrange(arranging: Arranging | null): void
  /** Adds parts to the library, or replaces the person's own. Shipped parts can't be replaced. */
  addPart(...parts: PartFile[]): void
  edit(sketch: string): void
  /** Compiles the sketch and, if that works, runs it from the start. Asked again while compiling, it gives the same answer. */
  upload(): Promise<Build>
  setSeed(seed: number): void
  toggle(): void
  restart(): void
}

export interface PanelProps {
  bench: BenchApi
  /** Whether its tab is the one in front. A panel stays loaded behind the others. */
  open: boolean
  /** The whole left side of the page, to draw in with a portal. Null unless this panel asked for it and is open. */
  space: HTMLElement | null
  /** Asks for the left side, or gives the bench back. The bench keeps running behind it. */
  onSpace: (wanted: boolean) => void
}

export interface Panel {
  id: string
  /** One word, for its tab. */
  title: string
  /** Until this is true, only ?panels in the address shows it. */
  ready: boolean
  load: () => Promise<{ default: ComponentType<PanelProps> }>
}
