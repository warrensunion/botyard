// The 3D view. Draws poses sent by the simulation and never changes them.
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { assemble } from '../../core/assembly.ts'
import type { RobotFile, TaskFile } from '../../core/format.ts'
import { LIBRARY } from '../../parts/library.ts'
import { cuttingMat } from './mat.ts'
import { solid } from './solids.ts'
import { drawWires } from './wires.ts'

const SELECTED = new THREE.Color('#ffb01f')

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
  private dirty = true
  private raf = 0
  private pressedAt: [number, number] = [0, 0]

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
    this.camera.position.set(-0.42, -0.74, 0.47)
    this.controls = new OrbitControls(this.camera, this.renderer.domElement)
    this.controls.target.set(0.13, 0.03, 0.02)
    this.controls.enableDamping = true
    this.controls.dampingFactor = 0.12
    this.controls.maxPolarAngle = Math.PI / 2 - 0.02
    this.controls.minDistance = 0.18
    this.controls.maxDistance = 4
    this.controls.addEventListener('change', () => (this.dirty = true))

    const canvas = this.renderer.domElement
    canvas.addEventListener('pointerdown', (e) => (this.pressedAt = [e.clientX, e.clientY]))
    canvas.addEventListener('pointerup', (e) => {
      if (Math.hypot(e.clientX - this.pressedAt[0], e.clientY - this.pressedAt[1]) < 4) this.pick(e)
    })
    this.watcher = new ResizeObserver(() => this.resize())
    this.watcher.observe(host)
    this.resize()
    this.raf = requestAnimationFrame(this.draw)
  }

  /** Builds the robot and the task's objects. `bodies` is the order poses arrive in. */
  load(robot: RobotFile, task: TaskFile, bodies: string[], poses: Float32Array): void {
    this.scene.remove(this.world)
    this.world.traverse((o) => o instanceof THREE.Mesh && o.geometry.dispose())
    this.world = new THREE.Group()
    this.scene.add(this.world)
    this.select(null)

    const assembly = assemble(robot, LIBRARY)
    const byName = new Map<string, THREE.Object3D>()
    for (const b of assembly.bodies) {
      const group = new THREE.Group()
      group.userData.instance = b.instance
      for (const s of b.body.shapes) {
        const mesh = solid(s)
        if (mesh) group.add(mesh)
      }
      byName.set(b.name, group)
    }
    for (const o of task.objects) {
      const group = new THREE.Group()
      const mesh = solid(o.shape)
      if (mesh) group.add(mesh)
      byName.set(o.id, group)
    }
    for (const group of byName.values()) this.world.add(group)
    this.order = bodies.map((name) => byName.get(name)!)
    this.root = byName.get(assembly.bodies[0]!.name)!
    this.sonar = this.makeSonar(assembly.bodies.find((b) => b.part.model?.type === 'ultrasonic-ranger')?.name, byName)

    const jump = this.root.position.clone()
    this.setPoses(poses)
    this.world.updateMatrixWorld(true)
    drawWires(assembly, byName, this.root)
    // Going back to the start brings the camera along at once instead of gliding.
    jump.subVectors(this.root.position, this.lastRoot ?? this.root.position)
    this.moveCamera(jump)
    this.lastRoot = this.root.position.clone()
    this.dirty = true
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
    if (this.outline) this.scene.remove(this.outline)
    this.outline = null
    this.dirty = true
    const body = instance && this.order.find((o) => o.userData.instance === instance)
    if (!body) return
    this.outline = new THREE.BoxHelper(body, SELECTED)
    this.scene.add(this.outline)
  }

  private pick(e: PointerEvent): void {
    const box = this.renderer.domElement.getBoundingClientRect()
    const at = new THREE.Vector2(((e.clientX - box.left) / box.width) * 2 - 1, 1 - ((e.clientY - box.top) / box.height) * 2)
    const ray = new THREE.Raycaster()
    ray.setFromCamera(at, this.camera)
    const hits = ray.intersectObject(this.world, true).filter((h) => h.object !== this.sonar && !h.object.userData.wire)
    // Look through clear plastic: choose it only when nothing solid is behind it.
    const clear = (h: THREE.Intersection) => ((h.object as THREE.Mesh).material as THREE.Material).transparent
    const hit = hits.find((h) => !clear(h) && h.object.parent?.userData.instance) ?? hits[0]
    if (hit) {
      let o: THREE.Object3D | null = hit.object
      while (o && !o.userData.instance) o = o.parent
      this.onPick?.((o?.userData.instance as string | undefined) ?? null)
      return
    }
    this.onPick?.(null)
  }

  private moveCamera(by: THREE.Vector3): void {
    if (!this.follow) return
    this.camera.position.x += by.x
    this.camera.position.y += by.y
    this.controls.target.x += by.x
    this.controls.target.y += by.y
  }

  private resize(): void {
    const { clientWidth: w, clientHeight: h } = this.host
    if (!w || !h) return
    this.renderer.setSize(w, h)
    this.camera.aspect = w / h
    // Tall narrow views need a wider lens to fit the same scene across.
    this.camera.fov = w / h < 1 ? 46 : 32
    this.camera.updateProjectionMatrix()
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
    // Nothing moved, nothing to draw. This keeps the laptop's graphics chip idle while paused.
    if (!this.dirty) return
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
