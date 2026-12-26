// Turns a solid into a part file, which is all the rest of RoboRig ever sees of it.
import { PartFile, type Material, type Port, type Quat, type Shape, type Vec3 } from '../core/format.ts'
import { DENSITY, MATERIAL_SOURCES } from '../core/materials.ts'
import type { z } from 'zod'
import { toDataUrl, writeGlb } from './glb.ts'
import type { MassProperties, TriMesh } from './solid.ts'

export interface NewPart {
  id: string
  name: string
  summary?: string
  material: Material
  mass: MassProperties
  surface: TriMesh
  /** Convex pieces to collide with. Left out, the part collides as one solid lump with its hollows filled in. */
  hulls?: Vec3[][]
  /** The whole part as one plain shape, if it is one. Then `hulls` and `display` aren't needed. */
  simple?: z.input<typeof Shape> | null
  ports?: z.input<typeof Port>[]
  color?: string
  finish?: Shape['finish']
  /** A GLB to draw, as a data: URL. */
  display?: string
}

export function makePart(p: NewPart): PartFile {
  const density = DENSITY[p.material]
  const source = MATERIAL_SOURCES[density.source]
  const look = { ...(p.color ? { color: p.color } : {}), ...(p.finish ? { finish: p.finish } : {}) }
  return PartFile.parse({
    format: 'roborig.part/1',
    id: p.id,
    name: p.name,
    category: 'custom',
    summary: p.summary ?? `Made of ${p.material}`,
    sources: source ? { [density.source]: source } : {},
    bodies: [{
      id: 'body',
      mass: { value: p.mass.volume * density.value, source: 'derived', note: `Volume × ${density.value} kg/m³ for solid ${p.material} (${density.source})` },
      com: p.mass.com,
      inertia: p.mass.inertia.map((i) => i * density.value),
      material: p.material,
      shapes: [{ ...(p.simple ?? { type: 'mesh', hulls: p.hulls ?? [outline(p.surface)], ...(p.display ? { display: p.display } : {}) }), ...look }],
    }],
    ports: p.ports ?? [],
  })
}

const UPRIGHT: Quat = [1, 0, 0, 0]
// Taking it from 0 keeps -0 out of the file.
const flip = ([x, y, z]: Vec3): Vec3 => [x, 0 - y, z]
/** The same spot on the mirror image. A place still has to be a turn, not a reflection, so its own y swaps ends. */
export const flipPose = (p: { pos: Vec3; quat: Quat }): { pos: Vec3; quat: Quat } => ({ pos: flip(p.pos), quat: [p.quat[0], 0 - p.quat[1], p.quat[2], 0 - p.quat[3]] })

/** Its mirror image, left for right: what the other hand of a gripper needs. `display` is left out, because it has to be drawn again. */
export function mirrored(p: NewPart): NewPart {
  const { display: _, ...rest } = p
  const [xx, yy, zz, xy, xz, yz] = p.mass.inertia
  const positions = p.surface.positions.map((v, i) => (i % 3 === 1 ? 0 - v : v))
  // Turned inside out by the mirror, so each triangle goes the other way round.
  const indices = p.surface.indices.map((_, i, all) => all[i % 3 === 0 ? i : i % 3 === 1 ? i + 1 : i - 1]!)
  return {
    ...rest,
    mass: { volume: p.mass.volume, com: flip(p.mass.com), inertia: [xx, yy, zz, 0 - xy, xz, 0 - yz] },
    surface: { positions, indices },
    ...(p.hulls ? { hulls: p.hulls.map((h) => h.map(flip)) } : {}),
    ...(p.simple ? { simple: { ...p.simple, ...flipPose({ pos: p.simple.pos ?? [0, 0, 0], quat: p.simple.quat ?? UPRIGHT }) } } : {}),
    ...(p.ports ? { ports: p.ports.map((s) => ({ ...s, ...flipPose({ pos: s.pos, quat: s.quat ?? UPRIGHT }) })) } : {}),
  }
}

/** The other one of a pair, as a part of its own. */
export function twinOf(p: NewPart): PartFile {
  const twin = mirrored(p)
  return makePart({ ...twin, id: `${p.id}-mirrored`, name: `${p.name}, mirrored`, ...(p.display ? { display: toDataUrl(writeGlb(twin.surface)) } : {}) })
}

/** Up to 64 of the shape's own outermost points. Their hull never sticks out past the shape's own hull. */
export function outline({ positions: p }: TriMesh, most = 64): Vec3[] {
  const points = new Map<string, Vec3>()
  for (let i = 0; i < p.length; i += 3) {
    const v: Vec3 = [p[i]!, p[i + 1]!, p[i + 2]!]
    points.set(v.map((x) => Math.round(x * 1e7)).join(), v)
  }
  const all = [...points.values()]
  if (all.length <= most) return all
  const chosen = new Set<Vec3>()
  for (let i = 0; i < most; i++) {
    // Directions spread evenly over a sphere.
    const z = 1 - (2 * i + 1) / most
    const r = Math.sqrt(1 - z * z)
    const turn = i * Math.PI * (3 - Math.sqrt(5))
    const d = [r * Math.cos(turn), r * Math.sin(turn), z]
    let best = all[0]!
    let far = -Infinity
    for (const v of all) {
      const along = v[0] * d[0]! + v[1] * d[1]! + v[2] * d[2]!
      if (along > far) [far, best] = [along, v]
    }
    chosen.add(best)
  }
  return [...chosen]
}
