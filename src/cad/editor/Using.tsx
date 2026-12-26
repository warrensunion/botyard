// A finished shape: put it on the robot, or save it to print.
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { BenchApi } from '../../app/panel.ts'
import type { PartFile } from '../../core/format.ts'
import { Facts } from '../import/Facts.tsx'
import type { Imported } from '../import/import.ts'
import { Placing, type Memory } from '../import/Placing.tsx'
import { Preview } from '../import/preview.ts'
import { MATERIALS } from '../looks.ts'
import { makePart, twinOf } from '../make-part.ts'
import type { Design } from './design.ts'
import type { EditorJob } from './job.ts'
import { partFrom, standing } from './part.ts'

/** What this design is called in the library, and where it went, so changing the shape changes the one on the robot. */
export interface Used { id: string; placed: Memory }
interface Props { bench: BenchApi; design: Design; part: Imported; job: EditorJob; used: Used; onBack: () => void }

export function Using({ bench, design, part, job, used, onBack }: Props) {
  const host = useRef<HTMLDivElement>(null)
  const [preview, setPreview] = useState<Preview | null>(null)
  const [pieces, setPieces] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const { color, finish } = MATERIALS[design.material]
  const { name: robot } = useSyncExternalStore(bench.subscribe, bench.get).robot

  useEffect(() => {
    const p = new Preview(host.current!)
    setPreview(p)
    return () => p.dispose()
  }, [])
  useEffect(() => preview?.show(part, color, finish), [preview, part, color, finish])
  useEffect(() => preview?.showPieces(pieces), [preview, pieces, part])

  const [file, twin] = useMemo(() => {
    const whole = partFrom(design, part, used.id)
    // Whatever is on the robot is held by places marked on it before, so it keeps them. Every robot has its own.
    const marked = (p: PartFile): PartFile => ({ ...p, ports: bench.get().library.get(p.id)?.ports ?? [] })
    return [marked(makePart(whole)), marked(twinOf(whole))]
  }, [bench, design, part, used, robot])
  const features = useMemo(() => standing(part.features), [part])
  useEffect(() => bench.addPart(file, ...(bench.get().library.has(twin.id) ? [twin] : [])), [bench, file, twin])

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
      <Placing bench={bench} part={file} twin={twin} features={features} preview={preview} memory={used.placed} />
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
