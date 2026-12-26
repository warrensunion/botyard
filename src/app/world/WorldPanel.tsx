// What stands around the robot: the task's own things, and anything a person adds.
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { weightText } from '../../cad/import/text.ts'
import { MATERIALS } from '../../cad/looks.ts'
import { assemble } from '../../core/assembly.ts'
import { boundsOf, stand } from '../../core/bounds.ts'
import type { Material, TaskFile, Vec3 } from '../../core/format.ts'
import { LIBRARY } from '../../parts/library.ts'
import { inside, robotAt, settle } from '../../sim/rest.ts'
import { NumberField } from '../NumberField.tsx'
import type { PanelProps } from '../panel.ts'
import { change, fromPart, kindOf, loosen, needed, plain, put, remake, remove, rename, resize, sizeOf, swap, tip, turn, weigh, type Kind, type Thing } from './things.ts'
import '../steps.css'
import './world.css'

const KINDS: [Kind, string][] = [['box', 'Box'], ['cylinder', 'Cylinder'], ['ball', 'Ball'], ['ramp', 'Ramp']]
const nameOf = (id: string) => id[0]!.toUpperCase() + id.slice(1).replaceAll('-', ' ')
const mm = (v: number) => +(v * 1000).toFixed(2)
const cm = (v: number) => +(v * 100).toFixed(2)

