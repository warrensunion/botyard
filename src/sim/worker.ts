// Runs the simulation off the page's thread, paced to the clock.
// If this computer can't keep up, simulated time slows down. Steps are never skipped.
import wasmUrl from '@mujoco/mujoco/mujoco.wasm?url'
import { libraryWith } from '../parts/library.ts'
import type { FromWorker, ToWorker } from './protocol.ts'
import { SAMPLE_SECONDS } from './protocol.ts'
import { PHYSICS_STEP, Simulation } from './simulation.ts'

const FRAME_MS = 16
/** Real time that may pile up as unsimulated before the clock gives up on catching up. */
const MAX_BEHIND_MS = 60
/** Keep going this long after the verdict, so the end is visible. */
const AFTER_VERDICT = 0.4
const STEPS_PER_SAMPLE = Math.round(SAMPLE_SECONDS / PHYSICS_STEP)

const send = (message: FromWorker, move: Transferable[] = []) => postMessage(message, { transfer: move })

let sim: Simulation | null = null
let run = 0
let rate = 1
let playing = false
let owed = 0
let lastTick = 0
let lastFrame = 0
let eventsSent = 0
let history: { real: number; simulated: number }[] = []
let low: number[] = []
let high: number[] = []
let rows: number[] = []

const yieldNow = new MessageChannel()
yieldNow.port1.onmessage = () => tick()

function widen(i: number, v: number): void {
  if (v < low[i]!) low[i] = v
  if (v > high[i]!) high[i] = v
}

/** Nothing was seen: low is still above high. */
const seen = (i: number) => low[i]! <= high[i]!

function sample(s: Simulation): void {
  s.probes.forEach((p, i) => widen(i, p.read()))
  if (s.steps % STEPS_PER_SAMPLE) return
  for (let i = 0; i < low.length; i++) rows.push(seen(i) ? low[i]! : NaN, seen(i) ? high[i]! : NaN)
  low.fill(Infinity)
  high.fill(-Infinity)
}

function poses(s: Simulation): Float32Array {
  const out = new Float32Array(s.physics.bodies.length * 7)
  s.physics.readPoses(out)
  return out
}

function frame(now: number): void {
  if (!sim) return
  lastFrame = now
  history.push({ real: now, simulated: sim.steps * PHYSICS_STEP })
  while (history.length > 2 && now - history[1]!.real > 1000) history.shift()
  const first = history[0]!
  const real = (now - first.real) / 1000
  const p = poses(sim)
  const samples = Float32Array.from(rows)
  rows = []
  send({
    type: 'frame', run, playing, poses: p, samples,
    time: sim.steps * PHYSICS_STEP,
    speed: playing && real > 0.3 ? (sim.steps * PHYSICS_STEP - first.simulated) / real : null,
    serial: sim.takeSerial(),
    events: sim.events.slice(eventsSent),
    goal: sim.goalReport,
  }, [p.buffer, samples.buffer])
  eventsSent = sim.events.length
}

function tick(): void {
  if (!playing || !sim) return
  let now = performance.now()
  owed += (now - lastTick) * rate
  lastTick = now
  const until = now + FRAME_MS
  try {
    while (owed >= PHYSICS_STEP * 1000 && now < until) {
      sim.step()
      sample(sim)
      owed -= PHYSICS_STEP * 1000
      now = performance.now()
    }
  } catch (error) {
    fail(error)
    return
  }
  owed = Math.min(owed, MAX_BEHIND_MS * rate)
  const { outcome, time } = sim.goalReport
  if (outcome !== 'running' && sim.steps * PHYSICS_STEP >= time + AFTER_VERDICT) playing = false
  if (!playing || now - lastFrame >= FRAME_MS - 1) frame(now)
  if (!playing) return
  if (owed >= PHYSICS_STEP * 1000) yieldNow.port2.postMessage(null)
  else setTimeout(tick, 4)
}

function play(): void {
  if (playing || !sim) return
  playing = true
  owed = 0
  history = []
  lastTick = performance.now()
  tick()
}

function fail(error: unknown): void {
  playing = false
  send({ type: 'failed', run, message: error instanceof Error ? error.message : String(error) })
}

async function load(m: Extract<ToWorker, { type: 'load' }>): Promise<void> {
  playing = false
  run = m.run
  sim?.dispose()
  sim = null
  try {
    const next = await Simulation.create({ robot: m.robot, task: m.task, library: libraryWith(m.custom), programs: m.programs, seed: m.seed, wasmUrl })
    // A newer load may have arrived while this one was starting.
    if (run !== m.run) return next.dispose()
    sim = next
  } catch (error) {
    if (run === m.run) fail(error)
    return
  }
  eventsSent = 0
  rows = []
  const { probes, wires } = sim
  low = [...probes, ...wires].map(() => Infinity)
  high = low.map(() => -Infinity)
  const fast = probes.flatMap((probe, i) => (probe.fast ? [i] : []))
  sim.onSlice = () => {
    for (const i of fast) widen(i, probes[i]!.read())
    // Every slice, or a wire that flickers faster than the physics steps would look steady.
    for (let i = 0; i < wires.length; i++) widen(probes.length + i, wires[i]!.volts())
  }
  const p = poses(sim)
  send({ type: 'ready', run, bodies: [...sim.physics.bodies], probes: sim.probes.map(({ id, label, unit, range, mark }) => ({ id, label, unit, range, ...(mark ? { mark } : {}) })), wires: wires.map((w) => [...w.pins]), task: sim.task, poses: p }, [p.buffer])
  frame(performance.now())
  if (m.play) play()
}

addEventListener('message', ({ data }: MessageEvent<ToWorker>) => {
  if (data.type === 'load') void load(data)
  else if (data.type === 'play') play()
  else if (data.type === 'pause') {
    playing = false
    frame(performance.now())
  } else if (data.type === 'rate') {
    rate = data.rate
    owed = 0
    history = []
  } else sim?.sendSerial(data.text)
})
