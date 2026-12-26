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

/** Which closed shell each triangle is part of, and the volume of each shell. A hollow's is below zero. */
function shellsOf(solid: Manifold) {
  const { vertProperties: p, numProp: n, triVerts: t } = solid.getMesh()
  const parent = Uint32Array.from({ length: p.length / n }, (_, i) => i)
  const root = (i: number) => {
    let r = i
    while (parent[r] !== r) r = parent[r] = parent[parent[r]!]!
    return r
  }
  for (let i = 0; i < t.length; i += 3) for (const k of [1, 2]) parent[root(t[i + k]!)] = root(t[i]!)
  const volumes = new Map<number, number>()
  for (let i = 0; i < t.length; i += 3) {
    const [a, b, c] = [t[i]! * n, t[i + 1]! * n, t[i + 2]! * n]
    const v = p[a]! * (p[b + 1]! * p[c + 2]! - p[b + 2]! * p[c + 1]!) - p[a + 1]! * (p[b]! * p[c + 2]! - p[b + 2]! * p[c]!) + p[a + 2]! * (p[b]! * p[c + 1]! - p[b + 1]! * p[c]!)
    volumes.set(root(t[i]!), (volumes.get(root(t[i]!)) ?? 0) + v)
  }
  return { p, n, t, root, volumes }
}

/** How many separate solids there are. Splitting them up to count them would take far more memory. */
export const countSolids = (solid: Manifold) => [...shellsOf(solid).volumes.values()].filter((v) => v > 0).length

/** The same with any sealed hollows filled in, or null if it has none. */
export function withoutHollows(lib: ManifoldToplevel, solid: Manifold): Manifold | null {
  const { p, n, t, root, volumes } = shellsOf(solid)
  if (![...volumes.values()].some((v) => v < 0)) return null
  const kept = Array.from({ length: t.length / 3 }, (_, i) => i * 3).filter((i) => volumes.get(root(t[i]!))! > 0)
  const filled = new lib.Manifold(new lib.Mesh64({ numProp: n, vertProperties: Float64Array.from(p), triVerts: Uint32Array.from(kept.flatMap((i) => [t[i]!, t[i + 1]!, t[i + 2]!])) }))
  // A solid loose inside a hollow is now inside solid.
  return lib.Manifold.union(filled.decompose())
}

/** Takes detail away until few enough triangles are left, or until `most` millimetres of slack hasn't been enough. */
export function thin(solid: Manifold, triangles: number, least: number, most: number): Manifold {
  let out = solid
  // Big steps while there is far too much, because each one goes through every triangle.
  for (let slack = least; out.numTri() > triangles && slack < most; slack *= out.numTri() > triangles * 5 ? 4 : 1.6) {
    const simpler = out.simplify(slack)
    // Small loose pieces vanish altogether.
    if (simpler.volume() < solid.volume() * 0.99) {
      simpler.delete()
      break
    }
    if (out !== solid) out.delete()
    out = simpler
  }
  return out
}

export function fromManifold(solid: Manifold): TriMesh {
  const { vertProperties: p, numProp, triVerts } = solid.getMesh()
  const positions = new Float64Array((p.length / numProp) * 3)
  for (let i = 0; i < positions.length / 3; i++) for (let k = 0; k < 3; k++) positions[i * 3 + k] = p[i * numProp + k]! / MM
  return { positions, indices: Uint32Array.from(triVerts) }
}
