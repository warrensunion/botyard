// Works out what a part should collide with. MuJoCo wraps every mesh in its convex hull, which would fill in each hole
// and notch, so a part has to be handed over as convex pieces that leave them open.
import type { z } from 'zod'
import type { Shape, Vec3 } from '../core/format.ts'
import { quatConj, rotate } from '../core/math.ts'
import { circleThrough, type Features } from './features.ts'
import { intrusion } from './intrusion.ts'
import { areaOf, convexPieces, squareOff, trim, type P } from './flat-pieces.ts'
import { outline } from './make-part.ts'
import { MM, countSolids, fromManifold, thin, withoutHollows, type Manifold, type ManifoldToplevel } from './manifold.ts'
import { along, dot, frame, minus, size, turnTo, unit } from './vec.ts'

export interface Collision {
  /** The whole part as one box, cylinder or ball, if that's what it is. */
  simple: z.input<typeof Shape> | null
  /** Convex pieces, in metres. Always there, `simple` or not. */
  hulls: Vec3[][]
  /** About how far the pieces are from the real surface at worst, leaving out `filled` holes. Metres. */
  gap: number
  /** Round holes left out because they are too small. Metres across. */
  filled: number[]
  /** About how wide the widest space is that should be open and isn't, because the part has too much detail. Metres, 0 if there is none. */
  blocked: number
}

export interface PieceOptions {
  /** Round holes narrower than this are filled. Metres. */
  smallest?: number
}

/** Never more than this. */
const MOST = 32
/** How small a difference is worth a cut, against the first try, when something is still blocked after it. */
const FINER = [0.1, 0.01]
/** The same, for when the first try cut so finely that it ran out of pieces. */
const COARSER = [25]
/** Reaching this far into open space can be put down to following a curve with flat sides. Millimetres. */
const SLIGHT = 1.5
/** Closer than this is touching. Millimetres. */
const TOUCHING = 0.01
/** Past this many, a cut has to be worth it. */
const ENOUGH = 8
/** MuJoCo takes up to 64 points a piece, and a slab has two of each. */
const CORNERS = 32

interface Lump {
  solid: Manifold
  volume: number
  /** How much its best simple stand-in adds that isn't there. */
  excess: number
  /** The direction it is one constant outline along, or null to wrap it whole. */
  axis: Vec3 | null
  stuck?: boolean
}

