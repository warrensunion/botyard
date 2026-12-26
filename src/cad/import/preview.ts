// The small 3D view in the Import tab: the part on the cutting mat, with faces and holes that can be picked.
import * as THREE from 'three'
import { ConvexGeometry } from 'three/addons/geometries/ConvexGeometry.js'
import { material, solid, surface } from '../../app/stage/solids.ts'
import { View } from '../../app/stage/view.ts'
import type { Shape } from '../../core/format.ts'
import { LIBRARY } from '../../parts/library.ts'
import type { Features } from '../features.ts'
import type { TriMesh } from '../solid.ts'
import type { Imported } from './import.ts'

export type Picked = { kind: 'face' | 'hole'; index: number }
export const samePick = (a: Picked | null, b: Picked | null) => a?.kind === b?.kind && a?.index === b?.index

export const BASE_COLOR = '#ffb01f'
export const HOLD_COLOR = '#3f7fc4'

export class Preview extends View {
  onPick: ((pick: Picked) => void) | null = null

  /** Lifted so the part stands on the mat. Everything drawn in the part's own coordinates goes in here. */
  private stand = new THREE.Group()
  private mesh: THREE.Mesh | null = null
  private features: Features = { faces: [], holes: [] }
  private triangles: TriMesh | null = null
  /** Which flat face each triangle belongs to, or -1. */
  private faceOf = new Int32Array()
  private marks = new THREE.Group()
  private pieces = new THREE.Group()
  private hovered: Picked | null = null
  private chosen: { pick: Picked; color: string }[] = []
  private pressed: [number, number] = [0, 0]

  constructor(host: HTMLElement) {
    super(host, '3D view of the imported part. Drag to turn it, and click a face to choose it.')
    this.scene.add(this.stand)
    this.controls.enablePan = false
    // A full turn per view height is too quick in a view this short.
    this.controls.rotateSpeed = 0.5
    const canvas = this.renderer.domElement
    canvas.addEventListener('pointerdown', (e) => (this.pressed = [e.clientX, e.clientY]))
    canvas.addEventListener('pointermove', (e) => !e.buttons && this.hover(this.pickAt(e)))
    canvas.addEventListener('pointerleave', () => this.hover(null))
    canvas.addEventListener('pointerup', (e) => {
      if (Math.hypot(e.clientX - this.pressed[0], e.clientY - this.pressed[1]) >= 4) return
      const pick = this.pickAt(e)
      if (pick) this.onPick?.(pick)
    })
  }

  /** Puts a part on the mat. The view stays put if it's the same shape in another colour. */
  show(part: Pick<Imported, 'surface' | 'features' | 'collision'>, color: string, finish: Shape['finish']): void {
    if (this.triangles !== part.surface) {
      this.clear()
      this.triangles = part.surface
      this.features = part.features
      this.mesh = new THREE.Mesh(surface(part.surface), material(color, finish))
      this.mesh.castShadow = this.mesh.receiveShadow = true
      this.stand.add(this.mesh, this.marks, this.pieces)
      this.faceOf = new Int32Array(part.surface.indices.length / 3).fill(-1)
      part.features.faces.forEach((f, i) => f.triangles.forEach((t) => (this.faceOf[t] = i)))
      for (const [i, hull] of part.collision.hulls.entries()) {
        // Well-spread hues, so neighbours differ.
        const m = new THREE.Mesh(new ConvexGeometry(hull.map((p) => new THREE.Vector3(...p))), new THREE.MeshStandardMaterial({ color: new THREE.Color().setHSL((i * 0.382) % 1, 0.6, 0.6), roughness: 0.6, flatShading: true }))
        m.castShadow = m.receiveShadow = true
        this.pieces.add(m)
      }
      this.pieces.visible = false
      const box = new THREE.Box3().setFromObject(this.mesh)
      const middle = box.getCenter(new THREE.Vector3())
      this.stand.position.set(-middle.x, -middle.y, -box.min.z)
      this.frame(box.getSize(new THREE.Vector3()).length() / 2, (box.max.z - box.min.z) / 2)
    }
    this.mesh!.material = material(color, finish)
    this.mesh!.castShadow = finish !== 'acrylic'
    this.mark()
  }

  showPieces(on: boolean): void {
    this.pieces.visible = on
    if (this.mesh) this.mesh.visible = !on
    this.dirty = true
  }

  choose(chosen: { pick: Picked; color: string }[]): void {
    this.chosen = chosen
    this.mark()
  }

