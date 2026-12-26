import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { REPO } from '../lab/setup.ts'
import { TOOLS } from '../tools.ts'
import { attempt, badStart, claudeArgs, cleanEnv } from './attempt.ts'
import { pretendModel } from './pretend-model.ts'

const SKETCH = 'void setup() {\n}\n\nvoid loop() {\n  delay(5);\n}\n'
let folder: string
beforeAll(() => {
  folder = mkdtempSync(join(tmpdir(), 'roborig-attempt-'))
  writeFileSync(join(folder, 'script.json'), JSON.stringify([{ say: 'Reading it first.' }, { tool: 'read_build', input: {} }, { tool: 'write_firmware', input: { board: 'uno', source: SKETCH } }, { tool: 'read_serial', input: { runId: 'run-9' } }]))
})
afterAll(() => rmSync(folder, { recursive: true, force: true }))

const go = (manner: string, more = {}) => attempt({
  claude: [process.execPath, join(REPO, 'tests/pretend-claude.ts'), join(folder, 'script.json'), manner],
  robot: 'examples/wall-stopper', ask: 'Drive.', folder: join(folder, manner), model: 'opus', maxTurns: 9, ...more,
})

describe('what Claude is started with', () => {
  it('has only our tools, and never asks for more', () => {
    const args = claudeArgs('Drive.', 'c.json', { model: 'opus', maxTurns: 9 })
    expect(args.slice(args.indexOf('--tools'), args.indexOf('--tools') + 2)).toEqual(['--tools', ''])
    expect(args).toContain('--strict-mcp-config')
    expect(args.join(' ')).toContain('--allowedTools mcp__roborig__* --permission-mode dontAsk')
    // This one insists on an API key, which would be billed.
    expect(args).not.toContain('--bare')
  })

  it('has no key, no other address and nothing from this session', () => {
    const from = { PATH: 'p', ANTHROPIC_API_KEY: 'k', Anthropic_Base_Url: 'u', CLAUDE_CODE_USE_BEDROCK: '1', CLAUDECODE: '1', CLAUDE_CONFIG_DIR: 'mine', CLAUDE_CODE_OAUTH_TOKEN: 'plan' }
    expect(cleanEnv(from)).toEqual({ PATH: 'p', CLAUDE_CONFIG_DIR: 'mine', CLAUDE_CODE_OAUTH_TOKEN: 'plan', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1' })
    expect(cleanEnv(from, { url: 'http://127.0.0.1:1', home: 'empty' })).toEqual({ PATH: 'p', CLAUDE_CONFIG_DIR: 'empty', ANTHROPIC_BASE_URL: 'http://127.0.0.1:1', ANTHROPIC_AUTH_TOKEN: 'rehearsal', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1' })
  })

  it('is refused if the tools or the bill are wrong', () => {
    const tools = Object.keys(TOOLS).map((name) => `mcp__roborig__${name}`)
    expect(badStart({ type: 'system', tools, apiKeySource: 'none' }, false)).toBeNull()
    expect(badStart({ type: 'system', tools: [...tools, 'Read'] }, false)).toMatch(/shouldn't have: Read/)
    expect(badStart({ type: 'system', tools: tools.slice(1) }, false)).toMatch(/without our tools: mcp__roborig__read_build/)
    expect(badStart({ type: 'system', tools, apiKeySource: 'ANTHROPIC_API_KEY' }, false)).toMatch(/bill an API key/)
    expect(badStart({ type: 'system', tools }, false)).toMatch(/didn't say/)
  })
})

describe('one try', () => {
  it('keeps what was said and done, and the last sketch', async () => {
    const a = await go('behave')
    expect(a.spoiled).toBeNull()
    expect(a).toMatchObject({ turns: 4, listPrice: 0.12, usage: { input_tokens: 10, output_tokens: 20 } })
    expect(a.events.map((e) => (e.type === 'tool' ? e.name : e.type))).toEqual(['text', 'read_build', 'result', 'write_firmware', 'result', 'read_serial', 'result'])
    expect(a.events.at(-1)).toMatchObject({ result: { ok: false, text: expect.stringContaining('Nothing has run yet') } })
    expect(readFileSync(join(folder, 'behave/session/uno.ino'), 'utf8')).toBe(SKETCH)
  })

  it.each([
    ['extra-tool', /tools it shouldn't have: Bash/],
    ['no-server', /without our tools.*The server is failed/],
    ['api-key', /bill an API key/],
    ['silent', /before saying which tools it has/],
  ])('is stopped before it does anything: %s', async (manner, why) => {
    const a = await go(manner)
    expect(a.spoiled).toMatch(why)
    expect(a.events).toEqual([])
    expect(existsSync(join(folder, manner, 'session/uno.ino'))).toBe(false)
  })

  it("doesn't count a usage limit as a failure, but does count running out of turns", async () => {
    const [limit, turns] = await Promise.all([go('limit'), go('too-many-turns')])
    expect(limit.spoiled).toMatch(/hit your limit/)
    expect(turns.spoiled).toBeNull()
  })

  it('says how to fix a missing program, and stops one that takes too long', async () => {
    const [missing, slow] = await Promise.all([go('x', { claude: ['no-such-claude'] }), go('behave', { timeoutMs: 50, folder: join(folder, 'slow') })])
    expect(missing.spoiled).toMatch(/Can't find "no-such-claude".*--claude/)
    expect(slow.spoiled).toBe('It took too long')
  })
})

describe('the attempts command', () => {
  const run = (...args: string[]) => execFileSync(process.execPath, ['src/ai/trials/attempts.ts', ...args], { cwd: REPO, encoding: 'utf8' })
  it('starts nothing unless told to use the plan', () => {
    const before = existsSync('runs/attempts') ? readdirSync('runs/attempts') : []
    expect(run('--tries', '3')).toMatch(/^3 fresh tries by Claude Code[^]*Nothing was started/)
    expect(existsSync('runs/attempts') ? readdirSync('runs/attempts') : []).toEqual(before)
  })
})

it('has a pretend model that answers from a recording, one turn at a time', async () => {
  const model = await pretendModel([{ type: 'text', text: 'Look.' }, { type: 'tool', id: 'a', name: 'read_build', input: {} }, { type: 'result', id: 'a', result: { ok: true, text: 'x' } }, { type: 'text', text: 'Bye.' }])
  const ask = async () => (await (await fetch(`${model.url}/v1/messages`, { method: 'POST', body: JSON.stringify({ model: 'm', messages: [], tools: [{ name: 'mcp__roborig__run' }] }) })).json()) as { stop_reason: string; content: { type: string }[] }
  expect(await ask()).toMatchObject({ stop_reason: 'tool_use', content: [{ type: 'text', text: 'Look.' }, { type: 'tool_use', name: 'mcp__roborig__read_build' }] })
  expect(await ask()).toMatchObject({ stop_reason: 'end_turn', content: [{ text: 'Bye.' }] })
  model.close()
})
