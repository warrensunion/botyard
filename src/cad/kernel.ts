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

/** Triangles that stay within `tolerance` metres of the real surface. */
export function meshOf(k: OcctKernel, solid: ShapeHandle, tolerance = 0.0001): TriMesh {
  const mesh = k.tessellate(solid, { linearDeflection: tolerance / MM })
  return { positions: Float64Array.from(mesh.positions, (v) => v * MM), indices: Uint32Array.from(mesh.indices) }
}
