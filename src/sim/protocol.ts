// Messages between the page and the worker that runs the simulation.
import type { PartFile, RobotFile, TaskFile } from '../core/format.ts'
import type { GoalReport } from './goals.ts'
import type { SimEvent } from './simulation.ts'

export interface ProbeInfo {
  id: string
  label: string
  unit: string
  range: [number, number]
  mark?: { value: number; label: string }
}

/** Seconds of simulated time covered by one graph sample. Each keeps the lowest and highest value seen. */
export const SAMPLE_SECONDS = 0.004

export type ToWorker =
  /** `custom` holds the person's own parts, which the worker can't otherwise know about. */
  | { type: 'load'; run: number; robot: RobotFile; custom: PartFile[]; task: TaskFile; programs: Record<string, Uint8Array>; seed: number; play: boolean }
  | { type: 'play' }
  | { type: 'pause' }
  /** 1 is real time. The simulation never goes faster than asked, and slows down rather than skip. */
  | { type: 'rate'; rate: number }
  | { type: 'serial'; text: string }

/** `run` counts loads, so messages from a run that was replaced can be ignored. */
export type FromWorker =
  | { type: 'ready'; run: number; bodies: string[]; probes: ProbeInfo[]; /** The pins joined by each wire. */ wires: string[][]; task: TaskFile; poses: Float32Array }
  | {
      type: 'frame'
      run: number
      time: number
      playing: boolean
      /** Simulated seconds per real second over the last second. Null until there is enough to say. */
      speed: number | null
      /** [x, y, z, qw, qx, qy, qz] per body, in the order given by `ready`. */
      poses: Float32Array
      /** Rows of [low, high] per probe, then per wire in volts, one row per SAMPLE_SECONDS. NaN where nothing drives a wire. */
      samples: Float32Array
      serial: string
      events: SimEvent[]
      goal: GoalReport
    }
  | { type: 'failed'; run: number; message: string }
