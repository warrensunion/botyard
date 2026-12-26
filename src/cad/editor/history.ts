// Undo and redo for one design.
import { useCallback, useState } from 'react'
import { Design } from './design.ts'

interface Past { now: Design; before: Design[]; after: Design[]; merge: string | null }
const MOST = 200

export interface History {
  design: Design
  /**
   * Changes with the same `merge`, one after another, are undone together, as when a number is dragged. One that couldn't
   * be opened again later isn't made, and it says false.
   */
  change: (next: Design, merge?: string) => boolean
  undo: (() => void) | null
  redo: (() => void) | null
  /** Starts again from another design. */
  open: (design: Design) => void
}

export function useHistory(first: Design): History {
  const [past, setPast] = useState<Past>({ now: first, before: [], after: [], merge: null })
  const change = useCallback((next: Design, merge?: string) => {
    if (!Design.safeParse(next).success) return false
    setPast((p) => ({
      now: next, after: [], merge: merge ?? null,
      before: merge && merge === p.merge ? p.before : [...p.before.slice(-MOST), p.now],
    }))
    return true
  }, [])
  const undo = () => setPast((p) => ({ now: p.before.at(-1)!, before: p.before.slice(0, -1), after: [p.now, ...p.after], merge: null }))
  const redo = () => setPast((p) => ({ now: p.after[0]!, before: [...p.before, p.now], after: p.after.slice(1), merge: null }))
  const open = useCallback((design: Design) => setPast({ now: design, before: [], after: [], merge: null }), [])
  return { design: past.now, change, undo: past.before.length ? undo : null, redo: past.after.length ? redo : null, open }
}
