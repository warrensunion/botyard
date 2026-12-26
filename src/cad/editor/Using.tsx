// A finished shape: put it on the robot, or save it to print.
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { BenchApi } from '../../app/panel.ts'
import type { PartFile } from '../../core/format.ts'
import { toDataUrl, writeGlb } from '../glb.ts'
import { Facts } from '../import/Facts.tsx'
import type { Imported } from '../import/import.ts'
import { Placing } from '../import/Placing.tsx'
import { Preview } from '../import/preview.ts'
import { sizeText } from '../import/text.ts'
import { MATERIALS, idFrom } from '../looks.ts'
import { makePart } from '../make-part.ts'
import type { Design } from './design.ts'
import type { EditorJob } from './job.ts'

interface Props { bench: BenchApi; design: Design; part: Imported; job: EditorJob; onBack: () => void }

export function Using({ bench, design, part, job, onBack }: Props) {
  const { library } = useSyncExternalStore(bench.subscribe, bench.get)
  const host = useRef<HTMLDivElement>(null)
  const [preview, setPreview] = useState<Preview | null>(null)
  const [pieces, setPieces] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const { color, finish } = MATERIALS[design.material]

  useEffect(() => {
    const p = new Preview(host.current!)
    setPreview(p)
    return () => p.dispose()
  }, [])
  useEffect(() => preview?.show(part, color, finish), [preview, part, color, finish])
  useEffect(() => preview?.showPieces(pieces), [preview, pieces, part])

  // The library changes when this is added to it, which mustn't give it another name.
  const taken = useRef(library)
  const file = useMemo((): PartFile => makePart({
    id: idFrom(design.name, taken.current), name: design.name.trim() || 'My shape', material: design.material, mass: part.mass, surface: part.surface,
    hulls: part.collision.hulls, simple: part.collision.simple, display: toDataUrl(writeGlb(part.surface)), color, finish, summary: `Made in the Shapes tab, ${sizeText(part.extent)}`,
  }), [design, part, color, finish])
  useEffect(() => bench.addPart(file), [bench, file])

  const save = async (kind: 'step' | 'stl' | 'design') => {
    setProblem(null)
    try {
      const bytes = kind === 'design' ? new TextEncoder().encode(JSON.stringify(design, null, 1)) : await job.export(design, kind)
      download(`${file.id}.${kind === 'design' ? 'roborig.json' : kind}`, bytes)
    } catch (e) {
      setProblem((e as Error).message)
    }
  }
  return (
    <div className="workshop">
      <header className="editor-head"><h2>{design.name}</h2><button type="button" onClick={onBack}>Change the shape</button></header>
      <div className="import-view" ref={host} />
      <Facts part={part} material={design.material} pieces={pieces} onPieces={setPieces} />
      {problem && <p className="import-error" role="alert">{problem}.</p>}
      <Placing bench={bench} part={file} features={part.features} preview={preview} />
      <section className="saves">
        <h2>Save it</h2>
        <div className="import-buttons">
          <button type="button" onClick={() => void save('stl')}>STL, to print</button>
          <button type="button" onClick={() => void save('step')}>STEP, for CAD</button>
          <button type="button" onClick={() => void save('design')}>Design, to change later</button>
        </div>
      </section>
    </div>
  )
}

function download(name: string, bytes: Uint8Array): void {
  const url = URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>]))
  const a = Object.assign(document.createElement('a'), { href: url, download: name })
  a.click()
  URL.revokeObjectURL(url)
}