  /** A picture of the part beside an Uno for each size it might be. */
  pictures(solids: TriMesh[], scales: number[]): string[] {
    this.clear()
    const uno = new THREE.Group()
    uno.add(...LIBRARY.get('uno-r3')!.bodies.flatMap((b) => b.shapes.flatMap(solid)))
    const part = new THREE.Group()
    for (const s of solids) {
      const m = new THREE.Mesh(surface(s), material(...PLAIN))
      m.castShadow = m.receiveShadow = true
      part.add(m)
    }
    const { min, max } = new THREE.Box3().setFromObject(part)
    this.scene.add(uno, part)
    const canvas = this.renderer.domElement
    const before = [canvas.width, canvas.height] as const
    this.renderer.setPixelRatio(1)
    this.renderer.setSize(320, 220, false)
    this.camera.aspect = 320 / 220
    const out = scales.map((s) => {
      const size = new THREE.Vector3().subVectors(max, min).multiplyScalar(s)
      part.scale.setScalar(s)
      // Side by side along x, with a finger's width between them.
      const wide = 0.0686 + size.x + 0.012
      uno.position.set(-wide / 2 + 0.0343, 0, 0)
      part.position.set(wide / 2 - size.x / 2 - ((min.x + max.x) / 2) * s, -((min.y + max.y) / 2) * s, -min.z * s)
      this.frame(Math.hypot(wide, Math.max(0.0534, size.y), Math.max(0.015, size.z)) / 2, Math.max(0.015, size.z) / 2, new THREE.Vector3(-0.15, -1, 0.75).normalize())
      this.renderer.render(this.scene, this.camera)
      return canvas.toDataURL('image/png')
    })
    this.scene.remove(uno, part)
    for (const g of [uno, part]) g.traverse((o) => o instanceof THREE.Mesh && o.geometry.dispose())
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75))
    canvas.width = before[0]
    canvas.height = before[1]
    this.resize()
    return out
  }

  private clear(): void {
    this.stand.traverse((o) => o instanceof THREE.Mesh && o.geometry.dispose())
    this.stand.clear()
    this.marks = new THREE.Group()
    this.pieces = new THREE.Group()
    this.mesh = this.triangles = this.hovered = null
    this.features = { faces: [], holes: [] }
  }

  private pickAt(e: PointerEvent): Picked | null {
    if (!this.mesh?.visible) return null
    const caster = this.rayAt(e)
    const [hit] = caster.intersectObject(this.mesh, false)
    const ray = caster.ray.clone().applyMatrix4(this.stand.matrixWorld.clone().invert())
    // A hole has no surface of its own to click, so look for one whose opening the pointer goes through first.
    let nearest = hit ? hit.distance - 1e-5 : Infinity
    let pick: Picked | null = null
    this.features.holes.forEach((h, index) => {
      const normal = new THREE.Vector3(...h.normal)
      const middle = new THREE.Vector3(...h.pos)
      const down = ray.direction.dot(normal)
      if (down > -0.05) return
      const t = middle.sub(ray.origin).dot(normal) / down
      const at = ray.at(t, new THREE.Vector3())
      if (t > 0 && t < nearest && at.distanceTo(new THREE.Vector3(...h.pos)) < h.radius) [nearest, pick] = [t, { kind: 'hole', index }]
    })
    if (pick || !hit) return pick
    const face = this.faceOf[hit.faceIndex ?? -1] ?? -1
    return face < 0 ? null : { kind: 'face', index: face }
  }

  private hover(pick: Picked | null): void {
    if (samePick(pick, this.hovered)) return
    this.hovered = pick
    this.renderer.domElement.style.cursor = pick ? 'pointer' : ''
    this.mark()
  }

  private mark(): void {
    for (const m of this.marks.children as THREE.Mesh<THREE.BufferGeometry, THREE.Material>[]) {
      m.geometry.dispose()
      m.material.dispose()
    }
    this.marks.clear()
    for (const { pick, color } of this.chosen) this.paint(pick, color, 0.85)
    if (this.hovered && !this.chosen.some((c) => samePick(c.pick, this.hovered))) this.paint(this.hovered, '#ffffff', 0.45)
    this.dirty = true
  }

  private paint(pick: Picked, color: string, opacity: number): void {
    const paint = new THREE.MeshBasicMaterial({ color, transparent: true, opacity, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, toneMapped: false })
    if (pick.kind === 'face') {
      const face = this.features.faces[pick.index]
      if (!face || !this.triangles) return
      const { positions, indices } = this.triangles
      const g = new THREE.BufferGeometry()
      g.setAttribute('position', new THREE.BufferAttribute(Float32Array.from(face.triangles.flatMap((t) => [0, 1, 2].flatMap((c) => [0, 1, 2].map((m) => positions[indices[t * 3 + c]! * 3 + m]!)))), 3))
      this.marks.add(new THREE.Mesh(g, paint))
    } else {
      const hole = this.features.holes[pick.index]
      if (!hole) return
      const ring = new THREE.Mesh(new THREE.RingGeometry(hole.radius * 0.35, hole.radius * 1.12, 40), paint)
      ring.position.set(...hole.pos).addScaledVector(new THREE.Vector3(...hole.normal), hole.radius * 0.01)
      ring.quaternion.set(hole.quat[1], hole.quat[2], hole.quat[3], hole.quat[0])
      this.marks.add(ring)
    }
  }

  override dispose(): void {
    this.clear()
    super.dispose()
  }
}

const PLAIN = ['#d9804a', 'plastic'] as const
