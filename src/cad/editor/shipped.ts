// The fingers RoboRig ships were made in its own Shapes tab. This is that design turned into the pair of parts.
import { finish, measured } from '../import/import.ts'
import { loadKernel } from '../kernel.ts'
import { makePart, twinOf, type NewPart } from '../make-part.ts'
import type { PartFile } from '../../core/format.ts'
import { Builder } from './build.ts'
import type { Design } from './design.ts'
import { partFrom } from './part.ts'

/** One for the left jaw and its mirror image for the right. Both sit on the bottom of the design. */
export async function fingersFrom(design: Design): Promise<[PartFile, PartFile]> {
  const k = await loadKernel()
  const { body, problems } = new Builder(k).build(design)
  if (!body || problems.size) throw new Error(`${design.name}: ${[...problems.values()].join(', ') || 'there is no solid'}`)
  const made = await finish(measured(k, k.getSubShapes(body.solid, 'solid')), 1)
  const left: NewPart = { ...partFrom(design, made, design.id), ports: [{ id: 'seat', body: 'body', kind: 'finger', pos: [0, 0, 0], quat: [0, 1, 0, 0] }] }
  return [makePart(left), twinOf(left)]
}
