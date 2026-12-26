// A finished design as a part, the same way for the app and for the parts RoboRig ships.
import { invert, rotate } from '../../core/math.ts'
import type { Features } from '../features.ts'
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

/** What it stood on as it was drawn goes on the robot by the middle of the bench, the same way round, so where it was drawn counts. */
export function standing(features: Features): Features {
  const faces = features.faces.map((f) => {
    const [x, y, z] = rotate(invert(f).quat, f.pos)
    const under = f.normal[2] < -0.9999 && Math.abs(z) < 1e-7 && Math.abs(x) <= f.size[0] / 2 && Math.abs(y) <= f.size[1] / 2
    return under ? { ...f, pos: [0, 0, 0] as typeof f.pos, quat: [0, 1, 0, 0] as typeof f.quat } : f
  })
  return { ...features, faces }
}
