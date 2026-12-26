// Asks where a part goes on the robot, by clicking its faces, and puts it there.
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import type { BenchApi } from '../../app/panel.ts'
import { assemble } from '../../core/assembly.ts'
import type { PartFile } from '../../core/format.ts'
import type { Features } from '../features.ts'
import { clashes } from './clash.ts'
import { bestWay, movable, otherJaw, placesOn, putOn, putPair, roomAt, takeOff, type Placed, type Way } from './mount.ts'
import { BASE_COLOR, HOLD_COLOR, samePick, type Picked, type Preview } from './preview.ts'

interface Choice { to: string; holds: string; base: Picked | null; face: Picked | null }
/** What's on the robot now: the part, and its mirror image if that went on too. */
interface On { placed: Placed[]; way: Way; through: string[] }
/** Where the part went on each robot, by the robot's name, so it can still be taken off after looking at another. */
export type Memory = Map<string, { choice: Choice; on: On; /** What the faces in `choice` were picked from. */ features: Features }>

interface Props {
  bench: BenchApi
  part: PartFile
  /** Its mirror image, for the other jaw of a gripper. */
  twin?: PartFile
  features: Features
  preview: Preview | null
  /** For a caller that takes this panel away and brings it back. */
  memory?: Memory
  onDone?: () => void
}

export function Placing(props: Props) {
  const { name } = useSyncExternalStore(props.bench.subscribe, props.bench.get).robot
  const own = useRef<Memory>(new Map())
  return <PlacingOn key={name} {...props} memory={props.memory ?? own.current} />
}

