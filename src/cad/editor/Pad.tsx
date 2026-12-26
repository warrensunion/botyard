// The drawing pad: a flat view of one sketch, on a mat with a millimetre grid.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ORIGIN, type Curve, type Point, type Rule, type Sketch } from './design.ts'
import { drawArc, drawCircle, drawLine, drawRectangle, partsOf, snap, type Spot } from './drawing.ts'
import { arcOf, distanceTo, pointIn } from './outline.ts'
import type { Pulled } from './solver.ts'

export type Tool = 'move' | 'line' | 'rectangle' | 'circle' | 'arc'

interface Props {
  sketch: Sketch
  /** Edges of the solid behind it. */
  behind: Point[][]
  tool: Tool
  guide: boolean
  picked: string[]
  /** Points and circles that can still move. */
  loose: Set<string>
  /** Whatever a clash is about. */
  wrong: Set<string>
  onPick: (ids: string[]) => void
  onDraw: (sketch: Sketch) => void
  onDrag: (pulled: Pulled, done: boolean) => void
  onEnter: () => void
}

/** Pixels per millimetre, and what's in the middle. */
interface Look { scale: number; middle: Point }
const NEAR = 10
const STEPS = [0.1, 0.5, 1, 5, 10, 50, 100, 500]
const text = (v: number) => `${+v.toFixed(2)}`

