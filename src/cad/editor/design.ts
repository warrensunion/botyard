// What someone makes in the Shapes tab: a list of steps, each adding to one solid or cutting it. The numbers are
// millimetres and degrees, as on a drawing. Nothing outside this folder reads a design. The rest of RoboRig gets a part.
import { z } from 'zod'
import { Material } from '../../core/format.ts'

/** 'o' is the middle of every sketch, and 'x' and 'y' are the lines through it, so nothing else may have those names. */
export const ORIGIN = 'o'
export const AXES = ['x', 'y'] as const

const Id = z.string().regex(/^[a-z][a-z0-9-]{0,40}$/, 'small letters, digits and dashes only')
const Place = z.number().min(-5000).max(5000)
const Size = z.number().min(0.01, 'too small').max(5000, 'too big')
export const Point = z.tuple([Place, Place])
const Point3 = z.tuple([Place, Place, Place])
export type Point = z.infer<typeof Point>
export type Point3 = z.infer<typeof Point3>

/** A guide is there to line things up with, and isn't part of the outline. */
const guide = z.boolean().default(false)
export const Curve = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('line'), id: Id, a: Id, b: Id, guide }),
  z.strictObject({ type: z.literal('circle'), id: Id, c: Id, r: Size, guide }),
  /** Anticlockwise from a to b, round c. */
  z.strictObject({ type: z.literal('arc'), id: Id, c: Id, a: Id, b: Id, guide }),
])
export type Curve = z.infer<typeof Curve>

/** Something that has to stay true about a sketch, whatever else is moved. a and b are points unless it says otherwise. */
export const Rule = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('level'), id: Id, a: Id, b: Id }),
  z.strictObject({ type: z.literal('upright'), id: Id, a: Id, b: Id }),
  /** From a to b. Along x or y it has a sign, so a shape can't flip over. */
  z.strictObject({ type: z.literal('distance'), id: Id, a: Id, b: Id, along: z.enum(['x', 'y']).nullable().default(null), value: Place }),
  z.strictObject({ type: z.literal('diameter'), id: Id, curve: Id, value: Size }),
  /** Between two lines, turning anticlockwise from a to b. */
  z.strictObject({ type: z.literal('angle'), id: Id, a: Id, b: Id, value: z.number().min(-360).max(360) }),
  /** Two lines. */
  z.strictObject({ type: z.literal('parallel'), id: Id, a: Id, b: Id }),
  z.strictObject({ type: z.literal('square'), id: Id, a: Id, b: Id }),
  /** Two lines of one length, or two round things of one size. */
  z.strictObject({ type: z.literal('equal'), id: Id, a: Id, b: Id }),
  /** Two curves that meet smoothly. */
  z.strictObject({ type: z.literal('touch'), id: Id, a: Id, b: Id }),
  z.strictObject({ type: z.literal('on'), id: Id, point: Id, curve: Id }),
  z.strictObject({ type: z.literal('middle'), id: Id, point: Id, a: Id, b: Id }),
  /** a and b are mirror images across a line. */
  z.strictObject({ type: z.literal('mirror'), id: Id, a: Id, b: Id, line: Id }),
  z.strictObject({ type: z.literal('pin'), id: Id, point: Id, at: Point }),
])
export type Rule = z.infer<typeof Rule>

export const Sketch = z.strictObject({
  // More than anyone draws by hand, and few enough that dragging keeps up: the solver's work grows with the cube of them.
  points: z.record(Id, Point).refine((p) => Object.keys(p).length <= 200, 'too many points'),
  curves: z.array(Curve).max(120),
  rules: z.array(Rule).max(120),
}).superRefine((s, ctx) => {
  const fail = (message: string) => ctx.addIssue({ code: 'custom', message })
  const points = new Set([ORIGIN, ...Object.keys(s.points)])
  /** Whether each curve is straight. */
  const curves = new Map<string, boolean>([...AXES.map((id) => [id, true] as const), ...s.curves.map((c) => [c.id, c.type === 'line'] as const)])
  const ids = [ORIGIN, ...AXES, ...Object.keys(s.points), ...s.curves.map((c) => c.id), ...s.rules.map((r) => r.id)]
  if (new Set(ids).size !== ids.length) fail('two things in this sketch have the same name')
  const point = (id: string) => points.has(id) || fail(`there is no point called "${id}"`)
  const curve = (id: string) => curves.has(id) || fail(`there is no line called "${id}"`)
  const straight = (id: string) => curve(id) && (curves.get(id) || fail(`"${id}" isn't a straight line`))
  const round = (id: string) => curve(id) && (!curves.get(id) || fail(`"${id}" isn't round`))
  for (const c of s.curves) for (const id of c.type === 'line' ? [c.a, c.b] : c.type === 'arc' ? [c.c, c.a, c.b] : [c.c]) point(id)
  for (const r of s.rules) switch (r.type) {
    case 'level': case 'upright': case 'distance': case 'middle': case 'mirror':
      point(r.a)
      point(r.b)
      if (r.type === 'middle') point(r.point)
      if (r.type === 'mirror') straight(r.line)
      break
    case 'angle': case 'parallel': case 'square':
      straight(r.a)
      straight(r.b)
      break
    case 'equal': case 'touch':
      curve(r.a)
      curve(r.b)
      if (r.type === 'equal' ? curves.get(r.a) !== curves.get(r.b) : curves.get(r.a) && curves.get(r.b)) fail(`"${r.a}" and "${r.b}" can't be ${r.type === 'equal' ? 'the same size' : 'touching'}`)
      break
    case 'diameter': round(r.curve); break
    case 'on':
      point(r.point)
      curve(r.curve)
      break
    case 'pin': point(r.point)
  }
})
export type Sketch = z.infer<typeof Sketch>

