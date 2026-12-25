// Reads triangle files: STL, 3MF and GLB. The files come from anywhere, so nothing in them is trusted.
import { unzipSync } from 'three/addons/libs/fflate.module.js'
import { readGlb } from '../glb.ts'
import { Problem, TOO_DETAILED } from '../problem.ts'
import type { TriMesh } from '../solid.ts'

export interface RawMesh extends TriMesh {
  /** How long one unit of the file is, or null if the file doesn't say. */
  metresPerUnit: number | null
}

export const MOST_TRIANGLES = 500_000
/** The biggest file inside a 3MF once unpacked. A tiny zip can hold an enormous one. */
const MOST_UNPACKED = 300e6

const cutOff = (kind: string) => new Problem(`This ${kind} stops partway through. Export or download it again`)

/** Triangles with a point of their own at each corner. Joining them up comes later. */
function loose(corners: number[] | Float64Array, metresPerUnit: number | null): RawMesh {
  if (!corners.length) throw new Problem('This file has no triangles in it')
  return { positions: Float64Array.from(corners), indices: Uint32Array.from({ length: corners.length / 3 }, (_, i) => i), metresPerUnit }
}

export function readStl(bytes: Uint8Array): RawMesh {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const count = bytes.length >= 84 ? view.getUint32(80, true) : 0
  const start = new TextDecoder().decode(bytes.subarray(0, 1000))
  const isText = /^\s*solid\b/.test(start) && (/\bfacet\b/.test(start) || /\bendsolid\b/.test(start)) && bytes.length !== 84 + count * 50
  if (isText) {
    const text = new TextDecoder().decode(bytes)
    if (!/\bendsolid\b/.test(text.slice(-1000))) throw cutOff('STL file')
    const corners: number[] = []
    for (const [, x, y, z] of text.matchAll(/\bvertex\s+(\S+)\s+(\S+)\s+(\S+)/g)) {
      corners.push(Number(x), Number(y), Number(z))
      if (corners.length > MOST_TRIANGLES * 9) throw new Problem(TOO_DETAILED)
    }
    if (corners.length % 9) throw new Problem('This STL file is damaged: a triangle is missing a corner')
    return loose(corners, null)
  }
  if (bytes.length < 84) throw new Problem('This is not an STL file')
  if (bytes.length < 84 + count * 50) throw count > 1e8 ? new Problem('This is not an STL file') : cutOff('STL file')
  if (count > MOST_TRIANGLES) throw new Problem(TOO_DETAILED)
  const corners = new Float64Array(count * 9)
  for (let t = 0; t < count; t++) for (let k = 0; k < 9; k++) corners[t * 9 + k] = view.getFloat32(84 + t * 50 + 12 + k * 4, true)
  return loose(corners, null)
}

const UNITS: Record<string, number> = { micron: 1e-6, millimeter: 1e-3, centimeter: 1e-2, inch: 0.0254, foot: 0.3048, meter: 1 }

interface Model { unit: number; objects: Map<string, { points: number[]; triangles: number[]; uses: Use[]; solid: boolean }>; items: Use[] }
interface Use { object: string; path: string | null; place: number[] }

const attribute = (tag: string, name: string) => new RegExp(`(?:^|\\s)(?:[\\w.-]+:)?${name}\\s*=\\s*["']([^"']*)["']`).exec(tag)?.[1]

function readModel(xml: string): Model {
  const model: Model = { unit: 1e-3, objects: new Map(), items: [] }
  let object: { points: number[]; triangles: number[]; uses: Use[]; solid: boolean } | null = null
  let triangles = 0
  const use = (tag: string): Use => {
    const place = attribute(tag, 'transform')?.trim().split(/\s+/).map(Number) ?? [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]
    if (place.length !== 12) throw new Problem('This 3MF file is damaged: a part’s position doesn’t make sense')
    return { object: attribute(tag, 'objectid') ?? '', path: attribute(tag, 'path') ?? null, place }
  }
  for (const [, name, tag] of xml.matchAll(/<(?:[\w.-]+:)?(model|object|vertex|triangle|component|item)\b([^>]*)>/g)) {
    switch (name) {
      case 'model': {
        const unit = attribute(tag!, 'unit') ?? 'millimeter'
        model.unit = UNITS[unit] ?? 1e-3
        break
      }
      case 'object':
        object = { points: [], triangles: [], uses: [], solid: ['model', 'solidsupport', undefined].includes(attribute(tag!, 'type')) }
        model.objects.set(attribute(tag!, 'id') ?? '', object)
        break
      case 'vertex': object?.points.push(Number(attribute(tag!, 'x')), Number(attribute(tag!, 'y')), Number(attribute(tag!, 'z'))); break
      case 'triangle':
        if (++triangles > MOST_TRIANGLES) throw new Problem(TOO_DETAILED)
        object?.triangles.push(Number(attribute(tag!, 'v1')), Number(attribute(tag!, 'v2')), Number(attribute(tag!, 'v3')))
        break
      case 'component': object?.uses.push(use(tag!)); break
      case 'item': model.items.push(use(tag!)); break
    }
  }
  return model
}

