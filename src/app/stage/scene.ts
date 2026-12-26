// The 3D view. Draws poses sent by the simulation and never changes them.
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { assemble, type PartLibrary } from '../../core/assembly.ts'
import type { RobotFile, TaskFile } from '../../core/format.ts'
import type { Arranging } from '../panel.ts'
import { cuttingMat } from './mat.ts'
import { solid } from './solids.ts'
import { drawWires } from './wires.ts'

const SELECTED = new THREE.Color('#ffb01f')
/** Where the camera starts for something low, such as a rover: behind it, looking along its path. */
const LOW_VIEW = { position: [-0.42, -0.74, 0.47], target: [0.13, 0.03, 0.02] } as const
/** Anything taller than this would hide behind the task card in that view, so the camera goes round the front and fits it in. */
const TALL = 0.15
const TALL_VIEW = new THREE.Vector3(0.4, -0.8, 0.42).normalize()
/** Task objects further from the robot than this are left out of the opening view. */
const NEARBY = 0.35
/** Things are dragged in steps of this, in metres. */
const DRAG_STEP = 0.005

export class StageScene {
  follow = true
  onPick: ((instance: string | null) => void) | null = null

  private readonly renderer: THREE.WebGLRenderer
  private readonly scene = new THREE.Scene()
  private readonly camera = new THREE.PerspectiveCamera(32, 1, 0.02, 30)
  private readonly controls: OrbitControls
  private readonly sun = new THREE.DirectionalLight('#fff4e4', 2.6)
  private readonly host: HTMLElement
  private readonly watcher: ResizeObserver
  private world = new THREE.Group()
  private order: THREE.Object3D[] = []
  private root: THREE.Object3D | null = null
  private sonar: THREE.Mesh | null = null
  private poses: Float32Array | null = null
  private outline: THREE.BoxHelper | null = null
  private selected: string | null = null
  private arranging: Arranging | null = null
  /** What's being dragged, where that began, and the level it's dragged at. */
  private drag: { thing: THREE.Object3D; from: THREE.Vector3; held: THREE.Vector3; level: THREE.Plane } | null = null
  private dirty = true
  private raf = 0
  private pressedAt: [number, number] = [0, 0]
  /** The robot and task the opening view was set for, and whether someone has moved the camera since. */
  private viewOf = ''
  private moved = false
  /** How far the picture is pushed sideways and down to clear the task card, as shares of the view. */
  private shift: [number, number] = [0, 0]
  /** What the opening view has to fit in, for a tall robot. It moves along with the camera. */
  private fit: THREE.Box3 | null = null

