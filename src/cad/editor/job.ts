// The page's side of the editor's worker. While one build is running only the newest change waits, so dragging never
// builds up a queue.
import type { Imported } from '../import/import.ts'
import type { Design } from './design.ts'
import type { FromEditor, Shown, ToEditor } from './worker.ts'

type Ask = ToEditor extends infer T ? (T extends unknown ? Omit<T, 'id'> : never) : never

export class EditorJob {
  onShown: ((shown: Shown) => void) | null = null
  onFailed: ((message: string) => void) | null = null
  private readonly worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
  private readonly waiting = new Map<number, { resolve: (m: FromEditor) => void; reject: (e: Error) => void }>()
  private next = 0
  private busy = false
  private newest: { design: Design; sketch: string | null } | null = null

  constructor() {
    this.worker.onmessage = ({ data }: MessageEvent<FromEditor>) => {
      const w = this.waiting.get(data.id)
      this.waiting.delete(data.id)
      if (data.type === 'failed') w?.reject(new Error(data.message))
      else w?.resolve(data)
    }
    this.worker.onerror = () => {
      for (const { reject } of this.waiting.values()) reject(new Error('The shape builder stopped. Your design is safe. Reload the page to go on'))
      this.waiting.clear()
    }
  }

  private ask(message: Ask): Promise<FromEditor> {
    const id = this.next++
    return new Promise((resolve, reject) => {
      this.waiting.set(id, { resolve, reject })
      this.worker.postMessage({ id, ...message })
    })
  }

  show(design: Design, sketch: string | null): void {
    this.newest = { design, sketch }
    if (!this.busy) void this.catchUp()
  }
  private async catchUp(): Promise<void> {
    this.busy = true
    while (this.newest) {
      const now = this.newest
      this.newest = null
      try {
        const answer = await this.ask({ type: 'show', ...now })
        if (answer.type === 'shown') this.onShown?.(answer.shown)
      } catch (e) {
        this.onFailed?.((e as Error).message)
      }
    }
    this.busy = false
  }

  async finish(design: Design): Promise<Imported> {
    const answer = await this.ask({ type: 'finish', design })
    if (answer.type !== 'finished') throw new Error('The editor answered out of turn')
    return answer.part
  }
  async export(design: Design, as: 'step' | 'stl'): Promise<Uint8Array> {
    const answer = await this.ask({ type: 'export', design, as })
    if (answer.type !== 'exported') throw new Error('The editor answered out of turn')
    return answer.bytes
  }

  stop(): void {
    this.worker.terminate()
  }
}
