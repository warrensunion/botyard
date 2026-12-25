import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { inflateSync } from 'node:zlib'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { checkout } from '../../../tests/ai-checkout.ts'
import { haveToolchain } from '../../../tests/bench.ts'
import { TOOLS, type ToolName } from '../tools.ts'
import { Lab } from './lab.ts'
import { HEIGHT, WIDTH } from './picture.ts'
import { sealFiles, type Seal } from './seal.ts'
import { BLANK, readSetup } from './setup.ts'

/** Stands in for the real check, which would refuse to score while someone is working on the simulator. */
const open: Seal = { commit: 'abcdef0123', hashes: { task: 't1' }, problem: () => null }
const lab = (sketch?: string, example = 'examples/wall-stopper') => new Lab({ setup: readSetup(example, sketch), seal: open })
const no = (text: string | RegExp) => ({ ok: false, text: typeof text === 'string' ? expect.stringContaining(text) : expect.stringMatching(text) })

describe('before anything has run', () => {
  it('every tool turns down bad input in words, and none throws', async () => {
    const l = lab()
    const bad: [ToolName, unknown, string][] = [
      ['read_build', { extra: 1 }, 'extra'],
      ['list_pins', {}, 'board'],
      ['list_pins', { board: 'mega' }, 'The boards are: uno'],
      ['write_firmware', { board: 'uno' }, 'source'],
      ['write_firmware', { board: 'mega', source: '' }, 'The boards are: uno'],
      ['write_firmware', { board: 'uno', source: 'x', baseHash: 'stale' }, 'has changed since stale'],
      ['compile', { board: 'mega' }, 'The boards are: uno'],
      ['run', { seconds: 999 }, 'seconds'],
      ['run', { seed: 1.5 }, 'seed'],
      ['run', {}, 'Compile first'],
      ['read_telemetry', { runId: 'run-1', channels: [] }, 'channels'],
      ['read_telemetry', { runId: 'run-1', channels: ['uno.rail'] }, 'Call run first'],
      ['read_serial', { runId: 'run-1' }, 'Call run first'],
      ['camera_frame', { runId: 'run-1', time: 0, view: 'front' }, 'view'],
      ['camera_frame', { runId: 'run-1', time: 0 }, 'Call run first'],
      ['check_goal', {}, 'Call run first'],
      ['check_goal', { trials: 51 }, 'trials'],
      ['check_goal', { trials: 2 }, 'Compile first'],
      ['check_goal', { runId: 'run-1', trials: 2 }, 'not both'],
    ]
    for (const [name, input, says] of bad) expect(await l.call(name, input), `${name} ${JSON.stringify(input)}`).toMatchObject(no(says))
    expect(await l.call('constructor' as ToolName, {})).toMatchObject(no('The tools are: read_build'))
  })

  it('describes the job, the wiring and what the robot can sense', async () => {
    const { ok, text } = await lab(BLANK).call('read_build', {})
    expect(ok).toBe(true)
    expect(text).toContain('Drive forward and stop before you hit the wall.')
    expect(text).toContain('the gap between the robot and the wall is 5 to 30 cm')
    expect(text).toContain('- uno.D9 = driver.STBY')
    expect(text).toContain('stall amps 1.5 [1.5 A at 6 V, measured]')
    expect(text).toContain('* sensor.distance')
    expect(text.match(/^\* /gm)).toHaveLength(1)
    expect(text.endsWith(BLANK)).toBe(true)
  })

  it('stays short, even for the arm', async () => {
    const { text } = await lab(BLANK, 'examples/pick-up-wood').call('read_build', {})
    expect(text).toContain('- shoulder.horn turns about [0, 1, 0], -79° to 79°')
    expect(text.length).toBeLessThan(10_000)
  })

  it('lists what each pin can do and where it goes', async () => {
    const { text } = await lab().call('list_pins', { board: 'uno' })
    expect(text).toMatch(/^D5: digital; PWM.*Wired to driver.PWMA$/m)
    expect(text).toMatch(/^D3: .*Not wired$/m)
  })

  it('shows the sketch as it is now', async () => {
    const l = lab()
    expect((await l.call('read_build', {})).text).toContain('const int TRIG')
    await l.call('write_firmware', { board: 'uno', source: 'void setup() {}' })
    expect((await l.call('read_build', {})).text).toMatch(/hash \w+:\nvoid setup\(\) \{\}/)
  })

  it.runIf(haveToolchain)('gives compile errors with their lines', async () => {
    const l = lab('void setup() {\n  digitalWrit(9, HIGH);\n}\nvoid loop() {}\n')
    expect(await l.call('compile', { board: 'uno' })).toMatchObject(no(/^line 2: .*digitalWrit/))
    expect(await lab('#include "C:/secret.txt"\nvoid setup() {}').call('compile', { board: 'uno' })).toMatchObject(no('line 1'))
  })

  it.runIf(haveToolchain)('never loads a program for a sketch that has moved on', async () => {
    const l = lab()
    const compiling = l.call('compile', { board: 'uno' })
    await l.call('write_firmware', { board: 'uno', source: 'void setup() {} void loop() {}' })
    expect(await compiling).toMatchObject(no('changed while'))
    expect(await l.call('run', {})).toMatchObject(no('Compile first'))
  })
})

