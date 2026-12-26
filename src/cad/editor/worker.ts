// Builds designs with the CAD kernel, off the page's own thread. It keeps the kernel for as long as the editor is open.
import kernelUrl from 'occt-wasm/dist/occt-wasm.wasm?url'
import manifoldUrl from 'manifold-3d/manifold.wasm?url'
import { finish, measured, type Imported } from '../import/import.ts'
import { loadKernel } from '../kernel.ts'
import { Problem } from '../problem.ts'
import { Builder, type Frame } from './build.ts'
import type { Design, Point } from './design.ts'
import { behind, viewOf, type SolidView } from './view.ts'

export interface Shown {
  solid: SolidView | null
  /** Why a step was left out, by its id. */
  problems: Record<string, string>
  /** For the sketch being drawn: where it is, and what was there before it. */
  sketch: { frame: Frame; behind: Point[][] } | null
}
export type ToEditor = { id: number } & (
  | { type: 'show'; design: Design; sketch: string | null }
  /** Everything a part needs, as if it had been imported. */
  | { type: 'finish'; design: Design }
  | { type: 'export'; design: Design; as: 'step' | 'stl' }
)
export type FromEditor = { id: number } & (
  | { type: 'shown'; shown: Shown }
  | { type: 'finished'; part: Imported }
  | { type: 'exported'; bytes: Uint8Array }
  | { type: 'failed'; message: string }
)

const wasm = { kernel: kernelUrl, manifold: manifoldUrl }
const kernel = loadKernel(kernelUrl)
const builder = kernel.then((k) => new Builder(k))

async function answer(m: ToEditor): Promise<FromEditor> {
  const { id } = m
  const [k, b] = [await kernel, await builder]
  const { body, problems } = b.build(m.design)
  if (m.type === 'show') {
    const frame = m.sketch && b.frameOf(m.design, m.sketch)
    const before = m.sketch ? b.before(m.design, m.sketch) : null
    return { id, type: 'shown', shown: { solid: body && viewOf(k, body), problems: Object.fromEntries(problems), sketch: frame ? { frame, behind: before ? behind(viewOf(k, before), frame) : [] } : null } }
  }
  if (!body) throw new Problem('There is no solid yet. Add a shape first')
  if (m.type === 'finish') return { id, type: 'finished', part: await finish(measured(k, k.getSubShapes(body.solid, 'solid')), 1, wasm) }
  return { id, type: 'exported', bytes: m.as === 'step' ? new TextEncoder().encode(k.exportStep(body.solid)) : k.exportStl(body.solid, 0.02) }
}

onmessage = async ({ data }: MessageEvent<ToEditor>) => {
  try {
    postMessage(await answer(data))
  } catch (e) {
    if (!(e instanceof Problem)) console.error(e)
    postMessage({ id: data.id, type: 'failed', message: e instanceof Problem ? e.message : 'RoboRig couldn’t build this shape. Undo the last change and try again' } satisfies FromEditor)
  }
}
