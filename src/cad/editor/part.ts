// A finished design as a part, the same way for the app and for the parts RoboRig ships.
import { toDataUrl, writeGlb } from '../glb.ts'
import type { Imported } from '../import/import.ts'
import { sizeText } from '../import/text.ts'
import { MATERIALS } from '../looks.ts'
import type { NewPart } from '../make-part.ts'
import type { Design } from './design.ts'

export function partFrom(design: Design, made: Imported, id: string): NewPart {
  const { color, finish } = MATERIALS[design.material]
  return {
    id, name: design.name.trim() || 'My shape', material: design.material, mass: made.mass, surface: made.surface,
    hulls: made.collision.hulls, simple: made.collision.simple, display: toDataUrl(writeGlb(made.surface)), color, finish, summary: `Made in the Shapes tab, ${sizeText(made.extent)}`,
  }
}
