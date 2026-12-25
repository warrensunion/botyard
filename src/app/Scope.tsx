// Live graphs, stacked like a logic analyser with one shared time axis.
import { useEffect, useMemo, useRef } from 'react'
import type { RobotFile } from '../core/format.ts'
import type { ProbeInfo } from '../sim/protocol.ts'
import { SAMPLE_SECONDS } from '../sim/protocol.ts'
import type { Session, State } from './session.ts'
import type { Traces } from './traces.ts'

const WINDOW = 4
const AXIS = 18
/** Readings that would only add clutter here. */
const HIDDEN = new Set(['torque', 'running', 'aim'])
const ORDER = ['rail', 'volts', 'amps', 'speed', 'angle', 'distance']
/** Currents out of a battery or supply. They are the sum of what is already shown. */
const SOURCES = new Set(['Battery current', 'Supply current'])
const SINGLE: Record<string, string> = { rail: '#cc3f3f', volts: '#a0522d', distance: '#7a55b3' }
const PAIR = ['#c77f0a', '#2f6fb8', '#3c8a5b', '#7a55b3']

interface Trace { index: number; probe: ProbeInfo; color: string; name: string }
interface Lane { key: string; label: string; unit: string; range: [number, number]; mark?: ProbeInfo['mark']; share: number; traces: Trace[] }

function lanesFor(probes: ProbeInfo[], robot: RobotFile): Lane[] {
  const lanes = new Map<string, Lane>()
  probes.forEach((probe, index) => {
    const [instance, reading] = probe.id.split('.') as [string, string]
    if (HIDDEN.has(reading) || SOURCES.has(probe.label)) return
    const key = `${reading} ${probe.unit}`
    const lane = lanes.get(key) ?? { key, label: probe.label, unit: probe.unit, range: probe.range, mark: probe.mark, share: probe.mark ? 1.7 : 1, traces: [] }
    lane.range = [Math.min(lane.range[0], probe.range[0]), Math.max(lane.range[1], probe.range[1])]
    // Servos and plain motors together are all motors.
    if (!probe.label.startsWith('Servo')) lane.label = probe.label
    lane.traces.push({ index, probe, color: '', name: robot.parts[instance]?.label ?? instance })
    lanes.set(key, lane)
  })
  // Four readings take two lines under the heading.
  for (const lane of lanes.values()) if (lane.traces.length > 2) lane.share = 1.7
  for (const lane of lanes.values()) lane.traces.forEach((t, i) => (t.color = lane.traces.length > 1 ? PAIR[i % PAIR.length]! : SINGLE[lane.key.split(' ')[0]!] ?? '#1f5b50'))
  const rank = (l: Lane) => (ORDER.indexOf(l.key.split(' ')[0]!) + 100) % 100
  return [...lanes.values()].sort((a, b) => rank(a) - rank(b))
}

const heading = ({ label, unit, traces }: Lane) =>
  traces.length < 2 ? label : `${label.startsWith('Servo') ? label : `Motor ${label.toLowerCase().replace('shaft ', '')}`}, ${unit}`

/** Two or more traces share a lane, so their unit goes in the heading instead of after each value. */
function show(value: number | null, unit: string, bare: boolean): string {
  if (value === null || !Number.isFinite(value)) return '–'
  const digits = unit === 'V' || unit === 'A' ? 2 : 1
  const text = (unit === 'm' ? value * 100 : value).toFixed(digits).replace(/^-(0\.?0*)$/, '$1')
  return bare ? text : `${text} ${unit === 'm' ? 'cm' : unit}`
}

