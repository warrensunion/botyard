// One design, open: the solid on the left, and the steps that make it on the right.
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { BenchApi } from '../../app/panel.ts'
import type { Material } from '../../core/format.ts'
import { DENSITY } from '../../core/materials.ts'
import type { Imported } from '../import/import.ts'
import { weightText } from '../import/text.ts'
import { MATERIALS, idFrom } from '../looks.ts'
import { Bench, sameEdge, type Picked } from './bench.ts'
import { nextId, type Design, type Plane, type Point3, type Step } from './design.ts'
import { useHistory } from './history.ts'
import { EditorJob } from './job.ts'
import { saveDesign } from './saved.ts'
import { Sketching } from './Sketching.tsx'
import { StepFields } from './StepFields.tsx'
import { Using, type Used } from './Using.tsx'
import { detailOf, faceText, titleOf } from './words.ts'
import type { Shown } from './worker.ts'

interface Props { bench: BenchApi; first: Design; uses: Map<string, Used>; space: HTMLElement | null; onSpace: (wanted: boolean) => void; onClose: () => void }

type Face = Extract<Picked, { kind: 'face' }>
interface Picks { face: Face | null; edges: [string, string][] }
const NONE: Picks = { face: null, edges: [] }
const PLANES: [Extract<Plane, { plane: string }>['plane'], string][] = [['floor', 'Flat on the bench'], ['front', 'Standing, facing you'], ['side', 'Standing, side on']]

