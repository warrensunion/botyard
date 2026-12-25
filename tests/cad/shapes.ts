// Shapes for the CAD tests, made by the real kernel, and an STL writer that has nothing to do with the reader.
import type { OcctKernel, ShapeHandle } from '../../src/cad/kernel.ts'
import type { TriMesh } from '../../src/cad/solid.ts'

type Make = (k: OcctKernel) => ShapeHandle
export const box = (k: OcctKernel, a: [number, number, number], b: [number, number, number]) => k.makeBoxFromCorners({ x: a[0], y: a[1], z: a[2] }, { x: b[0], y: b[1], z: b[2] })
/** A cylinder along z from `z`. */
export const post = (k: OcctKernel, x: number, y: number, z: number, r: number, h: number) => k.translate(k.makeCylinder(r, h), x, y, z)
/** Along x. */
export const bar = (k: OcctKernel, x: number, y: number, z: number, r: number, h: number) => k.transform(k.makeCylinder(r, h), [0, 0, 1, x, 1, 0, 0, y, 0, 1, 0, z])

export const plate: Make = (k) => box(k, [-30, -20, 0], [30, 20, 10])
export const plateWithHole: Make = (k) => k.cut(plate(k), post(k, 0, 0, -1, 8, 12))
/** Far more detail than 32 pieces can follow: 96 screw holes, half of them countersunk, 24 posts and four ribs. */
export const busyPlate: Make = (k) => {
  const grid = (nx: number, ny: number) => Array.from({ length: nx * ny }, (_, i) => [i % nx, Math.floor(i / nx)] as const)
  const [first] = [box(k, [0, 0, 0], [240, 160, 6])]
  const added = [...grid(6, 4).map(([i, j]) => post(k, 20 + i * 40, 20 + j * 40, 3, 5, 20)), ...[1, 3, 5, 7].map((j) => box(k, [0, j * 20 - 1.5, 3], [240, j * 20 + 1.5, 14]))]
  const holes = grid(12, 8).flatMap(([i, j]) => [post(k, 10 + i * 20, 10 + j * 20, -2, 1.7, 10), ...(j % 2 ? [post(k, 10 + i * 20, 10 + j * 20, 4, 3.5, 10)] : [])])
  return k.cutAll(added.reduce((all, a) => k.getSubShapes(k.fuse(all, a), 'solid')[0]!, first), holes)
}
export const ell: Make = (k) => k.fuse(box(k, [0, 0, 0], [40, 30, 3]), box(k, [0, 0, 0], [3, 30, 25]))

const outlineOf = (k: OcctKernel, points: [number, number][]) => k.makeFace(k.makeWire(points.map(([x, y], i) => {
  const [a, b] = points[(i + 1) % points.length]!
  return k.makeLineEdge({ x, y, z: 0 }, { x: a, y: b, z: 0 })
})))
const prism = (k: OcctKernel, sides: number, r: number) => outlineOf(k, Array.from({ length: sides }, (_, i) => [r * Math.cos((i * 2 * Math.PI) / sides), r * Math.sin((i * 2 * Math.PI) / sides)]))
const gear = (k: OcctKernel, teeth: number, root: number, tip: number) => outlineOf(k, Array.from({ length: teeth * 4 }, (_, i) => {
  const r = i % 4 < 2 ? root : tip
  const a = ((i + [0, 0.1, 0.25, -0.15][i % 4]!) * 2 * Math.PI) / (teeth * 4)
  return [r * Math.cos(a), r * Math.sin(a)]
}))