export function piecesOf(lib: ManifoldToplevel, solid: Manifold, features: Features, { smallest = 0.006 }: PieceOptions = {}): Collision {
  const mm = (v: Vec3): Vec3 => [v[0] * MM, v[1] * MM, v[2] * MM]
  const spread = (m: Manifold) => {
    const { min, max } = m.boundingBox()
    return size(minus(max as Vec3, min as Vec3))
  }
  const span = spread(solid)

  // Small holes go first, so nothing below spends pieces on them. A plug is a hair wide, so it leaves no film behind.
  const small = smallest * 0.995 // A hole of exactly that size stays open, whatever the rounding.
  const filled: number[] = []
  const plugs = features.holes.flatMap((h) => {
    // Where it runs into another hole, the plug stops short, so it doesn't stick out into that one.
    const deep = h.through ? h.depth : h.whole
    if (h.radius * 2 >= small || deep <= 0) return []
    const other = features.holes.find((o) => o !== h && h.through && dot(o.normal, h.normal) < -0.99 && size(minus(along(h.pos, h.normal, -h.depth), o.pos)) < h.radius * 0.1)
    if (other && features.holes.indexOf(other) < features.holes.indexOf(h)) return []
    filled.push(h.radius * 2)
    const [u, v] = frame(h.normal)
    const plug = (depth: number, length: number, low: number, high: number) =>
      lib.Manifold.cylinder(length * MM, low * MM * 1.02, high * MM * 1.02, 32).transform([...u, 0, ...v, 0, ...h.normal, 0, ...mm(along(h.pos, h.normal, -depth)), 1])
    // A countersunk hole widens at its far end, so its plug does too.
    const mouth = features.holes.flatMap((o) => {
      const down = -dot(minus(o.pos, h.pos), h.normal)
      const isIt = o.depth === 0 && dot(o.normal, h.normal) < -0.99 && down > h.depth && down < h.depth + o.radius * 4 && size(minus(along(h.pos, h.normal, -down), o.pos)) < h.radius * 0.1
      return isIt ? [plug(down, down - h.depth, o.radius, h.radius)] : []
    })
    return [plug(deep, deep, h.radius, h.radius), ...mouth]
  })
  // Fine detail costs time and changes nothing anyone could feel.
  let body = thin(plugs.length ? lib.Manifold.union([solid, ...plugs]) : solid, 6000, span * 2e-4, span * 0.03)
  if (countSolids(body) > MOST) {
    const hull = body.hull()
    const over = intrusion(lib, [hull], body)
    return { simple: null, hulls: [outline(fromManifold(hull))], gap: over / MM, filled, blocked: (over * 2) / MM }
  }
  // Nothing can get into a sealed hollow, so there's no need to leave it open.
  body = withoutHollows(lib, body) ?? body
  const whole = body.volume()

  const axes: Vec3[] = []
  for (const f of features.faces.toSorted((a, b) => b.area - a.area)) {
    if (axes.length < 4 && axes.every((a) => Math.abs(dot(a, f.normal)) < 0.999)) axes.push(f.normal)
  }
  for (const a of [[0, 0, 1], [0, 1, 0], [1, 0, 0]] as Vec3[]) if (axes.length < 3 && axes.every((b) => Math.abs(dot(a, b)) < 0.9)) axes.push(a)

  // With its small holes filled a plate may pass for a plain box, but it should still look like a plate with holes.
  // A small hole in a big plate hardly changes its volume, so also make sure that nothing is open.
  const plain = filled.length ? null : asOneShape(body, axes, whole)
  const simple = plain && intrusion(lib, [body.hull()], body) < span * 2e-3 ? plain : null

  const measure = (m: Manifold, care: number): Lump => {
    const volume = m.volume()
    const hull = m.hull()
    const lump: Lump = { solid: m, volume, excess: Math.max(0, hull.volume() - volume), axis: null }
    hull.delete()
    if (lump.excess < whole * 1e-4 * care) return lump
    for (const axis of axes) {
      const up = upright(m, axis)
      const { min, max } = up.boundingBox()
      const shadow = up.project()
      const excess = Math.max(0, shadow.area() * (max[2] - min[2]) - volume)
      if (excess < lump.excess * 0.8) Object.assign(lump, { excess, axis })
      up.delete()
      shadow.delete()
    }
    return lump
  }

  /** Every flat face is a place the shape changes, so those are the first places to try. Even slices are for curved parts. */
  const planes = features.faces.map((f) => ({ normal: f.normal, height: dot(f.normal, mm(f.pos)) }))
    .filter((p, i, all) => !all.slice(0, i).some((q) => Math.abs(Math.abs(dot(p.normal, q.normal)) - 1) < 1e-4 && Math.abs(Math.abs(p.height) - Math.abs(q.height)) < span * 1e-4 && dot(p.normal, q.normal) * p.height * q.height >= 0))
    .slice(0, 40)
  const cut = (lump: Lump, most: number, care: number): Lump[] | null => {
    const attempt = (candidates: typeof planes, need: number) => {
      let best: { parts: Lump[]; score: number } | null = null
      for (const { normal, height } of candidates) {
        const [above, below] = lump.solid.splitByPlane(normal, height)
        const lost = Math.min(above.volume(), below.volume()) < lump.volume * 1e-3
        const solids = lost ? [] : [above, below].flatMap((m) => m.decompose()).filter((m) => m.volume() > whole * 1e-6)
        const useless = lost || solids.length > most
        const parts = useless ? [] : solids.map((s) => measure(s, care))
        above.delete()
        below.delete()
        // Of two cuts that do as well, take the one that leaves fewer pieces.
        const score = parts.reduce((sum, p) => sum + p.excess, 0) + parts.length * whole * 1e-3 * care
        if (useless || score > need || (best && score >= best.score)) for (const p of parts) p.solid.delete()
        else {
          for (const p of best?.parts ?? []) p.solid.delete()
          best = { parts, score }
        }
      }
      return best
    }
    const found = attempt(planes, lump.excess * 0.6)
    if (found) return found.parts
    const slices = axes.slice(0, 3).flatMap((normal) => {
      const up = upright(lump.solid, normal)
      const { min, max } = up.boundingBox()
      up.delete()
      return [0.25, 0.5, 0.75].map((s) => ({ normal, height: min[2] + (max[2] - min[2]) * s }))
    })
    return attempt([...planes, ...slices], lump.excess * 0.92)?.parts ?? null
  }

  const lumpsOf = (care: number): Lump[] => {
    const lumps: Lump[] = body.decompose().map((m) => measure(m, care))
    while (lumps.length < MOST * 0.75) {
      const left = lumps.reduce((sum, l) => sum + l.excess, 0)
      if (left < whole * 0.005 * care || (lumps.length >= ENOUGH && left < whole * 0.03 * care)) break
      const worst = lumps.filter((l) => !l.stuck).toSorted((a, b) => b.excess - a.excess)[0]
      if (!worst || worst.excess < whole * 0.002 * care) break
      const parts = cut(worst, MOST - lumps.length + 1, care)
      if (parts) lumps.splice(lumps.indexOf(worst), 1, ...parts)
      else worst.stuck = true
    }
    return lumps
  }
  /** Null if it ran out of pieces and that's no use, because the one before did too. Measuring it would be slow. */
  const attempt = (lumps: Lump[], enough: boolean) => {
    const { hulls, open, short } = hullsOf(lib, lumps, features, small)
    if (short && enough) return null
    const joined = joinUp(lib, hulls, open, whole)
    return { hulls: joined, short, lumps: lumps.length, over: simple ? 0 : intrusion(lib, joined.map((h) => wrap(lib, h)), body) }
  }

  let best = attempt(lumpsOf(1), false)!
  // One hole can be next to nothing of a big part, so its size alone doesn't say whether it's worth a cut.
  for (const care of best.short ? COARSER : FINER) {
    if (best.over <= SLIGHT) break
    const lumps = lumpsOf(care)
    if (best.short && lumps.length === best.lumps) continue
    const next = attempt(lumps, best.short)
    if (next && next.over < best.over * 0.9) best = next
  }
  const { hulls, over } = best
  const missing = worstGap(simple ? [depthIn(simple)] : hulls.map((h) => depthInHull(lib, h)), fromManifold(body))
  return { simple, hulls, gap: Math.max(missing, over / MM), filled, blocked: over > SLIGHT ? (over * 2) / MM : 0 }
}

