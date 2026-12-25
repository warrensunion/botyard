import loadMujoco from '@mujoco/mujoco'
import type { MainModule, MjData, MjModel, IntBuffer, DoubleBuffer } from '@mujoco/mujoco'
import type { Vec3 } from '../core/format.ts'
import type { ContactForce, PhysicsEngine, RayHit } from '../core/physics.ts'

let engine: Promise<MainModule> | null = null

/** Loads the WebAssembly once. `wasmUrl` is needed in a browser bundle; Node finds the file itself. */
export function loadEngine(wasmUrl?: string): Promise<MainModule> {
  engine ??= loadMujoco(wasmUrl ? { locateFile: () => wasmUrl } : undefined) as Promise<MainModule>
  return engine
}

export class MujocoEngine implements PhysicsEngine {
  readonly timestep: number
  readonly bodies: readonly string[]
  time = 0

  private readonly mj: MainModule
  private readonly model: MjModel
  private readonly data: MjData
  private readonly bodyIds = new Map<string, number>()
  private readonly joints = new Map<string, { qpos: number; dof: number }>()
  private readonly geomBody: Int32Array
  private readonly geomShade: Float32Array
  private readonly robotGeoms: number[] = []
  private readonly objectGeoms = new Map<string, number[]>()
  private readonly pushed = new Set<number>()
  private readonly hitGeom: IntBuffer
  private readonly hitNormal: DoubleBuffer
  /** For six-number results: a force and torque, or a turning speed and speed. */
  private readonly six: DoubleBuffer
  private steps = 0
  private views!: { qpos: Float64Array; qvel: Float64Array; force: Float64Array; xpos: Float64Array; xquat: Float64Array; xmat: Float64Array }

  /** `robotBodies` are the names from the assembly; `objects` are the task's object ids. */
  constructor(mj: MainModule, xml: string, robotBodies: readonly string[], objects: readonly string[], joints: readonly string[]) {
    this.mj = mj
    this.model = mj.MjModel.from_xml_string(xml)
    this.data = new mj.MjData(this.model)
    this.bodies = [...robotBodies, ...objects]
    this.timestep = this.model.opt.timestep
    const id = (type: { value: number }, name: string) => {
      const found = mj.mj_name2id(this.model, type.value, name)
      if (found < 0) throw new Error(`The physics model has nothing called "${name}"`)
      return found
    }
    for (const b of this.bodies) this.bodyIds.set(b, id(mj.mjtObj.mjOBJ_BODY, b))
    for (const j of joints) {
      const at = id(mj.mjtObj.mjOBJ_JOINT, j)
      this.joints.set(j, { qpos: this.model.jnt_qposadr[at], dof: this.model.jnt_dofadr[at] })
    }
    this.geomBody = Int32Array.from(this.model.geom_bodyid as Int32Array)
    const rgba = this.model.geom_rgba as Float32Array
    this.geomShade = Float32Array.from(this.geomBody, (_, geom) => rgba[geom * 4]!)
    const solid = Uint8Array.from(this.model.geom_contype as Int32Array, (t) => (t ? 1 : 0))
    const names = new Map([...this.bodyIds].map(([name, at]) => [at, name]))
    const robot = new Set(robotBodies)
    this.geomBody.forEach((body, geom) => {
      const name = names.get(body)
      if (name === undefined) return
      if (robot.has(name)) this.robotGeoms.push(geom)
      // Marks can be seen but not touched, so they are no distance from anything.
      else if (solid[geom]) this.objectGeoms.set(name, [...(this.objectGeoms.get(name) ?? []), geom])
    })
    this.hitGeom = new mj.IntBuffer(1)
    this.hitNormal = new mj.DoubleBuffer(3)
    this.six = new mj.DoubleBuffer(6)
    mj.mj_forward(this.model, this.data)
  }

  /**
   * Live views into WebAssembly memory. When that memory grows, which starting another simulation
   * can cause, every old view goes empty without an error. So never keep one: ask here each time.
   */
  private get live() {
    if (!this.views?.qpos.length) {
      const d = this.data
      this.views = { qpos: d.qpos, qvel: d.qvel, force: d.qfrc_applied, xpos: d.xpos, xquat: d.xquat, xmat: d.xmat }
    }
    return this.views
  }

  step(): void {
    this.mj.mj_step(this.model, this.data)
    this.steps++
    this.time = this.steps * this.timestep
    const { force } = this.live
    for (const dof of this.pushed) force[dof] = 0
    this.pushed.clear()
  }

  private joint(name: string) {
    const j = this.joints.get(name)
    if (!j) throw new Error(`No joint called "${name}"`)
    return j
  }

  jointSpeed(joint: string): number {
    return this.live.qvel[this.joint(joint).dof]!
  }

  jointPosition(joint: string): number {
    return this.live.qpos[this.joint(joint).qpos]!
  }

