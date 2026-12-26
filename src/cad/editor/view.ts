// What the page needs to draw a solid and let people click on it. Millimetres, like the design it came from.
import type { OcctKernel, ShapeHandle } from 'occt-wasm'
import { frameOn, type Body, type Frame } from './build.ts'
import type { Point, Point3 } from './design.ts'

export interface FaceView {
  /** The steps it came from, and which of their faces it is. */
  names: string[]
  /** Its run of numbers in `indices`. */
  start: number
  count: number
  /** Where a sketch on it would be drawn. Null for a curved face. */
  frame: Frame | null
}
export interface EdgeView {
  points: Float32Array
  /** The names of the two faces that meet there. Null for the seam down a round face, which isn't really an edge. */
  between: [string, string] | null
}
export interface SolidView {
  positions: Float32Array
  normals: Float32Array
  indices: Uint32Array
  faces: FaceView[]
  edges: EdgeView[]
  low: Point3
  high: Point3
  /** Cubic millimetres. */
  volume: number
}

export function viewOf(k: OcctKernel, { solid, names }: Body): SolidView {
  const box = k.getBoundingBox(solid)
  const across = Math.hypot(box.xmax - box.xmin, box.ymax - box.ymin, box.zmax - box.zmin)
  const mark = k.checkpoint()
  try {
    const mesh = k.meshShape(solid, { linearDeflection: Math.max(0.01, across * 5e-4), angularDeflection: 0.2 })
    const shapes = k.getSubShapes(solid, 'face')
    const groups = mesh.faceGroups!
    const faces = Array.from(mesh.faceGroupsIndexed!, (at, i): FaceView => ({ names: names[at]!, start: groups[i * 3]!, count: groups[i * 3 + 1]!, frame: flat(k, shapes[at]!) }))
    return {
      positions: mesh.positions, normals: mesh.normals, indices: mesh.indices, faces, edges: edgesOf(k, solid, names),
      low: [box.xmin, box.ymin, box.zmin], high: [box.xmax, box.ymax, box.zmax], volume: k.getVolume(solid),
    }
  } finally {
    k.releaseSince(mark)
  }
}

function flat(k: OcctKernel, face: ShapeHandle): Frame | null {
  if (k.surfaceType(face) !== 'plane') return null
  const { uMin, uMax, vMin, vMax } = k.uvBounds(face)
  const [n, p] = [k.surfaceNormal(face, (uMin + uMax) / 2, (vMin + vMax) / 2), k.getSurfaceCenterOfMass(face)]
  return frameOn([n.x, n.y, n.z], [p.x, p.y, p.z])
}

function edgesOf(k: OcctKernel, solid: ShapeHandle, names: string[][]): EdgeView[] {
  const { points, edgeGroups, edgeGroupsIndexed } = k.wireframe(solid)
  const { offsets, values } = k.ancestorsIndexed(solid, 'edge', 'face')
  return Array.from(edgeGroupsIndexed, (edge, i) => {
    const [a, b] = values.subarray(offsets[edge]!, offsets[edge + 1]!)
    const start = edgeGroups[i * 3]!
    // Both are counted in numbers, three to a point.
    return { points: points.slice(start, start + edgeGroups[i * 3 + 1]!), between: a === undefined || b === undefined || a === b ? null : [names[a]![0]!, names[b]![0]!] }
  })
}

/** The solid's edges as seen looking straight at a plane, for drawing a sketch over. */
export function behind(view: SolidView, f: Frame): Point[][] {
  const on = (way: Point3, p: Float32Array, i: number) => way[0] * (p[i]! - f.at[0]) + way[1] * (p[i + 1]! - f.at[1]) + way[2] * (p[i + 2]! - f.at[2])
  return view.edges.map(({ points }) => Array.from({ length: points.length / 3 }, (_, i): Point => [on(f.x, points, i * 3), on(f.y, points, i * 3)]))
}
