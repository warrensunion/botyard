// Friction between pairs of materials, and densities. Real contacts depend on both surfaces, so there is no such
// thing as the friction of one material alone.
import type { Material, Quantity, Source } from './format.ts'

export const MATERIAL_SOURCES: Record<string, Source> = {
  'wood-handbook': { title: 'USDA Wood Handbook, page 4-19', url: 'https://research.fs.usda.gov/download/treesearch/62243.pdf', accessed: '2026-12-22' },
  gdv: { title: 'GDV container handbook, rubber anti-slip mats', url: 'https://www.tis-gdv.de/tis_e/verpack/verpackungshandbuch/36verpackungshandbuch_12.htm', accessed: '2026-12-22' },
  'pla-pla': { title: 'Friction of 3D printed PLA, Proc. IMechE Part L (2020)', url: 'https://api.crossref.org/works/10.1177/1464420720978997', accessed: '2026-12-22' },
  freecad: { title: "FreeCAD's material library", url: 'https://github.com/FreeCAD/FreeCAD/tree/main/src/Mod/Material/Resources/Materials/Standard', accessed: '2026-12-22', note: 'Typical values, not a datasheet' },
}

/** Kilograms per cubic metre. */
export const DENSITY: Record<Material, Quantity> = {
  pla: { value: 1240, source: 'freecad', note: 'Solid. A print with infill weighs less, so weigh the real part' },
  rubber: { value: 1150, source: 'estimate', note: 'Middle of the usual range for solid rubber' },
  wood: { value: 700, source: 'freecad', note: 'Varies from about 400 to 900 by species' },
  acrylic: { value: 1170, source: 'freecad' },
  aluminium: { value: 2700, source: 'freecad', as: '6061' },
  steel: { value: 7850, source: 'freecad', as: '7800-7900' },
}

const WOOD_ON_SMOOTH: Quantity = { value: 0.4, source: 'wood-handbook', as: '0.3-0.5, dry wood sliding on hard smooth surfaces' }
const PAIRS: Partial<Record<`${Material} ${Material}`, Quantity>> = {
  'rubber wood': { value: 0.6, source: 'gdv', as: '0.6 sliding', note: 'Cargo mats, not gripper pads' },
  'pla wood': { value: 0.35, source: 'estimate', note: 'Nobody seems to have measured it. A tilt test with a real print would settle it' },
  'pla pla': { value: 0.25, source: 'pla-pla', as: '0.12-0.38' },
  'acrylic wood': WOOD_ON_SMOOTH,
  'aluminium wood': WOOD_ON_SMOOTH,
  'steel wood': WOOD_ON_SMOOTH,
}
const UNKNOWN: Quantity = { value: 0.3, source: 'estimate', note: 'No figure found for this pair, so it is set low on purpose' }

/** Sliding friction between two materials, in either order. */
export function frictionBetween(a: Material, b: Material): Quantity {
  const [x, y] = [a, b].sort() as [Material, Material]
  return PAIRS[`${x} ${y}`] ?? UNKNOWN
}