export function Workshop({ bench, first, uses, space, onSpace, onClose }: Props) {
  const { design, change: tryChange, undo, redo } = useHistory(first)
  const [chosen, setChosen] = useState<string | null>(null)
  const [sketching, setSketching] = useState<string | null>(null)
  const [picks, setPicks] = useState<Picks>(NONE)
  const [shown, setShown] = useState<Shown | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [made, setMade] = useState<Imported | null>(null)
  const [working, setWorking] = useState(false)
  const [choosingPlane, setChoosingPlane] = useState(false)
  const [kept, setKept] = useState(true)
  const job = useRef<EditorJob | null>(null)
  const [view, setView] = useState<Bench | null>(null)

  useEffect(() => {
    const j = (job.current = new EditorJob())
    j.onShown = (s) => {
      setShown(s)
      setProblem(null)
    }
    j.onFailed = setProblem
    return () => j.stop()
  }, [])
  const step = design.steps.find((s) => s.id === chosen) ?? null
  // Undoing can take away the sketch being drawn.
  const drawing = design.steps.find((s) => s.id === sketching && s.type === 'sketch') as Extract<Step, { type: 'sketch' }> | undefined
  const drawingId = drawing?.id ?? null
  /** While drawing, only what came before the sketch matters, and that isn't changing. */
  const before = drawing ? JSON.stringify(design.steps.slice(0, design.steps.indexOf(drawing)).concat({ ...drawing, sketch: { points: {}, curves: [], rules: [] } })) : null
  useEffect(() => {
    if (before) job.current!.show({ ...design, steps: JSON.parse(before) as Step[] }, drawingId)
    else job.current!.show(design, null)
    // The design's own changes don't matter while drawing.
  }, [before ?? design, drawingId])
  useEffect(() => {
    const id = setTimeout(() => design.steps.length && setKept(saveDesign(design)), 300)
    return () => clearTimeout(id)
  }, [design])
  /** Saves at once on the way out, so the last change isn't lost. */
  const close = () => {
    if (design.steps.length) saveDesign(design)
    onClose()
  }
  useEffect(() => onSpace(made === null), [onSpace, made])

  const { color, finish } = MATERIALS[design.material]
  const solid = shown?.solid ?? null
  const refit = useRef(false)
  useEffect(() => {
    view?.show(solid, color, finish)
    if (refit.current) view?.fit()
    refit.current = false
  }, [view, solid, color, finish])
  useEffect(() => {
    const round = step?.type === 'round' ? step.edges : []
    view?.choose({ faces: picks.face ? [picks.face.name] : [], edges: [...round, ...picks.edges] as [string, string][], step: step && step.type !== 'round' ? step.id : null, spot: picks.face?.frame ? picks.face.spot : null })
  }, [view, picks, step, solid])
  const at = step && 'at' in step && 'turn' in step ? step.at.join() : null
  useEffect(() => view?.holdAt(at ? (at.split(',').map(Number) as Point3) : null), [view, at, solid])

  const change = (next: Design, merge?: string) => {
    if (!tryChange(next, merge)) setProblem('That’s more than a design can hold, so it stays as it was')
  }
  const setStep = (next: Step, merge?: string) => change({ ...design, steps: design.steps.map((s) => (s.id === next.id ? next : s)) }, merge)
  const add = (...steps: Step[]) => {
    change({ ...design, steps: [...design.steps, ...steps] })
    setPicks(NONE)
    setChosen(steps.at(-1)!.id)
  }
  const id = (type: Step['type']) => nextId(type, design.steps.map((s) => s.id))
  const plain = { at: [0, 0, 0] as Point3, turn: [0, 0, 0] as Point3, how: 'add' as const }
  /** New shapes go on top of what's there, where they can be seen. */
  const onTop = () => {
    refit.current = true
    if (!solid) return plain
    const { low, high } = solid
    return { ...plain, at: [Math.round((low[0] + high[0]) / 2), Math.round((low[1] + high[1]) / 2), +high[2].toFixed(2)] as Point3 }
  }
  const shapes: [string, () => Step][] = [
    ['Box', () => ({ type: 'box', id: id('box'), size: [30, 20, 10], ...onTop() })],
    ['Cylinder', () => ({ type: 'cylinder', id: id('cylinder'), diameter: 20, height: 20, ...onTop() })],
    ['Cone', () => ({ type: 'cone', id: id('cone'), bottom: 20, top: 8, height: 20, ...onTop() })],
    ['Ball', () => ({ type: 'ball', id: id('ball'), diameter: 20, ...onTop() })],
    ['Gear', () => ({ type: 'gear', id: id('gear'), teeth: 20, module: 1.5, width: 6, bore: 5, ...onTop() })],
  ]
  const draw = (on: Plane) => {
    const s = id('sketch')
    setChoosingPlane(false)
    add({ type: 'sketch', id: s, on, sketch: { points: {}, curves: [], rules: [] } })
    setSketching(s)
  }
  const doneDrawing = () => {
    setSketching(null)
    if (!drawing) return
    if (!drawing.sketch.curves.length) {
      change({ ...design, steps: design.steps.filter((s) => s !== drawing) })
      return setChosen(null)
    }
    // Drawn for the first time, so it becomes something straight away.
    if (!design.steps.some((s) => (s.type === 'pull' || s.type === 'spin') && s.sketch === drawing.id)) add({ type: 'pull', id: id('pull'), sketch: drawing.id, distance: 10, through: false, how: 'add' })
    else setChosen(drawing.id)
  }
  const erase = (gone: Step) => {
    change({ ...design, steps: design.steps.filter((s) => s !== gone && !((s.type === 'pull' || s.type === 'spin') && s.sketch === gone.id)) })
    if (chosen === gone.id) setChosen(null)
  }

  const onPick = (picked: Picked | null, more: boolean) => {
    if (!picked) {
      setPicks(NONE)
      return setChosen(null)
    }
    if (picked.kind === 'edge') {
      if (step?.type === 'round') {
        const edges = step.edges.some((e) => sameEdge(e, picked.between)) ? step.edges.filter((e) => !sameEdge(e, picked.between)) : [...step.edges, picked.between]
        return edges.length ? setStep({ ...step, edges }) : undefined
      }
      const had = picks.edges.some((e) => sameEdge(e, picked.between))
      setChosen(null)
      return setPicks({ face: null, edges: had ? picks.edges.filter((e) => !sameEdge(e, picked.between)) : [...(more || picks.edges.length ? picks.edges : []), picked.between] })
    }
    if (step?.type === 'hole' && step.on === picked.name) return setStep({ ...step, at: [...step.at, spot(picked)] })
    setChosen(null)
    setPicks(picks.face?.name === picked.name ? NONE : { face: picked, edges: [] })
  }
  const moves = useRef(0)
  const onMove = (to: Point3, done: boolean) => {
    if (step && 'turn' in step && step.at.some((v, i) => v !== to[i])) setStep({ ...step, at: to }, `move ${moves.current}`)
    if (done) moves.current++
  }
  useEffect(() => {
    if (!view) return
    view.onPick = onPick
    view.onMove = onMove
  })

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (made || !space) return
      const typing = e.target instanceof Element && e.target.closest('input, select, textarea')
      const z = e.key.toLowerCase() === 'z'
      if ((e.ctrlKey || e.metaKey) && (z || e.key.toLowerCase() === 'y') && !typing) {
        e.preventDefault()
        ;(z && !e.shiftKey ? undo : redo)?.()
      } else if (drawing || typing) return
      else if ((e.key === 'Delete' || e.key === 'Backspace') && step) erase(step)
      else if (e.key === 'Escape') {
        setPicks(NONE)
        setChosen(null)
        setChoosingPlane(false)
      }
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  })

  const use = async () => {
    setWorking(true)
    setProblem(null)
    try {
      setMade(await job.current!.finish(design))
    } catch (e) {
      setProblem((e as Error).message)
    }
    setWorking(false)
  }

  if (made) {
    const used = uses.get(design.id) ?? { id: idFrom(design.name, bench.get().library), placed: { current: null } }
    uses.set(design.id, used)
    return <Using bench={bench} design={design} part={made} job={job.current!} used={used} onBack={() => setMade(null)} />
  }
  if (drawing) {
    const where = 'face' in drawing.on ? `On the ${faceText(design, drawing.on.face)}` : PLANES.find(([p]) => 'plane' in drawing.on && p === drawing.on.plane)![1]
    const ready = shown?.sketch
    return (
      <div className="workshop">
        {problem && <p className="import-error" role="alert">{problem}.</p>}
        {ready && <Sketching key={drawing.id} title={where} sketch={drawing.sketch} behind={ready.behind} space={space} onChange={(sketch, merge) => setStep({ ...drawing, sketch }, merge)} onDone={doneDrawing} />}
        {shown && !ready && <><p className="import-error" role="alert">{shown.problems[drawing.id] ?? 'This sketch has nowhere to be drawn'}.</p><button type="button" onClick={() => setSketching(null)}>Go back</button></>}
      </div>
    )
  }
  const extent = solid && solid.high.map((h, i) => `${+(h - solid.low[i]!).toFixed(1)}`)
  return (
    <div className="workshop">
      {space && createPortal(
        <>
          <BenchView onView={setView} />
          <div className="tool-bar">
            <button type="button" disabled={!undo} title="Ctrl+Z" onClick={() => undo?.()}>Undo</button>
            <button type="button" disabled={!redo} title="Ctrl+Shift+Z" onClick={() => redo?.()}>Redo</button>
            <button type="button" disabled={!solid} onClick={() => view?.fit()}>See it all</button>
          </div>
          <PickBar design={design} picks={picks} empty={!solid} step={step}
            onDraw={() => draw({ face: picks.face!.name })}
            onDrill={() => add({ type: 'hole', id: id('hole'), on: picks.face!.name, at: [spot(picks.face!)], diameter: 3.4, depth: null })}
            onRound={(shape) => add({ type: 'round', id: id('round'), edges: picks.edges, radius: 2, shape })} />
        </>, space)}
      <header className="editor-head">
        <input className="design-name" aria-label="Name" value={design.name} maxLength={60} onChange={(e) => change({ ...design, name: e.target.value || ' ' }, 'name')} />
        <button type="button" onClick={close}>Close</button>
      </header>
      {problem && <p className="import-error" role="alert">{problem}.</p>}
      {!kept && <p className="step-warning">This browser isn’t keeping your designs. Save this one as a file before you leave.</p>}

      <section className="adds" aria-label="Add to the shape">
        {shapes.map(([name, make]) => <button key={name} type="button" onClick={() => add(make())}>{name}</button>)}
        <button type="button" aria-expanded={choosingPlane} onClick={() => setChoosingPlane(!choosingPlane)}>Drawing</button>
        {choosingPlane && (
          <div className="planes">
            <p className="hint">Draw an outline, then pull it into a solid or spin it round. Which way up?</p>
            {PLANES.map(([p, name]) => <button key={p} type="button" onClick={() => draw({ plane: p, at: 0 })}>{name}</button>)}
          </div>
        )}
      </section>

      <ol className="steps">
        {design.steps.map((s) => (
          <li key={s.id} data-chosen={s.id === chosen || undefined} data-wrong={shown?.problems[s.id] ? true : undefined}>
            <button type="button" className="step-head" aria-expanded={s.id === chosen} onClick={() => (setPicks(NONE), setChosen(s.id === chosen ? null : s.id))} onDoubleClick={() => s.type === 'sketch' && setSketching(s.id)}>
              <strong>{titleOf(s)}</strong><span>{detailOf(s)}</span>
            </button>
            {shown?.problems[s.id] && <p className="step-problem" role="alert">Left out. {shown.problems[s.id]}.</p>}
            {s.id === chosen && (
              <>
                <StepFields design={design} step={s} onChange={setStep} onSketch={setSketching} />
                <div className="step-actions">
                  {s.type === 'pull' && <button type="button" className="link" onClick={() => setStep({ type: 'spin', id: s.id, sketch: s.sketch, about: 'y', degrees: 360, how: s.how })}>Spin it round instead</button>}
                  {s.type === 'spin' && <button type="button" className="link" onClick={() => setStep({ type: 'pull', id: s.id, sketch: s.sketch, distance: 10, through: false, how: s.how })}>Pull it straight instead</button>}
                  <button type="button" className="link" onClick={() => erase(s)}>Delete {titleOf(s).toLowerCase()}</button>
                </div>
              </>
            )}
          </li>
        ))}
        {!design.steps.length && <li className="hint">Add a shape above. Every step stays in this list, so you can come back and change it.</li>}
      </ol>

      <footer className="editor-foot">
        <label>Made of
          <select value={design.material} onChange={(e) => change({ ...design, material: e.target.value as Material })}>
            {Object.entries(MATERIALS).map(([m, { label }]) => <option key={m} value={m}>{label}</option>)}
          </select>
        </label>
        {solid && extent && <p>{extent.join(' × ')} mm, {weightText(solid.volume * 1e-9 * DENSITY[design.material].value)} if solid</p>}
        <button type="button" className="primary" disabled={!solid || working} onClick={() => void use()}>{working ? 'Working…' : 'Use it'}</button>
      </footer>
    </div>
  )
}