/** Turns a lump so that `axis` points up. */
function upright(m: Manifold, axis: Vec3): Manifold {
  const [u, v] = frame(axis)
  return m.transform([u[0], v[0], axis[0], 0, u[1], v[1], axis[1], 0, u[2], v[2], axis[2], 0, 0, 0, 0, 1])
}

/** Each lump as convex pieces, and the space left open in them. `short` if there weren't enough pieces for them all. */
function hullsOf(lib: ManifoldToplevel, lumps: readonly Lump[], features: Features, small: number): { hulls: Vec3[][]; open: Manifold[]; short: boolean } {
  // Cut each lump into pieces. If there are too many, follow slots less closely, then let thin walls go, then use fewer sides, then
  // fill the smallest holes first.
  let hulls: Vec3[][] = []
  let open: Manifold[] = []
  let short = false
  const radii = [...new Set(features.holes.map((h) => h.radius))].sort((a, b) => a - b)
  const outlines = lumps.map((l) => (l.axis ? outlineOf(lib, upright(l.solid, l.axis)) : null))
  const plans = [[8, 24], [8, 24], [8, 12], [6, 8], [6, 6], [4, 4]].map(([sides, finest], i) => ({ sides: sides!, finest: finest!, fill: 0, each: i ? 0 : ENOUGH }))
  for (const r of [...radii.map((r) => r * 1.001), Infinity]) plans.push({ sides: 4, finest: 4, fill: r, each: 0 })
  for (const { sides, finest, fill, each } of plans) {
    hulls = []
    open = []
    short = fill > 0
    let tooMany = false
    for (const [i, lump] of lumps.entries()) {
      const flat = outlines[i]
      // Every lump after this one needs a piece too.
      const slab = flat && slabs(lib, flat, { sides, finest, each, smallest: Math.max(fill * MM, small * MM / 2) }, MOST - hulls.length - (lumps.length - 1 - i))
      if (!slab) {
        // Wrapping it whole is the last resort, not the first.
        if (flat && fill !== Infinity) {
          tooMany = true
          break
        }
        hulls.push(outline(fromManifold(lump.solid.hull())))
        continue
      }
      const [u, v] = frame(lump.axis!)
      const back = ([x, y]: P, up: number): Vec3 => along(along(along([0, 0, 0], u, x), v, y), lump.axis!, up)
      for (const piece of slab.pieces) hulls.push([slab.low, slab.high].flatMap((h) => piece.map((p) => back(p, h).map((n) => n / MM) as Vec3)))
      if (slab.open.length) open.push(sectionOf(lib, slab.open).extrude(slab.high - slab.low).transform([...u, 0, ...v, 0, ...lump.axis!, 0, ...back([0, 0], slab.low), 1]))
    }
    if (!tooMany) break
  }
  return { hulls, open, short }
}

