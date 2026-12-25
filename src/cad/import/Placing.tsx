// Asks where a part goes on the robot, by clicking its faces, and puts it there.
import { useEffect, useState, useSyncExternalStore } from 'react'
import type { BenchApi } from '../../app/panel.ts'
import type { PartFile } from '../../core/format.ts'
import type { Features } from '../features.ts'
import { bestWay, movable, placesOn, putOn, roomAt, takeOff, type Placed, type Way } from './mount.ts'
import { BASE_COLOR, HOLD_COLOR, samePick, type Picked, type Preview } from './preview.ts'

interface Choice { to: string; holds: string; base: Picked | null; face: Picked | null }

export function Placing({ bench, part, features, preview, onDone }: { bench: BenchApi; part: PartFile; features: Features; preview: Preview | null; onDone: () => void }) {
  const { robot, library } = useSyncExternalStore(bench.subscribe, bench.get)
  const [wanted, setWanted] = useState<Choice>({ to: '', holds: '', base: null, face: null })
  const [asking, setAsking] = useState<'base' | 'face'>('base')
  const [placed, setPlaced] = useState<(Placed & { way: Way }) | null>(null)
  const [problem, setProblem] = useState<string | null>(null)

  // Another example on the bench is a robot that never had this part.
  const on = placed && robot.parts[placed.instance]?.part === part.id ? placed : null
  const bare = on ? takeOff(robot, on) : robot
  const holdable = movable(bare, library)
  /** The same choice, without anything this robot doesn't have. */
  const valid = (c: Choice): Choice => {
    const holds = holdable.some((m) => m.instance === c.holds) ? c.holds : ''
    const places = placesOn(bare, library, holds || null)
    return { ...c, holds, to: places.some((p) => p.ref === c.to) ? c.to : places[0]?.ref ?? '' }
  }
  const choice = valid(wanted)
  const places = placesOn(bare, library, choice.holds || null)
  const ready = (c: Choice) => c.to !== '' && c.base !== null && (c.holds === '' || c.face !== null)
  const spot = (p: Picked) => (p.kind === 'hole' ? features.holes : features.faces)[p.index]!

  /** Always starts from the robot without the part, so changing a choice never stacks up. */
  const put = (c: Choice, way?: Way) => {
    const base = { spot: spot(c.base!), to: c.to }
    const held = c.holds ? { spot: spot(c.face!), instance: c.holds } : null
    try {
      const w = way ?? bestWay(bare, library, part, base, held)
      const done = putOn(bare, library, part, base, held, w)
      bench.setRobot(done.robot, done.part)
      setPlaced({ ...done.placed, way: w })
      setProblem(null)
    } catch (e) {
      setProblem((e as Error).message)
    }
  }
  const takeItOff = () => {
    bench.setRobot(bare)
    setPlaced(null)
    setProblem(null)
  }
  const choose = (change: Partial<Choice>) => {
    const next = valid({ ...choice, ...change })
    setWanted(next)
    if (!on) return
    if (ready(next)) put(next)
    else takeItOff()
  }

  useEffect(() => {
    if (!preview) return
    preview.onPick = (pick) => {
      if (asking === 'face') return choose({ face: pick, ...(samePick(pick, choice.base) ? { base: null } : {}) })
      choose({ base: pick, ...(samePick(pick, choice.face) ? { face: null } : {}) })
      if (choice.holds && !choice.face) setAsking('face')
    }
    preview.choose([
      ...(choice.base ? [{ pick: choice.base, color: BASE_COLOR }] : []),
      ...(choice.holds && choice.face ? [{ pick: choice.face, color: HOLD_COLOR }] : []),
    ])
  })

  const room = on ? roomAt(bare, library, choice.to) : [0, 0]
  const slide = (axis: 0 | 1, by: number) => on && put(choice, { ...on.way, slide: axis ? [on.way.slide[0], by] : [by, on.way.slide[1]] })
  return (
    <div className="import-form">
      <h2>Put {part.name} on the robot</h2>
      <label>Sits on
        <select value={choice.to} onChange={(e) => choose({ to: e.target.value })}>
          {places.map((p) => <option key={p.ref} value={p.ref}>{p.label}</option>)}
        </select>
      </label>
      <FaceButton color={BASE_COLOR} active={asking === 'base'} chosen={choice.base !== null} onClick={() => setAsking('base')} which="the face that sits there" />
      <label>Holds
        <select value={choice.holds} onChange={(e) => {
          choose({ holds: e.target.value, face: null })
          setAsking(e.target.value && choice.base ? 'face' : 'base')
        }}>
          <option value="">Nothing</option>
          {holdable.map((m) => <option key={m.instance} value={m.instance}>{m.label}</option>)}
        </select>
      </label>
      {choice.holds && <FaceButton color={HOLD_COLOR} active={asking === 'face'} chosen={choice.face !== null} onClick={() => setAsking('face')} which="the face that holds it" />}
      {problem && <p className="import-error" role="alert">{problem}.</p>}
      {on && (
        <>
          <Turns label="Turn it" value={on.way.turn} onChange={(turn) => put(choice, { ...on.way, turn })} />
          {choice.holds && <Turns label="Turn what it holds" value={on.way.heldTurn} onChange={(heldTurn) => put(choice, { ...on.way, heldTurn })} />}
          {room[0]! > 0 && <Slide label="Along" room={room[0]!} value={on.way.slide[0]} onChange={(by) => slide(0, by)} />}
          {room[1]! > 0 && <Slide label="Across" room={room[1]!} value={on.way.slide[1]} onChange={(by) => slide(1, by)} />}
        </>
      )}
      <div className="import-buttons">
        {on ? <button type="button" onClick={takeItOff}>Take it off</button> : <button type="button" className="primary" disabled={!ready(choice)} onClick={() => put(choice)}>Put it on</button>}
        <button type="button" onClick={onDone}>Import another</button>
      </div>
    </div>
  )
}

function FaceButton({ color, active, chosen, which, onClick }: { color: string; active: boolean; chosen: boolean; which: string; onClick: () => void }) {
  return (
    <button type="button" className="face-button" aria-pressed={active} onClick={onClick}>
      <i style={{ borderColor: color, background: chosen ? color : undefined }} />
      <span>{chosen ? `Got ${which}` : active ? `Click ${which}, in the picture above. Drag to turn it` : `Choose ${which}`}</span>
    </button>
  )
}

function Turns({ label, value, onChange }: { label: string; value: number; onChange: (turn: number) => void }) {
  return (
    <div className="turns">
      <span>{label}</span>
      <div className="segments" role="group" aria-label={label}>
        {[0, 90, 180, 270].map((t) => <button key={t} type="button" aria-pressed={t === value} onClick={() => onChange(t)}>{t}°</button>)}
      </div>
    </div>
  )
}

function Slide({ label, room, value, onChange }: { label: string; room: number; value: number; onChange: (metres: number) => void }) {
  const [now, setNow] = useState(value)
  useEffect(() => setNow(value), [value])
  // The robot is only rebuilt once the slider is let go.
  const settle = () => now !== value && onChange(now)
  return (
    <label className="slide">{label}
      <input type="range" min={-room} max={room} step={0.001} value={now} onChange={(e) => setNow(Number(e.target.value))} onPointerUp={settle} onKeyUp={settle} onBlur={settle} />
      <output>{Math.round(now * 1000)} mm</output>
    </label>
  )
}
