// What can be done to the things in a task's world. A thing's `pos` is its centre of mass, or for a ramp the middle of its base.
import { idFrom, MATERIALS } from '../../cad/looks.ts'
import type { PartFile, TaskFile, Vec3 } from '../../core/format.ts'
import { DENSITY } from '../../core/materials.ts'
import { aboutZ, compose, quatMul, rotate } from '../../core/math.ts'
import { volume } from '../../physics/mjcf.ts'

export type Thing = TaskFile['objects'][number]
export type Kind = 'box' | 'cylinder' | 'ball' | 'ramp'

/** Room left between things, and round the robot's start. */
const GAP = 0.02
const ROBOT = 0.16

const wedge = ([l, w, h]: Vec3): Vec3[] => [[-l / 2, 0], [l / 2, 0], [l / 2, h]].flatMap(([x, z]) => [-w / 2, w / 2].map((y): Vec3 => [x!, y, z!]))

/** What it is, or null for a part's own shape, which only its design can change. */
export function kindOf(o: Thing): Kind | null {
  if (o.more.length) return null
  if (o.shape.type === 'mesh') return o.shape.hulls.length === 1 && o.shape.hulls[0]!.length === 6 && !o.shape.display ? 'ramp' : null
  return o.shape.type === 'sphere' ? 'ball' : o.shape.type
}

/** Length, width and height of a plain shape before it's turned. */
export function sizeOf({ shape: s }: Thing): Vec3 {
  switch (s.type) {
    case 'box': return s.size
    case 'cylinder': return [2 * s.radius, 2 * s.radius, s.length]
    case 'sphere': return [2 * s.radius, 2 * s.radius, 2 * s.radius]
    case 'mesh': return [0, 1, 2].map((a) => Math.max(...s.hulls.flat().map((p) => p[a]!)) - Math.min(...s.hulls.flat().map((p) => p[a]!))) as Vec3
  }
}

/** The lowest and highest corners of the box it takes up in the world. */
export function boundsOf(o: Thing): [Vec3, Vec3] {
  const low: Vec3 = [Infinity, Infinity, Infinity]
  const high: Vec3 = [-Infinity, -Infinity, -Infinity]
  for (const s of [o.shape, ...o.more]) {
    const at = compose(o, s)
    const reach = (p: Vec3, by: Vec3) => [0, 1, 2].forEach((a) => {
      low[a] = Math.min(low[a]!, p[a]! - by[a]!)
      high[a] = Math.max(high[a]!, p[a]! + by[a]!)
    })
    const [x, y, z] = [rotate(at.quat, [1, 0, 0]), rotate(at.quat, [0, 1, 0]), rotate(at.quat, [0, 0, 1])]
    const each = (f: (a: number) => number) => [f(0), f(1), f(2)] as Vec3
    if (s.type === 'mesh') for (const p of s.hulls.flat()) reach(compose(at, { pos: p, quat: [1, 0, 0, 0] }).pos, [0, 0, 0])
    else if (s.type === 'sphere') reach(at.pos, each(() => s.radius))
    else if (s.type === 'box') reach(at.pos, each((a) => (Math.abs(x[a]!) * s.size[0] + Math.abs(y[a]!) * s.size[1] + Math.abs(z[a]!) * s.size[2]) / 2))
    else reach(at.pos, each((a) => (Math.abs(z[a]!) * s.length) / 2 + s.radius * Math.sqrt(Math.max(0, 1 - z[a]! ** 2))))
  }
  return [low, high]
}

/** Puts its lowest point on the floor, or this far above it. */
export function stand(o: Thing, lift = 0): Thing {
  return { ...o, pos: [o.pos[0], o.pos[1], o.pos[2] - boundsOf(o)[0][2] + lift] }
}

const names = (task: TaskFile) => ({ has: (id: string) => id === 'floor' || task.objects.some((o) => o.id === id) })
/** Solid all through. Only a plain shape can change size or material, so for anything else it doesn't matter. */
const full = (o: Thing) => (kindOf(o) && o.shape.type !== 'mesh' ? volume(o.shape) * DENSITY[o.material ?? 'wood'].value : 1)
/** One thing with the weight of another, as heavy for its size as that was. */
function heavier(was: Thing, now: Thing): Thing {
  return was.mass === undefined ? now : weigh({ ...now, mass: was.mass, inertia: was.inertia }, (was.mass * full(now)) / full(was))
}

