import { describe, expect, it } from 'vitest'
import { haveToolchain } from '../../../tests/bench.ts'
import { Lab } from './lab.ts'

const lab = () => new Lab('examples/wall-stopper', 'tasks/stop-before-wall.json')

describe('the AI tools', () => {
  it('say what is wrong with bad input instead of throwing', async () => {
    expect(await lab().call('run', { seconds: 999 })).toMatchObject({ ok: false, text: expect.stringContaining('seconds') })
    expect(await lab().call('run', {})).toMatchObject({ ok: false, text: expect.stringContaining('Compile first') })
  })
  it('refuse to overwrite a sketch that has changed', async () => {
    const l = lab()
    expect(await l.call('write_firmware', { board: 'uno', source: 'x', baseHash: 'stale' })).toMatchObject({ ok: false })
  })
  it('show the sketch as it is now', async () => {
    const l = lab()
    expect((await l.call('read_build', {})).text).toContain('const int TRIG')
    await l.call('write_firmware', { board: 'uno', source: 'void setup() {}' })
    expect((await l.call('read_build', {})).text).toMatch(/hash \w+:\nvoid setup\(\) \{\}/)
  })
  it.runIf(haveToolchain)('never load a program for a sketch that has moved on', async () => {
    const l = lab()
    const compiling = l.call('compile', { board: 'uno' })
    await l.call('write_firmware', { board: 'uno', source: 'void setup() {} void loop() {}' })
    expect(await compiling).toMatchObject({ ok: false, text: expect.stringContaining('changed while') })
    expect(await l.call('run', {})).toMatchObject({ ok: false })
  })
  it.runIf(haveToolchain)('compile, run and judge the example robot', async () => {
    const l = lab()
    expect((await l.call('compile', { board: 'uno' })).ok).toBe(true)
    expect((await l.call('run', { seed: 1 })).text).toContain('passed')
    expect((await l.call('check_goal', {})).text).toContain('yes: ')
  })
})
