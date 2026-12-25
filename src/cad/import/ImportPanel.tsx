import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import sampleUrl from '../../../examples/parts/sensor-bracket.step?url'
import type { PanelProps } from '../../app/panel.ts'
import type { Material, PartFile, Shape } from '../../core/format.ts'
import { toDataUrl, writeGlb } from '../glb.ts'
import { makePart } from '../make-part.ts'
import { Facts } from './Facts.tsx'
import type { Imported, Opened } from './import.ts'
import { ImportJob } from './job.ts'
import { Placing } from './Placing.tsx'
import { Preview } from './preview.ts'
import { sizeText } from './text.ts'
import { Units } from './Units.tsx'
import './import.css'

const MATERIALS: Record<Material, { label: string; color: string; finish: Shape['finish'] }> = {
  pla: { label: 'PLA, 3D printed', color: '#d9804a', finish: 'plastic' },
  aluminium: { label: 'Aluminium', color: '#b9bec4', finish: 'metal' },
  steel: { label: 'Steel', color: '#8d949b', finish: 'metal' },
  acrylic: { label: 'Acrylic', color: '#9fc7d6', finish: 'acrylic' },
  wood: { label: 'Wood', color: '#c49a6c', finish: 'plastic' },
  rubber: { label: 'Rubber', color: '#2d2f31', finish: 'rubber' },
}

/** A part that's in the library, and what it was made from. */
interface Mine { file: PartFile; from: Imported; made: Material }

type Stage =
  | { at: 'start'; error?: string }
  | { at: 'reading'; name: string }
  | { at: 'units'; opened: Opened }
  | { at: 'check'; opened: Opened; metres: number; part: Imported }
  | { at: 'mine'; id: string }

const nameFrom = (file: string) => {
  const words = file.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim().slice(0, 60)
  return words ? words[0]!.toUpperCase() + words.slice(1) : 'My part'
}

