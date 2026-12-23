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

const shapeBase = {
  pos: Vec3.default([0, 0, 0]),
  quat: Quat.default([1, 0, 0, 0]),
  color: z.string().default('#8a8f98'),
  /** Look only: matte plastic, metal, rubber, circuit board, clear acrylic. */
  finish: z.enum(['plastic', 'metal', 'rubber', 'pcb', 'acrylic']).default('plastic'),
  /** False for detail that is drawn but never touches anything. */
  collide: z.boolean().default(true),
}
export const Shape = z.discriminatedUnion('type', [
  /** Full edge lengths, not half sizes. */
  z.strictObject({ type: z.literal('box'), size: Vec3, ...shapeBase }),
  /** Axis along local z. `length` is the full length. */
  z.strictObject({ type: z.literal('cylinder'), radius: z.number(), length: z.number(), ...shapeBase }),
  z.strictObject({ type: z.literal('sphere'), radius: z.number(), ...shapeBase }),
  /** Convex pieces made by the CAD lane, plus one display mesh. Paths are relative to the part file. */
  z.strictObject({ type: z.literal('mesh'), file: z.string(), hulls: z.array(z.string()).default([]), ...shapeBase }),
])
export type Shape = z.infer<typeof Shape>

export const Contact = z.strictObject({
  /** Coulomb coefficient against a typical hard floor. */
  sliding: Quantity,
  torsional: Quantity.optional(),
  rolling: Quantity.optional(),
})

export const Body = z.strictObject({
  id: Id,
  mass: Quantity,
  /** Centre of mass and diagonal inertia. Left out, both come from the shapes at uniform density. */
  com: Vec3.optional(),
  inertia: Vec3.optional(),
  contact: Contact.optional(),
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
  format: z.literal('botyard.part/1'),
  id: Id,
  name: z.string(),
  category: z.enum(['structure', 'board', 'driver', 'motor', 'servo', 'wheel', 'sensor', 'power', 'transmission', 'gripper', 'repulsor', 'custom']),
  summary: z.string(),
  sources: z.record(z.string(), Source),
  bodies: z.array(Body).min(1),
  joints: z.array(Joint).default([]),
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
  }
  for (const [k, q] of Object.entries(part.model?.params ?? {})) check(k, q)
  for (const p of part.pins) check(`maxVolts of ${p.id}`, p.maxVolts)
  for (const j of part.joints) for (const b of [j.parent, j.child]) if (!bodies.has(b)) fail(`joint ${j.id} names unknown body "${b}"`)
  for (const p of part.ports) if (!bodies.has(p.body)) fail(`port ${p.id} names unknown body "${p.body}"`)
  const pins = new Set(part.pins.map((p) => p.id))
  if (pins.size !== part.pins.length) fail('two pins share an id')
  for (const t of part.ties.flat()) if (!pins.has(t)) fail(`tie names unknown pin "${t}"`)
})
export type PartFile = z.infer<typeof PartFile>

export const RobotFile = z.strictObject({
  format: z.literal('botyard.robot/1'),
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
])
export type Goal = z.infer<typeof Goal>

/** The world, the start position and what counts as success. The AI can read this but never change it. */
export const TaskFile = z.strictObject({
  format: z.literal('botyard.task/1'),
  id: Id,
  title: z.string(),
  ask: z.string(),
  objects: z.array(z.strictObject({
    id: Id,
    shape: Shape,
    pos: Vec3,
    quat: Quat.default([1, 0, 0, 0]),
    /** Left out, the object is fixed in place. */
    mass: z.number().optional(),
    friction: z.number().default(0.6),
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
})
export type TaskFile = z.infer<typeof TaskFile>

/** Reads `value` out of a part's model parameters, or throws naming what is missing. */
export function param(part: PartFile, name: string): number {
  const q = part.model?.params[name]
  if (!q) throw new Error(`${part.id} is missing "${name}"`)
  return q.value
}