function draw(canvas: HTMLCanvasElement, lanes: Lane[], traces: Traces, resetting: number): void {
  const ratio = Math.min(devicePixelRatio, 2)
  const [w, h] = [canvas.clientWidth, canvas.clientHeight]
  if (!w || !h) return
  if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) {
    canvas.width = Math.round(w * ratio)
    canvas.height = Math.round(h * ratio)
  }
  const g = canvas.getContext('2d')!
  g.setTransform(ratio, 0, 0, ratio, 0, 0)
  g.clearRect(0, 0, w, h)
  const end = Math.max(WINDOW, traces.seconds)
  const start = end - WINDOW
  const x = (t: number) => ((t - start) / WINDOW) * w
  const body = h - AXIS
  const from = Math.max(traces.first, Math.floor(start / SAMPLE_SECONDS))

  // Red wherever the chip was held in reset.
  if (resetting >= 0) {
    g.fillStyle = 'rgba(204, 63, 63, 0.13)'
    for (let s = from; s < traces.count; s++) if (traces.low(s, resetting) < 1) g.fillRect(x(s * SAMPLE_SECONDS), 0, (SAMPLE_SECONDS / WINDOW) * w + 0.6, body)
  }
  g.fillStyle = '#5c6966'
  g.font = '500 9.5px "Martian Mono Variable", monospace'
  g.textBaseline = 'middle'
  for (let t = Math.ceil(start * 2) / 2; t <= end; t += 0.5) {
    const whole = Number.isInteger(t)
    g.fillStyle = whole ? 'rgba(20, 40, 36, 0.13)' : 'rgba(20, 40, 36, 0.06)'
    g.fillRect(Math.round(x(t)), 0, 1, body)
    if (!whole) continue
    g.fillStyle = '#5c6966'
    g.textAlign = x(t) < 12 ? 'left' : x(t) > w - 14 ? 'right' : 'center'
    g.fillText(`${t} s`, x(t), body + AXIS / 2 + 1)
  }

  const shares = lanes.reduce((sum, lane) => sum + lane.share, 0)
  let next = 0
  lanes.forEach((lane) => {
    const top = next
    const height = (body * lane.share) / shares
    next += height
    const [min, max] = lane.range
    const pad = 5
    const y = (v: number) => top + height - pad - ((Math.min(max, Math.max(min, v)) - min) / (max - min)) * (height - 2 * pad)
    g.fillStyle = 'rgba(20, 40, 36, 0.16)'
    g.fillRect(0, Math.round(top + height) - 1, w, 1)
    if (min < 0) {
      g.fillStyle = 'rgba(20, 40, 36, 0.14)'
      g.fillRect(0, Math.round(y(0)), w, 1)
    }
    if (lane.mark) {
      g.strokeStyle = 'rgba(204, 63, 63, 0.75)'
      g.setLineDash([4, 4])
      g.beginPath()
      g.moveTo(0, y(lane.mark.value))
      g.lineTo(w, y(lane.mark.value))
      g.stroke()
      g.setLineDash([])
      g.fillStyle = '#b03030'
      g.textAlign = 'right'
      g.fillText(lane.mark.label, w - 8, y(lane.mark.value) + 8)
    }
    lane.traces.forEach((t, order) => {
      // The first of a pair is drawn wider, so it still shows when the two readings match.
      const weight = lane.traces.length > 1 && order === 0 ? 4 : 1.5
      // Each pixel column spans the lowest to the highest reading in it.
      g.fillStyle = t.color
      const sampleAt = (px: number) => Math.floor((start + (px / w) * WINDOW) / SAMPLE_SECONDS)
      let last: [number, number] | null = null
      for (let px = Math.max(0, Math.floor(x(from * SAMPLE_SECONDS))); px < w; px++) {
        const a = sampleAt(px)
        const b = Math.max(a + 1, sampleAt(px + 1))
        if (a < from) continue
        if (a >= traces.count) break
        let low = Infinity
        let high = -Infinity
        for (let s = a; s < Math.min(b, traces.count); s++) {
          low = Math.min(low, traces.low(s, t.index))
          high = Math.max(high, traces.high(s, t.index))
        }
        let [y0, y1] = [y(high), y(low)]
        // Join to the previous column so steps draw as unbroken lines.
        if (last) [y0, y1] = [Math.min(y0, last[1]), Math.max(y1, last[0])]
        last = [y(high), y(low)]
        g.fillRect(px, y0 - weight / 2, 1.25, y1 - y0 + weight)
      }
    })
  })
}

export function Scope({ session, state }: { session: Session; state: State }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const { traces, robot } = state
  const lanes = useMemo(() => lanesFor(traces.probes, robot), [traces, robot])

  useEffect(() => {
    const resetting = traces.probes.findIndex((p) => p.id.endsWith('.running'))
    let queued = 0
    const paint = () => {
      queued = 0
      if (canvas.current && lanes.length) draw(canvas.current, lanes, traces, resetting)
    }
    const queue = () => (queued ||= requestAnimationFrame(paint))
    session.drawHooks.add(queue)
    const resized = new ResizeObserver(queue)
    resized.observe(canvas.current!)
    void document.fonts.ready.then(queue)
    queue()
    return () => {
      session.drawHooks.delete(queue)
      resized.disconnect()
      cancelAnimationFrame(queued)
    }
  }, [session, traces, lanes])

  return (
    <section className="scope" aria-label="Live measurements">
      <ul className="lanes" style={{ paddingBottom: AXIS, gridTemplateRows: lanes.map((l) => `minmax(0, ${l.share}fr)`).join(' ') }}>
        {lanes.map((lane) => (
          <li key={lane.key}>
            <span className="lane-name">{heading(lane)}</span>
            {lane.traces.map((t) => (
              <span key={t.probe.id} className="lane-value" title={t.name} style={{ color: t.color }}>
                {show(traces.latest(t.index), lane.unit, lane.traces.length > 1)}
              </span>
            ))}
          </li>
        ))}
      </ul>
      <canvas ref={canvas} aria-hidden="true" />
    </section>
  )
}