  push(joint: string, amount: number): void {
    const { dof } = this.joint(joint)
    this.live.force[dof]! += amount
    this.pushed.add(dof)
  }

  readPoses(out: Float32Array | Float64Array): void {
    const { xpos, xquat } = this.live
    let k = 0
    for (const name of this.bodies) {
      const b = this.bodyIds.get(name)!
      for (let i = 0; i < 3; i++) out[k++] = xpos[b * 3 + i]!
      for (let i = 0; i < 4; i++) out[k++] = xquat[b * 4 + i]!
    }
  }

  ray(fromBody: string, origin: Vec3, direction: Vec3, maxDistance: number): RayHit | null {
    const b = this.bodyIds.get(fromBody)
    if (b === undefined) throw new Error(`No body called "${fromBody}"`)
    const { xmat: m, xpos } = this.live
    const world = (v: Vec3): Vec3 => [0, 1, 2].map((r) => m[b * 9 + r * 3]! * v[0] + m[b * 9 + r * 3 + 1]! * v[1] + m[b * 9 + r * 3 + 2]! * v[2]) as Vec3
    const o = world(origin)
    const from: Vec3 = [o[0] + xpos[b * 3]!, o[1] + xpos[b * 3 + 1]!, o[2] + xpos[b * 3 + 2]!]
    const along = world(direction)
    const distance = this.mj.mj_ray(this.model, this.data, from, along, null as unknown as number[], true, b, this.hitGeom, this.hitNormal)
    if (distance < 0 || distance > maxDistance) return null
    const geom = (this.hitGeom.GetView() as Int32Array)[0]!
    const [nx, ny, nz] = this.hitNormal.GetView() as Float64Array
    return { distance, facing: Math.abs(nx! * along[0] + ny! * along[1] + nz! * along[2]), body: this.bodyName(geom), shade: this.geomShade[geom]! }
  }

  private bodyName(geom: number): string {
    const b = this.geomBody[geom]!
    for (const [name, id] of this.bodyIds) if (id === b) return name
    return 'floor'
  }

  touching(body: string): string[] {
    const out = new Set<string>()
    const contacts = this.data.contact
    for (let i = 0; i < contacts.size(); i++) {
      const c = contacts.get(i)!
      const [a, b] = [this.bodyName(c.geom1), this.bodyName(c.geom2)]
      if (c.dist <= 0 && a === body) out.add(b)
      if (c.dist <= 0 && b === body) out.add(a)
      c.delete()
    }
    contacts.delete()
    return [...out]
  }

  contacts(body: string): ContactForce[] {
    const out: ContactForce[] = []
    const contacts = this.data.contact
    for (let i = 0; i < contacts.size(); i++) {
      const c = contacts.get(i)!
      const [a, b] = [this.bodyName(c.geom1), this.bodyName(c.geom2)]
      if (a === body || b === body) {
        this.mj.mj_contactForce(this.model, this.data, i, this.six)
        const f = this.six.GetView() as Float64Array
        const frame = c.frame as unknown as ArrayLike<number>
        // MuJoCo gives the force on the second shape, along the contact's own axes (rows of `frame`).
        const sign = b === body ? 1 : -1
        const along = (k: number) => sign * (f[0]! * frame[k]! + f[1]! * frame[3 + k]! + f[2]! * frame[6 + k]!)
        const pos = c.pos as unknown as ArrayLike<number>
        out.push({ other: b === body ? a : b, force: [along(0), along(1), along(2)], pos: [pos[0]!, pos[1]!, pos[2]!] })
      }
      c.delete()
    }
    contacts.delete()
    return out
  }

  gap(object: string, cap: number): number {
    let best = cap
    for (const o of this.objectGeoms.get(object) ?? []) for (const g of this.robotGeoms) {
      best = Math.min(best, this.mj.mj_geomDistance(this.model, this.data, g, o, best, null))
    }
    return best
  }

  speed(body: string): number {
    const b = this.bodyIds.get(body)
    if (b === undefined) throw new Error(`No body called "${body}"`)
    this.mj.mj_objectVelocity(this.model, this.data, this.mj.mjtObj.mjOBJ_XBODY.value, b, this.six, 0)
    const v = this.six.GetView() as Float64Array
    return Math.hypot(v[3]!, v[4]!, v[5]!)
  }

  warnings(): string[] {
    const names = Object.keys(this.mj.mjtWarning).filter((k) => k.startsWith('mjWARN_'))
    // Unlike `contact`, this list is MuJoCo's own memory. Deleting it corrupts the heap.
    const all = this.data.warning
    const out: string[] = []
    for (let i = 0; i < names.length; i++) {
      const w = all.get(i)!
      if (w.number > 0) out.push(`${names[i]} ×${w.number}`)
      w.delete()
    }
    return out
  }

  dispose(): void {
    this.hitGeom.delete()
    this.hitNormal.delete()
    this.six.delete()
    this.data.delete()
    this.model.delete()
  }
}