/** Everyday parts that should come out well, with how many pieces is still fair. */
export const PARTS: Record<string, { make: Make; most: number; gap: number }> = {
  box: { make: plate, most: 1, gap: 0.01 },
  cylinder: { make: (k) => k.makeCylinder(10, 25), most: 1, gap: 0.05 },
  ball: { make: (k) => k.makeSphere(12), most: 1, gap: 0.1 },
  tube: { make: (k) => k.cut(k.makeCylinder(12, 30), post(k, 0, 0, -1, 8, 32)), most: 8, gap: 0.7 },
  plateWithHole: { make: plateWithHole, most: 8, gap: 0.7 },
  ell: { make: ell, most: 2, gap: 0.01 },
  wedge: { make: (k) => k.extrude(k.makeFace(k.makeWire([[0, 0, 40, 0], [40, 0, 0, 20], [0, 20, 0, 0]].map(([a, b, c, d]) => k.makeLineEdge({ x: a!, y: b!, z: 0 }, { x: c!, y: d!, z: 0 })))), 0, 0, 15), most: 1, gap: 0.01 },
  /** Both legs drilled, each a different way. */
  bracket: { make: (k) => k.cutAll(ell(k), [post(k, 15, 15, -1, 5, 6), post(k, 30, 8, -1, 1.6, 6), post(k, 30, 22, -1, 1.6, 6), bar(k, -1, 8, 15, 1.6, 6), bar(k, -1, 22, 15, 1.6, 6)]), most: 9, gap: 0.5 },
  filletedEll: { make: (k) => {
    const s = k.getSubShapes(ell(k), 'solid')[0]!
    // The inside corner is the one edge that runs along y at x = 3, z = 3.
    const corner = k.getSubShapes(s, 'edge').filter((e) => {
      const c = k.getLinearCenterOfMass(e)
      return Math.hypot(c.x - 3, c.y - 15, c.z - 3) < 0.01
    })
    return k.fillet(s, corner, 4)
  }, most: 8, gap: 0.2 },
  channel: { make: (k) => k.cut(box(k, [0, 0, 0], [60, 24, 20]), box(k, [-1, 2, 2], [61, 22, 21])), most: 3, gap: 0.01 },
  tray: { make: (k) => k.cut(box(k, [0, 0, 0], [60, 40, 20]), box(k, [2, 2, 2], [58, 38, 21])), most: 5, gap: 0.01 },
  steps: { make: (k) => k.fuseAll([box(k, [0, 0, 0], [30, 20, 5]), box(k, [0, 0, 5], [20, 20, 10]), box(k, [0, 0, 10], [10, 20, 15])]), most: 3, gap: 0.01 },
  /** Holes with wide mouths, as for flat-headed screws. */
  countersunk: { make: (k) => k.cutAll(box(k, [0, 0, 0], [50, 30, 5]), [10, 40].flatMap((x) => [post(k, x, 15, -1, 1.6, 7), k.translate(k.makeCone(1.6, 3.4, 1.8), x, 15, 3.21)])), most: 4, gap: 1.9 },
  boss: { make: (k) => k.cut(k.fuse(box(k, [0, 0, 0], [40, 40, 4]), post(k, 20, 20, 4, 9, 12)), post(k, 20, 20, -1, 5, 20)), most: 20, gap: 0.8 },
  manyHoles: { make: (k) => k.cutAll(box(k, [0, 0, 0], [100, 100, 5]), [10, 30, 50, 70, 90].flatMap((x) => [10, 30, 50, 70, 90].map((y) => post(k, x, y, -1, 4, 7)))), most: 32, gap: 5 },
  fourHoles: { make: (k) => k.cutAll(box(k, [0, 0, 0], [80, 50, 5]), [15, 65].flatMap((x) => [12, 38].map((y) => post(k, x, y, -1, 5, 7)))), most: 32, gap: 0.5 },
  nut: { make: (k) => k.cut(k.extrude(prism(k, 6, 10), 0, 0, 8), post(k, 0, 0, -1, 5, 10)), most: 8, gap: 0.5 },
  gear: { make: (k) => k.cut(k.extrude(gear(k, 16, 14, 18), 0, 0, 6), post(k, 0, 0, -1, 4, 8)), most: 32, gap: 4.5 },
  elbowPipe: { make: (k) => k.cut(k.makeTorus(30, 8), box(k, [-50, -50, -10], [50, 0, 10])), most: 24, gap: 3 },
}

export function binaryStl({ positions: p, indices }: TriMesh, unit = 1e-3): Uint8Array {
  const out = new Uint8Array(84 + (indices.length / 3) * 50)
  const view = new DataView(out.buffer)
  view.setUint32(80, indices.length / 3, true)
  indices.forEach((i, n) => {
    for (let k = 0; k < 3; k++) view.setFloat32(84 + Math.floor(n / 3) * 50 + 12 + (n % 3) * 12 + k * 4, p[i * 3 + k]! / unit, true)
  })
  return out
}
