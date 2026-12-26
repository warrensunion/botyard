// Drawing a sketch: the pad on the left, and what's picked, what's loose and what's ruled on the right.
import planegcs from '@salusoft89/planegcs/dist/planegcs_dist/planegcs.wasm?url'
import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Point, Rule, Sketch } from './design.ts'
import { offers, partsOf, remove, ruleText, withRule, type Offer } from './drawing.ts'
import { NumberField } from '../../app/NumberField.tsx'
import { Pad, type Tool } from './Pad.tsx'
import { movable } from './rules.ts'
import { SketchSolver, type Pulled } from './solver.ts'

const TOOLS: { id: Tool; name: string; key: string; hint: string }[] = [
  { id: 'move', name: 'Move', key: 'v', hint: 'Drag a point or a circle. Click lines and points to pick them, then set their sizes here.' },
  { id: 'line', name: 'Line', key: 'l', hint: 'Click from corner to corner. Click the first corner again to close the shape, or press Esc to stop.' },
  { id: 'rectangle', name: 'Rectangle', key: 'r', hint: 'Click one corner, then the opposite one.' },
  { id: 'circle', name: 'Circle', key: 'c', hint: 'Click the middle, then the edge.' },
  { id: 'arc', name: 'Arc', key: 'a', hint: 'Click one end, the other end, then how far it bulges.' },
]

let loading: Promise<SketchSolver> | null = null
const loadSolver = () => (loading ??= SketchSolver.load(planegcs))

interface Props {
  title: string
  sketch: Sketch
  behind: Point[][]
  space: HTMLElement | null
  onChange: (sketch: Sketch, merge?: string) => void
  onDone: () => void
}

interface Trouble { text: string; rules: string[] }