/** A face, by the step that made it and which of its faces it is, such as "box-1.top". That holds when sizes change. */
const Face = z.string().max(100)
/** Where a sketch is drawn: flat on the bench, standing up facing the front or the side, or on a face of the solid. */
export const Plane = z.union([z.strictObject({ plane: z.enum(['floor', 'front', 'side']), at: Place.default(0) }), z.strictObject({ face: Face })])
export type Plane = z.infer<typeof Plane>

const how = z.enum(['add', 'cut', 'keep']).default('add')
export type How = z.infer<typeof how>
/** The middle of its underside, and how it's turned there: about z first, then y, then x. */
const placed = { at: Point3.default([0, 0, 0]), turn: Point3.default([0, 0, 0]), how }

export const Step = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('box'), id: Id, size: z.tuple([Size, Size, Size]), ...placed }),
  z.strictObject({ type: z.literal('cylinder'), id: Id, diameter: Size, height: Size, ...placed }),
  /** `top` may be 0, for a point. */
  z.strictObject({ type: z.literal('cone'), id: Id, bottom: Size, top: z.number().min(0).max(5000), height: Size, ...placed }),
  z.strictObject({ type: z.literal('ball'), id: Id, diameter: Size, ...placed }),
  z.strictObject({ type: z.literal('gear'), id: Id, teeth: z.int().min(6).max(200), module: z.number().min(0.2).max(20), width: Size, bore: z.number().min(0).max(5000), ...placed }),
  z.strictObject({ type: z.literal('sketch'), id: Id, on: Plane, sketch: Sketch }),
  /** Straight out of its sketch by `distance`, or into the solid if that's negative. `through` goes all the way, both ways. */
  z.strictObject({ type: z.literal('pull'), id: Id, sketch: Id, distance: Place.refine((d) => Math.abs(d) >= 0.01, 'too small'), through: z.boolean().default(false), how }),
  /** Round a line in its sketch, or round 'x' or 'y'. */
  z.strictObject({ type: z.literal('spin'), id: Id, sketch: Id, about: Id, degrees: z.number().min(1).max(360).default(360), how }),
  /** Straight into a flat face. With no depth it goes right through. */
  z.strictObject({ type: z.literal('hole'), id: Id, on: Face, at: z.array(Point).min(1).max(200), diameter: Size, depth: Size.nullable().default(null) }),
  /** Each edge is the pair of faces that meet there. */
  z.strictObject({ type: z.literal('round'), id: Id, edges: z.array(z.tuple([Face, Face])).min(1).max(200), radius: Size, shape: z.enum(['round', 'bevel']).default('round') }),
])
export type Step = z.infer<typeof Step>
export type StepType = Step['type']

export const Design = z.strictObject({
  format: z.literal('roborig.design/1'),
  units: z.literal('mm'),
  id: Id,
  name: z.string().min(1).max(60),
  material: Material.default('pla'),
  steps: z.array(Step).max(300),
}).superRefine((d, ctx) => {
  const before = new Map<string, StepType>()
  for (const s of d.steps) {
    if (before.has(s.id)) ctx.addIssue({ code: 'custom', message: `two steps are both called "${s.id}"` })
    if ((s.type === 'pull' || s.type === 'spin') && before.get(s.sketch) !== 'sketch') ctx.addIssue({ code: 'custom', message: `${s.id} needs a sketch called "${s.sketch}" before it` })
    before.set(s.id, s.type)
  }
})
export type Design = z.infer<typeof Design>

/** The first name of this kind that isn't taken: "line-1", "line-2" and so on. */
export function nextId(kind: string, taken: Iterable<string>): string {
  const all = new Set(taken)
  let n = 1
  while (all.has(`${kind}-${n}`)) n++
  return `${kind}-${n}`
}