function PlacingOn({ bench, part, twin, features, preview, memory, onDone }: Props & { memory: Memory }) {
  const { robot, library, example } = useSyncExternalStore(bench.subscribe, bench.get)
  const [before] = useState(() => memory.get(robot.name))
  const [wanted, setWanted] = useState<Choice>({ to: '', holds: '', base: null, face: null, ...before?.choice, ...(before?.features === features ? {} : { base: null, face: null }) })
  const [asking, setAsking] = useState<'base' | 'face'>('base')
  const [placed, setPlaced] = useState<On | null>(before?.on ?? null)
  const [paired, setPaired] = useState((placed?.placed.length ?? 2) > 1)
  const [problem, setProblem] = useState<string | null>(null)

  // Starting over gives back a robot that never had this part, and another part can take its place.
  const on = placed?.placed.some((p) => [part.id, twin?.id].includes(robot.parts[p.instance]?.part)) ? placed : null
  const bare = on ? on.placed.reduceRight((r, p) => takeOff(r, p, example.robot), robot) : robot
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
  const put = (c: Choice, way?: Way, both = paired) => {
    const base = { spot: spot(c.base!), to: c.to }
    const held = c.holds ? { spot: spot(c.face!), instance: c.holds } : null
    try {
      const w = way ?? bestWay(bare, library, part, base, held)
      const one = putOn(bare, library, part, base, held, w)
      const pair = both && twin && !held && otherJaw(bare, library, c.to) ? putPair(bare, library, [part, twin], base, w) : null
      const next: On = { placed: pair?.placed ?? [one.placed], way: w, through: clashes(one.robot, new Map([...library, [one.part.id, one.part]]), one.placed.instance, c.holds || null) }
      memory.set(robot.name, { choice: c, on: next, features })
      setPlaced(next)
      bench.setRobot(pair?.robot ?? one.robot, ...(pair?.parts ?? [one.part]))
      setProblem(null)
    } catch (e) {
      setProblem((e as Error).message)
    }
  }
  const takeItOff = () => {
    try {
      assemble(bare, library)
    } catch (e) {
      return setProblem(`It can’t come off yet. ${(e as Error).message}`)
    }
    bench.setRobot(bare)
    memory.delete(robot.name)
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

  const pickBase = (pick: Picked) => {
    choose({ base: pick, ...(samePick(pick, choice.face) ? { face: null } : {}) })
    if (choice.holds && !choice.face) setAsking('face')
  }
  /** The biggest face it would stand on as it was drawn, which is out of sight and most often the one wanted. */
  const underside = features.faces.reduce((best, f, i) => (f.normal[2] < -0.99 && f.area > (features.faces[best]?.area ?? 0) ? i : best), -1)
  const below: Picked = { kind: 'face', index: underside }
  useEffect(() => {
    if (!preview) return
    preview.onPick = (pick) => {
      if (asking === 'face') choose({ face: pick, ...(samePick(pick, choice.base) ? { base: null } : {}) })
      else pickBase(pick)
    }
    preview.choose([
      ...(choice.base ? [{ pick: choice.base, color: BASE_COLOR }] : []),
      ...(choice.holds && choice.face ? [{ pick: choice.face, color: HOLD_COLOR }] : []),
    ])
  })

  const room = on ? roomAt(bare, library, choice.to) : [0, 0]
  const jaws = twin && !choice.holds && choice.to && otherJaw(bare, library, choice.to)
  const slide = (axis: 0 | 1, by: number) => on && put(choice, { ...on.way, slide: axis ? [on.way.slide[0], by] : [by, on.way.slide[1]] })
  return (
    <div className="import-form">
      <h2>Put {part.name} on the robot</h2>
      <label>Sits on
        <select value={choice.to} onChange={(e) => choose({ to: e.target.value })}>
          {places.map((p) => <option key={p.ref} value={p.ref}>{p.label}</option>)}
        </select>
      </label>
      <FaceButton color={BASE_COLOR} active={asking === 'base'} chosen={choice.base !== null} onClick={() => setAsking('base')} which="the face that sits there" say={on && !choice.base ? 'It’s on. Click another face to move it' : undefined}>
        {underside >= 0 && !samePick(choice.base, below) && <button type="button" className="link" onClick={() => pickBase(below)}>Use the underside</button>}
      </FaceButton>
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
      {jaws && (
        <label className="tick"><input type="checkbox" checked={paired} onChange={(e) => {
          setPaired(e.target.checked)
          if (on && ready(choice)) put(choice, on.way, e.target.checked)
        }} />Put its mirror image on the other jaw</label>
      )}
      {problem && <p className="import-error" role="alert">{problem}.</p>}
      {on && on.through.length > 0 && <p className="import-notes" role="status">It goes through {listed(on.through)}. Turn it, slide it, or pick another face to sit on.</p>}
      {on && ready(choice) && (
        <>
          <Turns label="Turn it" value={on.way.turn} onChange={(turn) => put(choice, { ...on.way, turn })} />
          {choice.holds && <Turns label="Turn what it holds" value={on.way.heldTurn} onChange={(heldTurn) => put(choice, { ...on.way, heldTurn })} />}
          {room[0]! > 0 && <Slide label="Along" room={room[0]!} value={on.way.slide[0]} onChange={(by) => slide(0, by)} />}
          {room[1]! > 0 && <Slide label="Across" room={room[1]!} value={on.way.slide[1]} onChange={(by) => slide(1, by)} />}
        </>
      )}
      <div className="import-buttons">
        {on ? <button type="button" onClick={takeItOff}>Take it off</button> : <button type="button" className="primary" disabled={!ready(choice)} onClick={() => put(choice)}>Put it on</button>}
        {onDone && <button type="button" onClick={onDone}>Import another</button>}
      </div>
    </div>
  )
}

const listed = (names: string[]) => new Intl.ListFormat('en').format(names.map((n) => `the ${n}`))

function FaceButton({ color, active, chosen, which, say, onClick, children }: { color: string; active: boolean; chosen: boolean; which: string; say?: string | undefined; onClick: () => void; children?: ReactNode }) {
  return (
    <div className="face-choice" data-more={children !== undefined || undefined}>
      <button type="button" className="face-button" aria-pressed={active} onClick={onClick}>
        <i style={{ borderColor: color, background: chosen ? color : undefined }} />
        <span>{say ?? (chosen ? `Got ${which}` : active ? `Click ${which}, or drag to turn it` : `Choose ${which}`)}</span>
      </button>
      {children}
    </div>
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