  constructor(host: HTMLElement) {
    this.host = host
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' })
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75))
    this.renderer.toneMapping = THREE.NeutralToneMapping
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFShadowMap
    this.renderer.domElement.setAttribute('aria-label', '3D view of the robot. Drag to look around.')
    host.append(this.renderer.domElement)

    this.renderer.setClearColor(0x000000, 0)
    const pmrem = new THREE.PMREMGenerator(this.renderer)
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
    this.scene.environmentIntensity = 0.55
    pmrem.dispose()

    this.sun.castShadow = true
    this.sun.shadow.mapSize.set(2048, 2048)
    Object.assign(this.sun.shadow.camera, { left: -0.7, right: 0.7, top: 0.7, bottom: -0.7, near: 0.1, far: 4 })
    this.sun.shadow.radius = 3
    this.sun.shadow.normalBias = 0.0006
    this.scene.add(this.sun, this.sun.target, cuttingMat(this.renderer.capabilities.getMaxAnisotropy()), this.world)

    this.camera.up.set(0, 0, 1)
    this.camera.position.set(...LOW_VIEW.position)
    this.controls = new OrbitControls(this.camera, this.renderer.domElement)
    this.controls.target.set(...LOW_VIEW.target)
    this.controls.enableDamping = true
    this.controls.dampingFactor = 0.12
    this.controls.maxPolarAngle = Math.PI / 2 - 0.02
    this.controls.minDistance = 0.18
    this.controls.maxDistance = 4
    this.controls.addEventListener('change', () => (this.dirty = true))

    const canvas = this.renderer.domElement
    // Before the camera controls hear of it, so grabbing something doesn't turn the view as well.
    canvas.addEventListener('pointerdown', (e) => this.grab(e), { capture: true })
    canvas.addEventListener('pointerdown', (e) => (this.pressedAt = [e.clientX, e.clientY]))
    canvas.addEventListener('wheel', () => (this.moved = true), { passive: true })
    canvas.addEventListener('pointermove', (e) => {
      if (this.drag) this.dragTo(e)
      else if (e.buttons && Math.hypot(e.clientX - this.pressedAt[0], e.clientY - this.pressedAt[1]) >= 4) this.moved = true
    })
    canvas.addEventListener('pointercancel', () => this.letGo())
    canvas.addEventListener('pointerup', (e) => {
      if (this.letGo()) return
      if (Math.hypot(e.clientX - this.pressedAt[0], e.clientY - this.pressedAt[1]) < 4) this.pick(e)
    })
    this.watcher = new ResizeObserver(() => this.resize())
    this.watcher.observe(host)
    this.resize()
    this.raf = requestAnimationFrame(this.draw)
  }

  /** Builds the robot and the task's objects. `bodies` is the order poses arrive in. */
  load(robot: RobotFile, library: PartLibrary, task: TaskFile, bodies: string[], poses: Float32Array): void {
    this.scene.remove(this.world)
    this.world.traverse((o) => o instanceof THREE.Mesh && o.geometry.dispose())
    this.world = new THREE.Group()
    this.scene.add(this.world)
    this.drag = null
    this.controls.enabled = true

    const assembly = assemble(robot, library)
    const byName = new Map<string, THREE.Object3D>()
    for (const b of assembly.bodies) {
      const group = new THREE.Group()
      group.userData.instance = b.instance
      for (const s of b.body.shapes) group.add(...solid(s))
      byName.set(b.name, group)
    }
    for (const o of task.objects) {
      const group = new THREE.Group()
      group.userData.thing = o.id
      for (const s of [o.shape, ...o.more]) group.add(...solid(s))
      byName.set(o.id, group)
    }
    for (const group of byName.values()) this.world.add(group)
    this.order = bodies.map((name) => byName.get(name)!)
    this.root = byName.get(assembly.bodies[0]!.name)!

    const jump = this.root.position.clone()
    this.setPoses(poses)
    this.world.updateMatrixWorld(true)
    drawWires(assembly, byName, this.root)
    const view = `${robot.name}, ${task.id}`
    if (view !== this.viewOf || !this.moved) {
      this.viewOf = view
      this.moved = false
      this.lastRoot = null
      this.camera.position.set(...LOW_VIEW.position)
      this.controls.target.set(...LOW_VIEW.target)
      this.shift = [0, 0]
      this.fit = this.tallScene(assembly.bodies.map((b) => byName.get(b.name)!), task.objects.map((o) => byName.get(o.id)!))
      this.resize()
    }
    // Added last, because its cone would count as part of the robot when measuring the scene.
    this.sonar = this.makeSonar(assembly.bodies.find((b) => b.part.model?.type === 'ultrasonic-ranger')?.name, byName)
    // Going back to the start brings the camera along at once instead of gliding.
    jump.subVectors(this.root.position, this.lastRoot ?? this.root.position)
    this.moveCamera(jump)
    this.lastRoot = this.root.position.clone()
    this.mark()
  }
  private lastRoot: THREE.Vector3 | null = null

  private makeSonar(name: string | undefined, byName: Map<string, THREE.Object3D>): THREE.Mesh | null {
    const board = name && byName.get(name)
    if (!board) return null
    // Unit length along x, so scaling x sets the measured distance.
    const cone = new THREE.ConeGeometry(0.15, 1, 40, 1, true)
    cone.rotateZ(Math.PI / 2).translate(0.5, 0, 0)
    const mesh = new THREE.Mesh(cone, new THREE.MeshBasicMaterial({ color: '#eafff7', transparent: true, opacity: 0.13, side: THREE.DoubleSide, depthWrite: false }))
    mesh.position.x = 0.0128
    mesh.visible = false
    board.add(mesh)
    return mesh
  }

  setSonar(metres: number): void {
    if (!this.sonar) return
    this.sonar.visible = metres > 0.01 && metres < 1.95
    this.sonar.scale.setScalar(Math.max(metres, 0.001))
  }

  setPoses(poses: Float32Array): void {
    this.poses = poses
    this.order.forEach((o, i) => {
      const k = i * 7
      o.position.set(poses[k]!, poses[k + 1]!, poses[k + 2]!)
      o.quaternion.set(poses[k + 4]!, poses[k + 5]!, poses[k + 6]!, poses[k + 3]!)
    })
    this.dirty = true
  }

  select(instance: string | null): void {
    this.selected = instance
    this.mark()
  }

  arrange(arranging: Arranging | null): void {
    this.arranging = arranging
    this.mark()
  }

  /** Draws a box round whatever is chosen. */
  private mark(): void {
    if (this.outline) this.scene.remove(this.outline)
    this.outline = null
    this.dirty = true
    const chosen = this.arranging?.chosen
    const body = this.order.find((o) => (chosen ? o.userData.thing === chosen : this.selected && o.userData.instance === this.selected))
    if (!body) return
    this.outline = new THREE.BoxHelper(body, SELECTED)
    this.scene.add(this.outline)
  }

  private rayAt(e: PointerEvent): THREE.Raycaster {
    const box = this.renderer.domElement.getBoundingClientRect()
    const ray = new THREE.Raycaster()
    ray.setFromCamera(new THREE.Vector2(((e.clientX - box.left) / box.width) * 2 - 1, 1 - ((e.clientY - box.top) / box.height) * 2), this.camera)
    return ray
  }

  /** What's under the pointer: part of the robot, or a thing in the world. */
  private hitAt(e: PointerEvent): { body: THREE.Object3D; at: THREE.Vector3 } | null {
    const hits = this.rayAt(e).intersectObject(this.world, true).filter((h) => h.object !== this.sonar && !h.object.userData.wire)
    // Look through clear plastic: choose it only when nothing solid is behind it.
    const clear = (h: THREE.Intersection) => ((h.object as THREE.Mesh).material as THREE.Material).transparent
    const hit = hits.find((h) => !clear(h) && h.object.parent?.userData.instance) ?? hits[0]
    let o: THREE.Object3D | null = hit?.object ?? null
    while (o && !o.userData.instance && !o.userData.thing) o = o.parent
    return o && hit ? { body: o, at: hit.point } : null
  }

  private pick(e: PointerEvent): void {
    const body = this.hitAt(e)?.body
    this.arranging?.onChoose(null)
    this.onPick?.((body?.userData.instance as string | undefined) ?? null)
  }

  private grab(e: PointerEvent): void {
    if (!this.arranging || e.button !== 0) return
    const hit = this.hitAt(e)
    if (!hit?.body.userData.thing) return
    this.controls.enabled = false
    this.renderer.domElement.setPointerCapture(e.pointerId)
    this.drag = { thing: hit.body, from: hit.body.position.clone(), held: hit.at, level: new THREE.Plane(new THREE.Vector3(0, 0, 1), -hit.at.z) }
    this.onPick?.(null)
    this.arranging.onChoose(hit.body.userData.thing as string)
  }

  private dragTo(e: PointerEvent): void {
    const { thing, from, held, level } = this.drag!
    const at = this.rayAt(e).ray.intersectPlane(level, new THREE.Vector3())
    if (!at || !this.arranging?.movable) return
    const step = (v: number) => Math.round(v / DRAG_STEP) * DRAG_STEP
    thing.position.set(from.x + step(at.x - held.x), from.y + step(at.y - held.y), from.z)
    this.dirty = true
  }

  /** Whether anything was being held. */
  private letGo(): boolean {
    if (!this.drag) return false
    const { thing, from } = this.drag
    this.drag = null
    this.controls.enabled = true
    const by = thing.position.clone().sub(from)
    if (by.lengthSq() > 0) {
      // The view stays put from here on, or it would jump to fit the new layout.
      this.moved = true
      if (!this.arranging?.onMove(thing.userData.thing as string, [by.x, by.y])) thing.position.copy(from)
      this.dirty = true
    }
    return true
  }

  private moveCamera(by: THREE.Vector3): void {
    if (!this.follow) return
    this.camera.position.x += by.x
    this.camera.position.y += by.y
    this.controls.target.x += by.x
    this.controls.target.y += by.y
    this.fit?.translate(new THREE.Vector3(by.x, by.y, 0))
  }

  /** The space taken by a tall robot and the things around it, or null for a low one. */
  private tallScene(robot: THREE.Object3D[], objects: THREE.Object3D[]): THREE.Box3 | null {
    const box = new THREE.Box3()
    for (const part of robot) box.expandByObject(part)
    if (box.max.z < TALL) return null
    const reach = box.clone().expandByScalar(NEARBY)
    for (const o of objects) if (reach.containsPoint(o.position)) box.expandByObject(o)
    return box
  }

  /** Points the camera at a tall robot from the front, as large as fits beside or below the task card. */
  private frame(box: THREE.Box3, w: number, h: number): void {
    const view = this.host.getBoundingClientRect()
    const card = document.querySelector('.goals')?.getBoundingClientRect()
    const margin = 16
    const right = card ? card.right - view.left : 0
    const below = card ? card.bottom - view.top : 0
    const beside = { x: right + margin, y: margin, w: w - right - 2 * margin, h: h - 2 * margin }
    const under = { x: margin, y: below + margin, w: w - 2 * margin, h: h - below - 2 * margin }
    const room = beside.w * beside.h > under.w * under.h ? beside : under
    if (room.w < 40 || room.h < 40) return

    const target = box.getCenter(new THREE.Vector3())
    const corners = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => new THREE.Vector3(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z))
    this.camera.clearViewOffset()
    let away = 1
    let [x0, x1, y0, y1] = [0, 0, 0, 0]
    // Things shrink less than evenly as the camera backs off, so close in on the distance in a few rounds.
    for (let round = 0; round < 6; round++) {
      this.camera.position.copy(target).addScaledVector(TALL_VIEW, away)
      this.camera.lookAt(target)
      this.camera.updateMatrixWorld()
      const seen = corners.map((c) => c.clone().project(this.camera))
      ;[x0, x1] = [Math.min(...seen.map((p) => p.x)), Math.max(...seen.map((p) => p.x))]
      ;[y0, y1] = [Math.min(...seen.map((p) => p.y)), Math.max(...seen.map((p) => p.y))]
      away *= Math.max(((x1 - x0) * w) / 2 / room.w, ((y1 - y0) * h) / 2 / room.h)
    }
    this.controls.target.copy(target)
    this.shift = [(room.x + room.w / 2) / w - (x0 + x1 + 2) / 4, (room.y + room.h / 2) / h - (2 - y0 - y1) / 4]
  }

  private resize(): void {
    const { clientWidth: w, clientHeight: h } = this.host
    if (!w || !h) return
    this.renderer.setSize(w, h)
    this.camera.aspect = w / h
    // Tall narrow views need a wider lens to fit the same scene across.
    this.camera.fov = w / h < 1 ? 46 : 32
    this.camera.updateProjectionMatrix()
    if (this.fit && !this.moved) this.frame(this.fit, w, h)
    const [across, down] = this.shift
    if (across || down) this.camera.setViewOffset(w, h, -across * w, -down * h, w, h)
    else this.camera.clearViewOffset()
    this.dirty = true
  }

  private readonly draw = () => {
    this.raf = requestAnimationFrame(this.draw)
    if (this.root && this.lastRoot && this.poses) {
      const step = this.root.position.clone().sub(this.lastRoot)
      if (step.lengthSq() > 1e-12) {
        this.moveCamera(step)
        this.lastRoot.copy(this.root.position)
      }
    }
    this.controls.update()
    // Nothing moved, nothing to draw. This keeps the laptop's graphics chip idle while paused, or covered by a panel.
    if (!this.dirty || !this.host.clientWidth) return
    this.dirty = false
    const at = this.root?.position ?? new THREE.Vector3()
    this.sun.position.set(at.x - 0.55, at.y - 0.5, 1.35)
    this.sun.target.position.set(at.x + 0.1, at.y, 0)
    this.outline?.update()
    this.renderer.render(this.scene, this.camera)
  }

  dispose(): void {
    cancelAnimationFrame(this.raf)
    this.watcher.disconnect()
    this.controls.dispose()
    this.renderer.dispose()
    this.renderer.domElement.remove()
  }
}
