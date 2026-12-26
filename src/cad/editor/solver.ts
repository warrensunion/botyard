// Moves a sketch's points until every rule holds, with FreeCAD's own solver. Its WebAssembly file is LGPL and must stay
// a separate file that people can replace, like the CAD kernel's.
import { DebugMode, GcsWrapper, init_planegcs_module, type SketchPrimitive } from '@salusoft89/planegcs'
import { AXES, ORIGIN, type Point, type Rule, type Sketch } from './design.ts'
import { arcOf, pointIn } from './outline.ts'
import { broken, isLine, sharedEnd } from './rules.ts'

/** Something held by the pointer: a point, or the edge of a circle. It goes there as nearly as the rules allow. */
export type Pulled = { point: string; to: Point } | { circle: string; radius: number }
export type Solved =
  /** `already` names rules that were true without being asked for. */
  | { ok: true; sketch: Sketch; free: number; already: string[] }
  /** The rules that can't all be true at once. */
  | { ok: false; clashes: string[] }

/** Rules that need more than one constraint are numbered after a slash, so any answer about one still names the rule. */
const ruleOf = (id: string) => id.split('/')[0]!

function constraints(s: Sketch, r: Rule): SketchPrimitive[] {
  const { id } = r
  const round = (curve: string) => s.curves.find((c) => c.id === curve)?.type === 'arc' ? 'arc' : 'circle'
  switch (r.type) {
    case 'level': return [{ id, type: 'horizontal_pp', p1_id: r.a, p2_id: r.b }]
    case 'upright': return [{ id, type: 'vertical_pp', p1_id: r.a, p2_id: r.b }]
    case 'distance': return [r.along
      ? { id, type: 'difference', param1: { o_id: r.a, prop: r.along }, param2: { o_id: r.b, prop: r.along }, difference: r.value }
      : { id, type: 'p2p_distance', p1_id: r.a, p2_id: r.b, distance: r.value }]
    case 'diameter': return [round(r.curve) === 'arc' ? { id, type: 'arc_diameter', a_id: r.curve, diameter: r.value } : { id, type: 'circle_diameter', c_id: r.curve, diameter: r.value }]
    case 'angle': return [{ id, type: 'l2l_angle_ll', l1_id: r.a, l2_id: r.b, angle: (r.value * Math.PI) / 180 }]
    case 'parallel': return [{ id, type: 'parallel', l1_id: r.a, l2_id: r.b }]
    case 'square': return [{ id, type: 'perpendicular_ll', l1_id: r.a, l2_id: r.b }]
    case 'equal': {
      if (isLine(s, r.a)) return [{ id, type: 'equal_length', l1_id: r.a, l2_id: r.b }]
      const [a, b] = [round(r.a), round(r.b)]
      if (a === b) return [a === 'arc' ? { id, type: 'equal_radius_aa', a1_id: r.a, a2_id: r.b } : { id, type: 'equal_radius_cc', c1_id: r.a, c2_id: r.b }]
      return [{ id, type: 'equal_radius_ca', c1_id: a === 'circle' ? r.a : r.b, a2_id: a === 'arc' ? r.a : r.b }]
    }
    case 'touch': {
      const [a, b] = isLine(s, r.b) ? [r.b, r.a] : [r.a, r.b]
      const joined = sharedEnd(s, a, b)
      const middle = (curve: string) => (s.curves.find((c) => c.id === curve) as { c: string }).c
      if (isLine(s, a)) {
        if (joined) {
          // Two curves that already meet touch smoothly when the line is square to the radius there. The plain rule for
          // touching has no slope left at that point, so the solver would stall on it.
          const l = s.curves.find((c) => c.id === a) as { a: string; b: string }
          return [{ id, type: 'perpendicular_pppp', l1p1_id: l.a, l1p2_id: l.b, l2p1_id: middle(b), l2p2_id: joined }]
        }
        return [round(b) === 'arc' ? { id, type: 'tangent_la', l_id: a, a_id: b } : { id, type: 'tangent_lc', l_id: a, c_id: b }]
      }
      if (joined) return [{ id, type: 'point_on_line_ppp', p_id: joined, lp1_id: middle(a), lp2_id: middle(b) }]
      if (round(a) === round(b)) return [round(a) === 'arc' ? { id, type: 'tangent_aa', a1_id: a, a2_id: b } : { id, type: 'tangent_cc', c1_id: a, c2_id: b }]
      return [{ id, type: 'tangent_ca', c_id: round(a) === 'circle' ? a : b, a_id: round(a) === 'arc' ? a : b }]
    }
    case 'on': return [isLine(s, r.curve)
      ? { id, type: 'point_on_line_pl', p_id: r.point, l_id: r.curve }
      : round(r.curve) === 'arc' ? { id, type: 'point_on_arc', p_id: r.point, a_id: r.curve } : { id, type: 'point_on_circle', p_id: r.point, c_id: r.curve }]
    case 'middle': return [{ id, type: 'p2p_symmetric_ppp', p1_id: r.a, p2_id: r.b, p_id: r.point }]
    case 'mirror': return [{ id, type: 'p2p_symmetric_ppl', p1_id: r.a, p2_id: r.b, l_id: r.line }]
    case 'pin': return [{ id: `${id}/x`, type: 'coordinate_x', p_id: r.point, x: r.at[0] }, { id: `${id}/y`, type: 'coordinate_y', p_id: r.point, y: r.at[1] }]
  }
}

