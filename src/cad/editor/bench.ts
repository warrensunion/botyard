// The 3D side of the editor: the solid standing on the mat, with faces and edges that can be picked and shapes that can
// be dragged about. The page thinks in millimetres and this draws in metres, so everything goes in one scaled group.
import * as THREE from 'three'
import { TransformControls } from 'three/addons/controls/TransformControls.js'
import { Line2 } from 'three/addons/lines/Line2.js'
import { LineGeometry } from 'three/addons/lines/LineGeometry.js'
import { LineMaterial } from 'three/addons/lines/LineMaterial.js'
import { material } from '../../app/stage/solids.ts'
import { View } from '../../app/stage/view.ts'
import type { Shape } from '../../core/format.ts'
import type { Frame } from './build.ts'
import type { Point, Point3 } from './design.ts'
import type { SolidView } from './view.ts'

export type Picked =
  /** `at` is where it was clicked, along the face's own x and y. */
  | { kind: 'face'; name: string; frame: Frame | null; at: Point; spot: Point3 }
  | { kind: 'edge'; between: [string, string] }

export interface Chosen { faces: string[]; edges: [string, string][]; step: string | null; /** Where a hole would go. */ spot: Point3 | null }

const PICK = '#ffb01f'
const OWN = '#8fd0ff'
/** How near the pointer has to be to an edge, in pixels. */
const NEAR = 7
export const sameEdge = (a: readonly string[], b: readonly string[]) => (a[0] === b[0] && a[1] === b[1]) || (a[0] === b[1] && a[1] === b[0])

export class Bench extends View {
  onPick: ((picked: Picked | null, more: boolean) => void) | null = null
  /** While a shape is dragged by its arrows, and once more when it's let go. */
  onMove: ((at: Point3, done: boolean) => void) | null = null

  private readonly stand = new THREE.Group()
  private readonly marks = new THREE.Group()
  private readonly glow = new THREE.Group()
  private readonly handle = new THREE.Object3D()
  private readonly arrows: TransformControls
  private view: SolidView | null = null
  private mesh: THREE.Mesh | null = null
  private lines: THREE.LineSegments | null = null
  private skin: THREE.Material = new THREE.MeshStandardMaterial()
  private chosen: Chosen = { faces: [], edges: [], step: null, spot: null }
  private hovered = ''
  private framed = 0
  private pressed: [number, number] | null = null

  constructor(host: HTMLElement) {
    super(host, '3D view of your shape. Drag to look around, and click a face or an edge to choose it.')
    this.stand.scale.setScalar(0.001)
    this.stand.add(this.marks, this.glow, this.handle)
    this.scene.add(this.stand)
    const canvas = this.renderer.domElement

    this.arrows = new TransformControls(this.camera, canvas)
    this.arrows.setSize(0.75)
    // The arrows read their step in the group's own millimetres.
    this.arrows.setTranslationSnap(1)
    this.arrows.addEventListener('change', () => (this.dirty = true))
    this.arrows.addEventListener('dragging-changed', ({ value }) => {
      this.controls.enabled = !value
      if (!value) this.onMove?.(this.handleAt(), true)
    })
    this.arrows.addEventListener('objectChange', () => this.onMove?.(this.handleAt(), false))
    this.scene.add(this.arrows.getHelper())
    // An empty mat, until there's something to look at.
    this.frame(0.05, 0)

    canvas.addEventListener('pointerdown', (e) => (this.pressed = this.arrows.axis ? null : [e.clientX, e.clientY]))
    canvas.addEventListener('pointermove', (e) => !e.buttons && this.hover(this.arrows.axis ? null : this.pickAt(e)))
    canvas.addEventListener('pointerleave', () => this.hover(null))
    canvas.addEventListener('pointerup', (e) => {
      const from = this.pressed
      this.pressed = null
      if (from && Math.hypot(e.clientX - from[0], e.clientY - from[1]) < 4) this.onPick?.(this.pickAt(e), e.shiftKey || e.ctrlKey || e.metaKey)
    })
  }

  private handleAt(): Point3 {
    const { x, y, z } = this.handle.position
    return [x, y, z].map((v) => +v.toFixed(3) + 0) as Point3
  }