export function plain(kind: Kind, task: TaskFile): Thing {
  const material = kind === 'ramp' ? 'acrylic' : kind === 'ball' ? 'rubber' : 'wood'
  const { color, finish } = MATERIALS[material]
  const at = { pos: [0, 0, 0] as Vec3, quat: [1, 0, 0, 0] as Thing['quat'], color, finish: kind === 'ramp' ? 'plastic' as const : finish, collide: true }
  const shape: Thing['shape'] = kind === 'box' ? { type: 'box', size: [0.03, 0.03, 0.03], ...at }
    : kind === 'cylinder' ? { type: 'cylinder', radius: 0.012, length: 0.05, ...at }
    : kind === 'ball' ? { type: 'sphere', radius: 0.015, ...at }
    : { type: 'mesh', hulls: [wedge([0.2, 0.16, 0.03])], ...at }
  const thing: Thing = { id: idFrom(kind, names(task)), shape, pos: [0, 0, 0], quat: [1, 0, 0, 0], friction: 0.6, material, more: [] }
  return stand(kind === 'ramp' ? thing : { ...thing, mass: full(thing) })
}

/** Any part made of one solid piece. Null for one with pieces that move. */
export function fromPart(part: PartFile, task: TaskFile): Thing | null {
  const [body, ...rest] = part.bodies
  if (!body || rest.length || !body.shapes.some((s) => s.collide)) return null
  const [c, inertia] = [body.com ?? [0, 0, 0], body.inertia]
  if (!inertia && body.shapes.some((s) => s.type === 'mesh')) return null
  const [shape, ...more] = body.shapes.map((s) => ({ ...s, pos: s.pos.map((v, i) => v - c[i]!) as Vec3 }))
  return stand({
    id: idFrom(part.id, names(task)), shape: shape!, more, pos: [0, 0, 0], quat: [1, 0, 0, 0], friction: 0.6,
    mass: body.mass.value, ...(inertia ? { inertia } : {}), ...(body.material ? { material: body.material } : {}),
  })
}

/** Changes a plain shape's size. One that's lighter than solid stays as light for its size. */
export function resize(o: Thing, [l, w, h]: Vec3): Thing {
  const s = o.shape
  const shape: Thing['shape'] = s.type === 'box' ? { ...s, size: [l, w, h] } : s.type === 'cylinder' ? { ...s, radius: l / 2, length: h } : s.type === 'sphere' ? { ...s, radius: l / 2 } : { ...s, hulls: [wedge([l, w, h])] }
  return heavier(o, { ...o, shape })
}

export function remake(o: Thing, material: NonNullable<Thing['material']>): Thing {
  const { color, finish } = MATERIALS[material]
  const next: Thing = { ...o, material, shape: { ...o.shape, color, finish } }
  return heavier(o, next)
}

/** In kilograms, or null to fix it in place. */
export function weigh(o: Thing, mass: number | null): Thing {
  const { mass: old, inertia, ...rest } = o
  if (mass === null) return rest
  return { ...rest, mass, ...(inertia ? { inertia: inertia.map((i) => (i * mass) / old!) as Thing['inertia'] } : {}) }
}

/** Lets something fixed move again. It's as heavy for its size as when it last could, or solid if it never has. */
export const loosen = (o: Thing, was?: Thing): Thing => (was ? heavier(was, o) : { ...o, mass: full(o) })

export const turn = (o: Thing, degrees: number): Thing => ({ ...o, quat: quatMul(aboutZ((degrees * Math.PI) / 180), o.quat) })
/** A quarter turn onto its side. With `turn`, that reaches every way up. */
export const tip = (o: Thing): Thing => stand({ ...o, quat: quatMul([Math.SQRT1_2, Math.SQRT1_2, 0, 0], o.quat) })

