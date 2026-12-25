/**
 * Follows edges round until they close up, using up `next`, which lists where the edges leaving each point go. Loops that
 * touch at a point come out as separate loops, never as one figure of eight. Null if one doesn't close.
 */
export function loopsIn(next: Map<number, number[]>): number[][] | null {
  const out: number[][] = []
  while (next.size) {
    const path: number[] = [...next.keys()].slice(0, 1)
    const place = new Map([[path[0]!, 0]])
    while (path.length) {
      const from = path.at(-1)!
      const outs = next.get(from)
      if (!outs) return null
      const to = outs.pop()!
      if (!outs.length) next.delete(from)
      const seen = place.get(to)
      if (seen === undefined) {
        place.set(to, path.length)
        path.push(to)
        continue
      }
      const loop = path.splice(seen)
      for (const p of loop) place.delete(p)
      out.push(loop)
      // The rest of the path still has to get back to where it began.
      if (path.length) {
        place.set(to, path.length)
        path.push(to)
      }
    }
  }
  return out
}
