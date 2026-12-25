import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { FromWorker, ToWorker } from '../sim/protocol.ts'
import { EXAMPLES } from './examples.ts'
import { Session } from './session.ts'

/** Stands in for the simulation's worker: keeps what it was sent, and says what the test tells it to. */
class FakeWorker {
  static last: FakeWorker
  sent: ToWorker[] = []
  onmessage: ((e: { data: FromWorker }) => void) | null = null
  constructor() {
    FakeWorker.last = this
  }
  postMessage(m: ToWorker) {
    this.sent.push(m)
  }
  terminate() {}
  get load() {
    return this.sent.findLast((m) => m.type === 'load')!
  }
  passes() {
    const { run, task } = this.load
    this.onmessage!({ data: { type: 'ready', run, bodies: [], probes: [], wires: [], task, poses: new Float32Array() } })
    this.onmessage!({ data: { type: 'frame', run, time: 3, playing: false, speed: null, poses: new Float32Array(), samples: new Float32Array(), serial: '', events: [], goal: { outcome: 'passed', time: 3, reason: '', goals: [] } } })
  }
}
const compiler = (result: object) => vi.fn(async () => new Response(JSON.stringify(result), { headers: { 'content-type': 'application/json' } }))
const blink = ':00000001FF\n'

beforeEach(() => {
  vi.stubGlobal('Worker', FakeWorker)
  vi.stubGlobal('location', new URL('http://localhost/'))
})
afterEach(() => vi.unstubAllGlobals())

describe('what panels can do to the bench', () => {
  it('lists the examples in order, each with its own task', () => {
    expect(EXAMPLES.map((e) => e.id).slice(0, 2)).toEqual(['wall-stopper', 'brown-out'])
  })

  it('never shows an old verdict for a new run', () => {
    const s = new Session()
    FakeWorker.last.passes()
    expect(s.get().goal?.outcome).toBe('passed')
    s.setSeed(4)
    expect(s.get().goal).toBeNull()
    expect(FakeWorker.last.load.seed).toBe(4)
  })

  it('says how an upload went, and gives two askers one answer', async () => {
    const s = new Session()
    const fetch = compiler({ ok: true, hex: blink, flashBytes: 10, ramBytes: 1 })
    vi.stubGlobal('fetch', fetch)
    const both = await Promise.all([s.upload(), s.upload()])
    expect(both).toEqual([{ state: 'built', flashBytes: 10, ramBytes: 1 }, { state: 'built', flashBytes: 10, ramBytes: 1 }])
    expect(fetch).toHaveBeenCalledTimes(1)
    vi.stubGlobal('fetch', compiler({ ok: false, diagnostics: [{ line: 2, column: 1, message: 'no' }], output: '' }))
    expect(await s.upload()).toMatchObject({ state: 'failed', diagnostics: [{ line: 2 }] })
  })

  it('opens a whole setup without a compiler, as a recording must', () => {
    const s = new Session()
    const { robot, task, board } = EXAMPLES[1]!
    s.open({ robot, task: { ...task, id: 'other' }, board, sketch: '// mine', hex: blink })
    expect(FakeWorker.last.load).toMatchObject({ play: false, robot, task: { id: 'other' }, programs: { [board]: new Uint8Array() } })
    expect(s.get()).toMatchObject({ sketch: '// mine', uploaded: '// mine', build: { state: 'shipped' }, goal: null })
  })
})
