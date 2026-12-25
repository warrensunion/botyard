// Cuts a flat outline, holes and all, into as few convex pieces as it reasonably can.
import { circleThrough } from './features.ts'

export type P = readonly [number, number]
/** Outlines run anticlockwise and holes clockwise, so the material is always on the left. */
type Loop = P[]
/** The outline first, then the holes in it. */
type Region = Loop[]

const sub = (a: P, b: P): P => [a[0] - b[0], a[1] - b[1]]
const cross = (a: P, b: P) => a[0] * b[1] - a[1] * b[0]
const length = (a: P) => Math.hypot(a[0], a[1])
const near = (a: P, b: P, eps: number) => Math.abs(a[0] - b[0]) < eps && Math.abs(a[1] - b[1]) < eps
export const areaOf = (loop: readonly P[]) => loop.reduce((sum, p, i) => sum + cross(p, loop[(i + 1) % loop.length]!), 0) / 2
const before = (loop: Loop, i: number) => loop[(i + loop.length - 1) % loop.length]!
const after = (loop: Loop, i: number) => loop[(i + 1) % loop.length]!

/** An inside corner, where one straight cut is needed. Under a quarter of a degree isn't worth one. */
function isInside(loop: Loop, i: number): boolean {
  const a = sub(loop[i]!, before(loop, i))
  const b = sub(after(loop, i), loop[i]!)
  return cross(a, b) < -0.004 * length(a) * length(b)
}

function contains(loop: Loop, [x, y]: P): boolean {
  let inside = false
  loop.forEach((a, i) => {
    const b = after(loop, i)
    if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside
  })
  return inside
}

/** Sorts loops into outlines and the holes that belong to each. */
function regions(loops: Loop[]): Region[] {
  const outlines = loops.filter((l) => areaOf(l) > 0).map((l): Region => [l])
  for (const hole of loops) {
    if (areaOf(hole) >= 0) continue
    // A hole just cut to itself shares corners with the pocket it surrounds, so one point can't tell which holds which.
    const holds = ([o]: Region) => areaOf(o!) > -areaOf(hole) && hole.filter((p) => contains(o!, p)).length * 2 > hole.length
    const owner = outlines.filter(holds).toSorted((a, b) => areaOf(a[0]!) - areaOf(b[0]!))[0]
    owner?.push(hole)
  }
  return outlines
}

interface Cut { loop: number; from: number; to: { loop: number; edge: number; at: P; corner: boolean }; cost: number }

/** Where a straight line from a corner first meets the outline or a hole. */
function firstHit(region: Region, v: P, d: P, eps: number): (Cut['to'] & { t: number }) | null {
  let best: (Cut['to'] & { t: number }) | null = null
  region.forEach((loop, l) => loop.forEach((a, i) => {
    const b = after(loop, i)
    if (near(a, v, eps) || near(b, v, eps)) return
    const e = sub(b, a)
    const across = cross(d, e)
    if (across <= 1e-12) return // Alongside, or from the empty side.
    const t = cross(sub(a, v), e) / across
    const s = cross(sub(a, v), d) / across
    const slack = eps / length(e)
    if (t * length(d) < eps || s < -slack || s > 1 + slack || (best && t >= best.t)) return
    const at: P = [v[0] + d[0] * t, v[1] + d[1] * t]
    const corner = near(at, a, eps * 2) ? i : near(at, b, eps * 2) ? (i + 1) % loop.length : -1
    best = { t, loop: l, edge: corner < 0 ? i : corner, at: corner < 0 ? at : loop[corner]!, corner: corner >= 0 }
  }))
  return best
}

/** True if a cut leaving this corner in direction d leaves nothing over 180° on either side. */
function settles(loop: Loop, i: number, d: P): boolean {
  const slack = 1e-3 * length(d)
  const next = sub(after(loop, i), loop[i]!)
  const last = sub(before(loop, i), loop[i]!)
  return cross(next, d) >= -slack * length(next) && cross(d, last) >= -slack * length(last)
}

/** Several corners can sit at one place once cuts have been made. This is the one whose material the cut runs through. */
function cornerFacing(region: Region, to: Cut['to'], d: P, eps: number): Cut['to'] {
  if (!to.corner) return to
  const back: P = [-d[0], -d[1]]
  const angle = (a: P, b: P) => (Math.atan2(cross(a, b), a[0] * b[0] + a[1] * b[1]) + 2 * Math.PI) % (2 * Math.PI)
  for (const [l, loop] of region.entries()) for (const [i, p] of loop.entries()) {
    if (!near(p, to.at, eps * 2)) continue
    const next = sub(after(loop, i), p)
    if (angle(next, back) <= angle(next, sub(before(loop, i), p)) + 1e-9) return { ...to, loop: l, edge: i }
  }
  return to
}

function bestCut(region: Region, eps: number): Cut | null {
  const corners = region.flatMap((loop, l) => loop.flatMap((p, i) => (isInside(loop, i) ? [{ l, i, p }] : [])))
  let best: Cut | null = null
  const consider = (l: number, i: number, d: P, worth: number) => {
    const v = region[l]![i]!
    const hit = firstHit(region, v, d, eps)
    if (!hit) return
    const cost = hit.t * length(d) * worth
    if (best && cost >= best.cost) return
    best = { loop: l, from: i, to: cornerFacing(region, hit, d, eps), cost }
  }
  for (const { l, i, p } of corners) {
    const loop = region[l]!
    // Carrying on either of its own edges settles this corner.
    consider(l, i, sub(p, before(loop, i)), 1)
    consider(l, i, sub(p, after(loop, i)), 1)
    // Reaching another inside corner may settle both with one cut.
    for (const o of corners) {
      const d = sub(o.p, p)
      if (best && length(d) * 0.25 >= (best as Cut).cost) continue
      if ((o.l === l && o.i === i) || length(d) < eps || !settles(loop, i, d) || !settles(region[o.l]!, o.i, sub(p, o.p))) continue
      const hit = firstHit(region, p, d, eps)
      if (hit?.corner && near(hit.at, o.p, eps * 2)) consider(l, i, d, 0.25)
    }
  }
  return best
}

