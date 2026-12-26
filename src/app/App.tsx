import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { Boundary } from './Boundary.tsx'
import { Editor } from './Editor.tsx'
import { EXAMPLES } from './examples.ts'
import { PANELS } from './panels.ts'
import { PartCard } from './PartCard.tsx'
import { Scope } from './Scope.tsx'
import { Session, type State } from './session.ts'
import { Stage } from './Stage.tsx'
import { Sure } from './Sure.tsx'
import { standIns } from './world/things.ts'

const RATES = [0.1, 0.25, 1]
const TABS = PANELS.map((p) => ({ ...p, Body: lazy(p.load) }))

export function App() {
  const [session, setSession] = useState<Session | null>(null)
  useEffect(() => {
    const s = new Session()
    setSession(s)
    return () => s.dispose()
  }, [])
  return session && <Workbench session={session} />
}

function Workbench({ session }: { session: Session }) {
  const state = useSyncExternalStore(session.subscribe, session.get)
  const [picked, setPicked] = useState<string | null>(null)
  const [tab, setTab] = useState('firmware')
  /** A panel loads when first opened, then stays, so its work isn't lost by looking elsewhere. */
  const [opened, setOpened] = useState<string[]>([])
  /** Panels that draw over the bench while they're open. */
  const [wide, setWide] = useState<string[]>([])
  const [space, setSpace] = useState<HTMLElement | null>(null)
  const covered = wide.includes(tab)
  const pick = useCallback((instance: string | null) => setPicked(instance), [])
  const board = state.robot.parts[state.example.board]
  const wants = useMemo(() => Object.fromEntries(TABS.map(({ id }) => [id, (wanted: boolean) => setWide((ids) => (ids.includes(id) === wanted ? ids : wanted ? [...ids, id] : ids.filter((i) => i !== id)))])), [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Keys belong to whatever covers the bench.
      if (covered) return
      if (e.target instanceof Element && e.target.closest('input, select, textarea, button, a, [contenteditable]')) return
      if (e.code === 'Space') {
        e.preventDefault()
        session.toggle()
      } else if (e.code === 'KeyR' && !e.ctrlKey && !e.metaKey) session.restart()
      else if (e.code === 'Escape') setPicked(null)
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [session, covered])

  return (
    <div className="app">
      <main className="left" data-covered={covered || undefined}>
        {covered && <div className="space" ref={setSpace}><h1>RoboRig</h1></div>}
        <div className="stage">
          <Stage session={session} picked={picked} onPick={pick} />
          <div className="masthead">
            <h1>RoboRig</h1>
            <nav aria-label="Examples">
              {EXAMPLES.map((e) => (
                <button key={e.id} type="button" aria-current={e.id === state.example.id ? 'page' : undefined} onClick={() => (setPicked(null), session.choose(e.id))}>{e.name}</button>
              ))}
            </nav>
            {session.changed && <Sure className="over" label="Start over" ask="Lose your changes?" about={`Put ${state.example.name} back how it came`} onSure={() => (setPicked(null), session.startOver())} />}
          </div>
          <Goals state={state} />
          {picked && state.robot.parts[picked] && <PartCard robot={state.robot} library={state.library} instance={picked} onSwap={(part) => session.swap(picked, part)} onClose={() => setPicked(null)} />}
          <Events state={state} />
        </div>
        <Transport session={session} state={state} />
        <Scope session={session} state={state} />
      </main>
      <div className="right">
        {TABS.length > 0 && (
          <nav className="tabs" aria-label="Panels">
            {[{ id: 'firmware', title: 'Firmware' }, ...TABS].map((t) => <button key={t.id} type="button" aria-pressed={t.id === tab} onClick={() => (setTab(t.id), setOpened((ids) => (ids.includes(t.id) ? ids : [...ids, t.id])))}>{t.title}</button>)}
          </nav>
        )}
        {TABS.map(({ id, title, Body }) => opened.includes(id) && (
          <section key={id} className="panel" aria-label={title} hidden={id !== tab}>
            <Boundary onBroken={() => wants[id]!(false)}><Suspense fallback={<p className="panel-empty">Loading…</p>}><Body bench={session} open={id === tab} space={id === tab ? space : null} onSpace={wants[id]!} /></Suspense></Boundary>
          </section>
        ))}
        <section className="firmware" aria-label="Firmware" hidden={tab !== 'firmware'}>
          <header className="code-head">
            <div>
              <h2>{state.robot.firmware[state.example.board]}</h2>
              <p>runs on the {board?.label ?? 'Arduino Uno'}</p>
            </div>
            <button type="button" className={state.sketch !== state.uploaded ? 'primary' : ''} disabled={state.build.state === 'building'} onClick={() => void session.upload()} title="Compile, put it on the chip and run (Ctrl+Enter)">
              {state.build.state === 'building' ? 'Compiling…' : 'Upload'}
            </button>
          </header>
          <Editor text={state.sketch} diagnostics={state.build.state === 'failed' ? state.build.diagnostics : NONE} onChange={(text) => session.edit(text)} onUpload={() => void session.upload()} />
          <BuildLine state={state} />
          <Serial session={session} text={state.serial} />
        </section>
      </div>
    </div>
  )
}

const NONE: never[] = []

function Goals({ state }: { state: State }) {
  const { goal, task } = state
  const swapped = standIns(state.example.task, task).map(([was, is]) => `the ${is.replaceAll('-', ' ')} instead of the ${was.replaceAll('-', ' ')}`)
  const verdict = goal?.outcome === 'passed' ? 'Done' : goal?.outcome === 'failed' ? 'Failed' : null
  return (
    <section className="card goals" aria-label="Task">
      <h2>{task.ask}</h2>
      {swapped.length > 0 && <p className="stand-in">With {new Intl.ListFormat('en').format(swapped)}.</p>}
      <ul>
        {goal ? goal.goals.map((g, i) => <li key={i} className={g.met ? 'met' : ''}><span>{g.detail}</span></li>)
          // Holds the space while the robot loads, so the card doesn't jump.
          : task.goals.map((_, i) => <li key={i} aria-hidden="true"><span>&nbsp;</span></li>)}
      </ul>
      {verdict && goal && (
        <p className={`verdict ${goal.outcome}`} role="status">
          <strong>{verdict}</strong> at {goal.time.toFixed(2)} s{goal.outcome === 'failed' && `: ${goal.reason.split(':')[0]!.toLowerCase()}`}
        </p>
      )}
    </section>
  )
}

/** The latest messages, with repeats counted instead of listed. */
function Events({ state }: { state: State }) {
  if (state.phase === 'failed') return <div className="events"><p className="fault" role="alert">{state.error}</p></div>
  const seen = new Map<string, { message: string; severity: string; source: string; time: number; count: number }>()
  for (const e of state.events) {
    const key = `${e.source} ${e.message.replace(/[\d.]+/g, '#')}`
    const before = seen.get(key)
    seen.delete(key)
    seen.set(key, { ...e, count: (before?.count ?? 0) + 1 })
  }
  const shown = [...seen.values()].slice(-3)
  if (!shown.length) return null
  return (
    <div className="events" aria-live="polite">
      {shown.map((e) => (
        <p key={e.source + e.message.replace(/[\d.]+/g, '#')} className={e.severity}>
          <time>{e.time.toFixed(2)} s</time>
          <span>{e.source !== 'sim' && !e.message.includes('Uno') ? `${state.robot.parts[e.source]?.label ?? e.source}: ` : ''}{e.message}</span>
          {e.count > 1 && <b>×{e.count}</b>}
        </p>
      ))}
    </div>
  )
}

function Transport({ session, state }: { session: Session; state: State }) {
  const { playing, phase, goal, speed, rate, seed, time } = state
  const over = goal !== null && goal.outcome !== 'running'
  const behind = playing && speed !== null && speed < rate * 0.93
  return (
    <div className="transport" role="group" aria-label="Run controls">
      <button type="button" className="primary run" disabled={phase !== 'ready'} onClick={() => session.toggle()} title="Space">
        {phase === 'loading' ? 'Loading…' : playing ? 'Pause' : over ? 'Run again' : 'Run'}
      </button>
      <button type="button" disabled={phase === 'loading'} onClick={() => session.restart()} title="R">Back to start</button>
      <output className="clock">{time.toFixed(2)} s</output>
      <div className="segments" role="group" aria-label="Speed">
        {RATES.map((r) => <button key={r} type="button" aria-pressed={r === rate} onClick={() => session.setRate(r)}>{r}×</button>)}
      </div>
      <p className={behind ? 'speed behind' : 'speed'} title="Simulated seconds per real second. If this computer can't keep up, time slows down. Nothing is skipped.">
        {speed === null ? '' : behind ? `Running at ${speed.toFixed(2)}×, as fast as this computer can` : rate === 1 ? 'Real time' : `${speed.toFixed(2)}×`}
      </p>
      <label className="seed" title="Shifts where things start. 0 is the standard layout.">
        Layout
        <input type="number" min={0} max={9999} value={seed} onChange={(e) => session.setSeed(e.target.valueAsNumber)} />
      </label>
    </div>
  )
}

function BuildLine({ state }: { state: State }) {
  const { build } = state
  const edited = state.sketch !== state.uploaded
  if (build.state === 'failed') return <p className="build failed" role="alert">{build.message}{build.diagnostics.filter((d) => d.line === null).map((d) => <span key={d.message}> {d.message}</span>)}</p>
  if (build.state === 'building') return <p className="build">Compiling with avr-gcc…</p>
  if (edited) return <p className="build">Edited. Upload to put it on the chip.</p>
  if (build.state === 'built') return <p className="build">On the chip: {build.flashBytes.toLocaleString('en')} of 32,256 bytes of flash, {build.ramBytes.toLocaleString('en')} of 2,048 of memory.</p>
  return <p className="build">On the chip, compiled with avr-gcc.</p>
}

function Serial({ session, text }: { session: Session; text: string }) {
  const out = useRef<HTMLPreElement>(null)
  const pinned = useRef(true)
  const [draft, setDraft] = useState('')
  useEffect(() => {
    if (pinned.current && out.current) out.current.scrollTop = out.current.scrollHeight
  }, [text])
  return (
    <section className="serial" aria-label="Serial monitor">
      <h2>Serial</h2>
      <pre ref={out} tabIndex={0} onScroll={(e) => (pinned.current = e.currentTarget.scrollHeight - e.currentTarget.scrollTop - e.currentTarget.clientHeight < 24)}>{text || <span className="empty">Whatever the robot prints with Serial.print shows up here.</span>}</pre>
      <form onSubmit={(e) => {
        e.preventDefault()
        if (draft) session.sendSerial(`${draft}\n`)
        setDraft('')
      }}>
        <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Send to the robot" aria-label="Send to the robot" />
        <button type="submit">Send</button>
      </form>
    </section>
  )
}
