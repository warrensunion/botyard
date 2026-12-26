// The designs kept in this browser.
import { idFrom } from '../looks.ts'
import { Design } from './design.ts'

const KEY = 'roborig.designs'
const LONGEST = 60

/** As they were written, whatever version of RoboRig wrote them. */
function all(): unknown[] {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(kept) ? kept : []
  } catch {
    return []
  }
}
function write(designs: unknown[]): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(designs))
    return true
  } catch {
    return false
  }
}
const isNot = (id: string) => (d: unknown) => (d as { id?: unknown } | null)?.id !== id

/** Newest first. One this version can't read is left out, so it can't stop the others from opening, but it stays kept. */
export const savedDesigns = (): Design[] => all().flatMap((d) => Design.safeParse(d).data ?? [])

/** False if it wasn't kept: the browser is full or private, or the design couldn't be opened again. */
export function saveDesign(design: Design): boolean {
  return Design.safeParse(design).success && write([design, ...all().filter(isNot(design.id))])
}
export function forgetDesign(id: string): void {
  write(all().filter(isNot(id)))
}

/** The same design, with a name and id of its own if someone's other design has them. */
export function unclashed(design: Design, saved: Design[]): Design {
  const same = saved.find((d) => d.id === design.id)
  if (!same || JSON.stringify(same) === JSON.stringify(design)) return design
  let { name } = design
  for (let n = 2; saved.some((d) => d.name === name); n++) name = `${design.name.slice(0, LONGEST - 4)} ${n}`
  return { ...design, name, id: idFrom(name, { has: (id) => saved.some((d) => d.id === id) }) }
}