/** A slab's shadow along z, with fewer and fewer points on everything but its round holes. `others` are the openings that aren't round. */
interface Outline { low: number; high: number; round: P[][]; others: P[][]; simpler: { loops: P[][]; last: boolean }[] }

function outlineOf(lib: ManifoldToplevel, up: Manifold): Outline {
  const { min, max } = up.boundingBox()
  const span = Math.max(max[0] - min[0], max[1] - min[1])
  const shadow = up.project()
  up.delete()
  const full = shadow.toPolygons() as P[][]
  shadow.delete()
  // Round holes get flat sides of their own. Taking points off them would only stop them looking round.
  const round = full.filter((l) => areaOf(l) < 0 && circleThrough(l))
  const outside = sectionOf(lib, full.filter((l) => areaOf(l) > 0))
  const openings = full.filter((l) => areaOf(l) < 0 && !round.includes(l)).map((l) => ({ loop: l, section: sectionOf(lib, [l.toReversed()]) }))
  const simpler: Outline['simpler'] = []
  let points = Infinity
  // An inside curve needs a cut at every step along it, so there have to be coarser ones to fall back on.
  for (let slack = span * 1e-4; slack < span * 0.03; slack *= 1.8) {
    const last = slack >= span * 0.015
    const less = outside.simplify(slack)
    const loops = less.toPolygons() as P[][]
    less.delete()
    for (const { loop, section } of openings) {
      const plain = section.simplify(slack)
      // Straight cuts across a curve would block the edge of the opening, so widen it until all of the real one is inside.
      const wider = plain.offset(sticksOut(loop, plain.toPolygons() as P[][]), 'Miter', 2)
      loops.push(...(wider.toPolygons() as P[][]).map((l) => l.toReversed()))
      plain.delete()
      wider.delete()
    }
    const now = loops.reduce((sum, l) => sum + l.length, 0)
    if (now < points || last) simpler.push({ loops, last })
    points = now
  }
  outside.delete()
  for (const { section } of openings) section.delete()
  return { low: min[2], high: max[2], round, others: openings.map((o) => o.loop.toReversed()), simpler }
}

const sectionOf = (lib: ManifoldToplevel, loops: readonly P[][]) => new lib.CrossSection(loops.map((l) => l.map(([x, y]): [number, number] => [x, y])))