export default function WorldPanel({ bench, open }: PanelProps) {
  const { task, example, robot, library, time, playing } = useSyncExternalStore(bench.subscribe, bench.get)
  const [chosen, setChosen] = useState<string | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  useEffect(() => setProblem(null), [task])
  const atStart = time === 0 && !playing
  const thing = task.objects.find((o) => o.id === chosen) ?? null

  /** What each thing weighed while it could move, for when it's let go again. Every example has its own. */
  const all = useRef(new Map<typeof example, Map<string, Thing>>())
  if (!all.current.has(example)) all.current.set(example, new Map())
  const loose = all.current.get(example)!

  /** Stands everything up again after one thing changed. False if it can't be changed like that. */
  const set = (next: TaskFile, id: string, instead?: string): boolean => {
    const solids = robotAt(assemble(robot, library), next.start)
    const thing = next.objects.find((o) => o.id === id)
    // Something loose goes on top of the robot, but something fixed there would only throw it aside.
    if (thing && thing.mass === undefined && inside(thing, solids)) {
      setProblem(`The ${id.replaceAll('-', ' ')} would be inside the robot like that, so it stays as it was`)
      return false
    }
    setProblem(null)
    bench.setTask(settle(next, solids, { id, was: task, ...(instead ? { instead } : {}) }))
    return true
  }
  const edit = (id: string, next: Thing): boolean => {
    const o = task.objects.find((o) => o.id === id)!
    if (o.mass !== undefined && next.mass === undefined) loose.set(id, o)
    return set(change(task, id, next), id)
  }
  const add = (o: Thing | null) => {
    if (!o) return
    set(put(task, o), o.id)
    setChosen(o.id)
  }
  const move = (id: string, [dx, dy]: [number, number]): boolean => {
    const o = task.objects.find((o) => o.id === id)!
    return edit(id, { ...o, pos: [o.pos[0] + dx, o.pos[1] + dy, o.pos[2]] })
  }
  const latest = useRef(move)
  latest.current = move
  useEffect(() => {
    bench.arrange(open ? { chosen: thing?.id ?? null, movable: atStart, onChoose: setChosen, onMove: (id, by) => latest.current(id, by) } : null)
  }, [bench, open, thing?.id, atStart])
  useEffect(() => () => bench.arrange(null), [bench])

  const parts = [...library.values()].filter((p) => fromPart(p, task))
  const own = parts.filter((p) => !LIBRARY.has(p.id))
  return (
    <div className="world">
      <h2>What’s around the robot</h2>
      <p className="world-hint">{atStart ? 'Drag things about on the bench, or open one here to change it.' : 'Changing something here puts the robot back at the start.'}</p>
      {problem && <p className="import-error" role="alert">{problem}.</p>}
      <ul className="steps">
        {task.objects.map((o) => (
          <li key={o.id} data-chosen={o.id === chosen || undefined}>
            <button type="button" className="step-head" aria-expanded={o.id === chosen} onClick={() => setChosen(o.id === chosen ? null : o.id)}>
              <strong>{nameOf(o.id)}</strong><span>{o.mass === undefined ? 'fixed' : weightText(o.mass)}{needed(task, o.id) && ', in the task'}</span>
            </button>
            {o.id === chosen && <ThingFields task={task} thing={o} was={loose.get(o.id)} onChange={(next) => edit(o.id, next)}
              onRename={(name) => {
                const next = rename(task, o.id, name)
                const to = next.objects[task.objects.indexOf(o)]!.id
                const was = loose.get(o.id)
                if (was) loose.set(to, was)
                setChosen(to)
                bench.setTask(next)
              }}
              onSwap={(old) => set(swap(task, old, o.id), o.id, old)}
              onRemove={() => {
                setChosen(null)
                set(remove(task, o.id), o.id)
              }} />}
          </li>
        ))}
        {!task.objects.length && <li className="hint">Nothing but the floor.</li>}
      </ul>

      <section className="world-add">
        <h2>Add something</h2>
        <div>
          {KINDS.map(([kind, name]) => <button key={kind} type="button" onClick={() => add(plain(kind, task))}>{name}</button>)}
          <select aria-label="Add a part" value="" onChange={(e) => add(fromPart(library.get(e.target.value)!, task))}>
            <option value="" disabled>A part…</option>
            {own.length > 0 && <optgroup label="Yours">{own.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</optgroup>}
            <optgroup label="From the kit">{parts.filter((p) => !own.includes(p)).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</optgroup>
          </select>
        </div>
        {!own.length && <p>Make a shape in the Shapes tab, or bring one in with Import, and it will be in that list.</p>}
      </section>
      {task !== example.task && <button type="button" className="world-reset" onClick={() => (setChosen(null), bench.setTask(example.task))}>Put everything back</button>}
    </div>
  )
}

interface FieldProps { task: TaskFile; thing: Thing; was: Thing | undefined; onChange: (next: Thing) => void; onRename: (name: string) => void; onSwap: (old: string) => void; onRemove: () => void }

function ThingFields({ task, thing: o, was, onChange, onRename, onSwap, onRemove }: FieldProps) {
  const kind = kindOf(o)
  const size = sizeOf(o)
  const [sx, sy] = task.start.pos
  const resized = (at: number[], v: number) => stand(resize(o, size.map((s, i) => (at.includes(i) ? v / 1000 : s)) as Vec3), lift)
  const lift = boundsOf(o)[0][2]
  const canMove = o.mass !== undefined || (kind !== null && kind !== 'ramp') || was !== undefined
  const round = kind === 'ball' || kind === 'cylinder'
  const others = o.mass === undefined ? [] : task.objects.filter((t) => t !== o && t.mass !== undefined && needed(task, t.id))
  return (
    <div className="step-fields">
      <label className="choice"><span>Name</span><Name key={o.id} value={nameOf(o.id)} onChange={onRename} /></label>
      {round && <NumberField label="Diameter" value={mm(size[0])} min={2} max={1000} onChange={(v) => onChange(resized([0, 1], v))} />}
      {(kind === 'box' || kind === 'ramp') && <>
        <NumberField label={kind === 'ramp' ? 'Long' : 'Deep'} value={mm(size[0])} min={2} max={3000} onChange={(v) => onChange(resized([0], v))} />
        <NumberField label="Wide" value={mm(size[1])} min={2} max={3000} onChange={(v) => onChange(resized([1], v))} />
      </>}
      {kind && kind !== 'ball' && <NumberField label={kind === 'cylinder' ? 'Long' : 'High'} value={mm(size[2])} min={2} max={3000} onChange={(v) => onChange(resized([2], v))} />}
      {kind === 'ramp' && <p className="step-note">Slopes up at {((Math.atan2(size[2], size[0]) * 180) / Math.PI).toFixed(1)}°.</p>}
      {kind && (
        <label className="choice"><span>Made of</span>
          <select value={o.material ?? ''} onChange={(e) => onChange(remake(o, e.target.value as Material))}>
            {!o.material && <option value="" disabled>Not said</option>}
            {Object.entries(MATERIALS).map(([id, { label }]) => <option key={id} value={id}>{label}</option>)}
          </select>
        </label>
      )}
      {o.mass !== undefined && <NumberField label="Weight" unit="g" value={mm(o.mass)} min={0.1} max={50000} onChange={(v) => onChange(weigh(o, v / 1000))} />}
      {canMove && (
        <label className="tick"><input type="checkbox" checked={o.mass === undefined} onChange={(e) => onChange(e.target.checked ? weigh(o, null) : loosen(o, was))} />Fixed in place</label>
      )}
      <fieldset className="pair"><legend>Where it is, from where the robot starts</legend>
        <NumberField label="Forward" unit="cm" value={cm(o.pos[0] - sx)} min={-300} max={300} onChange={(v) => onChange({ ...o, pos: [sx + v / 100, o.pos[1], o.pos[2]] })} />
        <NumberField label="Left" unit="cm" value={cm(o.pos[1] - sy)} min={-300} max={300} onChange={(v) => onChange({ ...o, pos: [o.pos[0], sy + v / 100, o.pos[2]] })} />
      </fieldset>
      {o.mass === undefined && <NumberField label="Off the floor" unit="cm" value={cm(lift)} min={0} max={200} onChange={(v) => onChange(stand(o, v / 100))} />}
      <div className="turn-buttons">
        <button type="button" onClick={() => onChange(turn(o, 15))}>Turn left</button>
        <button type="button" onClick={() => onChange(turn(o, -15))}>Turn right</button>
        {kind !== 'ball' && kind !== 'ramp' && <button type="button" onClick={() => onChange(tip(o))}>Tip over</button>}
      </div>
      {others.map((t) => <button key={t.id} type="button" className="primary" onClick={() => onSwap(t.id)}>Use it instead of the {t.id.replaceAll('-', ' ')}</button>)}
      {needed(task, o.id) ? <p className="step-note">The task is about this one, so it has to stay.</p> : <button type="button" className="link" onClick={onRemove}>Take it away</button>}
    </div>
  )
}

/** Only takes effect when it's finished, because everything about the task follows the name. */
function Name({ value, onChange }: { value: string; onChange: (name: string) => void }) {
  const [draft, setDraft] = useState(value)
  const done = () => (draft.trim() && draft !== value ? onChange(draft) : setDraft(value))
  return <input value={draft} maxLength={40} onChange={(e) => setDraft(e.target.value)} onBlur={done} onKeyDown={(e) => e.key === 'Enter' && done()} />
}
