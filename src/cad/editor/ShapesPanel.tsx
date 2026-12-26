import { useEffect, useRef, useState } from 'react'
import type { PanelProps } from '../../app/panel.ts'
import { Sure } from '../../app/Sure.tsx'
import { Design } from './design.ts'
import { forgetDesign, ownCopy, savedDesigns } from './saved.ts'
import { STARTS } from './starts.ts'
import type { Used } from './Using.tsx'
import { Workshop } from './Workshop.tsx'
import '../import/import.css'
import '../../app/steps.css'
import './editor.css'

export default function ShapesPanel({ bench, space, onSpace }: PanelProps) {
  const [open, setOpen] = useState<Design | null>(null)
  const [saved, setSaved] = useState(savedDesigns)
  const [problem, setProblem] = useState<string | null>(null)
  /** Where each design went on the robot, for when it's opened again. */
  const uses = useRef(new Map<string, Used>())
  useEffect(() => onSpace(open !== null), [onSpace, open])
  useEffect(() => {
    // Another tab saved something.
    const refresh = () => setSaved(savedDesigns())
    addEventListener('storage', refresh)
    return () => removeEventListener('storage', refresh)
  }, [])

  const begin = (design: Design) => {
    setProblem(null)
    setOpen(design)
  }
  /** Made from something, so a second bracket doesn't replace the first, or a friend's design one of yours. */
  const copy = (design: Design) => begin(ownCopy(design))
  const read = async (file: File) => {
    const design = Design.safeParse(file.size > BIGGEST ? null : await file.text().then(JSON.parse).catch(() => null))
    if (design.success) copy(design.data)
    else setProblem(`${file.name} isn’t a RoboRig design, or it was changed by hand and no longer makes sense. To bring in a CAD file, use the Import tab`)
  }

  if (open) {
    return <Workshop key={open.id} bench={bench} first={open} uses={uses.current} space={space} onSpace={onSpace} onClose={() => {
      setSaved(savedDesigns())
      setOpen(null)
    }} />
  }
  return (
    <div className="workshop">
      {problem && <p className="import-error" role="alert">{problem}.</p>}
      <section className="starts">
        <h2>Make a shape</h2>
        <p>Start from one of these and change it, or begin with nothing.</p>
        <ul>
          {STARTS.map((s) => <li key={s.name}><button type="button" onClick={() => copy(s.design)}><strong>{s.name}</strong><span>{s.about}</span></button></li>)}
          <li><button type="button" onClick={() => copy(EMPTY)}><strong>Nothing yet</strong><span>An empty mat</span></button></li>
        </ul>
      </section>
      {saved.length > 0 && (
        <section className="my-parts">
          <h2>Your designs</h2>
          <ul>
            {saved.map((d) => (
              <li key={d.id} className="saved">
                <button type="button" onClick={() => begin(d)}><strong>{d.name}</strong><span>{d.steps.length === 1 ? '1 step' : `${d.steps.length} steps`}</span></button>
                <Sure label="×" ask="Delete?" about={`Delete ${d.name}`} onSure={() => {
                  forgetDesign(d.id)
                  uses.current.delete(d.id)
                  setSaved(savedDesigns())
                }} />
              </li>
            ))}
          </ul>
          <p>Kept in this browser. Save one as a file to keep it for good.</p>
        </section>
      )}
      <label className="file-link">Open a design file<input type="file" accept=".json" onChange={(e) => {
        const file = e.target.files?.[0]
        e.target.value = ''
        if (file) void read(file)
      }} /></label>
    </div>
  )
}

/** Far bigger than any design can be. */
const BIGGEST = 5e6
const EMPTY = Design.parse({ format: 'roborig.design/1', units: 'mm', id: 'my-shape', name: 'My shape', steps: [] })
