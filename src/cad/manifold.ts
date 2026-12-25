// The mesh library: hulls, straight cuts and shadows of closed shapes. It works in millimetres here.
import Module, { type Manifold, type ManifoldToplevel } from 'manifold-3d'
import { Problem } from './problem.ts'
import type { TriMesh } from './solid.ts'

export type { Manifold, ManifoldToplevel }
export const MM = 1000

let library: Promise<ManifoldToplevel> | null = null

/** Loads it once. `wasm` is a URL in a browser. */
export function loadManifold(wasm?: string): Promise<ManifoldToplevel> {
  library ??= Module(wasm ? { locateFile: () => wasm } : undefined).then((lib) => (lib.setup(), lib))
  return library
}

export function toManifold(lib: ManifoldToplevel, { positions, indices }: TriMesh): Manifold {
  try {
    const mesh = new lib.Mesh64({ numProp: 3, vertProperties: Float64Array.from(positions, (v) => v * MM), triVerts: indices })
    return new lib.Manifold(mesh)
  } catch {
    throw new Problem('This surface folds or crosses itself, so there is no telling what is inside it. Check the shape in your CAD program')
  }
}

export function fromManifold(solid: Manifold): TriMesh {
  const { vertProperties: p, numProp, triVerts } = solid.getMesh()
  const positions = new Float64Array((p.length / numProp) * 3)
  for (let i = 0; i < positions.length / 3; i++) for (let k = 0; k < 3; k++) positions[i * 3 + k] = p[i * numProp + k]! / MM
  return { positions, indices: Uint32Array.from(triVerts) }
}
