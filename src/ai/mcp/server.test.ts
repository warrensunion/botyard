import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { haveToolchain } from '../../../tests/bench.ts'
import { REPO } from '../lab/setup.ts'
import { TOOLS } from '../tools.ts'
import { McpClient } from './client.ts'

let folder: string
let client: McpClient
beforeAll(async () => {
  folder = mkdtempSync(join(tmpdir(), 'botyard-mcp-'))
  // Started from another folder, as Claude Code will when it tries the job with nothing else to look at.
  client = await McpClient.start('node', [join(REPO, 'src/ai/mcp/server.ts'), 'examples/wall-stopper', '--blank', '--save', join(folder, 'session')], { cwd: folder })
}, 60_000)
afterAll(async () => {
  await client.close()
  rmSync(folder, { recursive: true, force: true })
})

const text = async (name: string, input: unknown) => {
  const reply = await client.call(name, input)
  return { failed: reply.isError ?? false, text: reply.content.map((c) => (c.type === 'text' ? c.text : `[${c.mimeType}]`)).join('\n') }
}

describe('the MCP server', () => {
  it('offers the nine tools with their inputs', async () => {
    const tools = await client.tools()
    expect(tools.map((t) => t.name)).toEqual(Object.keys(TOOLS))
    const run = tools.find((t) => t.name === 'run')!
    expect(run.description).toBe(TOOLS.run.description)
    expect(run.inputSchema).toMatchObject({ type: 'object', properties: { seconds: { maximum: 30, default: 15 }, seed: { type: 'integer' } } })
  })

  it('starts from an empty sketch, and passes on what the tools say', async () => {
    const build = await text('read_build', {})
    expect(build.failed).toBe(false)
    expect(build.text).toMatch(/void setup\(\) \{\n\}\n\nvoid loop\(\) \{\n\}\n$/)
    expect(await text('list_pins', { board: 'mega' })).toMatchObject({ failed: true, text: expect.stringContaining('The boards are: uno') })
    expect(await text('read_serial', { runId: 'run-7' })).toMatchObject({ failed: true, text: expect.stringContaining('Nothing has run yet') })
  })

  it.runIf(haveToolchain)('takes a sketch from source to a saved run and a picture', async () => {
    await text('write_firmware', { board: 'uno', source: readFileSync('examples/wall-stopper/wall-stopper.ino', 'utf8') })
    expect(await text('compile', { board: 'uno' })).toMatchObject({ failed: false })
    const ran = await text('run', { seed: 1 })
    expect(ran.text).toMatch(/^run-1, seed 1: /)
    expect(client.progress.at(-1)).toMatch(/s of the run done/)
    const seen = await client.call('camera_frame', { runId: 'run-1', time: 1 })
    expect(seen.content[1]).toMatchObject({ type: 'image', mimeType: 'image/png', data: expect.stringMatching(/^iVBORw0KGgo/) })
    for (const file of ['run-1.json', 'uno.ino', 'session.jsonl']) expect(existsSync(join(folder, 'session', file)), file).toBe(true)
  })

  it('answers input that is the wrong shape with a reason, and keeps going', async () => {
    const wrong = await client.call('run', { seconds: 'soon' }).then((r) => r.isError, () => true)
    expect(wrong).toBe(true)
    expect((await text('list_pins', { board: 'uno' })).failed).toBe(false)
  })

  it('never prints anything but protocol messages', () => expect(client.noise).toEqual([]))
})

it('is what .mcp.json starts', () => {
  const { command, args } = JSON.parse(readFileSync('.mcp.json', 'utf8')).mcpServers.botyard as { command: string; args: string[] }
  expect(command).toBe('node')
  expect(existsSync(args[0]!.replace('${CLAUDE_PROJECT_DIR:-.}', '.'))).toBe(true)
})
