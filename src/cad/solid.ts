// What the CAD lane passes around: a solid's mass properties and its surface, both in SI units.
import type { Vec3 } from '../core/format.ts'

/** Mass properties of a solid whose density is 1 kg/m³, so mass equals volume. Multiply by the real density. */
export interface MassProperties {
  /** Cubic metres. */
  volume: number
  com: Vec3
  /** About the centre of mass: [xx, yy, zz, xy, xz, yz], as tensor entries, so xy is -∫xy dV. */
  inertia: [number, number, number, number, number, number]
}

export interface TriMesh {
  /** Metres, three numbers per point. */
  positions: Float64Array | Float32Array
  /** Three per triangle, anticlockwise seen from outside. */
  indices: Uint32Array
}

/**
 * Mass properties of a closed mesh, by adding up the pyramid under each triangle. The answer is wrong, and nothing
 * says so, if the mesh has a hole or an inside-out triangle. Check that first.
 */
export function massOfMesh({ positions: p, indices }: TriMesh): MassProperties {
  let volume = 0
  const first = [0, 0, 0]
  /** ∫ x_i x_j dV about the origin, as xx, yy, zz, xy, xz, yz. */
  const second = [0, 0, 0, 0, 0, 0]
  const pairs = [[0, 0], [1, 1], [2, 2], [0, 1], [0, 2], [1, 2]] as const
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => {
      const i = indices[t + k]! * 3
      return [p[i]!, p[i + 1]!, p[i + 2]!]
    }) as [number[], number[], number[]]
    const d = a[0]! * (b[1]! * c[2]! - b[2]! * c[1]!) - a[1]! * (b[0]! * c[2]! - b[2]! * c[0]!) + a[2]! * (b[0]! * c[1]! - b[1]! * c[0]!)
    volume += d / 6
    const s = [0, 1, 2].map((k) => a[k]! + b[k]! + c[k]!)
    for (let k = 0; k < 3; k++) first[k]! += (d * s[k]!) / 24
    pairs.forEach(([i, j], k) => (second[k]! += (d * (a[i]! * a[j]! + b[i]! * b[j]! + c[i]! * c[j]! + s[i]! * s[j]!)) / 120))
  }
  if (!(volume > 0)) throw new Error('This shape has no inside, so it has no mass. It may be a flat sheet, or inside out')
  const com = first.map((f) => f / volume) as Vec3
  const [xx, yy, zz, xy, xz, yz] = pairs.map(([i, j], k) => second[k]! - volume * com[i]! * com[j]!) as MassProperties['inertia']
  return { volume, com, inertia: [yy + zz, xx + zz, xx + yy, -xy, -xz, -yz] }
}