export function Sketching({ title, sketch, behind, space, onChange, onDone }: Props) {
  const [solver, setSolver] = useState<SketchSolver | null>(null)
  const [tool, setTool] = useState<Tool>(sketch.curves.length ? 'move' : 'line')
  const [guide, setGuide] = useState(false)
  const [picks, setPicks] = useState<string[]>([])
  const [trouble, setTrouble] = useState<Trouble | null>(null)
  useEffect(() => void loadSolver().then(setSolver, () => setTrouble({ text: 'The sketch solver didn’t load. Reload the page to try again', rules: [] })), [])

  // Undoing can take away something that was picked.
  const picked = picks.filter((id) => id === 'o' || id === 'x' || id === 'y' || sketch.points[id] || sketch.curves.some((c) => c.id === id))
  const { free, points, circles } = useMemo(() => movable(sketch), [sketch])
  const loose = useMemo(() => new Set([...points, ...circles]), [points, circles])
  const clashing = trouble?.rules.flatMap((id) => sketch.rules.filter((r) => r.id === id)) ?? []
  const wrong = new Set(clashing.flatMap((r) => [r.id, ...partsOf(sketch, r)]))

  const pick = (ids: string[]) => {
    setPicks(ids)
    setTrouble(null)
  }

  /** Solves a changed sketch and keeps it, or says why it can't be. */
  const attempt = (next: Sketch, added: string | null = null, merge?: string) => {
    if (!solver) return
    const out = solver.solve(next)
    if (!out.ok) {
      const rules = out.clashes.filter((id) => id !== added)
      const names = rules.flatMap((id) => sketch.rules.filter((r) => r.id === id)).map(ruleText)
      return setTrouble({
        rules,
        text: out.squashed.length ? 'That would squash a line down to nothing'
          : names.length ? `That can’t be true at the same time as ${new Intl.ListFormat('en').format([...new Set(names)].map((n) => `“${n}”`))}`
          : 'There’s no way to draw it like that',
      })
    }
    // Lining up with something already level, say, adds a rule that says nothing new.
    const old = new Set(sketch.rules.map((r) => r.id))
    const spare = new Set(out.already.filter((id) => !old.has(id)))
    if (added && spare.has(added)) return setTrouble({ text: 'The other rules already make that true', rules: [] })
    setTrouble(null)
    onChange({ ...out.sketch, rules: out.sketch.rules.filter((r) => !spare.has(r.id)) }, merge)
  }
  /** Each drag is one thing to undo. */
  const drags = useRef(0)
  const drag = (pulled: Pulled, done: boolean) => {
    const out = solver?.solve(sketch, [pulled])
    if (out?.ok) onChange(out.sketch, `drag ${drags.current}`)
    if (done) drags.current++
  }
  const take = (o: Offer, value?: number) => {
    const { sketch: next, id } = withRule(sketch, o.kind === 'rule' ? o.rule : o.rule(value!), o.set)
    attempt(next, id)
  }
  const erase = (ids: string[]) => {
    setPicks([])
    setTrouble(null)
    onChange(remove(sketch, ids))
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || (e.target instanceof Element && e.target.closest('input, select, textarea'))) return
      if ((e.key === 'Delete' || e.key === 'Backspace') && picked.length) erase(picked)
      const t = TOOLS.find((t) => t.key === e.key.toLowerCase())
      if (t) setTool(t.id)
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  })

  const choices = offers(sketch, picked)
  const sizes = choices.filter((o) => o.kind === 'size')
  const rules = choices.filter((o) => o.kind === 'rule')
  return (
    <>
      {space && createPortal(
        <>
          <Pad {...{ sketch, behind, tool, guide, picked, loose, wrong }} onPick={pick} onDraw={(s) => attempt(s)} onDrag={drag} onEnter={onDone} />
          <div className="tool-bar" role="toolbar" aria-label="Drawing tools">
            {TOOLS.map((t) => <button key={t.id} type="button" aria-pressed={t.id === tool} title={`${t.name} (${t.key.toUpperCase()})`} onClick={() => setTool(t.id)}>{t.name}</button>)}
            <label className="tick" title="A guide lines things up, and isn’t part of the shape"><input type="checkbox" checked={guide} onChange={(e) => setGuide(e.target.checked)} />Guide</label>
          </div>
        </>, space)}
      <header className="editor-head">
        <h2>{title}</h2>
        <button type="button" className="primary" onClick={onDone}>Done</button>
      </header>
      <p className="hint">{TOOLS.find((t) => t.id === tool)!.hint}</p>
      {trouble && <p className="import-error" role="alert">{trouble.text}.</p>}
      {sketch.curves.length > 0 && <p className="freedom" data-settled={free === 0 || undefined}>{free === 0 ? 'Everything is settled. Nothing can move.' : `${free === 1 ? 'One thing is' : `${free} things are`} still loose. Whatever is green can move.`}</p>}
      {picked.length > 0 && (
        <section className="picked">
          <h3>{describe(sketch, picked)}</h3>
          {sizes.map((o) => <NumberField key={`${picked.join()} ${o.label}`} label={o.label} unit={o.unit} value={o.now} {...(o.unit === 'mm' ? { min: 0 } : { min: -360, max: 360 })} measured={o.set === null} onChange={(v) => take(o, v)} />)}
          <div className="rule-buttons">
            {rules.map((o) => <button key={o.label} type="button" onClick={() => take(o)}>{o.label}</button>)}
            {picked.some((id) => sketch.points[id] || sketch.curves.some((c) => c.id === id)) && <button type="button" onClick={() => erase(picked)}>Delete</button>}
          </div>
          {!choices.length && <p className="hint">Nothing can be set between these. Click one again to let go of it.</p>}
        </section>
      )}
      {sketch.rules.length > 0 && (
        <section className="rules">
          <h3>Sizes and rules</h3>
          <ul>
            {sketch.rules.map((r: Rule) => (
              <li key={r.id} data-wrong={wrong.has(r.id) || undefined}>
                <button type="button" onClick={() => pick(partsOf(sketch, r).filter((id, _, all) => sketch.curves.some((c) => c.id === id) || !all.some((x) => sketch.curves.some((c) => c.id === x))))}>{ruleText(r)}</button>
                <button type="button" className="plain" aria-label={`Remove “${ruleText(r)}”`} onClick={() => erase([r.id])}>×</button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  )
}

function describe(s: Sketch, ids: string[]): string {
  const kind = (id: string) => (id === 'o' ? 'the middle' : id === 'x' ? 'the level line' : id === 'y' ? 'the upright line' : s.points[id] ? 'point' : s.curves.find((c) => c.id === id)!.type)
  const counts = new Map<string, number>()
  for (const id of ids) counts.set(kind(id), (counts.get(kind(id)) ?? 0) + 1)
  const text = new Intl.ListFormat('en').format([...counts].map(([k, n]) => (k.startsWith('the ') ? k : n === 1 ? `one ${k}` : `${n} ${k}s`)))
  return text[0]!.toUpperCase() + text.slice(1)
}
