// Turns a solid into a part file, which is all the rest of RoboRig ever sees of it.
import { PartFile, type Material, type Shape, type Vec3 } from '../core/format.ts'
import { DENSITY, MATERIAL_SOURCES } from '../core/materials.ts'
import type { z } from 'zod'
import type { Port } from '../core/format.ts'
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