/** How far the points of a loop get outside an area. */
function sticksOut(loop: readonly P[], area: readonly P[][]): number {
  let worst = 0
  for (const [x, y] of loop) {
    let near = Infinity
    let inside = false
    for (const l of area) l.forEach((a, i) => {
      const b = l[(i + 1) % l.length]!
      const e = [b[0] - a[0], b[1] - a[1]] as const
      const s = Math.max(0, Math.min(1, ((x - a[0]) * e[0] + (y - a[1]) * e[1]) / (e[0] ** 2 + e[1] ** 2 || 1)))
      near = Math.min(near, Math.hypot(a[0] + e[0] * s - x, a[1] + e[1] * s - y))
      if (a[1] > y !== b[1] > y && x < a[0] + ((y - a[1]) / e[1]) * e[0]) inside = !inside
    })
    if (!inside) worst = Math.max(worst, near)
  }
  return worst
}

/** One slab as flat pieces, with `each` more to spend on every opening that isn't round. Null if that would take too many. */
function slabs(lib: ManifoldToplevel, { low, high, round, others, simpler }: Outline, { sides, finest, each, smallest }: { sides: number; finest: number; each: number; smallest: number }, most: number) {
  for (const { loops, last } of simpler) {
    const flat = squareOff([...loops, ...round], sides, smallest, finest)
    // Widened openings can run into each other or off the edge.
    const section = sectionOf(lib, flat.loops)
    const pieces = convexPieces(section.toPolygons() as P[][], most)
    section.delete()
    if (!pieces) continue
    if (pieces.length - flat.open.length * sides > ENOUGH + others.length * each && !last) continue
    const circles = flat.open.map(({ x, y, radius }) => Array.from({ length: 24 }, (_, i): P => [x + radius * 0.98 * Math.cos((i * Math.PI) / 12), y + radius * 0.98 * Math.sin((i * Math.PI) / 12)]))
    return { pieces: pieces.map((p) => trim(p, CORNERS)), low, high, open: [...circles, ...others] }
  }
  return null
}

/** A part that is simply a box, a cylinder or a ball should be one. They touch things more smoothly than meshes do. */
function asOneShape(body: Manifold, axes: readonly Vec3[], volume: number): Collision['simple'] {
  const { positions } = fromManifold(body)
  const reach = (d: Vec3) => {
    let [lo, hi] = [Infinity, -Infinity]
    for (let i = 0; i < positions.length; i += 3) {
      const h = positions[i]! * d[0] + positions[i + 1]! * d[1] + positions[i + 2]! * d[2]
      lo = Math.min(lo, h)
      hi = Math.max(hi, h)
    }
    return { middle: (lo + hi) / 2, length: hi - lo }
  }
  const real = volume / MM ** 3
  const close = (v: number) => Math.abs(v / real - 1) < 0.004
  for (const z of axes) {
    const beside = axes.find((a) => Math.abs(dot(a, z)) < 1e-3)
    const [x, y] = frame(z, beside)
    const [a, b, c] = [reach(x), reach(y), reach(z)]
    const pos = along(along(along([0, 0, 0], x, a.middle), y, b.middle), z, c.middle)
    if (close(a.length * b.length * c.length)) return { type: 'box', size: [a.length, b.length, c.length], pos, quat: turnTo(x, y, z) }
    // Round if it is as wide across the diagonal as it is along both sides.
    const across = [x, y, unit(along(x, y, 1)), unit(along(x, y, -1))].map((d) => reach(d).length)
    const radius = Math.max(...across) / 2
    if (Math.min(...across) < radius * 2 * 0.99) continue
    if (close(Math.PI * radius ** 2 * c.length)) return { type: 'cylinder', radius, length: c.length, pos, quat: turnTo(x, y, z) }
    if (c.length > radius * 1.98 && c.length < radius * 2.02 && Math.abs(((4 / 3) * Math.PI * radius ** 3) / real - 1) < 0.01) return { type: 'sphere', radius, pos }
  }
  return null
}

const wrap = (lib: ManifoldToplevel, points: readonly Vec3[]) => lib.Manifold.hull(points.map((p): Vec3 => [p[0] * MM, p[1] * MM, p[2] * MM]))