export function Pad({ sketch, behind, tool, guide, picked, loose, wrong, onPick, onDraw, onDrag, onEnter }: Props) {
  const svg = useRef<SVGSVGElement>(null)
  const [size, setSize] = useState<[number, number]>([0, 0])
  const [look, setLook] = useState<Look | null>(null)
  const [draft, setDraft] = useState<Spot[]>([])
  const [spot, setSpot] = useState<Spot | null>(null)
  const [over, setOver] = useState<string | null>(null)
  const press = useRef<{ at: [number, number]; what: { point: string } | { circle: string } | 'view' | 'draw'; /** This press put down the start of a shape. */ began: boolean; moved: boolean; middle: Point; /** Where the last drag asked to go. */ to: string } | null>(null)

  useLayoutEffect(() => {
    const el = svg.current!
    const measure = () => setSize([el.clientWidth, el.clientHeight])
    const watcher = new ResizeObserver(measure)
    watcher.observe(el)
    measure()
    return () => watcher.disconnect()
  }, [])
  const [w, h] = size
  // The first look takes in everything that's there.
  useEffect(() => {
    if (look || !w || !h) return
    const all = [...Object.values(sketch.points), ...behind.flat(), ...sketch.curves.flatMap((c): Point[] => (c.type === 'circle' ? [[1, 1], [-1, -1]].map(([x, y]) => [pointIn(sketch, c.c)[0] + x! * c.r, pointIn(sketch, c.c)[1] + y! * c.r]) : []))]
    const xs = [...all.map((p) => p[0]), 0]
    const ys = [...all.map((p) => p[1]), 0]
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
    setLook({ scale: Math.min(24, Math.min(w / (Math.max(x1 - x0, 40) * 1.5), h / (Math.max(y1 - y0, 40) * 1.5))), middle: all.length ? [(x0 + x1) / 2, (y0 + y1) / 2] : [0, 0] })
  }, [look, w, h, sketch, behind])
  useEffect(() => setDraft([]), [tool])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof Element && e.target.closest('input, select, textarea')) return
      if (e.key === 'Escape') {
        if (draft.length) setDraft([])
        else onPick([])
      } else if (e.key === 'Enter') {
        if (draft.length) setDraft([])
        else if (!(e.target instanceof Element && e.target.closest('button'))) onEnter()
      }
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  })
  // React listens for the wheel in a way that can't stop the page scrolling.
  useEffect(() => {
    const el = svg.current!
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const box = el.getBoundingClientRect()
      setLook((l) => {
        if (!l) return l
        const scale = Math.max(0.3, Math.min(200, l.scale * Math.exp(-e.deltaY * 0.0015)))
        const [dx, dy] = [e.clientX - box.left - box.width / 2, -(e.clientY - box.top - box.height / 2)]
        // What's under the pointer stays there.
        return { scale, middle: [l.middle[0] + dx / l.scale - dx / scale, l.middle[1] + dy / l.scale - dy / scale] }
      })
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  if (!look) return <svg ref={svg} className="pad" />
  const { scale, middle } = look
  const sx = (x: number) => w / 2 + (x - middle[0]) * scale
  const sy = (y: number) => h / 2 - (y - middle[1]) * scale
  const at = (e: { clientX: number; clientY: number }): Point => {
    const box = svg.current!.getBoundingClientRect()
    return [middle[0] + (e.clientX - box.left - w / 2) / scale, middle[1] - (e.clientY - box.top - h / 2) / scale]
  }
  /** Things land on the lines that are drawn. */
  const lines = STEPS.filter((s) => s * scale >= 8).slice(0, 3)
  const grid = lines[0] ?? 500
  const reach = NEAR / scale

  const thingAt = (p: Point): string | null => {
    const near = [ORIGIN, ...Object.keys(sketch.points)].map((id) => ({ id, far: Math.hypot(pointIn(sketch, id)[0] - p[0], pointIn(sketch, id)[1] - p[1]) })).sort((a, b) => a.far - b.far)[0]
    if (near && near.far < reach) return near.id
    const on = sketch.curves.map((c) => ({ id: c.id, far: distanceTo(sketch, c, p) })).sort((a, b) => a.far - b.far)[0]
    if (on && on.far < reach) return on.id
    return Math.abs(p[1]) < reach * 0.6 ? 'x' : Math.abs(p[0]) < reach * 0.6 ? 'y' : null
  }
  const aim = (e: { clientX: number; clientY: number }) => snap(sketch, at(e), reach, grid, tool === 'line' ? draft[0]?.at ?? null : null)

  /** One more place for the tool in hand. */
  const place = (next: Spot) => {
    const [first, second] = draft
    if (!first) return setDraft([next])
    if (tool === 'arc') {
      if (!second) return setDraft([first, next])
      const s = drawArc(sketch, first, second, next.at, guide)
      if (s) onDraw(s)
      return setDraft([])
    }
    if (tool === 'line') {
      const line = drawLine(sketch, first, next, guide)
      if (!line) return setDraft([])
      onDraw(line.sketch)
      // A line that ends on something already there closes the shape. Otherwise the next one starts where it ended.
      return setDraft(next.point ? [] : [{ at: next.at, point: line.end, curve: null, inLine: null }])
    }
    const s = (tool === 'circle' ? drawCircle : drawRectangle)(sketch, first, next, guide)
    if (s) onDraw(s)
    setDraft([])
  }

  const onPointerDown = (e: React.PointerEvent) => {
    e.currentTarget.setPointerCapture(e.pointerId)
    const hit = thingAt(at(e))
    const curve = sketch.curves.find((c) => c.id === hit)
    const what = e.button !== 0 ? 'view' as const : tool !== 'move' ? 'draw' as const : hit && sketch.points[hit] ? { point: hit } : curve?.type === 'circle' ? { circle: curve.id } : 'view' as const
    const began = what === 'draw' && !draft.length
    press.current = { at: [e.clientX, e.clientY], what, began, moved: false, middle, to: '' }
    if (what === 'draw') setSpot(aim(e))
    if (began) setDraft([aim(e)])
  }
  const onPointerMove = (e: React.PointerEvent) => {
    const p = press.current
    if (!p) {
      if (tool === 'move') setOver(thingAt(at(e)))
      else setSpot(aim(e))
      return
    }
    const [dx, dy] = [e.clientX - p.at[0], e.clientY - p.at[1]]
    if (!p.moved && Math.hypot(dx, dy) < 4) return
    p.moved = true
    if (p.what === 'view') setLook({ scale, middle: [p.middle[0] - dx / scale, p.middle[1] + dy / scale] })
    else if (p.what === 'draw') setSpot(aim(e))
    else {
      const pulled = pull(p.what, e)
      const to = JSON.stringify(pulled)
      if (to !== p.to) onDrag(pulled, false)
      p.to = to
    }
  }
  const pull = (what: { point: string } | { circle: string }, e: { clientX: number; clientY: number }): Pulled => {
    const to = at(e).map((v) => Math.round(v / grid) * grid) as Point
    if ('point' in what) return { point: what.point, to }
    const c = sketch.curves.find((c) => c.id === what.circle) as Extract<Curve, { type: 'circle' }>
    const p = at(e)
    return { circle: what.circle, radius: Math.max(grid, Math.round(Math.hypot(p[0] - pointIn(sketch, c.c)[0], p[1] - pointIn(sketch, c.c)[1]) / grid) * grid) }
  }
  const onPointerUp = (e: React.PointerEvent) => {
    const p = press.current
    press.current = null
    if (!p) return
    if (p.what === 'draw') {
      // Drawing works by clicking twice, or by dragging.
      if (!p.began || p.moved) place(aim(e))
      return
    }
    if (p.moved) {
      if (p.what !== 'view') onDrag(pull(p.what, e), true)
      return
    }
    if (e.button !== 0) return
    const hit = thingAt(at(e))
    if (!hit) onPick([])
    else onPick(picked.includes(hit) ? picked.filter((id) => id !== hit) : [...picked, hit])
  }

  const tone = (id: string, isLoose: boolean) => (wrong.has(id) ? 'wrong' : picked.includes(id) ? 'picked' : isLoose ? 'loose' : 'settled')
  const looseCurve = (c: Curve) => (c.type === 'circle' ? loose.has(c.id) || loose.has(c.c) : [c.a, c.b].some((p) => loose.has(p)))
  const path = (c: Curve): string => {
    if (c.type === 'line') return `M${sx(pointIn(sketch, c.a)[0])} ${sy(pointIn(sketch, c.a)[1])}L${sx(pointIn(sketch, c.b)[0])} ${sy(pointIn(sketch, c.b)[1])}`
    if (c.type === 'circle') return ring(pointIn(sketch, c.c), c.r)
    const { radius, sweep } = arcOf(sketch, c)
    const [a, b] = [pointIn(sketch, c.a), pointIn(sketch, c.b)]
    return `M${sx(a[0])} ${sy(a[1])}A${radius * scale} ${radius * scale} 0 ${sweep > Math.PI ? 1 : 0} 0 ${sx(b[0])} ${sy(b[1])}`
  }
  const ring = ([x, y]: Point, r: number) => `M${sx(x) - r * scale} ${sy(y)}a${r * scale} ${r * scale} 0 1 0 ${2 * r * scale} 0a${r * scale} ${r * scale} 0 1 0 ${-2 * r * scale} 0`

  const last = spot ?? draft.at(-1)
  return (
    <svg ref={svg} className="pad" data-tool={tool} data-over={tool === 'move' && over !== null || undefined} role="application" aria-label="Drawing pad"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerLeave={() => (setSpot(null), setOver(null))} onContextMenu={(e) => e.preventDefault()} onDoubleClick={() => setDraft([])}>
      <defs>
        {lines.map((s, i) => {
          const step = s * scale
          return <pattern key={s} id={`grid-${i}`} width={step} height={step} x={sx(0) % step} y={sy(0) % step} patternUnits="userSpaceOnUse"><path d={`M${step} 0H0V${step}`} fill="none" stroke="#a3d6c4" strokeOpacity={[0.13, 0.22, 0.4][i]} /></pattern>
        })}
      </defs>
      {lines.map((s, i) => <rect key={s} width={w} height={h} fill={`url(#grid-${i})`} />)}
      <g className="pad-axes">
        <path d={`M0 ${sy(0)}H${w}`} data-tone={picked.includes('x') ? 'picked' : over === 'x' ? 'over' : undefined} />
        <path d={`M${sx(0)} 0V${h}`} data-tone={picked.includes('y') ? 'picked' : over === 'y' ? 'over' : undefined} />
      </g>
      <g className="pad-behind">{behind.map((line, i) => <path key={i} d={`M${line.map(([x, y]) => `${sx(x)} ${sy(y)}`).join('L')}`} />)}</g>
      <g className="pad-curves">
        {sketch.curves.map((c) => <path key={c.id} d={path(c)} data-tone={tone(c.id, looseCurve(c))} data-over={over === c.id || undefined} data-guide={c.guide || undefined} />)}
      </g>
      <g className="pad-sizes">{sketch.rules.map((r) => <Size key={r.id} sketch={sketch} rule={r} sx={sx} sy={sy} wrong={wrong.has(r.id)} onPick={() => onPick(sizeOf(sketch, r))} />)}</g>
      <g className="pad-points">
        {[ORIGIN, ...Object.keys(sketch.points)].map((id) => {
          const [x, y] = pointIn(sketch, id)
          return <circle key={id} cx={sx(x)} cy={sy(y)} r={over === id || picked.includes(id) ? 5.5 : 3.5} data-tone={id === ORIGIN && !picked.includes(id) ? 'origin' : tone(id, loose.has(id))} />
        })}
      </g>
      {tool !== 'move' && last && <Draft {...{ tool, draft, last, sx, sy, scale, ring }} />}
    </svg>
  )
}

/** The shape being drawn, following the pointer, with its size beside it. */
function Draft({ tool, draft, last, sx, sy, scale, ring }: { tool: Tool; draft: Spot[]; last: Spot; sx: (x: number) => number; sy: (y: number) => number; scale: number; ring: (p: Point, r: number) => string }) {
  const [first, second] = draft
  const [x, y] = last.at
  const far = first ? Math.hypot(x - first.at[0], y - first.at[1]) : 0
  let d = ''
  let label = first ? '' : `${text(x)}, ${text(y)}`
  if (first && far * scale > 2) {
    const [fx, fy] = first.at
    if (tool === 'rectangle') [d, label] = [`M${sx(fx)} ${sy(fy)}H${sx(x)}V${sy(y)}H${sx(fx)}Z`, `${text(Math.abs(x - fx))} × ${text(Math.abs(y - fy))}`]
    else if (tool === 'circle') [d, label] = [ring(first.at, far), `${text(2 * far)} across`]
    else if (tool === 'arc' && second) {
      const s = drawArc({ points: {}, curves: [], rules: [] }, loose(first), loose(second), last.at)
      const arc = s && arcOf(s, s.curves[0] as Extract<Curve, { type: 'arc' }>)
      if (arc) {
        const [a, b] = [(s.curves[0] as Extract<Curve, { type: 'arc' }>).a, (s.curves[0] as Extract<Curve, { type: 'arc' }>).b].map((id) => s.points[id]!) as [Point, Point]
        d = `M${sx(a[0])} ${sy(a[1])}A${arc.radius * scale} ${arc.radius * scale} 0 ${arc.sweep > Math.PI ? 1 : 0} 0 ${sx(b[0])} ${sy(b[1])}`
        label = `${text(2 * arc.radius)} across`
      }
    } else [d, label] = [`M${sx(fx)} ${sy(fy)}L${sx(x)} ${sy(y)}`, `${text(far)} mm`]
  }
  return (
    <g className="pad-draft">
      <path d={d} />
      {last.inLine && first && <path className="pad-inline" d={last.inLine === 'level' ? `M${sx(first.at[0])} ${sy(y)}H${sx(x)}` : `M${sx(x)} ${sy(first.at[1])}V${sy(y)}`} />}
      <circle cx={sx(x)} cy={sy(y)} r={last.point || last.curve ? 6 : 3} data-on={last.point || last.curve ? true : undefined} />
      {label && <Tag x={sx(x) + 16} y={sy(y) - 16} text={label} />}
    </g>
  )
}
const loose = ({ at }: Spot): Spot => ({ at, point: null, curve: null, inLine: null })

function Tag({ x, y, text: t, onClick }: { x: number; y: number; text: string; onClick?: () => void }) {
  const wide = t.length * 7.2 + 12
  return (
    <g className="pad-tag" transform={`translate(${x} ${y})`} onPointerDown={onClick && ((e) => e.stopPropagation())} onPointerUp={onClick && ((e) => (e.stopPropagation(), onClick()))} data-live={onClick ? true : undefined}>
      <rect x={onClick ? -wide / 2 : 0} y={-10} width={wide} height={20} rx={4} />
      <text x={onClick ? 0 : wide / 2} y={4} textAnchor="middle">{t}</text>
    </g>
  )
}

/** What to pick so that a size can be typed over. */
const sizeOf = (s: Sketch, r: Rule): string[] => {
  const line = partsOf(s, r).find((id) => s.curves.some((c) => c.id === id))
  return r.type === 'distance' ? (line && r.along === null ? [line] : [r.a, r.b]) : partsOf(s, r)
}

/** A size written on the drawing. */
function Size({ sketch: s, rule: r, sx, sy, wrong, onPick }: { sketch: Sketch; rule: Rule; sx: (x: number) => number; sy: (y: number) => number; wrong: boolean; onPick: () => void }) {
  const tone = wrong ? 'wrong' : undefined
  if (r.type === 'distance') {
    const [a, b] = [pointIn(s, r.a), pointIn(s, r.b)]
    const [ax, ay, bx, by] = [sx(a[0]), sy(a[1]), sx(b[0]), sy(b[1])]
    // Drawn on the side away from the middle of the sketch, so sizes stay out of the shape.
    const all = Object.values(s.points)
    const [mx, my] = [sx(all.reduce((t, p) => t + p[0], 0) / (all.length || 1)), sy(all.reduce((t, p) => t + p[1], 0) / (all.length || 1))]
    const away = 26
    if (r.along === 'x' || r.along === 'y') {
      const flat = r.along === 'x'
      const out = flat ? ((ay + by) / 2 >= my ? Math.max(ay, by) + away : Math.min(ay, by) - away) : ((ax + bx) / 2 >= mx ? Math.max(ax, bx) + away : Math.min(ax, bx) - away)
      const d = flat ? `M${ax} ${ay}V${out}M${bx} ${by}V${out}M${ax} ${out}H${bx}` : `M${ax} ${ay}H${out}M${bx} ${by}H${out}M${out} ${ay}V${by}`
      return <g data-tone={tone}><path d={d} /><Tag x={flat ? (ax + bx) / 2 : out} y={flat ? out : (ay + by) / 2} text={text(Math.abs(r.value))} onClick={onPick} /></g>
    }
    const long = Math.hypot(bx - ax, by - ay) || 1
    let [nx, ny] = [-(by - ay) / long, (bx - ax) / long]
    if (nx * ((ax + bx) / 2 - mx) + ny * ((ay + by) / 2 - my) < 0) [nx, ny] = [-nx, -ny]
    const [ox, oy] = [nx * away, ny * away]
    return <g data-tone={tone}><path d={`M${ax} ${ay}l${ox} ${oy}L${bx + ox} ${by + oy}L${bx} ${by}`} /><Tag x={(ax + bx) / 2 + ox} y={(ay + by) / 2 + oy} text={text(r.value)} onClick={onPick} /></g>
  }
  if (r.type === 'diameter') {
    const c = s.curves.find((c) => c.id === r.curve)
    if (!c || c.type === 'line') return null
    const m = pointIn(s, c.c)
    const out = (r.value / 2) * Math.SQRT1_2
    const [ex, ey] = [sx(m[0] + out), sy(m[1] + out)]
    return <g data-tone={tone}><path d={`M${ex} ${ey}l18 -18`} /><Tag x={ex + 30} y={ey - 26} text={`⌀ ${text(r.value)}`} onClick={onPick} /></g>
  }
  if (r.type === 'angle') {
    const ends = [r.a, r.b].map((id) => s.curves.find((c) => c.id === id)).flatMap((c) => (c?.type === 'line' ? [pointIn(s, c.a), pointIn(s, c.b)] : [[0, 0] as Point]))
    const [x, y] = [ends.reduce((t, p) => t + p[0], 0) / ends.length, ends.reduce((t, p) => t + p[1], 0) / ends.length]
    return <g data-tone={tone}><Tag x={sx(x)} y={sy(y)} text={`${text(Math.abs(r.value))}°`} onClick={onPick} /></g>
  }
  return null
}
