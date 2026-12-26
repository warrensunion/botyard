// GLB files, read and written without a graphics library, so a worker, a test and the 3D view can all use this.
// A GLB is in metres with y up. botyard has z up, so both directions turn the shape.
import { Problem, TOO_DETAILED } from './problem.ts'
import type { TriMesh } from './solid.ts'

const JSON_CHUNK = 0x4e4f534a
const BIN_CHUNK = 0x004e4942

export function writeGlb({ positions, indices }: TriMesh): Uint8Array {
  const count = positions.length / 3
  const points = new Float32Array(positions.length)
  const lo = [Infinity, Infinity, Infinity]
  const hi = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < positions.length; i += 3) {
    points.set([positions[i]!, positions[i + 2]!, -positions[i + 1]!], i)
    for (let k = 0; k < 3; k++) {
      lo[k] = Math.min(lo[k]!, points[i + k]!)
      hi[k] = Math.max(hi[k]!, points[i + k]!)
    }
  }
  const json = new TextEncoder().encode(JSON.stringify({
    asset: { version: '2.0', generator: 'botyard' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
    accessors: [{ bufferView: 0, componentType: 5126, count, type: 'VEC3', min: lo, max: hi }, { bufferView: 1, componentType: 5125, count: indices.length, type: 'SCALAR' }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: points.byteLength }, { buffer: 0, byteOffset: points.byteLength, byteLength: indices.byteLength }],
    buffers: [{ byteLength: points.byteLength + indices.byteLength }],
  }))
  const jsonLength = Math.ceil(json.length / 4) * 4
  const binLength = points.byteLength + indices.byteLength
  const out = new Uint8Array(12 + 8 + jsonLength + 8 + binLength)
  const view = new DataView(out.buffer)
  view.setUint32(0, 0x46546c67, true)
  view.setUint32(4, 2, true)
  view.setUint32(8, out.length, true)
  view.setUint32(12, jsonLength, true)
  view.setUint32(16, JSON_CHUNK, true)
  out.fill(0x20, 20, 20 + jsonLength)
  out.set(json, 20)
  view.setUint32(20 + jsonLength, binLength, true)
  view.setUint32(24 + jsonLength, BIN_CHUNK, true)
  out.set(new Uint8Array(points.buffer), 28 + jsonLength)
  out.set(new Uint8Array(indices.buffer, indices.byteOffset, indices.byteLength), 28 + jsonLength + points.byteLength)
  return out
}

export function toDataUrl(glb: Uint8Array): string {
  let text = ''
  for (let i = 0; i < glb.length; i += 0x8000) text += String.fromCharCode(...glb.subarray(i, i + 0x8000))
  return `data:model/gltf-binary;base64,${btoa(text)}`
}

export function fromDataUrl(url: string): Uint8Array {
  const comma = url.indexOf(',')
  if (!url.startsWith('data:') || !url.slice(0, comma).endsWith(';base64')) throw new Problem('A shape to draw must be inside the part file itself')
  return Uint8Array.from(atob(url.slice(comma + 1)), (c) => c.charCodeAt(0))
}

interface Gltf {
  scene?: number
  scenes?: { nodes?: number[] }[]
  nodes?: { mesh?: number; children?: number[]; matrix?: number[]; translation?: number[]; rotation?: number[]; scale?: number[] }[]
  meshes?: { primitives: { attributes: Record<string, number>; indices?: number; mode?: number }[] }[]
  accessors?: { bufferView?: number; byteOffset?: number; componentType: number; count: number; type: string; normalized?: boolean; sparse?: unknown }[]
  bufferViews?: { buffer: number; byteOffset?: number; byteLength: number; byteStride?: number }[]
  buffers?: { uri?: string; byteLength: number }[]
  extensionsRequired?: string[]
}

const SIZE: Record<number, number> = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 }
/** Column-major, like the file. */
const times = (a: number[], b: number[]) => Array.from({ length: 16 }, (_, i) => [0, 1, 2, 3].reduce((sum, k) => sum + a[(i % 4) + k * 4]! * b[Math.floor(i / 4) * 4 + k]!, 0))

function placeOf(node: NonNullable<Gltf['nodes']>[number]): number[] {
  if (node.matrix) return node.matrix
  const [x, y, z, w] = (node.rotation ?? [0, 0, 0, 1]) as [number, number, number, number]
  const [sx, sy, sz] = (node.scale ?? [1, 1, 1]) as [number, number, number]
  const [tx, ty, tz] = (node.translation ?? [0, 0, 0]) as [number, number, number]
  return [
    (1 - 2 * (y * y + z * z)) * sx, 2 * (x * y + z * w) * sx, 2 * (x * z - y * w) * sx, 0,
    2 * (x * y - z * w) * sy, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z + x * w) * sy, 0,
    2 * (x * z + y * w) * sz, 2 * (y * z - x * w) * sz, (1 - 2 * (x * x + y * y)) * sz, 0,
    tx, ty, tz, 1,
  ]
}

