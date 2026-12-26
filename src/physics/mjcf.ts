// Writes a MuJoCo model for one assembled robot standing in one task's world.
import type { Assembly, AssembledBody } from '../core/assembly.ts'
import type { JointTraits } from '../core/device.ts'
import type { Material, Shape, TaskFile, Vec3 } from '../core/format.ts'
import { frictionBetween } from '../core/materials.ts'
import { IDENTITY, aboutZ, compose, rotate, type Pose } from '../core/math.ts'

export interface WorldSetup {
  timestep: number
  start: { pos: Vec3; yaw: number }
  objects: TaskFile['objects']
}

export const GROUP = { floor: 0, robot: 1, object: 2 } as const
export const FLOOR_FRICTION = 0.6
/** The green cutting mat. */
const FLOOR_COLOR = '#1f5b50'

/** Brightness of a colour, 0 to 1. Squaring stands in for the screen's own curve, because every browser squares alike. */
function shade(color: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => (parseInt(color.slice(i, i + 2), 16) / 255) ** 2) as [number, number, number]
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
/** MuJoCo carries the shade as a grey, for `ray` to read back. */
const grey = (color: string) => `rgba="${n(shade(color))} 0 0 1"`

const n = (x: number) => {
  if (!Number.isFinite(x)) throw new Error('A size or position is not a number')
  return String(+x.toPrecision(12))
}
const list = (v: readonly number[]) => v.map(n).join(' ')
const text = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)

export function volume(shape: Shape): number {
  switch (shape.type) {
    case 'box': return shape.size[0] * shape.size[1] * shape.size[2]
    case 'cylinder': return Math.PI * shape.radius ** 2 * shape.length
    case 'sphere': return (4 / 3) * Math.PI * shape.radius ** 3
    case 'mesh': throw new Error('A mesh has no volume here. Its body gives its own mass properties')
  }
}

/** Height of the lowest point of a shape whose frame is at `pose`. */
export function lowestPoint(shape: Shape, pose: Pose): number {
  const at = compose(pose, { pos: shape.pos, quat: shape.quat })
  const up = (axis: Vec3) => rotate(at.quat, axis)[2]
  switch (shape.type) {
    case 'sphere': return at.pos[2] - shape.radius
    case 'box': return at.pos[2] - (Math.abs(up([1, 0, 0])) * shape.size[0] + Math.abs(up([0, 1, 0])) * shape.size[1] + Math.abs(up([0, 0, 1])) * shape.size[2]) / 2
    case 'cylinder': {
      const a = up([0, 0, 1])
      return at.pos[2] - (Math.abs(a) * shape.length) / 2 - shape.radius * Math.sqrt(Math.max(0, 1 - a * a))
    }
    case 'mesh': return at.pos[2] + Math.min(...shape.hulls.flat().map((p) => rotate(at.quat, p)[2]))
  }
}

/** The geoms for one shape, named `name`, or `name/0`, `name/1`... for the pieces of a mesh. */
function geoms(shape: Shape, name: string, attributes: string, meshes: string[]): { xml: string; names: string[] } {
  const rest = `pos="${list(shape.pos)}" quat="${list(shape.quat)}" ${grey(shape.color)} ${attributes}`
  const one = (kind: string) => ({ xml: `<geom name="${text(name)}" ${kind} ${rest}/>`, names: [name] })
  switch (shape.type) {
    case 'box': return one(`type="box" size="${list(shape.size.map((s) => s / 2))}"`)
    case 'cylinder': return one(`type="cylinder" size="${list([shape.radius, shape.length / 2])}"`)
    case 'sphere': return one(`type="sphere" size="${n(shape.radius)}"`)
    case 'mesh': {
      const names = shape.hulls.map((_, i) => `${name}/${i}`)
      shape.hulls.forEach((hull, i) => meshes.push(`<mesh name="${text(names[i]!)}" vertex="${list(hull.flat())}"/>`))
      return { xml: names.map((id) => `<geom name="${text(id)}" type="mesh" mesh="${text(id)}" ${rest}/>`).join(''), names }
    }
  }
}