export default function ImportPanel({ bench }: PanelProps) {
  const { library } = useSyncExternalStore(bench.subscribe, bench.get)
  const [stage, setStage] = useState<Stage>({ at: 'start' })
  const [mine, setMine] = useState<Mine[]>([])
  const [name, setName] = useState('')
  const [made, setMade] = useState<Material>('pla')
  const [keepSmall, setKeepSmall] = useState(false)
  const [refining, setRefining] = useState(false)
  const [showPieces, setShowPieces] = useState(false)
  const [over, setOver] = useState(false)
  const job = useRef<ImportJob | null>(null)
  const host = useRef<HTMLDivElement>(null)
  const [preview, setPreview] = useState<Preview | null>(null)

  const [problem, setProblem] = useState<string | null>(null)

  const stop = useCallback(() => {
    job.current?.stop()
    job.current = null
    // Its answer will never come now.
    setRefining(false)
  }, [])
  useEffect(() => stop, [stop])

  const needsView = stage.at === 'units' || stage.at === 'check' || stage.at === 'mine'
  useEffect(() => {
    if (!needsView || !host.current) return
    const p = new Preview(host.current)
    setPreview(p)
    return () => {
      p.dispose()
      setPreview(null)
    }
  }, [needsView])

  // A file dropped just outside the panel would otherwise make the browser leave the page to show it.
  useEffect(() => {
    const ignore = (e: DragEvent) => e.preventDefault()
    addEventListener('dragover', ignore)
    addEventListener('drop', ignore)
    return () => {
      removeEventListener('dragover', ignore)
      removeEventListener('drop', ignore)
    }
  }, [])

  const goTo = (next: Stage) => {
    setShowPieces(false)
    setProblem(null)
    setStage(next)
  }
  /** Runs one step of an import and shows what went wrong if it fails, unless another file has taken over meanwhile. */
  const attempt = async (own: ImportJob, step: () => Promise<Stage>) => {
    try {
      const next = await step()
      if (job.current === own) setStage(next)
    } catch (e) {
      if (job.current !== own) return
      stop()
      goTo({ at: 'start', error: (e as Error).message })
    }
  }
  const finish = async (own: ImportJob, opened: Opened, metres: number, keep: boolean): Promise<Stage> => (
    { at: 'check', opened, metres, part: await own.finish(metres, keep ? { smallest: 0 } : {}) }
  )

  const open = (name: string, get: () => Promise<File>) => {
    stop()
    const own = (job.current = new ImportJob())
    setKeepSmall(false)
    setName(nameFrom(name))
    goTo({ at: 'reading', name })
    void attempt(own, async () => {
      const opened = await own.open(await get())
      return opened.metresPerUnit === null ? { at: 'units', opened } : finish(own, opened, opened.metresPerUnit, false)
    })
  }
  const openFile = (file: File) => open(file.name, async () => file)
  const trySample = () => open('sensor-bracket.step', async () => {
    const answer = await fetch(sampleUrl).catch(() => null)
    if (!answer?.ok) throw new Error('The sample didn’t load. Check your connection and try again')
    return new File([await answer.blob()], 'sensor-bracket.step')
  })
  const toStart = () => {
    stop()
    goTo({ at: 'start' })
  }
  const keepHoles = (keep: boolean) => {
    const own = job.current
    if (!own || stage.at !== 'check') return
    setKeepSmall(keep)
    setRefining(true)
    void attempt(own, () => finish(own, stage.opened, stage.metres, keep)).finally(() => job.current === own && setRefining(false))
  }

  const shown: Mine | undefined = stage.at === 'mine' ? mine.find((m) => m.file.id === stage.id) : undefined
  const part = stage.at === 'check' ? stage.part : shown?.from
  const material = shown?.made ?? made
  useEffect(() => {
    if (part) preview?.show(part, MATERIALS[material].color, MATERIALS[material].finish)
  }, [preview, part, material])
  useEffect(() => preview?.showPieces(showPieces), [preview, showPieces, part])

  const add = () => {
    if (stage.at !== 'check') return
    const { surface, mass, collision, extent } = stage.part
    const plain = name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
    const wanted = /^[a-z]/.test(plain) ? plain : `part${plain && `-${plain}`}`
    let id = wanted
    for (let n = 2; library.has(id); n++) id = `${wanted}-${n}`
    const { color, finish: surfaceFinish } = MATERIALS[made]
    let file: PartFile
    try {
      file = makePart({
        id, name: name.trim() || 'My part', material: made, mass, surface, hulls: collision.hulls, simple: collision.simple,
        display: toDataUrl(writeGlb(surface)), color, finish: surfaceFinish,
        summary: `Imported ${stage.opened.kind.toUpperCase()} file, ${sizeText(extent)}`,
      })
      bench.addPart(file)
    } catch (e) {
      console.error(e)
      return setProblem('botyard couldn’t make a part out of this one. Try exporting it again with less detail')
    }
    setMine((all) => [...all, { file, from: stage.part, made }])
    stop()
    setStage({ at: 'mine', id })
  }

  const dropping = {
    onDragOver: (e: React.DragEvent) => {
      e.preventDefault()
      setOver(true)
    },
    onDragLeave: () => setOver(false),
    onDrop: (e: React.DragEvent) => {
      e.preventDefault()
      setOver(false)
      const file = e.dataTransfer.files[0]
      if (file) openFile(file)
    },
  }

  return (
    <div className="import" {...dropping} data-over={over || undefined}>
      {stage.at === 'start' && (
        <>
          {stage.error && <p className="import-error" role="alert">{stage.error}.</p>}
          <div className="import-drop">
            <h2>Drop a CAD file here</h2>
            <p>STEP, STL, 3MF or GLB, up to 50 MB. It stays on this computer.</p>
            <FileButton onFile={openFile} />
          </div>
          {mine.length === 0
            ? <p className="import-hint">Nothing to hand? <button type="button" className="link" onClick={trySample}>Try the sample bracket</button></p>
            : (
              <section className="my-parts">
                <h2>Your parts</h2>
                <ul>{mine.map(({ file, from }) => <li key={file.id}><button type="button" onClick={() => goTo({ at: 'mine', id: file.id })}><strong>{file.name}</strong><span>{sizeText(from.extent)}</span></button></li>)}</ul>
                <p>They’re gone when the page is reloaded.</p>
              </section>
            )}
        </>
      )}
      {stage.at === 'reading' && <Reading key={stage.name} name={stage.name} onCancel={toStart} />}
      {stage.at === 'units' && preview && (
        <Units opened={stage.opened} preview={preview} onCancel={toStart} onChoose={(metres) => {
          const own = job.current
          if (own) void attempt(own, () => finish(own, stage.opened, metres, false))
        }} />
      )}

      {needsView && <div className="import-view" ref={host} hidden={stage.at === 'units'} />}
      {stage.at === 'check' && <Facts part={stage.part} material={made} pieces={showPieces} onPieces={setShowPieces} />}
      {stage.at === 'check' && (
        <form className="import-form" onSubmit={(e) => {
          e.preventDefault()
          add()
        }}>
          <label>Name<input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} /></label>
          <label>Made of
            <select value={made} onChange={(e) => setMade(e.target.value as Material)}>
              {Object.entries(MATERIALS).map(([id, m]) => <option key={id} value={id}>{m.label}</option>)}
            </select>
          </label>
          {(stage.part.collision.filled.length > 0 || keepSmall) && (
            <label className="tick"><input type="checkbox" checked={keepSmall} disabled={refining} onChange={(e) => keepHoles(e.target.checked)} />Keep holes under 6 mm open. Slower to simulate, and only needed if something thin goes through them.</label>
          )}
          {problem && <p className="import-error" role="alert">{problem}.</p>}
          <div className="import-buttons">
            <button type="submit" className="primary" disabled={refining}>{refining ? 'Working…' : 'Add to my parts'}</button>
            <button type="button" onClick={toStart}>Cancel</button>
          </div>
        </form>
      )}
      {/* Every part's own choices are kept, so each stays mounted. */}
      {mine.map((m) => (
        <div key={m.file.id} hidden={m !== shown}>
          <Placing bench={bench} part={m.file} features={m.from.features} preview={m === shown ? preview : null} onDone={toStart} />
        </div>
      ))}
    </div>
  )
}

function FileButton({ onFile }: { onFile: (file: File) => void }) {
  const input = useRef<HTMLInputElement>(null)
  return (
    <>
      <button type="button" className="primary" onClick={() => input.current?.click()}>Choose a file</button>
      <input ref={input} type="file" hidden aria-label="CAD file" accept=".step,.stp,.stl,.3mf,.glb" onChange={(e) => {
        const file = e.target.files?.[0]
        // So choosing the same file again, once it has been fixed, still counts.
        e.target.value = ''
        if (file) onFile(file)
      }} />
    </>
  )
}

function Reading({ name, onCancel }: { name: string; onCancel: () => void }) {
  const [seconds, setSeconds] = useState(0)
  useEffect(() => {
    const id = setInterval(() => setSeconds((s) => s + 1), 1000)
    return () => clearInterval(id)
  }, [])
  return (
    <div className="import-drop" role="status">
      <h2>Reading {name}</h2>
      <p>{seconds < 3 ? 'Working out its weight and shape.' : `${seconds} seconds so far. Detailed files take a while.`}</p>
      <button type="button" onClick={onCancel}>Cancel</button>
    </div>
  )
}
