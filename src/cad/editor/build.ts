// Turns a design into a solid, one step at a time. Every face remembers the step it came from, so a later step can
// say "that edge" and still mean the same one after the sizes before it change.
import type { EvolutionData, OcctKernel, ShapeHandle } from 'occt-wasm'
import { Problem } from '../problem.ts'
import type { Design, How, Plane, Point, Point3, Step } from './design.ts'
import { circlesOf, flankOf } from './gear.ts'
import { arcOf, distanceTo, pointIn, regionsOf, type Loop } from './outline.ts'

type SketchStep = Extract<Step, { type: 'sketch' }>

/** A solid, and the names of each of its faces, in the kernel's order. A face made by joining two has both names. */
export interface Body { solid: ShapeHandle; names: string[][] }

/** A flat place to draw on: its middle, its own x and y, and z out of it. In millimetres. */
export interface Frame { at: Point3; x: Point3; y: Point3; z: Point3 }

export interface Built {
  body: Body | null
  /** What went wrong with each step, by its id. Those steps were left out, and the rest still count. */
  problems: Map<string, string>
}

interface Done { key: string; body: Body | null; frame: Frame | null; problem: string | null }

const HASHES = 2 ** 31 - 1
const FACE = 4
const RAD = Math.PI / 180
const cross = (a: Point3, b: Point3): Point3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const dot = (a: Point3, b: Point3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const along = (p: Point3, way: Point3, by: number): Point3 => [p[0] + way[0] * by, p[1] + way[1] * by, p[2] + way[2] * by]
const xyz = ([x, y, z]: Point3) => ({ x, y, z })

/** Its middle is the nearest point to the middle of the bench, so it stays put when the face grows. */
export function frameOn(normal: Point3, through: Point3): Frame {
  const z = normal.map((v) => (Math.abs(v) < 1e-12 ? 0 : Math.abs(Math.abs(v) - 1) < 1e-12 ? Math.sign(v) : v)) as Point3
  const lying = Math.abs(z[2]) > 0.999
  const side = lying ? ([1, 0, 0] as Point3) : cross([0, 0, 1], z)
  const length = Math.hypot(...side)
  const x = side.map((v) => v / length + 0) as Point3
  return { at: along([0, 0, 0], z, dot(z, through)), x, y: cross(z, x), z }
}
const NORMALS = { floor: [0, 0, 1], front: [0, -1, 0], side: [1, 0, 0] } satisfies Record<string, Point3>
export const onto = (f: Frame, [x, y]: Point, up = 0): Point3 => along(along(along(f.at, f.x, x), f.y, y), f.z, up)

export class Builder {
  private done: Done[] = []
  private readonly k: OcctKernel
  constructor(k: OcctKernel) {
    this.k = k
  }

  /** Only does again what comes after the first change, so moving one slider near the end is quick. */
  build(design: Design): Built {
    const { steps } = design
    let same = steps.findIndex((s, i) => this.done[i]?.key !== JSON.stringify(s))
    if (same < 0) same = steps.length
    this.forget(this.done.slice(same))
    this.done.length = same
    steps.slice(same).forEach((step, i) => this.done.push(this.run(step, steps.slice(0, same + i))))
    return { body: this.done.at(-1)?.body ?? null, problems: new Map(steps.flatMap((s, i) => (this.done[i]!.problem ? [[s.id, this.done[i]!.problem!]] : []))) }
  }

  /** The solid as it was just before a step, for drawing a sketch against. */
  before(design: Design, step: string): Body | null {
    this.build(design)
    return this.done[design.steps.findIndex((s) => s.id === step) - 1]?.body ?? null
  }
  frameOf(design: Design, step: string): Frame | null {
    this.build(design)
    return this.done[design.steps.findIndex((s) => s.id === step)]?.frame ?? null
  }

  private forget(dropped: Done[]): void {
    const kept = new Set(this.done.filter((d) => !dropped.includes(d)).map((d) => d.body?.solid))
    for (const solid of new Set(dropped.map((d) => d.body?.solid))) if (solid !== undefined && !kept.has(solid)) this.k.release(solid)
  }

  private run(step: Step, earlier: Step[]): Done {
    const last = this.done.at(-1)
    const key = JSON.stringify(step)
    const before = last?.body ?? null
    const mark = this.k.checkpoint()
    let result: Pick<Done, 'body' | 'frame' | 'problem'>
    try {
      if (step.type === 'sketch') result = { body: before, frame: this.plane(step.on, before), problem: null }
      else {
        const body = this.make(step, before, earlier)
        if (body.solid !== before?.solid) this.check(body)
        result = { body, frame: null, problem: null }
      }
    } catch (e) {
      // The kernel's own words mean nothing to someone drawing a bracket.
      result = { body: before, frame: null, problem: e instanceof Problem ? e.message : 'This step can’t be made with these sizes' }
    }
    // Everything made along the way is dropped, or a minute of dragging would fill the kernel's memory.
    for (let id = mark as ShapeHandle, end = this.k.checkpoint(); id < end; id = (id + 1) as ShapeHandle) if (id !== result.body?.solid) this.k.release(id)
    return { key, ...result }
  }

  private check({ solid, names }: Body): void {
    if (!names.length || !(this.k.getVolume(solid) > 1e-6)) throw new Problem('This leaves nothing behind')
    if (!this.k.isValid(solid)) throw new Problem('This step makes a shape that crosses itself')
  }

  private make(step: Exclude<Step, SketchStep>, before: Body | null, earlier: Step[]): Body {
    const { k } = this
    switch (step.type) {
      case 'box': {
        const [w, d, h] = step.size
        const sides = (at: Point3) => (Math.abs(at[2] - h) < 1e-6 ? 'top' : Math.abs(at[2]) < 1e-6 ? 'bottom' : Math.abs(at[0]) > w / 2 - 1e-6 ? (at[0] > 0 ? 'right' : 'left') : at[1] > 0 ? 'back' : 'front')
        return this.join(before, this.stand(step, k.translate(k.makeBox(w, d, h), -w / 2, -d / 2, 0), sides), step.how)
      }
      case 'cylinder': return this.join(before, this.stand(step, k.makeCylinder(step.diameter / 2, step.height), ends(step.height)), step.how)
      case 'cone': {
        if (Math.abs(step.top - step.bottom) < 1e-6) return this.join(before, this.stand(step, k.makeCylinder(step.bottom / 2, step.height), ends(step.height)), step.how)
        return this.join(before, this.stand(step, k.makeCone(step.bottom / 2, step.top / 2, step.height), ends(step.height)), step.how)
      }
      case 'ball': return this.join(before, this.stand(step, k.translate(k.makeSphere(step.diameter / 2), 0, 0, step.diameter / 2), () => 'skin'), step.how)
      case 'gear': return this.join(before, this.stand(step, this.gear(step), (at, kind) => (kind === 'plane' && Math.abs(at[2] - step.width) < 1e-6 ? 'top' : kind === 'plane' && Math.abs(at[2]) < 1e-6 ? 'bottom' : step.bore && kind === 'cylinder' && Math.hypot(at[0], at[1]) < 1e-6 ? 'bore' : 'teeth')), step.how)
      case 'pull': case 'spin': return this.sweep(step, before, earlier)
      case 'hole': return this.hole(step, before)
      case 'round': return this.round(step, before)
    }
  }

  /** Turns and moves a plain shape into place, and names its faces from where their middles were before that. */
  private stand(step: { id: string; at: Point3; turn: Point3 }, solid: ShapeHandle, name: (middle: Point3, kind: string) => string): Body {
    const { k } = this
    const names = k.getSubShapes(solid, 'face').map((f) => {
      const { x, y, z } = k.getSurfaceCenterOfMass(f)
      return [`${step.id}.${name([x, y, z], k.surfaceType(f))}`]
    })
    let placed = solid
    for (const i of [2, 1, 0]) {
      const about = xyz([0, 1, 2].map((axis) => (axis === i ? 1 : 0)) as Point3)
      if (step.turn[i]) placed = k.rotate(placed, { point: xyz([0, 0, 0]), direction: about }, step.turn[i]! * RAD)
    }
    return { solid: k.translate(placed, ...step.at), names }
  }

  private gear({ teeth, module, width, bore }: Extract<Step, { type: 'gear' }>): ShapeHandle {
    const { k } = this
    const { tip, root, base } = circlesOf({ teeth, module })
    if (bore / 2 > root - module / 2) throw new Problem(`The hole leaves no metal under the teeth. It can be ${+(2 * root - module).toFixed(1)} mm at most`)
    const flank = flankOf({ teeth, module })
    const curve = root < base ? flank.slice(1) : flank
    const pitch = (2 * Math.PI) / teeth
    const at = ([x, y]: Point, turn: number) => xyz([x * Math.cos(turn) - y * Math.sin(turn), x * Math.sin(turn) + y * Math.cos(turn), 0])
    const other = ([x, y]: Point): Point => [x, -y]
    const edges = Array.from({ length: teeth }, (_, i) => i * pitch).flatMap((turn) => {
      const [foot, last] = [flank[0]!, curve.at(-1)!]
      return [
        ...(root < base ? [k.makeLineEdge(at(foot, turn), at(curve[0]!, turn))] : []),
        k.interpolatePoints(curve.map((p) => at(p, turn))),
        k.makeArcEdge(at(last, turn), at([tip, 0], turn), at(other(last), turn)),
        k.interpolatePoints(curve.map((p) => at(other(p), turn)).reverse()),
        ...(root < base ? [k.makeLineEdge(at(other(curve[0]!), turn), at(other(foot), turn))] : []),
        k.makeArcEdge(at(other(foot), turn), at([root, 0], turn + pitch / 2), at(foot, turn + pitch)),
      ]
    })
    const solid = k.extrude(k.makeFace(k.makeWire(edges)), 0, 0, width)
    return bore ? k.cut(solid, k.makeCylinder(bore / 2, width)) : solid
  }

  /** Several solids as one, to add or cut with together. */
  private together(bodies: Body[]): Body {
    const { k } = this
    return bodies.reduce((a, b) => {
      const evo = k.fuseWithHistory(a.solid, b.solid, [a, b].flatMap((x) => k.subShapeHashes(x.solid, 'face', HASHES)), HASHES)
      return { solid: evo.result, names: this.carried(evo, [a, b]) }
    })
  }

  /** Adds, cuts or keeps what they share, then joins faces that ended up level with each other. */
  private join(before: Body | null, tool: Body, how: How): Body {
    const { k } = this
    if (!before) {
      if (how === 'add') return tool
      throw new Problem(how === 'cut' ? 'There is nothing to cut yet' : 'There is nothing to keep part of yet')
    }
    const hashes = [before, tool].flatMap((b) => k.subShapeHashes(b.solid, 'face', HASHES))
    const evo = how === 'add' ? k.fuseWithHistory(before.solid, tool.solid, hashes, HASHES) : how === 'cut' ? k.cutWithHistory(before.solid, tool.solid, hashes, HASHES) : k.intersectWithHistory(before.solid, tool.solid, hashes, HASHES)
    const [was, is] = [k.getVolume(before.solid), k.getVolume(evo.result)]
    if (how === 'cut' && was - is < was * 1e-9) throw new Problem('This doesn’t reach the shape, so it cuts nothing')
    if (how === 'add' && is - was < was * 1e-9) throw new Problem('This is all inside the shape already, so it adds nothing')
    const joined = { solid: evo.result, names: this.carried(evo, [before, tool]) }
    if (!joined.names.length) throw new Problem(how === 'cut' ? 'This cuts everything away' : 'This leaves nothing behind')
    const smooth = k.unifySameDomainWithHistory(joined.solid, k.subShapeHashes(joined.solid, 'face', HASHES), HASHES)
    return { solid: smooth.result, names: this.carried(smooth, [joined]) }
  }

  /** The names of each face of a result, from the faces that went into it. */
  private carried(evo: EvolutionData, from: Body[], step = ''): string[][] {
    const { k } = this
    const out = k.getSubShapes(evo.result, 'face').map(() => new Set<string>())
    const pass = (names: string[] | undefined, to: number) => names?.forEach((n) => out[to]?.add(n))
    from.forEach((body) => k.subShapesIndexed(evo.result, body.solid, 'face').forEach((to, i) => to >= 0 && pass(body.names[i], to)))
    // Runs of [input, face, how many, then a kind and a position for each].
    const list = evo.modifiedIndexed
    for (let i = 0; i < list.length;) {
      const [input, face, count] = [list[i]!, list[i + 1]!, list[i + 2]!]
      i += 3
      for (let c = 0; c < count; c++, i += 2) if (list[i] === FACE) pass(from[input]?.names[face], list[i + 1]!)
    }
    return out.map((names) => (names.size ? [...names] : [`${step || 'shape'}.other`]))
  }

  private findFace(body: Body | null, name: string): ShapeHandle {
    const at = body?.names.findIndex((n) => n.includes(name)) ?? -1
    if (!body || at < 0) throw new Problem('The face this was on isn’t there any more. Pick another one')
    return this.k.getSubShapes(body.solid, 'face')[at]!
  }

  private plane(on: Plane, body: Body | null): Frame {
    if ('plane' in on) return frameOn(NORMALS[on.plane], NORMALS[on.plane].map((v) => v * on.at) as Point3)
    const { k } = this
    const face = this.findFace(body, on.face)
    if (k.surfaceType(face) !== 'plane') throw new Problem('That face is curved. Pick a flat one to draw on')
    const { uMin, uMax, vMin, vMax } = k.uvBounds(face)
    const [n, p] = [k.surfaceNormal(face, (uMin + uMax) / 2, (vMin + vMax) / 2), k.getSurfaceCenterOfMass(face)]
    return frameOn([n.x, n.y, n.z], [p.x, p.y, p.z])
  }

  /** Furthest any part of the solid is from a frame, along its z, below and above. */
  private reach(body: Body, f: Frame): [number, number] {
    const b = this.k.getBoundingBox(body.solid)
    const heights = [b.xmin, b.xmax].flatMap((x) => [b.ymin, b.ymax].flatMap((y) => [b.zmin, b.zmax].map((z) => dot(f.z, along([x, y, z], f.at, -1)))))
    return [Math.min(...heights) - 1, Math.max(...heights) + 1]
  }

  private sweep(step: Extract<Step, { type: 'pull' | 'spin' }>, before: Body | null, earlier: Step[]): Body {
    const { k } = this
    const at = earlier.findIndex((s) => s.id === step.sketch)
    const drawn = earlier[at] as SketchStep
    const frame = this.done[at]?.frame
    if (!frame) throw new Problem('Its sketch has nowhere to be. Fix the sketch first')
    const { sketch } = drawn
    let from = frame
    let far = step.type === 'pull' ? step.distance : 0
    if (step.type === 'pull' && step.through) {
      if (!before) throw new Problem('There is nothing to go through yet. Give it a distance')
      const [low, high] = this.reach(before, frame)
      from = { ...frame, at: along(frame.at, frame.z, low) }
      far = high - low
    }
    const bodies = regionsOf(sketch).map(({ outer, holes }): Body => {
      const plain = k.makeFace(this.wire(sketch, outer, from))
      const face = holes.length ? k.addHolesInFace(plain, holes.map((h) => this.wire(sketch, h, from))) : plain
      const hashes = k.subShapeHashes(face, 'edge', HASHES)
      const evo = step.type === 'pull'
        ? k.extrudeWithHistory(face, ...along([0, 0, 0], from.z, far), hashes, HASHES)
        : k.revolveWithHistory(face, this.axis(sketch, step.about, from), step.degrees * RAD, hashes, HASHES)
      const names = k.getSubShapes(evo.result, 'face').map(() => `${step.id}.other`)
      const curves = [outer, ...holes].flatMap((l) => l.curves)
      const edges = k.getSubShapes(face, 'edge')
      const list = evo.edgeGeneratedIndexed
      for (let i = 0; i < list.length;) {
        const [edge, count] = [list[i + 1]!, list[i + 2]!]
        i += 3
        for (let c = 0; c < count; c++, i += 2) if (list[i] === FACE) names[list[i + 1]!] = `${step.id}.${this.curveOf(sketch, curves, edges[edge]!, from)}`
      }
      for (const [list, name] of [[evo.firstShapeIndexed, 'start'], [evo.lastShapeIndexed, 'end']] as const) for (const i of list) names[i] = `${step.id}.${name}`
      // Pulled backwards, the kernel turns it inside out.
      const solid = k.getVolume(evo.result) < 0 ? k.reverseShape(evo.result) : evo.result
      return { solid, names: names.map((n) => [n]) }
    })
    return this.join(before, this.together(bodies), before ? step.how : 'add')
  }

  private wire(s: SketchStep['sketch'], loop: Loop, f: Frame): ShapeHandle {
    const { k } = this
    const at = (p: Point) => xyz(onto(f, p))
    return k.makeWire(loop.curves.map((c) => {
      if (c.type === 'line') return k.makeLineEdge(at(pointIn(s, c.a)), at(pointIn(s, c.b)))
      if (c.type === 'circle') return k.makeCircleEdge(at(pointIn(s, c.c)), xyz(f.z), c.r)
      const { middle, radius, from, sweep } = arcOf(s, c)
      return k.makeArcEdge(at(pointIn(s, c.a)), at([middle[0] + radius * Math.cos(from + sweep / 2), middle[1] + radius * Math.sin(from + sweep / 2)]), at(pointIn(s, c.b)))
    }))
  }

  /** Which curve of the sketch an edge was drawn from, by where its middle is. */
  private curveOf(s: SketchStep['sketch'], curves: SketchStep['sketch']['curves'], edge: ShapeHandle, f: Frame): string {
    const { first, last } = this.k.curveParameters(edge)
    const p = this.k.curvePointAtParam(edge, (first + last) / 2)
    const off = along([p.x, p.y, p.z], f.at, -1)
    const at: Point = [dot(off, f.x), dot(off, f.y)]
    return curves.reduce((best, c) => (distanceTo(s, c, at) < distanceTo(s, best, at) ? c : best)).id
  }

  private axis(s: SketchStep['sketch'], id: string, f: Frame) {
    const line = s.curves.find((c) => c.id === id)
    if (id !== 'x' && id !== 'y' && line?.type !== 'line') throw new Problem('The line it spins round isn’t in the sketch any more')
    const [a, b]: [Point, Point] = line?.type === 'line' ? [pointIn(s, line.a), pointIn(s, line.b)] : [[0, 0], id === 'x' ? [1, 0] : [0, 1]]
    const way = [b[0] - a[0], b[1] - a[1]] as const
    // A shape on both sides of the line would sweep through itself.
    const sides = regionsOf(s).flatMap((r) => r.outer.around.map((p) => (way[0] * (p[1] - a[1]) - way[1] * (p[0] - a[0])) / Math.hypot(...way)))
    if (Math.min(...sides) < -1e-6 && Math.max(...sides) > 1e-6) throw new Problem('The line it spins round goes through the shape. Keep the whole outline on one side of it')
    return { point: xyz(onto(f, a)), direction: xyz(along(along([0, 0, 0], f.x, way[0]), f.y, way[1])) }
  }

  private hole(step: Extract<Step, { type: 'hole' }>, before: Body | null): Body {
    const { k } = this
    const frame = this.plane({ face: step.on }, before)
    const deep = step.depth ?? -this.reach(before!, frame)[0]
    const into: Point3 = [-frame.z[0], -frame.z[1], -frame.z[2]]
    const tools = step.at.map((at, i): Body => {
      const n = step.at.length > 1 ? `-${i + 1}` : ''
      const evo = k.extrude(k.makeFace(k.makeWire([k.makeCircleEdge(xyz(onto(frame, at)), xyz(into), step.diameter / 2)])), ...along([0, 0, 0], into, deep))
      return { solid: evo, names: k.getSubShapes(evo, 'face').map((f) => [`${step.id}.${k.surfaceType(f) === 'plane' ? 'floor' : 'wall'}${n}`]) }
    })
    return this.join(before, this.together(tools), 'cut')
  }

  private round(step: Extract<Step, { type: 'round' }>, before: Body | null): Body {
    const { k } = this
    if (!before) throw new Problem('There is nothing to round yet')
    const { offsets, values } = k.ancestorsIndexed(before.solid, 'edge', 'face')
    const all = k.getSubShapes(before.solid, 'edge')
    /** Where each chosen edge is, and which of the step's pairs it came from. */
    const chosen = new Map<number, number>()
    step.edges.forEach(([a, b], pair) => all.forEach((_, i) => {
      const [p, q] = [...values.subarray(offsets[i]!, offsets[i + 1]!)].map((f) => before.names[f]!)
      if (p && q && ((p.includes(a) && q.includes(b)) || (p.includes(b) && q.includes(a)))) chosen.set(i, pair)
    }))
    const missing = step.edges.filter((_, pair) => ![...chosen.values()].includes(pair)).length
    if (missing === step.edges.length) throw new Problem(`The edge${missing > 1 ? 's' : ''} this was on ${missing > 1 ? 'aren’t' : 'isn’t'} there any more. Pick again`)
    const edges = [...chosen.keys()].map((i) => all[i]!)
    const hashes = k.subShapeHashes(before.solid, 'face', HASHES)
    let evo: EvolutionData
    try {
      evo = step.shape === 'round' ? k.filletWithHistory(before.solid, edges, step.radius, hashes, HASHES) : k.chamferWithHistory(before.solid, edges, step.radius, hashes, HASHES)
    } catch {
      throw new Problem(`${+step.radius.toFixed(2)} mm is too big for ${edges.length > 1 ? 'those edges' : 'that edge'}. Try less`)
    }
    const names = this.carried(evo, [before], step.id)
    const list = evo.edgeGeneratedIndexed
    for (let i = 0; i < list.length;) {
      const [edge, count] = [list[i + 1]!, list[i + 2]!]
      i += 3
      for (let c = 0; c < count; c++, i += 2) if (list[i] === FACE) names[list[i + 1]!] = [`${step.id}.edge-${(chosen.get(edge) ?? 0) + 1}`]
    }
    return { solid: evo.result, names }
  }
}

const ends = (height: number) => (at: Point3, kind: string) => (kind !== 'plane' ? 'side' : Math.abs(at[2] - height) < 1e-6 ? 'top' : 'bottom')