describe.runIf(haveToolchain)('after a run of the example', () => {
  const l = lab()
  let report = ''
  beforeAll(async () => {
    expect((await l.call('compile', { board: 'uno' })).ok).toBe(true)
    report = (await l.call('run', { seed: 1 })).text
  })
  afterAll(() => l.dispose())

  it('puts the verdict and events before the numbers, and stays short', () => {
    expect(report).toMatch(/^run-1, seed 1: PASSED at 3\.\d\d s/)
    const [events, table] = [report.indexOf('Started moving'), report.indexOf('Lowest / mean / highest')]
    expect(events).toBeGreaterThan(0)
    expect(table).toBeGreaterThan(events)
    expect(report).toMatch(/robot: Stopped \d+\.\d cm ahead of its start\. \d+\.\d cm from the wall/)
    expect(report).toContain('* sensor.distance')
    expect(report).toContain('Scored with commit abcdef0: task t1')
    expect(report.length).toBeLessThan(3000)
  })

  it('answers about a run that exists, and says which do for one that does not', async () => {
    for (const [name, input] of [['read_telemetry', { channels: ['uno.rail'] }], ['read_serial', {}], ['camera_frame', { time: 0 }], ['check_goal', {}]] as [ToolName, object][]) {
      expect(await l.call(name, { runId: 'run-1', ...input }), name).toMatchObject({ ok: true })
      expect(await l.call(name, { runId: 'run-9', ...input }), name).toMatchObject(no('The runs are: run-1'))
    }
  })

  it('reads telemetry that agrees with physics', async () => {
    const stats = await l.call('read_telemetry', { runId: 'run-1', channels: ['uno.rail', 'uno.D5', 'sensor.distance'], from: 1, to: 1.5 })
    const rows = stats.text.split('\n').filter((line) => /^\d/.test(line))
    expect(rows).toHaveLength(10)
    // At cruise the sketch writes 170 of 255, so the pin is high two thirds of the time.
    const [low, mean, high] = rows[2]!.split(' | ')[2]!.split(' / ').map(Number)
    expect(low).toBe(0)
    expect(high).toBeCloseTo(5, 1)
    expect(mean).toBeCloseTo((5 * 170) / 255, 1)
    const series = await l.call('read_telemetry', { runId: 'run-1', channels: ['uno.rail'], as: 'series' })
    expect(series.text.split('\n').filter((line) => /^\d/.test(line))).toHaveLength(60)
  })

  it('turns down channels and times that are not there', async () => {
    expect(await l.call('read_telemetry', { runId: 'run-1', channels: ['uno.rail', 'uno.volts'] })).toMatchObject(no(/"uno.volts"\. The probes are: .*uno\.rail/))
    expect(await l.call('read_telemetry', { runId: 'run-1', channels: ['uno.rail'], from: 20 })).toMatchObject(no('lasted'))
    expect(await l.call('read_telemetry', { runId: 'run-1', channels: ['uno.rail'], from: 2, to: 1 })).toMatchObject(no('"to" after "from"'))
    expect(await l.call('read_serial', { runId: 'run-1', from: 20 })).toMatchObject(no('lasted'))
    expect(await l.call('camera_frame', { runId: 'run-1', time: 20 })).toMatchObject(no('nothing to see'))
    expect(await l.call('camera_frame', { runId: 'run-1', time: 1, view: 'gripper' })).toMatchObject(no('no gripper'))
  })

  it('reads whole lines of serial with their times', async () => {
    const all = (await l.call('read_serial', { runId: 'run-1' })).text.split('\n')
    expect(all[0]).toMatch(/^0\.\d\d s {2}ready$/)
    for (const line of all.slice(1)) expect(line).toMatch(/^\d\.\d\d s {2}distance \d+\.\d cm, speed \d+$/)
    expect((await l.call('read_serial', { runId: 'run-1', contains: 'ready' })).text.split('\n')).toHaveLength(1)
    expect((await l.call('read_serial', { runId: 'run-1', contains: 'nope' })).text).toContain('none with "nope"')
  })

  it('draws a picture that has the wall in it', async () => {
    const { png } = await l.call('camera_frame', { runId: 'run-1', time: 1, view: 'top' })
    const file = Buffer.from(png!, 'base64')
    expect(file.subarray(1, 4).toString()).toBe('PNG')
    const length = file.readUInt32BE(33)
    const rows = inflateSync(file.subarray(41, 41 + length))
    expect(rows).toHaveLength(HEIGHT * (WIDTH * 3 + 1))
    // Seen from above, the wall's pale top runs down the right-hand side and nothing like it is on the left.
    const pale = (x: number) => {
      let count = 0
      for (let y = 0; y < HEIGHT; y++) {
        const [r, , b] = rows.subarray(y * (WIDTH * 3 + 1) + 1 + x * 3)
        count += +(r! > 200 && r! - b! > 30)
      }
      return count
    }
    const columns = Array.from({ length: WIDTH }, (_, x) => pale(x))
    expect(columns.findLastIndex((n) => n > HEIGHT / 2)).toBeGreaterThan(WIDTH * 0.75)
    expect(columns.slice(0, WIDTH / 4).every((n) => n < HEIGHT / 4)).toBe(true)
  })

  it('says a run that was cut short is not finished', async () => {
    expect((await l.call('run', { seconds: 0.5, seed: 0 })).text).toMatch(/^run-2, seed 0: NOT FINISHED/)
    expect((await l.call('check_goal', {})).text).toMatch(/^run-2, seed 0: NOT FINISHED/)
  })

  it('counts passes over many layouts, with how sure that makes us', async () => {
    const progress: string[] = []
    const { ok, text } = await l.call('check_goal', { trials: 3 }, (message) => progress.push(message))
    expect(ok).toBe(true)
    expect(text).toMatch(/^3 of 3 passed\. The true rate is between 29% and 100%/)
    expect(progress.at(-1)).toBe('3 of 3 layouts done, 3 passed')
  })

  it('stops when asked, without a score', async () => {
    const stop = new AbortController()
    const running = l.call('run', { seed: 5 }, () => stop.abort(), stop.signal)
    expect(await running).toMatchObject(no('Stopped'))
    expect(await l.call('check_goal', { trials: 2 }, undefined, AbortSignal.abort())).toMatchObject(no('Stopped'))
  })
})

