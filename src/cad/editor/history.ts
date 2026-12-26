// Undo and redo for one design, and the designs kept in this browser.
import { useCallback, useState } from 'react'
import { Design } from './design.ts'

interface Past { now: Design; before: Design[]; after: Design[]; merge: string | null }
const MOST = 200

export interface History {
  design: Design
  /** Changes with the same `merge`, one after another, are undone together, as when a number is dragged. */
  change: (next: Design, merge?: string) => void
  undo: (() => void) | null
  redo: (() => void) | null
  /** Starts again from another design. */
  open: (design: Design) => void
}

export function useHistory(first: Design): History {
  const [past, setPast] = useState<Past>({ now: first, before: [], after: [], merge: null })
  const change = useCallback((next: Design, merge?: string) => setPast((p) => ({
    now: next, after: [], merge: merge ?? null,
    before: merge && merge === p.merge ? p.before : [...p.before.slice(-MOST), p.now],
  })), [])
  const undo = () => setPast((p) => ({ now: p.before.at(-1)!, before: p.before.slice(0, -1), after: [p.now, ...p.after], merge: null }))
  const redo = () => setPast((p) => ({ now: p.after[0]!, before: [...p.before, p.now], after: p.after.slice(1), merge: null }))
  const open = useCallback((design: Design) => setPast({ now: design, before: [], after: [], merge: null }), [])
  return { design: past.now, change, undo: past.before.length ? undo : null, redo: past.after.length ? redo : null, open }
}

const KEY = 'roborig.designs'

/** Newest first. One that no longer makes sense is left out, so it can't stop the others from opening. */
export function savedDesigns(): Design[] {
  try {
    const all: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(all) ? all.flatMap((d) => Design.safeParse(d).data ?? []) : []
  } catch {
    return []
  }
}
/** False if the browser wouldn't keep it, for example because it's full or private. */
export function saveDesign(design: Design): boolean {
  return write([design, ...savedDesigns().filter((d) => d.id !== design.id)])
}
export function forgetDesign(id: string): void {
  write(savedDesigns().filter((d) => d.id !== id))
}
function write(designs: Design[]): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(designs))
    return true
  } catch {
    return false
  }
}
