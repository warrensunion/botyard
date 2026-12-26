// One file on its way in. The panel talks to this, and this talks to the worker.
import type { PieceOptions } from '../pieces.ts'
import { MOST_BYTES, tooBig, type Imported, type Opened } from './import.ts'
import type { FromImporter, ToImporter } from './worker.ts'

export class ImportJob {
  private readonly worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
  private waiting: { resolve: (m: FromImporter) => void; reject: (e: Error) => void } | null = null

  constructor() {
    this.worker.onmessage = ({ data }: MessageEvent<FromImporter>) => {
      const w = this.waiting
      this.waiting = null
      if (data.type === 'failed') w?.reject(new Error(data.message))
      else w?.resolve(data)
    }
    this.worker.onerror = () => this.waiting?.reject(new Error('The part of RoboRig that reads files stopped. Reload the page and try again, or export the file with less detail'))
  }

  private ask(message: ToImporter, transfer: Transferable[] = []): Promise<FromImporter> {
    return new Promise((resolve, reject) => {
      this.waiting = { resolve, reject }
      this.worker.postMessage(message, transfer)
    })
  }

  async open(file: File): Promise<Opened> {
    // Checked before reading, so a huge file never gets into memory.
    if (file.size > MOST_BYTES) throw tooBig(file.size)
    const bytes = new Uint8Array(await file.arrayBuffer().catch(() => {
      throw new Error('This can’t be read. If it’s a folder, open it and drop in the file itself')
    }))
    const answer = await this.ask({ type: 'open', name: file.name, bytes }, [bytes.buffer])
    if (answer.type !== 'opened') throw new Error('The importer answered out of turn')
    return answer.opened
  }

  async finish(metresPerUnit: number, options: PieceOptions): Promise<Imported> {
    const answer = await this.ask({ type: 'finish', metresPerUnit, options })
    if (answer.type !== 'finished') throw new Error('The importer answered out of turn')
    return answer.part
  }

  stop(): void {
    this.worker.terminate()
    this.waiting = null
  }
}
