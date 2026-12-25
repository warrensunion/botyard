// Draws the robot without a screen or a graphics card, using the same shapes and colours as the app.
import { crc32, deflateSync } from 'node:zlib'
import type { Matrix4, Mesh, MeshStandardMaterial } from 'three'
import { solid } from '../../app/stage/solids.ts'
import type { Shape, Vec3 } from '../../core/format.ts'
import type { Pose } from '../../core/math.ts'

export interface Drawn { shapes: readonly Shape[]; pose: Pose; /** Counts when working out where to point the camera. */ framed: boolean }
export type View = 'side' | 'top' | 'gripper'

export const WIDTH = 640
export const HEIGHT = 400
/** Drawn at twice the size and averaged down, which smooths the edges. */
const FINE = 2
const FIELD = Math.tan((17 * Math.PI) / 180)
/** From the thing looked at towards the camera. */
const FROM: Record<View, Vec3> = { side: [-0.22, -1, 0.42], top: [0, -0.0001, 1], gripper: [0.55, -0.8, 0.5] }
const LIGHT = unit([0.25, -0.45, 1])
const [MAT, LINE, BENCH] = [[0.014, 0.105, 0.08], [0.2, 0.42, 0.35], [0.8, 0.81, 0.8]] as const
/** Edges of the green mat, as in the app. */
const MAT_EDGE = { x0: -0.4, x1: 2.1, y: 0.6 }

function unit(v: Vec3): Vec3 {
  const n = Math.hypot(...v)
  return [v[0] / n, v[1] / n, v[2] / n]
}
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]

interface Triangle { points: [Vec3, Vec3, Vec3]; normals: [Vec3, Vec3, Vec3]; color: Vec3; clear: boolean; framed: boolean }

function triangles(things: readonly Drawn[]): Triangle[] {
  const out: Triangle[] = []
  for (const { shapes, pose, framed } of things) for (const shape of shapes) for (const mesh of solid(shape) as Mesh[]) {
    const place = mesh.matrixWorld as Matrix4
    mesh.updateMatrix()
    const body = mesh.clone(false)
    body.position.set(...pose.pos)
    body.quaternion.set(pose.quat[1], pose.quat[2], pose.quat[3], pose.quat[0])
    body.updateMatrix()
    place.multiplyMatrices(body.matrix, mesh.matrix)
    const geometry = (mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone()).applyMatrix4(place)
    const { position, normal } = geometry.attributes
    const { r, g, b } = (mesh.material as MeshStandardMaterial).color
    const vec = (from: typeof position, i: number): Vec3 => [from!.getX(i), from!.getY(i), from!.getZ(i)]
    for (let i = 0; i + 2 < position!.count; i += 3) {
      out.push({ points: [vec(position, i), vec(position, i + 1), vec(position, i + 2)], normals: [vec(normal, i), vec(normal, i + 1), vec(normal, i + 2)], color: [r, g, b], clear: shape.finish === 'acrylic', framed })
    }
    geometry.dispose()
    mesh.geometry.dispose()
  }
  return out
}