describe.runIf(haveToolchain)('when something goes wrong on the robot', () => {
  it('says that an empty sketch did nothing', async () => {
    const l = lab(BLANK)
    await l.call('compile', { board: 'uno' })
    const { text } = await l.call('run', { seconds: 1 })
    expect(text).toContain('Nothing worth noting.')
    expect(text).toContain('No current ever reached leftMotor, rightMotor.')
    expect(text).toContain('sensor never took a reading.')
    expect(text).toContain('It printed nothing.')
  })

  it('explains a brown-out by what was drawing current, in one line and not dozens', async () => {
    const l = lab(readFileSync('tests/firmware/full-throttle.ino', 'utf8'), 'examples/brown-out')
    await l.call('compile', { board: 'uno' })
    const { text } = await l.call('run', { seconds: 1.5 })
    expect(text).toMatch(/WARNING uno: 5 V rail fell from [\d.]+ to 2\.\d V, low for \d+ ms.*while leftMotor drew [\d.]+ A and rightMotor drew [\d.]+ A/)
    expect(text).toMatch(/FAULT uno: Brown-out: .* \(and \d+ more like it, the last at [\d.]+ s\)/)
    expect(text.match(/Brown-out/g)).toHaveLength(1)
  })

  it('says what hit the wall, and how fast', async () => {
    const l = lab(readFileSync('tests/firmware/full-throttle.ino', 'utf8'))
    await l.call('compile', { board: 'uno' })
    expect((await l.call('run', {})).text).toMatch(/FAILED at [\d.]+ s\. hit the wall[\s\S]*wall: Touched by sensor\.board, which was moving at 1\.\d\d m\/s/)
  })
})

describe.runIf(haveToolchain)('with the real check on the files', () => {
  it('runs but never scores when the task was changed, and saves what it did', async () => {
    const copy = checkout()
    const save = mkdtempSync(join(tmpdir(), 'botyard-runs-'))
    try {
      const file = join(copy.root, 'tasks/stop-before-wall.json')
      writeFileSync(file, readFileSync(file, 'utf8').replace('"atLeast": 0.6', '"atLeast": 0.0'))
      const setup = readSetup('examples/wall-stopper', undefined, copy.root)
      const l = new Lab({ setup, seal: sealFiles(copy.root, { task: setup.taskFile, robot: setup.robotFile }), save })
      await l.call('compile', { board: 'uno' })
      const ran = await l.call('run', { seconds: 0.5 })
      expect(ran.text).toContain('Not scored: tasks/stop-before-wall.json')
      expect(ran.text).not.toMatch(/PASSED|FAILED/)
      for (const input of [{}, { runId: 'run-1' }, { trials: 1 }]) expect(await l.call('check_goal', input)).toMatchObject(no('tasks/stop-before-wall.json'))
      const run = JSON.parse(readFileSync(join(save, 'run-1.json'), 'utf8'))
      expect(run).toMatchObject({ scored: false, seed: 1, hashes: { task: expect.any(String) }, firmware: { uno: { hex: expect.stringMatching(/^:/) } } })
      expect(readFileSync(join(save, 'session.jsonl'), 'utf8').trim().split('\n')).toHaveLength(5)
    } finally {
      copy.remove()
      rmSync(save, { recursive: true, force: true })
    }
  })
})

it('offers no tool that could change a part, a robot, a task or a goal', () => {
  expect(Object.keys(TOOLS)).toEqual(['read_build', 'list_pins', 'write_firmware', 'compile', 'run', 'read_telemetry', 'read_serial', 'camera_frame', 'check_goal'])
})