export function read3mf(bytes: Uint8Array): RawMesh {
  let files: Record<string, Uint8Array>
  try {
    files = unzipSync(bytes, { filter: (f: { name: string; originalSize: number }) => {
      if (!f.name.endsWith('.model')) return false
      if (f.originalSize > MOST_UNPACKED) throw new Problem(TOO_DETAILED)
      return true
    } })
  } catch (e) {
    throw e instanceof Problem ? e : cutOff('3MF file')
  }
  const models = new Map<string, Model>(Object.entries(files).map(([name, data]) => [`/${name}`, readModel(new TextDecoder().decode(data))] as const))
  const main = models.get('/3D/3dmodel.model') ?? [...models.values()].find((m) => m.items.length)
  if (!main) throw new Problem('This 3MF file has no model in it')

  const positions: number[] = []
  const indices: number[] = []
  let uses = 0
  const add = (use: Use, within: Model, outer: ((p: number[]) => number[])[], depth: number) => {
    const model = use.path ? models.get(use.path) : within
    const object = model?.objects.get(use.object)
    // A few nested groups can add up to billions of copies.
    if (!model || !object || depth > 20 || ++uses > 100_000) throw new Problem('This 3MF file is damaged: it names a part that isn’t there')
    if (!object.solid) return
    const m = use.place
    const move = (p: number[]) => [0, 1, 2].map((k) => p[0]! * m[k]! + p[1]! * m[k + 3]! + p[2]! * m[k + 6]! + m[k + 9]!)
    const moves = [move, ...outer]
    const first = positions.length / 3
    if ((indices.length + object.triangles.length) / 3 > MOST_TRIANGLES) throw new Problem(TOO_DETAILED)
    for (let i = 0; i < object.points.length; i += 3) positions.push(...moves.reduce((p, f) => f(p), object.points.slice(i, i + 3)))
    // A mirrored copy has its triangles inside out, so turn them back.
    const [o, x, y, z] = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]].map((p) => moves.reduce((q, f) => f(q), p)) as [number[], number[], number[], number[]]
    const [a, b, c] = [x, y, z].map((v) => v.map((n, i) => n - o[i]!)) as [number[], number[], number[]]
    const mirrored = a[0]! * (b[1]! * c[2]! - b[2]! * c[1]!) - a[1]! * (b[0]! * c[2]! - b[2]! * c[0]!) + a[2]! * (b[0]! * c[1]! - b[1]! * c[0]!) < 0
    for (let i = 0; i < object.triangles.length; i += 3) {
      const [p, q, r] = object.triangles.slice(i, i + 3) as [number, number, number]
      if (!(Math.max(p, q, r) < object.points.length / 3)) throw new Problem('This 3MF file is damaged: a triangle uses a point that isn’t there')
      indices.push(first + p, first + (mirrored ? r : q), first + (mirrored ? q : r))
    }
    for (const u of object.uses) add(u, model, moves, depth + 1)
  }
  for (const item of main.items) add(item, main, [], 0)
  if (!indices.length) throw new Problem('This 3MF file has no triangles in it')
  return { positions: Float64Array.from(positions), indices: Uint32Array.from(indices), metresPerUnit: main.unit }
}

export function readMesh(kind: 'stl' | '3mf' | 'glb', bytes: Uint8Array): RawMesh {
  const mesh = kind === 'stl' ? readStl(bytes) : kind === '3mf' ? read3mf(bytes) : { ...readGlb(bytes, MOST_TRIANGLES), metresPerUnit: 1 }
  if (!mesh.indices.length) throw new Problem('This file has no triangles in it')
  if (!mesh.positions.every(Number.isFinite)) throw new Problem('This file is damaged: some of its positions aren’t numbers')
  return mesh
}
