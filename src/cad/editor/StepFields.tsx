// The numbers behind one step.
import type { Design, Point, Step } from './design.ts'
import { FEWEST } from './gear.ts'
import { NumberField } from '../../app/NumberField.tsx'
import { faceText } from './words.ts'

interface Props { design: Design; step: Step; onChange: (step: Step, merge: string) => void; onSketch: (id: string) => void }

const AXES = ['x', 'y', 'z'] as const

export function StepFields({ design, step, onChange, onSketch }: Props) {
  /** Changes to one number count as one thing to undo. */
  const set = (key: string, change: object) => onChange({ ...step, ...change } as Step, `${step.id} ${key}`)
  const size = (label: string, key: string, value: number, more: { min?: number; max?: number; step?: number; unit?: string; whole?: boolean } = {}) => (
    <NumberField key={key} label={label} value={value} min={0.01} {...more} onChange={(v) => set(key, { [key]: v })} />
  )
  const sketch = 'sketch' in step && typeof step.sketch === 'string' ? design.steps.find((s) => s.id === step.sketch) : undefined
  return (
    <div className="step-fields">
      {step.type === 'box' && ['Wide', 'Deep', 'High'].map((label, i) => <NumberField key={label} label={label} value={step.size[i]!} min={0.01} onChange={(v) => set(`size ${i}`, { size: step.size.map((s, j) => (j === i ? v : s)) })} />)}
      {step.type === 'cylinder' && [size('Diameter', 'diameter', step.diameter), size('Height', 'height', step.height)]}
      {step.type === 'cone' && [size('Bottom', 'bottom', step.bottom), size('Top', 'top', step.top, { min: 0 }), size('Height', 'height', step.height)]}
      {step.type === 'ball' && size('Diameter', 'diameter', step.diameter)}
      {step.type === 'gear' && <>
        {size('Teeth', 'teeth', step.teeth, { min: 6, max: 200, unit: '', whole: true })}
        {size('Tooth size', 'module', step.module, { min: 0.2, max: 20, step: 0.1 })}
        {size('Width', 'width', step.width)}
        {size('Bore', 'bore', step.bore, { min: 0 })}
        <p className="step-note">Meshes with any gear whose teeth are the same size. Their middles go ({step.teeth} + the other’s teeth) × {+(step.module / 2).toFixed(3)} mm apart.</p>
        {step.teeth < FEWEST && <p className="step-warning">Under {FEWEST} teeth, the other gear digs into the roots. It will turn roughly and wear. Use {FEWEST} or more if you can.</p>}
      </>}
      {step.type === 'sketch' && <button type="button" onClick={() => onSketch(step.id)}>Change the drawing</button>}
      {step.type === 'pull' && <>
        {!step.through && <NumberField label="Distance" value={step.distance} onChange={(v) => Math.abs(v) >= 0.01 && set('distance', { distance: v })} />}
        <label className="tick"><input type="checkbox" checked={step.through} onChange={(e) => set('through', { through: e.target.checked })} />All the way through</label>
        {!step.through && <p className="step-note">A minus sign goes the other way, into the shape.</p>}
      </>}
      {step.type === 'spin' && <>
        <label className="choice"><span>Round</span>
          <select value={step.about} onChange={(e) => set('about', { about: e.target.value })}>
            <option value="y">the upright line</option>
            <option value="x">the level line</option>
            {sketch?.type === 'sketch' && sketch.sketch.curves.filter((c) => c.type === 'line').map((c) => <option key={c.id} value={c.id}>{c.id.replace('-', ' ')}{c.guide ? ', a guide' : ''}</option>)}
          </select>
        </label>
        {size('Turn', 'degrees', step.degrees, { min: 1, max: 360, step: 15, unit: '°' })}
      </>}
      {sketch && <button type="button" onClick={() => onSketch(sketch.id)}>Change the drawing</button>}
      {step.type === 'hole' && <>
        <p className="step-note">On the {faceText(design, step.on)}. Click that face to add another.</p>
        {size('Diameter', 'diameter', step.diameter, { step: 0.1 })}
        <label className="tick"><input type="checkbox" checked={step.depth === null} onChange={(e) => set('through', { depth: e.target.checked ? null : 5 })} />All the way through</label>
        {step.depth !== null && size('Depth', 'depth', step.depth)}
        <ul className="hole-list">
          {step.at.map((p, i) => (
            <li key={i}>
              {[0, 1].map((axis) => <NumberField key={axis} label={axis ? 'y' : 'x'} value={p[axis]!} onChange={(v) => set(`at ${i} ${axis}`, { at: step.at.map((q, j) => (j === i ? (axis ? [q[0], v] : [v, q[1]]) as Point : q)) })} />)}
              <button type="button" className="plain" aria-label={`Remove hole ${i + 1}`} disabled={step.at.length === 1} onClick={() => set(`less ${i}`, { at: step.at.filter((_, j) => j !== i) })}>×</button>
            </li>
          ))}
        </ul>
      </>}
      {step.type === 'round' && <>
        <Segments label="Shape" value={step.shape} options={[['round', 'Round'], ['bevel', 'Bevel']]} onChange={(shape) => set('shape', { shape })} />
        {size(step.shape === 'round' ? 'Radius' : 'Size', 'radius', step.radius, { step: 0.5 })}
        <p className="step-note">{step.edges.length === 1 ? 'One edge' : `${step.edges.length} edges`}. Click another edge to add it, or one of these to leave it out.</p>
      </>}
      {'at' in step && 'turn' in step && <>
        <fieldset><legend>Where its underside is</legend>{AXES.map((a, i) => <NumberField key={a} label={a} value={step.at[i]!} onChange={(v) => set(`at ${i}`, { at: step.at.map((p, j) => (j === i ? v : p)) })} />)}</fieldset>
        <fieldset><legend>Turned about</legend>{AXES.map((a, i) => <NumberField key={a} label={a} unit="°" step={15} value={step.turn[i]!} onChange={(v) => set(`turn ${i}`, { turn: step.turn.map((p, j) => (j === i ? v : p)) })} />)}</fieldset>
      </>}
      {'how' in step && design.steps[0] !== step && <Segments label="It should" value={step.how} options={[['add', 'Add'], ['cut', 'Cut'], ['keep', 'Keep the overlap']]} onChange={(how) => set('how', { how })} />}
    </div>
  )
}

function Segments<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="choice"><span>{label}</span>
      <div className="segments" role="group" aria-label={label}>{options.map(([id, name]) => <button key={id} type="button" aria-pressed={id === value} onClick={() => onChange(id)}>{name}</button>)}</div>
    </div>
  )
}
