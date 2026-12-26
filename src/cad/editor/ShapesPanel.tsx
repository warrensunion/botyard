import { useEffect, useState } from 'react'
import type { PanelProps } from '../../app/panel.ts'
import { idFrom } from '../looks.ts'
import { Design } from './design.ts'
import { forgetDesign, savedDesigns } from './history.ts'
import { STARTS } from './starts.ts'
import { Workshop } from './Workshop.tsx'
import '../import/import.css'
import '../../app/steps.css'
import './editor.css'

export default function ShapesPanel({ bench, space, onSpace }: PanelProps) {
  const [open, setOpen] = useState<Design | null>(null)
  const [saved, setSaved] = useState(savedDesigns)
  const [problem, setProblem] = useState<string | null>(null)
  useEffect(() => onSpace(open !== null), [onSpace, open])

  const begin = (design: Design) => {
    setProblem(null)
    setOpen(design)
  }
  /** A copy with an id of its own, so making a second bracket doesn't replace the first. */
  const copy = (design: Design) => begin({ ...design, id: idFrom(design.name, { has: (id) => saved.some((d) => d.id === id) }) })
  const read = async (file: File) => {
    const design = Design.safeParse(await file.text().then(JSON.parse).catch(() => null))
    if (design.success) begin(design.data)
    else setProblem(`${file.name} isn’t a RoboRig design, or it was changed by hand and no longer makes sense. To bring in a CAD file, use the Import tab`)
  }

  if (open) {
    return <Workshop key={open.id} bench={bench} first={open} space={space} onSpace={onSpace} onClose={() => {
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
                <Forget name={d.name} onForget={() => {
                  forgetDesign(d.id)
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

const EMPTY = Design.parse({ format: 'roborig.design/1', units: 'mm', id: 'my-shape', name: 'My shape', steps: [] })

/** There's no way back from this, so it asks once more in place. */
function Forget({ name, onForget }: { name: string; onForget: () => void }) {
  const [sure, setSure] = useState(false)
  useEffect(() => {
    if (!sure) return
    const id = setTimeout(() => setSure(false), 4000)
    return () => clearTimeout(id)
  }, [sure])
  return <button type="button" className={sure ? 'sure' : 'plain'} aria-label={sure ? `Delete ${name} for good` : `Delete ${name}`} onClick={() => (sure ? onForget() : setSure(true))}>{sure ? 'Delete?' : '×'}</button>
}
