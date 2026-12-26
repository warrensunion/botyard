// The files that describe parts, robots and tasks. Every lane depends on these.
// Units are SI everywhere: metres, kilograms, seconds, newtons, newton-metres,
// volts, amps, ohms, henries, farads, radians. Quaternions are [w, x, y, z].
import { z } from 'zod'

export const Vec3 = z.tuple([z.number(), z.number(), z.number()])
export const Quat = z.tuple([z.number(), z.number(), z.number(), z.number()])
export type Vec3 = z.infer<typeof Vec3>
export type Quat = z.infer<typeof Quat>
const Id = z.string().regex(/^[a-z0-9][a-zA-Z0-9-]*$/, 'letters, digits and dashes only')

/** A number for a real component, with where it came from. */
export const Quantity = z.strictObject({
  value: z.number(),
  /** A key in the part's `sources`, or "estimate" (needs a note), or "derived" (needs a note). */
  source: z.string(),
  /** The figure as printed in the source, before conversion to SI. */
  as: z.string().optional(),
  note: z.string().optional(),
})
export type Quantity = z.infer<typeof Quantity>

export const Source = z.strictObject({
  title: z.string(),
  url: z.string(),
  accessed: z.string().optional(),
  note: z.string().optional(),
})
export type Source = z.infer<typeof Source>

/** What a surface is made of. Friction between two of these, and their densities, are in materials.ts. */
export const Material = z.enum(['pla', 'rubber', 'wood', 'acrylic', 'aluminium', 'steel'])
export type Material = z.infer<typeof Material>

const shapeBase = {
  pos: Vec3.default([0, 0, 0]),
  quat: Quat.default([1, 0, 0, 0]),
  /** Seen by people, and by sensors that measure reflected light. */
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'a colour like #8a8f98').default('#8a8f98'),
  /** Look only: matte plastic, metal, rubber, circuit board, clear acrylic. */
  finish: z.enum(['plastic', 'metal', 'rubber', 'pcb', 'acrylic']).default('plastic'),
  /** What this shape is made of, if it differs from the rest of its body: a rubber pad on a printed finger. */
  material: Material.optional(),
  /** False for detail that is drawn but never touches anything. On a task object it's a mark, such as tape, that sensors still see. */
  collide: z.boolean().default(true),
}
export const Shape = z.discriminatedUnion('type', [
  /** Full edge lengths, not half sizes. */
  z.strictObject({ type: z.literal('box'), size: Vec3, ...shapeBase }),
  /** Axis along local z. `length` is the full length. */
  z.strictObject({ type: z.literal('cylinder'), radius: z.number(), length: z.number(), ...shapeBase }),
  z.strictObject({ type: z.literal('sphere'), radius: z.number(), ...shapeBase }),
  /**
   * Any other shape, as convex pieces. Each piece is a list of points, and what touches things is their convex hull,
   * so a hole only exists if the pieces leave one. The points are in the file itself, so a part needs nothing else to run.
   */
  z.strictObject({
    type: z.literal('mesh'),
    hulls: z.array(z.array(Vec3).min(4).max(64)).min(1).max(32),
    /** A GLB to draw instead of the hulls, in metres: a path beside the part file, or a data: URL. */
    display: z.string().optional(),
    ...shapeBase,
  }),
])
export type Shape = z.infer<typeof Shape>

export const Contact = z.strictObject({
  /** Coulomb coefficient against a typical hard floor. */
  sliding: Quantity,
  torsional: Quantity.optional(),
  rolling: Quantity.optional(),
})

/** [xx, yy, zz] or [xx, yy, zz, xy, xz, yz] along the body's axes. Off-diagonals are tensor entries, so xy is -∫xy dm. */
const Inertia = z.union([Vec3, z.tuple([z.number(), z.number(), z.number(), z.number(), z.number(), z.number()])])

export const Body = z.strictObject({
  id: Id,
  mass: Quantity,
  /** Centre of mass and inertia about it. Left out, both come from the shapes at uniform density. Meshes must give both. */
  com: Vec3.optional(),
  inertia: Inertia.optional(),
  /** For wheels and feet: friction against the floor. */
  contact: Contact.optional(),
  /** For anything that touches objects: friction then comes from the pair of materials. */
  material: Material.optional(),
  shapes: z.array(Shape),
})

export const Joint = z.strictObject({
  id: Id,
  type: z.enum(['hinge', 'slide', 'ball']),
  parent: Id,
  child: Id,
  pos: Vec3.default([0, 0, 0]),
  axis: Vec3.default([0, 0, 1]),
  range: z.tuple([z.number(), z.number()]).optional(),
})

/** Gears inside a part: `joint` always sits at ratio × `follows` + offset. A negative ratio turns the other way. */
export const Gear = z.strictObject({ joint: Id, follows: Id, ratio: z.number(), offset: z.number().default(0) })

