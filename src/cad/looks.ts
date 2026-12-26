// What each material is called and how it looks, for anything a person makes or brings in.
import type { PartLibrary } from '../core/assembly.ts'
import type { Material, Shape } from '../core/format.ts'

export const MATERIALS: Record<Material, { label: string; color: string; finish: Shape['finish'] }> = {
  pla: { label: 'PLA, 3D printed', color: '#d9804a', finish: 'plastic' },
  aluminium: { label: 'Aluminium', color: '#b9bec4', finish: 'metal' },
  steel: { label: 'Steel', color: '#8d949b', finish: 'metal' },
  acrylic: { label: 'Acrylic', color: '#9fc7d6', finish: 'acrylic' },
  wood: { label: 'Wood', color: '#c49a6c', finish: 'plastic' },
  rubber: { label: 'Rubber', color: '#2d2f31', finish: 'rubber' },
}

/** An id made from a name, that nothing in the library has yet. */
export function idFrom(name: string, taken: Pick<PartLibrary, 'has'>): string {
  const plain = name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
  const wanted = /^[a-z]/.test(plain) ? plain : `part${plain && `-${plain}`}`
  let id = wanted
  for (let n = 2; taken.has(id); n++) id = `${wanted}-${n}`
  return id
}
