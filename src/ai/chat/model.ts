// The model sits behind this, so the panel never knows which one it is or how it's paid for.
import type { ToolName, ToolResult } from '../tools.ts'

export type ChatEvent =
  | { type: 'text'; text: string }
  | { type: 'tool'; id: string; name: ToolName; input: unknown }
  | { type: 'result'; id: string; result: ToolResult }
  | { type: 'failed'; message: string }

export interface ChatModel {
  readonly name: string
  /** Sends one message and yields what comes back, ending when the model stops. */
  send(message: string, signal: AbortSignal): AsyncIterable<ChatEvent>
}

/** Plays back a saved conversation. Costs nothing, so tests and the public demo use it. */
export class RecordedModel implements ChatModel {
  readonly name = 'Recorded'
  private readonly events: readonly ChatEvent[]
  private readonly gapMs: number
  constructor(events: readonly ChatEvent[], gapMs = 300) {
    this.events = events
    this.gapMs = gapMs
  }
  async *send(_message: string, signal: AbortSignal): AsyncGenerator<ChatEvent> {
    for (const event of this.events) {
      if (signal.aborted) return
      if (this.gapMs) await new Promise((done) => setTimeout(done, this.gapMs))
      yield event
    }
  }
}
