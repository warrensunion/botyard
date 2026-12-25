// The nine tools an AI gets. This is the whole of what it can do: write firmware, run the robot and look.
// Nothing here can change a part, a robot, a task or how a goal is judged, and nothing may be added that does.
import { z } from 'zod'

const seconds = z.number().min(0)
const runId = z.string().describe('From a result of `run`')
const channel = z.string().describe('A probe, as "instance.name". `read_build` lists them')

export const TOOLS = {
  read_build: {
    description: 'The task in words, the parts, how they are wired, their datasheet limits, the probes you can read, and each sketch as it is now. Start here, and again if a sketch has changed.',
    input: z.strictObject({}),
  },
  list_pins: {
    description: 'Every pin on a board: what it can do and what it is wired to.',
    input: z.strictObject({ board: z.string() }),
  },
  write_firmware: {
    description: 'Replaces the sketch for a board. Pass the hash you last saw so you never overwrite a change you have not read.',
    input: z.strictObject({ board: z.string(), source: z.string().max(65_536), baseHash: z.string().optional() }),
  },
  compile: {
    description: 'Compiles the sketch with the real Arduino compiler. Returns its size, or the first errors with their lines.',
    input: z.strictObject({ board: z.string() }),
  },
  run: {
    description: 'Runs the compiled sketch on the robot until the task ends or time is up. Returns the verdict and what happened, in order.',
    input: z.strictObject({ seconds: seconds.max(30).default(15), seed: z.number().int().min(0).max(999).default(1) }),
  },
  read_telemetry: {
    description: 'Values from a run: lowest, mean and highest for each part of it, or a series of points.',
    input: z.strictObject({ runId, channels: z.array(channel).min(1).max(6), from: seconds.default(0), to: seconds.optional(), as: z.enum(['stats', 'series']).default('stats') }),
  },
  read_serial: {
    description: 'What the firmware printed during a run, with times.',
    input: z.strictObject({ runId, from: seconds.default(0), to: seconds.optional(), contains: z.string().optional() }),
  },
  camera_frame: {
    description: 'A picture of the robot at one moment of a run.',
    input: z.strictObject({ runId, time: seconds, view: z.enum(['side', 'top', 'gripper']).default('side') }),
  },
  check_goal: {
    description: 'Each goal of the task: what was measured and what was needed. With `trials`, runs the sketch on that many layouts and counts passes.',
    input: z.strictObject({ runId: runId.optional(), trials: z.number().int().min(1).max(50).optional() }),
  },
} as const satisfies Record<string, { description: string; input: z.ZodType }>

export type ToolName = keyof typeof TOOLS
export type ToolInput<N extends ToolName> = z.infer<(typeof TOOLS)[N]['input']>

export interface ToolResult {
  /** False for anything the AI can fix. `text` then says what to do next. */
  ok: boolean
  /** Short and complete on its own. Events first, not raw numbers. */
  text: string
  /** Base64. */
  png?: string
}

export interface ToolRunner {
  call(name: ToolName, input: unknown, onProgress?: (message: string) => void, signal?: AbortSignal): Promise<ToolResult>
}