/** Collected while writing bodies, and written out after them. */
interface Extras {
  meshes: string[]
  /** Names of the solid shapes that have a material, for friction pairs. */
  surfaces: { robot: Surface[]; objects: Surface[][] }
}
interface Surface { material: Material; geoms: string[] }

/** The shapes that can touch something and whose material is known. A shape's own material beats its body's. */
const surfaces = (shapes: readonly Shape[], written: readonly { names: string[] }[], body: Material | undefined): Surface[] =>
  shapes.flatMap((s, i) => {
    const material = s.material ?? body
    return s.collide && material ? [{ material, geoms: written[i]!.names }] : []
  })

/** Contacts that hold things need stiffer settings than the defaults. See docs/RESEARCH.md, "Holding things by friction". */
const GRIP = 'condim="4" solref="0.004 1" solimp="0.95 0.99 0.001"'

/** One entry for each two shapes whose materials are both known, so neither side's friction wins by default. */
function pairs({ robot, objects }: Extras['surfaces']): string {
  const out: string[] = []
  objects.forEach((own, i) => {
    for (const o of own) for (const s of [...robot, ...objects.slice(i + 1).flat()]) {
      const mu = frictionBetween(s.material, o.material).value
      for (const a of s.geoms) for (const b of o.geoms) out.push(`<pair geom1="${text(a)}" geom2="${text(b)}" friction="${list([mu, mu, 0.003, 0.0001, 0.0001])}" ${GRIP}/>`)
    }
  })
  return out.length ? `<contact>${out.join('')}</contact>` : ''
}

const inertial = (at: Vec3, mass: number, inertia: readonly number[]) =>
  `<inertial pos="${list(at)}" mass="${n(mass)}" ${inertia.length === 3 ? 'diaginertia' : 'fullinertia'}="${list(inertia)}"/>`

function robotBody(b: AssembledBody, children: Map<string, AssembledBody[]>, traits: ReadonlyMap<string, JointTraits>, pose: Pose, extras: Extras): string {
  const out: string[] = [`<body name="${text(b.name)}" pos="${list(pose.pos)}" quat="${list(pose.quat)}">`]
  if (b.parent === null) out.push('<freejoint name="root"/>')
  if (b.joint) {
    const { joint } = b
    const name = `${b.instance}.${joint.id}`
    const t = traits.get(name)
    const range = joint.range ? ` range="${list(joint.range)}" limited="true"` : ''
    const motor = t ? ` armature="${n(t.armature)}" frictionloss="${n(t.dryFriction)}"` : ''
    const axis = joint.type === 'ball' ? '' : ` axis="${list(joint.axis)}"`
    out.push(`<joint name="${text(name)}" type="${joint.type}" pos="${list(joint.pos)}"${axis}${range}${motor}/>`)
  }
  const solid = b.body.shapes.filter((s) => s.collide)
  const mass = b.body.mass.value
  if (b.body.com && b.body.inertia) {
    out.push(inertial(b.body.com, mass, b.body.inertia))
  } else if (!solid.length) throw new Error(`${b.name} has no solid shape, so it needs its own com and inertia`)
  // A body that gives its own inertia needs no mass on its shapes.
  const total = b.body.com && b.body.inertia ? 0 : solid.reduce((sum, s) => sum + volume(s), 0)
  const c = b.body.contact
  // MuJoCo lets the grippier surface win unless one has priority. Here a wheel or foot (2) decides, then a task object (1),
  // and a bare body on the floor gets the floor's friction.
  const friction = c
    ? `friction="${list([c.sliding.value, c.torsional?.value ?? 0.005, c.rolling?.value ?? 0.0001])}" priority="2"${c.torsional || c.rolling ? ' condim="6"' : ''}`
    : `friction="${FLOOR_FRICTION} 0.005 0.0001"`
  const written = solid.map((s, i) => geoms(s, `${b.name}#${i}`, `group="${GROUP.robot}" ${total ? `mass="${n((mass * volume(s)) / total)}"` : ''} ${friction}`, extras.meshes))
  out.push(...written.map((g) => g.xml))
  extras.surfaces.robot.push(...surfaces(solid, written, b.body.material))
  for (const child of children.get(b.name) ?? []) out.push(robotBody(child, children, traits, child.pose, extras))
  out.push('</body>')
  return out.join('')
}