  show(view: SolidView | null, color: string, finish: Shape['finish']): void {
    if (view !== this.view) {
      this.view = view
      for (const old of [this.mesh, this.lines]) if (old) {
        old.geometry.dispose()
        this.stand.remove(old)
      }
      this.mesh = this.lines = null
      if (view) this.build(view)
    }
    this.skin.dispose()
    // Drawn a hair further away, so the edges on it stay crisp.
    this.skin = Object.assign(material(color, finish).clone(), { polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 })
    if (this.mesh) this.mesh.material = this.skin
    this.mark()
  }

  private build(view: SolidView): void {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(view.positions, 3))
    g.setAttribute('normal', new THREE.BufferAttribute(view.normals, 3))
    g.setIndex(new THREE.BufferAttribute(view.indices, 1))
    this.mesh = new THREE.Mesh(g, this.skin)
    this.mesh.castShadow = this.mesh.receiveShadow = true

    const ends = view.edges.filter((e) => e.between).flatMap(({ points: p }) => Array.from({ length: p.length / 3 - 1 }, (_, i) => [...p.subarray(i * 3, i * 3 + 6)]).flat())
    const lines = new THREE.BufferGeometry()
    lines.setAttribute('position', new THREE.Float32BufferAttribute(ends, 3))
    this.lines = new THREE.LineSegments(lines, EDGE)
    this.stand.add(this.mesh, this.lines)
    // A click can come before the next frame, which is when this would happen.
    this.stand.updateMatrixWorld(true)
    // The mat drops out of the way of anything built downwards.
    this.mat.position.z = Math.min(0, view.low[2] / 1000)