/** Finer than any drawing, and coarse enough that solving twice gives the same digits. */
const tidy = (v: number) => +v.toFixed(9) + 0

export class SketchSolver {
  private readonly gcs: GcsWrapper
  private constructor(gcs: GcsWrapper) {
    this.gcs = gcs
    gcs.debug_mode = DebugMode.NoDebug
  }

  /** Takes about 20 ms. `wasm` is a URL in a browser. */
  static async load(wasm?: string): Promise<SketchSolver> {
    const mod = await init_planegcs_module(wasm ? { locateFile: () => wasm } : undefined)
    return new SketchSolver(new GcsWrapper(new mod.GcsSystem()))
  }

  solve(s: Sketch, pulled: readonly Pulled[] = []): Solved {
    const { gcs } = this
    const point = (id: string, [x, y]: Point, fixed: boolean): SketchPrimitive => ({ id, type: 'point', x, y, fixed })
    gcs.clear_data()
    gcs.push_primitives_and_params([
      point(ORIGIN, [0, 0], true),
      ...AXES.flatMap((axis): SketchPrimitive[] => [point(`${axis}/end`, axis === 'x' ? [1, 0] : [0, 1], true), { id: axis, type: 'line', p1_id: ORIGIN, p2_id: `${axis}/end` }]),
      ...Object.entries(s.points).map(([id, at]) => point(id, at, false)),
      ...s.curves.flatMap((c): SketchPrimitive[] => {
        if (c.type === 'line') return [{ id: c.id, type: 'line', p1_id: c.a, p2_id: c.b }]
        if (c.type === 'circle') return [{ id: c.id, type: 'circle', c_id: c.c, radius: c.r }]
        const { radius, from, sweep } = arcOf(s, c)
        return [
          { id: c.id, type: 'arc', c_id: c.c, radius, start_angle: from, end_angle: from + sweep, start_id: c.a, end_id: c.b },
          { id: `${c.id}/ends`, type: 'arc_rules', a_id: c.id },
        ]
      }),
      ...s.rules.flatMap((r) => constraints(s, r)),
      ...pulled.flatMap((p, i): SketchPrimitive[] => ('point' in p
        ? [{ id: `pull/${i}x`, type: 'coordinate_x', p_id: p.point, x: p.to[0], temporary: true }, { id: `pull/${i}y`, type: 'coordinate_y', p_id: p.point, y: p.to[1], temporary: true }]
        : [{ id: `pull/${i}`, type: 'circle_radius', c_id: p.circle, radius: p.radius, temporary: true }])),
    ])
    gcs.solve()
    gcs.apply_solution()
    const clashing = [...new Set(gcs.get_gcs_conflicting_constraints().map(ruleOf))].filter((id) => s.rules.some((r) => r.id === id))
    if (clashing.length) return { ok: false, clashes: clashing }

    const next: Sketch = {
      points: Object.fromEntries(Object.keys(s.points).map((id) => {
        const p = gcs.sketch_index.get_primitive(id) as unknown as { x: number; y: number }
        return [id, [tidy(p.x), tidy(p.y)]]
      })),
      curves: s.curves.map((c) => (c.type === 'circle' ? { ...c, r: tidy((gcs.sketch_index.get_primitive(c.id) as unknown as { radius: number }).radius) } : c)),
      rules: s.rules,
    }
    // The solver sometimes settles for the nearest it can get, so look for ourselves.
    const wrong = broken(next)
    const tiny = next.curves.filter((c) => (c.type === 'circle' ? c.r < 0.01 : same(pointIn(next, c.a), pointIn(next, c.b)))).map((c) => c.id)
    if (wrong.length || tiny.length) return { ok: false, clashes: wrong.filter((id) => s.rules.some((r) => r.id === id)) }
    return { ok: true, sketch: next, free: gcs.gcs.dof(), already: [...new Set(gcs.get_gcs_redundant_constraints().map(ruleOf))] }
  }
}
const same = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-6