/** Where the robot's first body goes, so that its lowest solid point is as high as the task says it starts. */
export function rootPose(assembly: Assembly, start: WorldSetup['start']): Pose {
  const poses = new Map<string, Pose>()
  let lowest = Infinity
  for (const b of assembly.bodies) {
    const pose = compose(b.parent ? poses.get(b.parent)! : IDENTITY, b.pose)
    poses.set(b.name, pose)
    for (const s of b.body.shapes) if (s.collide) lowest = Math.min(lowest, lowestPoint(s, pose))
  }
  const [x, y, z] = start.pos
  return { pos: [x, y, z - lowest], quat: aboutZ(start.yaw) }
}

export function writeModel(assembly: Assembly, traits: ReadonlyMap<string, JointTraits>, world: WorldSetup): string {
  const children = new Map<string, AssembledBody[]>()
  for (const b of assembly.bodies) if (b.parent) children.set(b.parent, [...(children.get(b.parent) ?? []), b])

  const root = assembly.bodies[0]!

  const extras: Extras = { meshes: [], surfaces: { robot: [], objects: [] } }
  const objects = world.objects.map((o) => {
    const shapes = [o.shape, ...o.more]
    const solid = shapes.filter((s) => s.collide)
    // An object that gives its own inertia needs no mass on its shapes.
    const shared = o.mass && !o.inertia ? o.mass / solid.reduce((sum, s) => sum + volume(s), 0) : 0
    const mass = (s: Shape) => (o.mass ? ` mass="${n(shared && s.collide ? shared * volume(s) : 0)}"` : '')
    const written = shapes.map((s, i) => geoms(s, `${o.id}#${i}`, `group="${GROUP.object}" priority="1" friction="${n(o.friction)} 0.005 0.0001"${mass(s)}${s.collide ? '' : ' contype="0" conaffinity="0"'}`, extras.meshes))
    extras.surfaces.objects.push(surfaces(shapes, written, o.material))
    return `<body name="${o.id}" pos="${list(o.pos)}" quat="${list(o.quat)}">${o.mass ? '<freejoint/>' : ''}${o.mass && o.inertia ? inertial([0, 0, 0], o.mass, o.inertia) : ''}${written.map((g) => g.xml).join('')}</body>`
  })
  const robot = robotBody(root, children, traits, rootPose(assembly, world.start), extras)
  const gears = [...assembly.parts].flatMap(([instance, part]) => part.gears.map((g) =>
    `<joint joint1="${text(`${instance}.${g.joint}`)}" joint2="${text(`${instance}.${g.follows}`)}" polycoef="${list([g.offset, g.ratio, 0, 0, 0])}" solref="0.004 1" solimp="0.99 0.9999 0.0001"/>`))

  return `<mujoco model="${text(assembly.robot.name)}">
<compiler angle="radian" autolimits="false"/>
<option timestep="${n(world.timestep)}" integrator="implicitfast" cone="elliptic" impratio="10">
<flag autoreset="disable"/>
</option>
<default><geom solref="0.004 1"/></default>
${extras.meshes.length ? `<asset>${extras.meshes.join('')}</asset>` : ''}
<worldbody>
<geom name="floor" type="plane" size="0 0 0.1" group="${GROUP.floor}" ${grey(FLOOR_COLOR)} friction="${FLOOR_FRICTION} 0.005 0.0001"/>
${objects.join('\n')}
${robot}
</worldbody>
${pairs(extras.surfaces)}
${gears.length ? `<equality>${gears.join('')}</equality>` : ''}
</mujoco>`
}