    const size = Math.hypot(...view.high.map((h, i) => h - view.low[i]!))
    if (!this.framed || size > this.framed * 1.8 || size < this.framed / 2.5) this.fit()
    else this.light(size / 2000, this.middle())
  }

  private middle(): [number, number] {
    const { low, high } = this.view!
    return [(low[0] + high[0]) / 2000, (low[1] + high[1]) / 2000]
  }

  /** Brings the whole shape into view, seen from the same side as now. */
  fit(): void {
    if (!this.view) return
    const from = this.camera.position.clone().sub(this.controls.target).normalize()
    const { low, high } = this.view
    this.framed = Math.hypot(...high.map((h, i) => h - low[i]!))
    this.frame((this.framed / 2000) * 1.25, (low[2] + high[2]) / 2000, from, this.middle())
  }

  /** Lights up what's picked, and the outline of whatever a step made. */
  choose(chosen: Chosen): void {
    this.chosen = chosen
    this.mark()
  }

  /** Puts arrows on a shape that can be dragged, or takes them away. */
  holdAt(at: Point3 | null): void {
    if (this.arrows.dragging) return
    if (at) {
      this.handle.position.set(...at)
      this.arrows.attach(this.handle)
    } else this.arrows.detach()
    this.dirty = true
  }

  private pickAt(e: PointerEvent): Picked | null {
    if (!this.mesh || !this.view) return null
    const caster = this.rayAt(e)
    const [hit] = caster.intersectObject(this.mesh, false)
    const edge = this.edgeAt(e, hit?.distance ?? Infinity)
    if (edge) return { kind: 'edge', between: edge }
    if (!hit) return null
    const at = hit.faceIndex! * 3
    const face = this.view.faces.find((f) => at >= f.start && at < f.start + f.count)!
    const p = this.stand.worldToLocal(hit.point.clone())
    const { frame } = face
    const off = frame && [p.x - frame.at[0], p.y - frame.at[1], p.z - frame.at[2]] as const
    const on = (way: Point3) => way[0] * off![0] + way[1] * off![1] + way[2] * off![2]
    return { kind: 'face', name: face.names[0]!, frame, at: frame ? [on(frame.x), on(frame.y)] : [0, 0], spot: [p.x, p.y, p.z] }
  }

  /** The nearest edge under the pointer that isn't behind something. */
  private edgeAt(e: PointerEvent, far: number): [string, string] | null {
    const { left, top, width, height } = this.renderer.domElement.getBoundingClientRect()
    const [px, py] = [e.clientX - left, e.clientY - top]
    const v = new THREE.Vector3()
    const eye = this.camera.position
    let best: { between: [string, string]; far: number } | null = null
    for (const { points, between } of this.view!.edges) {
      if (!between) continue
      let before: [number, number, number] | null = null
      for (let i = 0; i < points.length; i += 3) {
        v.set(points[i]!, points[i + 1]!, points[i + 2]!).multiplyScalar(0.001)
        const away = v.distanceTo(eye)
        v.project(this.camera)
        const now: [number, number, number] = [((v.x + 1) / 2) * width, ((1 - v.y) / 2) * height, away]
        if (before) {
          const [dx, dy] = [now[0] - before[0], now[1] - before[1]]
          const t = Math.max(0, Math.min(1, ((px - before[0]) * dx + (py - before[1]) * dy) / (dx * dx + dy * dy || 1)))
          const gap = Math.hypot(px - before[0] - t * dx, py - before[1] - t * dy)
          const depth = before[2] + t * (now[2] - before[2])
          if (gap < NEAR && gap < (best?.far ?? Infinity) && depth < far * 1.002 + (this.framed / 1000) * 0.02) best = { between, far: gap }
        }
        before = now
      }
    }
    return best?.between ?? null
  }

  private hover(picked: Picked | null): void {
    const key = !picked ? '' : picked.kind === 'edge' ? picked.between.join() : picked.name
    if (key === this.hovered) return
    this.hovered = key
    this.renderer.domElement.style.cursor = picked ? 'pointer' : ''
    clear(this.glow)
    if (picked?.kind === 'edge') this.paintEdges(this.glow, (b) => sameEdge(b, picked.between), '#ffffff', 3)
    else if (picked) this.paintFaces(this.glow, (names) => names.includes(picked.name), '#ffffff', 0.4)
    this.dirty = true
  }

  private mark(): void {
    clear(this.marks)
    const { faces, edges, step, spot } = this.chosen
    if (step) this.paintEdges(this.marks, (e) => e.some((n) => n.startsWith(`${step}.`)), OWN, 3)
    this.paintFaces(this.marks, (names) => names.some((n) => faces.includes(n)), PICK, 0.85)
    for (const e of edges) this.paintEdges(this.marks, (b) => sameEdge(b, e), PICK, 5)
    if (spot) {
      const dot = new THREE.Mesh(new THREE.SphereGeometry(this.framed / 90, 20, 12), new THREE.MeshBasicMaterial({ color: '#14211e' }))
      dot.position.set(...spot)
      this.marks.add(dot)
    }
    this.dirty = true
  }

  private paintFaces(into: THREE.Group, wanted: (names: string[]) => boolean, color: string, opacity: number): void {
    if (!this.view) return
    const { positions, indices, faces } = this.view
    const index = faces.filter((f) => wanted(f.names)).flatMap((f) => [...indices.subarray(f.start, f.start + f.count)])
    if (!index.length) return
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    g.setIndex(index)
    into.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color, transparent: true, opacity, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, toneMapped: false })))
  }

  private paintEdges(into: THREE.Group, wanted: (between: [string, string]) => boolean, color: string, width: number): void {
    for (const e of this.view?.edges ?? []) {
      if (!e.between || !wanted(e.between)) continue
      const line = new Line2(new LineGeometry().setPositions(e.points), new LineMaterial({ color, linewidth: width, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }))
      line.renderOrder = 2
      into.add(line)
    }
  }

  override dispose(): void {
    this.show(null, '#000000', 'plastic')
    clear(this.marks)
    clear(this.glow)
    this.arrows.detach()
    this.arrows.dispose()
    super.dispose()
  }
}

const EDGE = new THREE.LineBasicMaterial({ color: '#14211e', transparent: true, opacity: 0.55 })

function clear(group: THREE.Group): void {
  for (const m of group.children as THREE.Mesh<THREE.BufferGeometry, THREE.Material>[]) {
    m.geometry.dispose()
    m.material.dispose()
  }
  group.clear()
}