/** Every triangle in the file's main scene, as one mesh in metres with z up. Nothing outside the file is ever fetched. */
export function readGlb(bytes: Uint8Array, mostTriangles = Infinity): TriMesh {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (bytes.length < 20 || view.getUint32(0, true) !== 0x46546c67) throw new Problem('This is not a GLB file')
  if (view.getUint32(4, true) !== 2) throw new Problem('This GLB is an old version. Save it again as glTF 2.0')
  let gltf: Gltf | null = null
  let bin: Uint8Array | null = null
  for (let at = 12; at + 8 <= bytes.length;) {
    const length = view.getUint32(at, true)
    const kind = view.getUint32(at + 4, true)
    if (at + 8 + length > bytes.length) throw new Problem('This GLB stops partway through. Export or download it again')
    const chunk = bytes.subarray(at + 8, at + 8 + length)
    if (kind === JSON_CHUNK) gltf = JSON.parse(new TextDecoder().decode(chunk)) as Gltf
    else if (kind === BIN_CHUNK) bin ??= chunk
    at += 8 + length
  }
  if (!gltf) throw new Problem('This GLB has nothing in it')
  const packed = gltf.extensionsRequired?.find((e) => /draco|meshopt/i.test(e))
  if (packed) throw new Problem('This GLB is compressed. Export it again without compression')

  /** The numbers of one accessor, `width` at a time. */
  const numbers = (index: number, width: number): Float64Array => {
    const a = gltf.accessors?.[index]
    const v = a?.bufferView === undefined ? undefined : gltf.bufferViews?.[a.bufferView]
    const size = a && SIZE[a.componentType]
    if (!a || !v || !size || a.sparse || !bin || gltf.buffers?.[v.buffer]?.uri !== undefined || v.buffer !== 0) throw new Problem('This GLB keeps its shape in a way botyard can’t read. Export it again as one plain GLB file')
    const stride = v.byteStride ?? size * width
    const start = (v.byteOffset ?? 0) + (a.byteOffset ?? 0)
    if (!(a.count >= 0) || !(start >= 0) || !(stride > 0) || start + (a.count - 1) * stride + size * width > bin.length) throw new Problem('This GLB is damaged: part of the shape is missing')
    const data = new DataView(bin.buffer, bin.byteOffset, bin.byteLength)
    const out = new Float64Array(a.count * width)
    for (let i = 0; i < a.count; i++) for (let k = 0; k < width; k++) {
      const p = start + i * stride + k * size
      switch (a.componentType) {
        case 5120: out[i * width + k] = data.getInt8(p) / (a.normalized ? 127 : 1); break
        case 5121: out[i * width + k] = data.getUint8(p) / (a.normalized ? 255 : 1); break
        case 5122: out[i * width + k] = data.getInt16(p, true) / (a.normalized ? 32767 : 1); break
        case 5123: out[i * width + k] = data.getUint16(p, true) / (a.normalized ? 65535 : 1); break
        case 5125: out[i * width + k] = data.getUint32(p, true); break
        default: out[i * width + k] = data.getFloat32(p, true)
      }
    }
    return out
  }

  const positions: number[] = []
  const indices: number[] = []
  let visits = 0
  const visit = (id: number, parent: number[], depth: number) => {
    const node = gltf.nodes?.[id]
    // A few nested groups can add up to billions of copies.
    if (!node || depth > 50 || ++visits > 100_000) throw new Problem('This GLB is damaged: its parts don’t link up')
    const m = times(parent, placeOf(node))
    const flipped = m[0]! * (m[5]! * m[10]! - m[6]! * m[9]!) - m[4]! * (m[1]! * m[10]! - m[2]! * m[9]!) + m[8]! * (m[1]! * m[6]! - m[2]! * m[5]!) < 0
    for (const p of node.mesh === undefined ? [] : gltf.meshes?.[node.mesh]?.primitives ?? []) {
      const mode = p.mode ?? 4
      if (mode < 4) continue // Points and lines have no surface.
      if (mode > 4) throw new Problem('This GLB stores its triangles as strips. Export it again as plain triangles')
      const count = (accessor: number | undefined) => gltf.accessors?.[accessor ?? -1]?.count ?? 0
      // Counted before reading, because a small file can ask for the same data any number of times.
      if (positions.length / 3 + count(p.attributes.POSITION) > mostTriangles * 3 || (indices.length + count(p.indices)) / 3 > mostTriangles) throw new Problem(TOO_DETAILED)
      const points = numbers(p.attributes.POSITION ?? -1, 3)
      const first = positions.length / 3
      const corners = p.indices === undefined ? Float64Array.from({ length: points.length / 3 }, (_, i) => i) : numbers(p.indices, 1)
      if ((indices.length + corners.length) / 3 > mostTriangles) throw new Problem(TOO_DETAILED)
      for (let i = 0; i < points.length; i += 3) {
        const [x, y, z] = [points[i]!, points[i + 1]!, points[i + 2]!]
        const at = (row: number) => m[row]! * x + m[row + 4]! * y + m[row + 8]! * z + m[row + 12]!
        positions.push(at(0), -at(2), at(1))
      }
      for (let i = 0; i + 2 < corners.length; i += 3) {
        const [a, b, c] = [corners[i]!, corners[i + 1]!, corners[i + 2]!]
        if (Math.max(a, b, c) >= points.length / 3) throw new Problem('This GLB is damaged: a triangle uses a point that isn’t there')
        indices.push(first + a, first + (flipped ? c : b), first + (flipped ? b : c))
      }
    }
    for (const child of node.children ?? []) visit(child, m, depth + 1)
  }
  const held = new Set(gltf.nodes?.flatMap((n) => n.children ?? []))
  const roots = gltf.scenes?.[gltf.scene ?? 0]?.nodes ?? gltf.nodes?.map((_, i) => i).filter((i) => !held.has(i)) ?? []
  for (const id of roots) visit(id, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], 0)
  return { positions: Float64Array.from(positions), indices: Uint32Array.from(indices) }
}
