// A small 3D view of something standing on the cutting mat: light, camera, and drawing only when something changed.
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { cuttingMat } from './mat.ts'

const FROM = new THREE.Vector3(-0.75, -1, 0.85).normalize()

export class View {
  protected readonly renderer: THREE.WebGLRenderer
  protected readonly scene = new THREE.Scene()
  protected readonly camera = new THREE.PerspectiveCamera(30, 1, 0.001, 50)
  protected readonly controls: OrbitControls
  protected readonly mat: THREE.Group
  protected dirty = true
  private readonly sun = new THREE.DirectionalLight('#fff4e4', 2.6)
  private readonly host: HTMLElement
  private readonly watcher: ResizeObserver
  private raf = 0

  constructor(host: HTMLElement, label: string) {
    this.host = host
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' })
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75))
    this.renderer.toneMapping = THREE.NeutralToneMapping
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFShadowMap
    this.renderer.setClearColor(0x000000, 0)
    host.append(this.renderer.domElement)
    const canvas = this.renderer.domElement
    canvas.setAttribute('aria-label', label)

    const pmrem = new THREE.PMREMGenerator(this.renderer)
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
    this.scene.environmentIntensity = 0.55
    pmrem.dispose()
    this.sun.castShadow = true
    this.sun.shadow.mapSize.set(1024, 1024)
    this.sun.shadow.radius = 3
    // Follows the viewer, so the underside isn't black when the part is turned over.
    this.camera.add(new THREE.DirectionalLight('#ffffff', 0.7))
    this.mat = cuttingMat(this.renderer.capabilities.getMaxAnisotropy())
    this.scene.add(this.camera, this.sun, this.sun.target, this.mat)

    this.camera.up.set(0, 0, 1)
    this.controls = new OrbitControls(this.camera, canvas)
    this.controls.enableDamping = true
    this.controls.dampingFactor = 0.12
    this.controls.maxPolarAngle = Math.PI
    this.controls.addEventListener('change', () => (this.dirty = true))
    this.watcher = new ResizeObserver(() => this.resize())
    this.watcher.observe(host)
    this.resize()
    this.raf = requestAnimationFrame(this.draw)
  }

  /** Points the camera at something this big, in metres, whose middle is this high. */
  protected frame(radius: number, height: number, from = FROM, across: readonly [number, number] = [0, 0]): void {
    const away = (radius / Math.sin((this.camera.fov * Math.PI) / 360)) * 1.02
    this.controls.target.set(across[0], across[1], height)
    this.camera.position.copy(this.controls.target).addScaledVector(from, away)
    this.camera.near = away / 50
    this.camera.far = away * 60 + 5
    this.camera.updateProjectionMatrix()
    this.camera.lookAt(this.controls.target)
    this.controls.minDistance = radius * 1.2
    this.controls.maxDistance = away * 4
    this.light(radius, across)
    this.dirty = true
  }

  /** Shadows are only sharp over a small patch, so the light is sized to what's there. */
  protected light(radius: number, [x, y]: readonly [number, number] = [0, 0]): void {
    this.sun.position.set(x - radius * 2, y - radius * 2.5, radius * 5)
    this.sun.target.position.set(x, y, 0)
    this.sun.shadow.normalBias = radius * 0.004
    Object.assign(this.sun.shadow.camera, { left: -radius * 2.5, right: radius * 2.5, top: radius * 2.5, bottom: -radius * 2.5, near: radius * 0.1, far: radius * 14 })
    this.sun.shadow.camera.updateProjectionMatrix()
  }

  protected rayAt(e: { clientX: number; clientY: number }): THREE.Raycaster {
    const { left, top, width, height } = this.renderer.domElement.getBoundingClientRect()
    const caster = new THREE.Raycaster()
    caster.setFromCamera(new THREE.Vector2(((e.clientX - left) / width) * 2 - 1, 1 - ((e.clientY - top) / height) * 2), this.camera)
    return caster
  }

  protected resize(): void {
    const { clientWidth: w, clientHeight: h } = this.host
    if (!w || !h) return
    this.renderer.setSize(w, h)
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
    this.dirty = true
  }

  private readonly draw = () => {
    this.raf = requestAnimationFrame(this.draw)
    this.controls.update()
    if (!this.dirty || !this.host.clientWidth) return
    this.dirty = false
    this.renderer.render(this.scene, this.camera)
  }

  dispose(): void {
    cancelAnimationFrame(this.raf)
    this.watcher.disconnect()
    this.controls.dispose()
    this.renderer.dispose()
    // Browsers allow about 16 of these at once, and only drop old ones when told to.
    this.renderer.forceContextLoss()
    this.renderer.domElement.remove()
  }
}