export function picture(things: readonly Drawn[], view: View): Buffer {
  const all = triangles(things)
  const w = WIDTH * FINE
  const h = HEIGHT * FINE
  const back = unit(FROM[view])
  const ahead: Vec3 = [-back[0], -back[1], -back[2]]
  const right = unit(cross(ahead, view === 'top' ? [0, 1, 0] : [0, 0, 1]))
  const up = cross(right, ahead)
  const lens = h / 2 / FIELD

  // Point at the middle of what matters, and step back until all of it fits.
  const framed = all.filter((t) => t.framed).flatMap((t) => t.points)
  const low = [0, 1, 2].map((i) => framed.reduce((m, p) => Math.min(m, p[i]!), Infinity)) as Vec3
  const high = [0, 1, 2].map((i) => framed.reduce((m, p) => Math.max(m, p[i]!), -Infinity)) as Vec3
  const middle: Vec3 = [(low[0] + high[0]) / 2, (low[1] + high[1]) / 2, (low[2] + high[2]) / 2]
  let away = 0.12
  for (const p of framed) {
    const d: Vec3 = [p[0] - middle[0], p[1] - middle[1], p[2] - middle[2]]
    away = Math.max(away, Math.abs(dot(d, up)) / (FIELD * 0.88) - dot(d, ahead), Math.abs(dot(d, right)) / ((FIELD * 0.92 * w) / h) - dot(d, ahead))
  }
  const eye: Vec3 = [middle[0] + back[0] * away, middle[1] + back[1] * away, middle[2] + back[2] * away]
  const project = (p: Vec3): Vec3 => {
    const d: Vec3 = [p[0] - eye[0], p[1] - eye[1], p[2] - eye[2]]
    const depth = dot(d, ahead)
    return [w / 2 + (dot(d, right) / depth) * lens, h / 2 - (dot(d, up) / depth) * lens, depth]
  }

  const colors = new Float32Array(w * h * 3)
  const depths = new Float32Array(w * h).fill(Infinity)
  const shadow = new Uint8Array(w * h)

  /** Calls `paint` for each pixel in a triangle with its depth and how much each corner counts there. */
  const fill = (points: readonly Vec3[], paint: (pixel: number, depth: number, a: number, b: number, c: number) => void) => {
    const [p, q, r] = points.map(project) as [Vec3, Vec3, Vec3]
    if (p[2] < 0.01 || q[2] < 0.01 || r[2] < 0.01) return
    const area = (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])
    if (Math.abs(area) < 1e-9) return
    const x1 = Math.min(w - 1, Math.floor(Math.max(p[0], q[0], r[0])))
    const y1 = Math.min(h - 1, Math.floor(Math.max(p[1], q[1], r[1])))
    for (let y = Math.max(0, Math.ceil(Math.min(p[1], q[1], r[1]) - 0.5)); y <= y1; y++) for (let x = Math.max(0, Math.ceil(Math.min(p[0], q[0], r[0]) - 0.5)); x <= x1; x++) {
      const [cx, cy] = [x + 0.5, y + 0.5]
      const a = ((q[0] - cx) * (r[1] - cy) - (q[1] - cy) * (r[0] - cx)) / area
      const b = ((r[0] - cx) * (p[1] - cy) - (r[1] - cy) * (p[0] - cx)) / area
      const c = 1 - a - b
      if (a < 0 || b < 0 || c < 0) continue
      const depth = 1 / (a / p[2] + b / q[2] + c / r[2])
      paint(y * w + x, depth, (a * depth) / p[2], (b * depth) / q[2], (c * depth) / r[2])
    }
  }
  const lit = (t: Triangle, a: number, b: number, c: number): number => {
    const [m, n, o] = t.normals
    let facing = unit([m[0] * a + n[0] * b + o[0] * c, m[1] * a + n[1] * b + o[1] * c, m[2] * a + n[2] * b + o[2] * c])
    if (dot(facing, ahead) > 0) facing = [-facing[0], -facing[1], -facing[2]]
    return 0.3 + 0.12 * facing[2] + 0.75 * Math.max(0, dot(facing, LIGHT))
  }

  for (const t of all) {
    if (t.clear) continue
    fill(t.points, (i, depth, a, b, c) => {
      if (depth >= depths[i]!) return
      depths[i] = depth
      const light = lit(t, a, b, c)
      for (let k = 0; k < 3; k++) colors[i * 3 + k] = t.color[k]! * light
    })
    // Its shadow: the same triangle, slid down the light onto the floor.
    fill(t.points.map((p) => [p[0] - (LIGHT[0] * p[2]) / LIGHT[2], p[1] - (LIGHT[1] * p[2]) / LIGHT[2], 0]), (i) => {
      shadow[i] = 1
    })
  }

  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x
    const sx = (x + 0.5 - w / 2) / lens
    const sy = (h / 2 - y - 0.5) / lens
    const ray: Vec3 = [ahead[0] + right[0] * sx + up[0] * sy, ahead[1] + right[1] * sx + up[1] * sy, ahead[2] + right[2] * sx + up[2] * sy]
    const depth = ray[2] < -1e-6 ? -eye[2] / ray[2] : Infinity
    if (depths[i]! <= depth + 1e-4 && depths[i]! < Infinity) continue
    const fx = eye[0] + ray[0] * depth
    const fy = eye[1] + ray[1] * depth
    const onMat = depth < Infinity && fx > MAT_EDGE.x0 && fx < MAT_EDGE.x1 && Math.abs(fy) < MAT_EDGE.y
    const off = Math.min(Math.abs(fx * 10 - Math.round(fx * 10)), Math.abs(fy * 10 - Math.round(fy * 10))) / 10
    const base = !onMat ? BENCH : off < Math.max(0.0007, (depth / lens) * 0.7) ? LINE : MAT
    const light = shadow[i] && depth < Infinity ? 0.45 : 1
    for (let k = 0; k < 3; k++) colors[i * 3 + k] = base[k]! * light
    depths[i] = depth
  }

  for (const t of all.filter((o) => o.clear)) fill(t.points, (i, depth, a, b, c) => {
    if (depth >= depths[i]!) return
    const light = lit(t, a, b, c)
    for (let k = 0; k < 3; k++) colors[i * 3 + k] = colors[i * 3 + k]! * 0.72 + t.color[k]! * light * 0.28
  })

  const rows = Buffer.alloc(HEIGHT * (WIDTH * 3 + 1))
  for (let y = 0; y < HEIGHT; y++) for (let x = 0; x < WIDTH; x++) for (let k = 0; k < 3; k++) {
    let total = 0
    for (let dy = 0; dy < FINE; dy++) for (let dx = 0; dx < FINE; dx++) total += colors[((y * FINE + dy) * w + x * FINE + dx) * 3 + k]!
    rows[y * (WIDTH * 3 + 1) + 1 + x * 3 + k] = Math.round(255 * Math.min(1, total / (FINE * FINE)) ** (1 / 2.2))
  }
  return png(rows)
}

function png(rows: Buffer): Buffer {
  const chunk = (type: string, data: Buffer): Buffer => {
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data])
    const out = Buffer.alloc(body.length + 8)
    out.writeUInt32BE(data.length, 0)
    body.copy(out, 4)
    out.writeUInt32BE(crc32(body), body.length + 4)
    return out
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(WIDTH, 0)
  header.writeUInt32BE(HEIGHT, 4)
  header.set([8, 2, 0, 0, 0], 8)
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))])
}