/** A place where parts attach. Local z points out of the part; two ports meet face to face. */
export const Port = z.strictObject({
  id: Id,
  body: Id,
  /** What fits: only ports of the same kind snap together. */
  kind: z.string(),
  pos: Vec3,
  quat: Quat.default([1, 0, 0, 0]),
  /** For flat faces: how far a mounted part may slide in local x and y. */
  area: z.tuple([z.number(), z.number()]).optional(),
})

export const Pin = z.strictObject({
  id: z.string(),
  /** logic: a digital signal. power: carries current. analog: a voltage that matters. */
  kind: z.enum(['logic', 'power', 'analog']),
  label: z.string().optional(),
  /** For power inputs: warn when outside, damage model may use it later. */
  maxVolts: Quantity.optional(),
  pos: Vec3.optional(),
})

export const PartFile = z.strictObject({
  format: z.literal('roborig.part/1'),
  id: Id,
  name: z.string(),
  category: z.enum(['structure', 'board', 'driver', 'motor', 'servo', 'wheel', 'sensor', 'power', 'transmission', 'gripper', 'repulsor', 'custom']),
  summary: z.string(),
  sources: z.record(z.string(), Source),
  bodies: z.array(Body).min(1),
  joints: z.array(Joint).default([]),
  gears: z.array(Gear).default([]),
  ports: z.array(Port).default([]),
  pins: z.array(Pin).default([]),
  /** Pins tied together inside the part, for example several GND holes. */
  ties: z.array(z.array(z.string())).default([]),
  /** Which behaviour runs this part, and its datasheet numbers. Purely structural parts leave it out. */
  model: z.strictObject({ type: z.string(), params: z.record(z.string(), Quantity) }).optional(),
}).superRefine((part, ctx) => {
  const fail = (message: string) => ctx.addIssue({ code: 'custom', message: `${part.id}: ${message}` })
  const bodies = new Set(part.bodies.map((b) => b.id))
  const check = (where: string, q: Quantity | undefined) => {
    if (!q) return
    if (q.source === 'estimate' || q.source === 'derived') {
      if (!q.note) fail(`${where} is ${q.source === 'derived' ? 'derived' : 'an estimate'}, so it needs a note saying how`)
    } else if (!part.sources[q.source]) fail(`${where} cites unknown source "${q.source}"`)
  }
  for (const b of part.bodies) {
    check(`mass of ${b.id}`, b.mass)
    check(`friction of ${b.id}`, b.contact?.sliding)
    check(`friction of ${b.id}`, b.contact?.torsional)
    check(`friction of ${b.id}`, b.contact?.rolling)
    if (b.shapes.some((s) => s.type === 'mesh') && !(b.com && b.inertia)) fail(`${b.id} has a mesh, so it needs its own com and inertia`)
    else if (!b.com !== !b.inertia) fail(`${b.id} gives ${b.com ? 'com but no inertia' : 'inertia but no com'}. Give both, or neither`)
  }
  for (const [k, q] of Object.entries(part.model?.params ?? {})) check(k, q)
  for (const p of part.pins) check(`maxVolts of ${p.id}`, p.maxVolts)
  for (const j of part.joints) for (const b of [j.parent, j.child]) if (!bodies.has(b)) fail(`joint ${j.id} names unknown body "${b}"`)
  const joints = new Set(part.joints.map((j) => j.id))
  for (const g of part.gears) for (const j of [g.joint, g.follows]) if (!joints.has(j)) fail(`a gear names unknown joint "${j}"`)
  for (const p of part.ports) if (!bodies.has(p.body)) fail(`port ${p.id} names unknown body "${p.body}"`)
  const pins = new Set(part.pins.map((p) => p.id))
  if (pins.size !== part.pins.length) fail('two pins share an id')
  for (const t of part.ties.flat()) if (!pins.has(t)) fail(`tie names unknown pin "${t}"`)
})
export type PartFile = z.infer<typeof PartFile>

export const RobotFile = z.strictObject({
  format: z.literal('roborig.robot/1'),
  name: z.string(),
  notes: z.string().optional(),
  /** Instance id to part id. */
  parts: z.record(Id, z.strictObject({ part: Id, label: z.string().optional() })),
  /** The instance everything else hangs from. */
  root: Id,
  /** Each entry fixes one part's port onto another part's port. `turn` is degrees about the port axis. */
  mounts: z.array(z.strictObject({
    port: z.string().describe('instance.port of the part being added'),
    to: z.string().describe('instance.port it sits on'),
    offset: z.tuple([z.number(), z.number()]).default([0, 0]),
    turn: z.number().default(0),
  })),
  wires: z.array(z.strictObject({ from: z.string(), to: z.string(), color: z.string().optional() })),
  /** Board instance to sketch file, relative to the robot file. */
  firmware: z.record(Id, z.string()).default({}),
})
export type RobotFile = z.infer<typeof RobotFile>