const spot = (face: Face) => face.at.map((v) => Math.round(v)) as [number, number]

function BenchView({ onView }: { onView: (view: Bench | null) => void }) {
  const host = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const b = new Bench(host.current!)
    onView(b)
    return () => {
      onView(null)
      b.dispose()
    }
  }, [onView])
  return <div className="stage-view" ref={host} />
}

/** What can be done with whatever was clicked, right under it. */
function PickBar({ design, picks, step, empty, onDraw, onDrill, onRound }: { design: Design; picks: Picks; step: Step | null; empty: boolean; onDraw: () => void; onDrill: () => void; onRound: (shape: 'round' | 'bevel') => void }) {
  const { face, edges } = picks
  if (empty) return null
  if (face) {
    const name = faceText(design, face.name)
    return (
      <div className="pick-bar">
        <p>{name[0]!.toUpperCase() + name.slice(1)}</p>
        {face.frame ? <><button type="button" onClick={onDraw}>Draw on it</button><button type="button" onClick={onDrill}>Drill here</button></> : <span>It’s curved, so there’s nothing flat to draw on</span>}
      </div>
    )
  }
  if (edges.length) {
    return (
      <div className="pick-bar">
        <p>{edges.length === 1 ? 'One edge' : `${edges.length} edges`}</p>
        <button type="button" onClick={() => onRound('round')}>Round</button><button type="button" onClick={() => onRound('bevel')}>Bevel</button>
      </div>
    )
  }
  return step ? null : <div className="pick-bar quiet"><p>Click a face to draw or drill on it, or an edge to round it</p></div>
}