/** Joins pieces that touch and whose shared wrapping adds next to nothing, but never across an opening. */
function joinUp(lib: ManifoldToplevel, hulls: Vec3[][], open: readonly Manifold[], whole: number): Vec3[][] {
  const out = hulls.map((points) => {
    const solid = wrap(lib, points)
    return { points, solid, volume: solid.volume() }
  }).filter((h) => h.volume > whole * 1e-7)
  for (let merged = true; merged;) {
    merged = false
    for (let i = 0; i < out.length && !merged; i++) for (let j = i + 1; j < out.length && !merged; j++) {
      const [a, b] = [out[i]!, out[j]!]
      const both = wrap(lib, [...a.points, ...b.points])
      const volume = both.volume()
      // Next to nothing of the whole part can still be a bar from one thin piece to another, so it has to be little of them too.
      const added = volume - a.volume - b.volume
      if (added < Math.min(whole * 5e-4, (a.volume + b.volume) * 0.1) && a.solid.minGap(b.solid, TOUCHING) < TOUCHING && open.every((o) => both.intersect(o).volume() < whole * 1e-6)) {
        const points = outline(fromManifold(both))
        out[i] = { points, solid: wrap(lib, points), volume }
        out.splice(j, 1)
        merged = true
      }
      both.delete()
    }
  }
  return out.map((h) => h.points)
}

/** How far inside a shape a point is. Negative outside. */
type Depth = (p: Vec3) => number

function depthIn(shape: NonNullable<Collision['simple']>): Depth {
  const inverse = quatConj(shape.quat ?? [1, 0, 0, 0])
  return (p) => {
    const [x, y, z] = rotate(inverse, minus(p, shape.pos ?? [0, 0, 0]))
    switch (shape.type) {
      case 'box': return Math.min(shape.size[0] / 2 - Math.abs(x), shape.size[1] / 2 - Math.abs(y), shape.size[2] / 2 - Math.abs(z))
      case 'cylinder': return Math.min(shape.radius - Math.hypot(x, y), shape.length / 2 - Math.abs(z))
      case 'sphere': return shape.radius - Math.hypot(x, y, z)
      case 'mesh': throw new Error('A mesh is not one simple shape')
    }
  }
}

function depthInHull(lib: ManifoldToplevel, points: Vec3[]): Depth {
  const { positions: p, indices: t } = fromManifold(wrap(lib, points))
  const at = (i: number): Vec3 => [p[i * 3]!, p[i * 3 + 1]!, p[i * 3 + 2]!]
  const sides = Array.from({ length: t.length / 3 }, (_, i) => {
    const [a, b, c] = [at(t[i * 3]!), at(t[i * 3 + 1]!), at(t[i * 3 + 2]!)]
    const [e, f] = [minus(b, a), minus(c, a)]
    const normal = unit([e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]])
    return { normal, height: dot(normal, a) }
  }).filter((s) => size(s.normal) > 0.5)
  return (q) => Math.min(...sides.map((s) => s.height - dot(s.normal, q)))
}

/** The furthest any point on the real surface is from the nearest piece, outside all of them. */
function worstGap(shapes: readonly Depth[], { positions, indices }: ReturnType<typeof fromManifold>): number {
  const corner = (i: number): Vec3 => [positions[i * 3]!, positions[i * 3 + 1]!, positions[i * 3 + 2]!]
  let worst = 0
  const step = Math.max(1, Math.floor(indices.length / 3 / 2000)) * 3
  for (let t = 0; t < indices.length; t += step) {
    const [a, b, c] = [corner(indices[t]!), corner(indices[t + 1]!), corner(indices[t + 2]!)]
    for (const [i, j, k] of [[1, 0, 0], [1, 1, 1], [1, 1, 0], [0, 1, 1], [1, 0, 1]] as const) {
      const n = i + j + k
      const p = [0, 1, 2].map((m) => (a[m]! * i + b[m]! * j + c[m]! * k) / n) as Vec3
      const depth = Math.max(...shapes.map((s) => s(p)))
      worst = Math.max(worst, -depth)
    }
  }
  return worst
}