function make(region: Region, cut: Cut): Region[] {
  const loops = region.map((l) => [...l])
  let { from } = cut
  let end = cut.to.edge
  const a = loops[cut.loop]!
  const b = loops[cut.to.loop]!
  if (!cut.to.corner) {
    b.splice(end + 1, 0, cut.to.at)
    end++
    if (a === b && end <= from) from++
  }
  if (a !== b) {
    // The two loops become one, joined by the cut going out and coming back.
    const joined = [...a.slice(0, from + 1), ...b.slice(end), ...b.slice(0, end + 1), ...a.slice(from)]
    return regions([joined, ...loops.filter((l) => l !== a && l !== b)])
  }
  const walk = (i: number, j: number) => (i <= j ? a.slice(i, j + 1) : [...a.slice(i), ...a.slice(0, j + 1)])
  return regions([walk(from, end), walk(end, from), ...loops.filter((l) => l !== a)])
}

/** The outermost points, anticlockwise. */
export function hullOf(points: readonly P[]): P[] {
  const sorted = points.toSorted((a, b) => a[0] - b[0] || a[1] - b[1])
  const half = (list: readonly P[]) => {
    const out: P[] = []
    for (const p of list) {
      while (out.length > 1 && cross(sub(out.at(-1)!, out.at(-2)!), sub(p, out.at(-1)!)) <= 0) out.pop()
      out.push(p)
    }
    return out.slice(0, -1)
  }
  return [...half(sorted), ...half(sorted.toReversed())]
}

/** Drops the corners that matter least until few enough are left. */
export function trim(loop: P[], most: number): P[] {
  const out = [...loop]
  while (out.length > most) {
    let least = 0
    let size = Infinity
    out.forEach((p, i) => {
      const s = cross(sub(p, before(out, i)), sub(after(out, i), p))
      if (s < size) [size, least] = [s, i]
    })
    out.splice(least, 1)
  }
  return out
}

export interface RoundHole { x: number; y: number; radius: number }

/**
 * Gives each round hole a few flat sides that touch its circle from outside, so whatever fitted through it still does.
 * Holes narrower than `smallest` are filled in.
 */
export function squareOff(loops: readonly P[][], sides: number, smallest: number): { loops: P[][]; open: RoundHole[]; filled: RoundHole[] } {
  const open: RoundHole[] = []
  const filled: RoundHole[] = []
  const out = loops.flatMap((loop): P[][] => {
    const circle = areaOf(loop) < 0 ? circleThrough(loop) : null
    if (!circle) return [[...loop]]
    const { x, y, radius } = circle
    if (radius < smallest) {
      filled.push({ x, y, radius })
      return []
    }
    open.push({ x, y, radius })
    // The corners stick out past the circle, so a thin wall needs more of them.
    const wall = Math.min(...loops.filter((l) => l !== loop).flatMap((l) => l.map((a, i) => {
      const e = sub(after(l, i), a)
      const s = Math.max(0, Math.min(1, ((x - a[0]) * e[0] + (y - a[1]) * e[1]) / (e[0] ** 2 + e[1] ** 2 || 1)))
      return Math.hypot(a[0] + e[0] * s - x, a[1] + e[1] * s - y)
    }))) - radius
    const n = [sides, 8, 12, 16, 24].find((k) => k >= sides && radius / Math.cos(Math.PI / k) - radius < wall / 2) ?? 24
    const reach = radius / Math.cos(Math.PI / n)
    return [Array.from({ length: n }, (_, k): P => {
      const turn = (-(k + 0.5) * 2 * Math.PI) / n
      return [x + reach * Math.cos(turn), y + reach * Math.sin(turn)]
    })]
  })
  return { loops: out, open, filled }
}

/** Convex pieces that together cover the outline exactly, or null if the outline is too broken to cut up. */
export function convexPieces(loops: readonly (readonly P[])[], most: number): P[][] | null {
  const all = loops.flat()
  if (!all.length) return null
  const eps = Math.max(...[0, 1].map((k) => Math.max(...all.map((p) => p[k]!)) - Math.min(...all.map((p) => p[k]!)))) * 1e-6
  const tidy = loops.map((l) => l.filter((p, i) => !near(p, l[(i + 1) % l.length]!, eps))).filter((l) => l.length > 2)
  const whole = tidy.reduce((sum, l) => sum + areaOf(l), 0)
  // One cut settles two inside corners at the very best, and joins a hole up or adds a piece.
  const corners = tidy.reduce((sum, l) => sum + l.filter((_, i) => isInside(l, i)).length, 0)
  if (1 + corners / 2 - (tidy.length - 1) > most) return null
  const work = regions(tidy.map((l) => [...l]))
  const done: P[][] = []
  // Each cut settles at least one inside corner, so more than this means something is wrong.
  for (let cuts = 0; work.length; cuts++) {
    if (cuts > 2000 || done.length + work.length > most) return null
    const region = work.pop()!
    const cut = bestCut(region, eps)
    if (cut) work.push(...make(region, cut))
    else if (region.length === 1) done.push(hullOf(region[0]!))
    else return null
  }
  const pieces = done.filter((p) => p.length > 2 && areaOf(p) > whole * 1e-6)
  const covered = pieces.reduce((sum, p) => sum + areaOf(p), 0)
  return Math.abs(covered - whole) < whole * 0.02 ? pieces : null
}
