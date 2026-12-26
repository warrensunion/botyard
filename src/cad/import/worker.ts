// Reads one CAD file, off the page's own thread, so a slow or hopeless file never freezes anything. One worker per file:
// stopping it is how a file is cancelled, and it gives back the memory the CAD kernel took.
import kernelUrl from 'occt-wasm/dist/occt-wasm.wasm?url'
import manifoldUrl from 'manifold-3d/manifold.wasm?url'
import type { PieceOptions } from '../pieces.ts'
import { Problem } from '../problem.ts'
import { finish, openFile, type Imported, type Opened } from './import.ts'

export type ToImporter = { type: 'open'; name: string; bytes: Uint8Array } | { type: 'finish'; metresPerUnit: number; options: PieceOptions }
export type FromImporter = { type: 'opened'; opened: Opened } | { type: 'finished'; part: Imported } | { type: 'failed'; message: string; ours: boolean }

const wasm = { kernel: kernelUrl, manifold: manifoldUrl }
let opened: Opened | null = null

const reply = (message: FromImporter) => postMessage(message)

onmessage = async ({ data }: MessageEvent<ToImporter>) => {
  try {
    if (data.type === 'open') {
      opened = await openFile(data.name, data.bytes, wasm)
      reply({ type: 'opened', opened })
    } else if (opened) reply({ type: 'finished', part: await finish(opened, data.metresPerUnit, wasm, data.options) })
  } catch (e) {
    const ours = !(e instanceof Problem)
    if (ours) console.error(e)
    reply({ type: 'failed', ours, message: ours ? 'RoboRig couldn’t make sense of this file. Try exporting it again, or as a different kind of file' : (e as Error).message })
  }
}