/** Adds it wherever there's room near the robot. */
export function put(task: TaskFile, o: Thing): TaskFile {
  const others = task.objects.map(boundsOf)
  const [low, high] = boundsOf(o)
  const half = [(high[0] - low[0]) / 2, (high[1] - low[1]) / 2] as const
  const [sx, sy] = task.start.pos
  const free = (x: number, y: number) => others.every(([p, q]) => x - half[0] > q[0] + GAP || x + half[0] < p[0] - GAP || y - half[1] > q[1] + GAP || y + half[1] < p[1] - GAP)
  for (let far = ROBOT + Math.hypot(...half) + GAP; far < 5; far += 0.05) {
    // In front and to the right first, where it's in view.
    for (const way of [-40, 40, -75, 75, -110, 110, 0, 180]) {
      const [x, y] = [sx + far * Math.cos((way * Math.PI) / 180), sy + far * Math.sin((way * Math.PI) / 180)].map((v) => Math.round(v * 200) / 200) as [number, number]
      const [dx, dy] = [x - (low[0] + high[0]) / 2, y - (low[1] + high[1]) / 2]
      if (free(x, y)) return { ...task, objects: [...task.objects, { ...o, pos: [o.pos[0] + dx, o.pos[1] + dy, o.pos[2]] }] }
    }
  }
  return { ...task, objects: [...task.objects, o] }
}

export const change = (task: TaskFile, id: string, next: Thing): TaskFile => ({ ...task, objects: task.objects.map((o) => (o.id === id ? next : o)) })

/** Whether the task's goals are about it. */
export const needed = (task: TaskFile, id: string) => task.goals.some((g) => ('object' in g && g.object === id) || ('of' in g && g.of === id))

export function remove(task: TaskFile, id: string): TaskFile {
  if (needed(task, id)) throw new Error(`The task needs the ${id}`)
  const { [id]: _, ...objects } = task.vary?.objects ?? {}
  return { ...task, objects: task.objects.filter((o) => o.id !== id), ...(task.vary ? { vary: { ...task.vary, objects } } : {}) }
}

/** Points everything in the task that's about one thing at another. */
function point(task: TaskFile, from: string, to: string): TaskFile {
  const goals = task.goals.map((g) => ({ ...g, ...('object' in g && g.object === from ? { object: to } : {}), ...('of' in g && g.of === from ? { of: to } : {}) }))
  if (!task.vary) return { ...task, goals }
  return { ...task, goals, vary: { ...task.vary, objects: Object.fromEntries(Object.entries(task.vary.objects).map(([id, by]) => [id === from ? to : id, by])) } }
}

export function rename(task: TaskFile, id: string, name: string): TaskFile {
  const to = idFrom(name, names({ ...task, objects: task.objects.filter((o) => o.id !== id) }))
  return point({ ...task, objects: task.objects.map((o) => (o.id === id ? { ...o, id: to } : o)) }, id, to)
}

/** Uses one thing in place of another: same spot, same goals. */
export function swap(task: TaskFile, old: string, by: string): TaskFile {
  const [out, into] = [old, by].map((id) => task.objects.find((o) => o.id === id)!) as [Thing, Thing]
  const { [by]: _, ...vary } = task.vary?.objects ?? {}
  const placed = { ...into, pos: [out.pos[0], out.pos[1], into.pos[2]] as Vec3 }
  return point({ ...task, objects: task.objects.flatMap((o) => (o === out ? [placed] : o === into ? [] : [o])), ...(task.vary ? { vary: { ...task.vary, objects: vary } } : {}) }, old, by)
}

/** What the task was about as it came, and what it's about now, wherever those differ. */
export function standIns(came: TaskFile, now: TaskFile): [string, string][] {
  const about = (task: TaskFile) => task.goals.flatMap((g) => [...('object' in g ? [g.object] : []), ...('of' in g ? [g.of] : [])])
  const [was, is] = [about(came), about(now)]
  return [...new Map(was.map((id, i): [string, string] => [id, is[i]!]).filter(([a, b]) => a !== b))]
}
