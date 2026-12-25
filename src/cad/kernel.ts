// The one door to the CAD kernel, OpenCascade built as occt-wasm. The kernel works in millimetres; everything that
// leaves this file is in metres. Its WebAssembly file is LGPL and must stay a separate file that people can replace.
import { OcctKernel, type ShapeHandle } from 'occt-wasm'
import type { MassProperties, TriMesh } from './solid.ts'

export type { OcctKernel, ShapeHandle }

const MM = 1e-3
let kernel: Promise<OcctKernel> | null = null

/** Loads the kernel once: 5.4 MB to download and about 2 s to start, so only when someone needs it. `wasm` is a URL in a browser. */
export function loadKernel(wasm?: string): Promise<OcctKernel> {
  kernel ??= OcctKernel.init(wasm ? { wasm } : undefined)
  return kernel
}

/** Exact, from the real surfaces rather than triangles. The solid must be closed: the kernel does not check. */
export function massOf(k: OcctKernel, solid: ShapeHandle): MassProperties {
  const c = k.getCenterOfMass(solid)
  const i = k.getInertia(solid)
  const at = (row: number, column: number) => i[row * 3 + column]! * MM ** 5
  return {
    volume: k.getVolume(solid) * MM ** 3,
    com: [c.x * MM, c.y * MM, c.z * MM],
    inertia: [at(0, 0), at(1, 1), at(2, 2), at(0, 1), at(0, 2), at(1, 2)],
  }
}

/** Triangles that stay within `tolerance` metres of the real surface, and turn at most `turn` radians between neighbours. */
export function meshOf(k: OcctKernel, solid: ShapeHandle, tolerance = 0.0001, turn = 0.5): TriMesh {
  const mesh = k.tessellate(solid, { linearDeflection: tolerance / MM, angularDeflection: turn })
  return { positions: Float64Array.from(mesh.positions, (v) => v * MM), indices: Uint32Array.from(mesh.indices) }
}

/**
 * Every solid in a STEP file, in the kernel's millimetres whatever unit the file uses. Empty if it only has surfaces that
 * don't close up. `loose` is how many faces belong to no solid. Throws if the file is damaged.
 */
export function readStep(k: OcctKernel, text: string): { solids: ShapeHandle[]; sewn: boolean; loose: number } {
  const shape = k.importStep(text)
  const solids = k.getSubShapes(shape, 'solid')
  const faces = k.getSubShapes(shape, 'face')
  if (solids.length) return { solids, sewn: false, loose: faces.length - k.getSubShapes(k.makeCompound(solids), 'face').length }
  if (!faces.length) return { solids: [], sewn: false, loose: 0 }
  try {
    const joined = k.sewAndSolidify(faces)
    return { solids: k.getSubShapes(joined, 'solid').filter((s) => k.isValid(s) && k.getVolume(s) !== 0), sewn: true, loose: 0 }
  } catch {
    return { solids: [], sewn: true, loose: 0 }
  }
}
