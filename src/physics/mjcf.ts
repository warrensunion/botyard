// Writes a MuJoCo model for one assembled robot standing in one task's world.
import type { Assembly, AssembledBody } from '../core/assembly.ts'
import type { JointTraits } from '../core/device.ts'
import type { Quat, Shape, TaskFile, Vec3 } from '../core/format.ts'
import { IDENTITY, aboutZ, compose, rotate, type Pose } from '../core/math.ts'


export interface WorldSetup {
  timestep: number
  start: { pos: Vec3; yaw: number }
  objects: TaskFile['objects']
}

export const GROUP = { floor: 0, robot: 1, object: 2 } as const
export const FLOOR_FRICTION = 0.6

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
    case 'mesh': throw new Error('Mesh shapes arrive with the CAD lane')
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
    case 'mesh': throw new Error('Mesh shapes arrive with the CAD lane')
  }
}

function geom(shape: Shape, attributes: string): string {
  const where = `pos="${list(shape.pos)}" quat="${list(shape.quat)}"`
  switch (shape.type) {
    case 'box': return `<geom type="box" size="${list(shape.size.map((s) => s / 2))}" ${where} ${attributes}/>`
    case 'cylinder': return `<geom type="cylinder" size="${list([shape.radius, shape.length / 2])}" ${where} ${attributes}/>`
    case 'sphere': return `<geom type="sphere" size="${n(shape.radius)}" ${where} ${attributes}/>`
    case 'mesh': throw new Error('Mesh shapes arrive with the CAD lane')
  }
}

function robotBody(b: AssembledBody, children: Map<string, AssembledBody[]>, traits: ReadonlyMap<string, JointTraits>, pose: Pose): string {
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
    out.push(`<inertial pos="${list(b.body.com)}" mass="${n(mass)}" diaginertia="${list(b.body.inertia)}"/>`)
  } else if (!solid.length) throw new Error(`${b.name} has no solid shape, so it needs its own com and inertia`)
  const total = solid.reduce((sum, s) => sum + volume(s), 0)
  const c = b.body.contact
  // Priority 1 makes a part's own friction count, not the larger of the part's and the floor's.
  const friction = c
    ? `friction="${list([c.sliding.value, c.torsional?.value ?? 0.005, c.rolling?.value ?? 0.0001])}" priority="1"${c.torsional || c.rolling ? ' condim="6"' : ''}`
    : ''
  solid.forEach((s, i) => out.push(geom(s, `name="${text(b.name)}#${i}" group="${GROUP.robot}" mass="${n((mass * volume(s)) / total)}" ${friction}`)))
  for (const child of children.get(b.name) ?? []) out.push(robotBody(child, children, traits, child.pose))
  out.push('</body>')
  return out.join('')
}

export function writeModel(assembly: Assembly, traits: ReadonlyMap<string, JointTraits>, world: WorldSetup): string {
  const children = new Map<string, AssembledBody[]>()
  for (const b of assembly.bodies) if (b.parent) children.set(b.parent, [...(children.get(b.parent) ?? []), b])

  // Stand the robot on the floor: find its lowest solid point and lift it so that point is at z = start.
  const yaw: Quat = aboutZ(world.start.yaw)
  const poses = new Map<string, Pose>()
  let lowest = Infinity
  for (const b of assembly.bodies) {
    const pose = compose(b.parent ? poses.get(b.parent)! : IDENTITY, b.pose)
    poses.set(b.name, pose)
    for (const s of b.body.shapes) if (s.collide) lowest = Math.min(lowest, lowestPoint(s, pose))
  }
  const [x, y, z] = world.start.pos
  const root = assembly.bodies[0]!

  const objects = world.objects.map((o) => {
    const attributes = `name="${o.id}#0" group="${GROUP.object}" friction="${n(o.friction)} 0.005 0.0001"${o.mass ? ` mass="${n(o.mass)}"` : ''}`
    return `<body name="${o.id}" pos="${list(o.pos)}" quat="${list(o.quat)}">${o.mass ? '<freejoint/>' : ''}${geom(o.shape, attributes)}</body>`
  })

  return `<mujoco model="${text(assembly.robot.name)}">
<compiler angle="radian" autolimits="false"/>
<option timestep="${n(world.timestep)}" integrator="implicitfast" cone="elliptic" impratio="10">
<flag autoreset="disable"/>
</option>
<default><geom solref="0.004 1"/></default>
<worldbody>
<geom name="floor" type="plane" size="0 0 0.1" group="${GROUP.floor}" friction="${FLOOR_FRICTION} 0.005 0.0001"/>
${objects.join('\n')}
${robotBody(root, children, traits, { pos: [x, y, z - lowest], quat: yaw })}
</worldbody>
</mujoco>`
}