export const Goal = z.discriminatedUnion('type', [
  /** The gap between the robot's nearest point and an object, in metres. */
  z.strictObject({ type: z.literal('gap'), object: z.string(), min: z.number(), max: z.number() }),
  z.strictObject({ type: z.literal('stopped'), below: z.number(), for: z.number() }),
  z.strictObject({ type: z.literal('moved'), atLeast: z.number() }),
  z.strictObject({ type: z.literal('no-touch'), object: z.string() }),
  /** The object rose this far above where it started and stayed there this long, at least once. */
  z.strictObject({ type: z.literal('lifted'), object: z.string(), atLeast: z.number(), for: z.number() }),
  /** The object's centre is inside a box fixed to another object, such as a bin. */
  z.strictObject({ type: z.literal('inside'), object: z.string(), of: z.string(), min: Vec3, max: Vec3 }),
  /** The object has been slower than this for this long. */
  z.strictObject({ type: z.literal('resting'), object: z.string(), below: z.number(), for: z.number() }),
  /** No part of the robot is touching the object. */
  z.strictObject({ type: z.literal('released'), object: z.string() }),
])
export type Goal = z.infer<typeof Goal>

/** The world, the start position and what counts as success. The AI can read this but never change it. */
export const TaskFile = z.strictObject({
  format: z.literal('roborig.task/1'),
  id: Id,
  title: z.string(),
  ask: z.string(),
  /** Where the sizes and weights of real things in it come from. */
  sources: z.record(z.string(), Source).optional(),
  objects: z.array(z.strictObject({
    id: Id,
    shape: Shape,
    pos: Vec3,
    quat: Quat.default([1, 0, 0, 0]),
    /** Left out, the object is fixed in place. */
    mass: z.number().optional(),
    /** About `pos`, which is then the object's centre of mass. Left out, it comes from the shapes. A mesh that moves must give it. */
    inertia: Inertia.optional(),
    /** Friction against the floor, and against robot parts that name neither a material nor a contact. */
    friction: z.number().default(0.6),
    material: Material.optional(),
    /** More shapes on the same object, such as the walls of a bin. */
    more: z.array(Shape).default([]),
    /** The object the task was written for, if a person has put this in its place. */
    insteadOf: Id.optional(),
  })),
  start: z.strictObject({ pos: Vec3, yaw: z.number().default(0) }),
  /** Random change per seed, so one lucky run doesn't count. */
  vary: z.strictObject({
    startPos: Vec3.default([0, 0, 0]),
    startYaw: z.number().default(0),
    objects: z.record(z.string(), Vec3).default({}),
  }).optional(),
  timeLimit: z.number(),
  goals: z.array(Goal).min(1),
}).superRefine((task, ctx) => {
  const fail = (message: string) => ctx.addIssue({ code: 'custom', message: `${task.id}: ${message}` })
  const objects = new Set(task.objects.map((o) => o.id))
  if (objects.size !== task.objects.length) fail(`two objects are both called "${task.objects.find((o, i) => task.objects.findIndex((x) => x.id === o.id) !== i)!.id}"`)
  if (objects.has('floor')) fail('"floor" is taken by the floor itself')
  for (const o of task.objects) {
    if (o.mass === undefined) {
      if (o.inertia) fail(`${o.id} gives its inertia but no mass`)
      continue
    }
    const shapes = [o.shape, ...o.more]
    if (!o.inertia && shapes.some((s) => s.type === 'mesh')) fail(`${o.id} has a mesh, so it needs its own inertia to move. Leave the mass out to fix it in place`)
    if (!shapes.some((s) => s.collide)) fail(`${o.id} has a mass but no shape that can touch anything, so it would fall for ever`)
  }
  for (const g of task.goals) for (const id of ['object' in g ? g.object : null, 'of' in g ? g.of : null]) {
    if (id !== null && !objects.has(id)) fail(`the "${g.type}" goal names "${id}", which isn't an object here`)
  }
  for (const id of Object.keys(task.vary?.objects ?? {})) if (!objects.has(id)) fail(`vary names "${id}", which isn't an object here`)
})
export type TaskFile = z.infer<typeof TaskFile>

/** What makes a folder in examples/ show up in the app. It sits beside robot.json, the sketch and the compiled sketch. */
export const ExampleFile = z.strictObject({
  format: z.literal('roborig.example/1'),
  name: z.string(),
  /** A file in tasks/, without its ending. */
  task: Id,
  /** Lowest comes first. */
  order: z.number(),
})
export type ExampleFile = z.infer<typeof ExampleFile>

/** Reads `value` out of a part's model parameters, or throws naming what is missing. */
export function param(part: PartFile, name: string): number {
  const q = part.model?.params[name]
  if (!q) throw new Error(`${part.id} is missing "${name}"`)
  return q.value
}
