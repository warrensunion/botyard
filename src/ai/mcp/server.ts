// The nine tools over MCP, for Claude Code or any other client: node src/ai/mcp/server.ts examples/wall-stopper --blank
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { McpServer, type Notification } from '@modelcontextprotocol/server'
import { serveStdio } from '@modelcontextprotocol/server/stdio'
import { Lab } from '../lab/lab.ts'
import { sealFiles } from '../lab/seal.ts'
import { BLANK, REPO, readSetup } from '../lab/setup.ts'
import { TOOLS, type ToolName } from '../tools.ts'

// Only protocol messages may go to stdout, so everything else goes to stderr.
for (const level of ['log', 'info', 'debug'] as const) console[level] = console.error

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    /** Start from an empty sketch instead of the one that comes with the robot. */
    blank: { type: 'boolean', default: false },
    /** Start from the sketch in this file. */
    sketch: { type: 'string' },
    /** Where to keep this session's log, sketches and runs. */
    save: { type: 'string' },
  },
})
const setup = readSetup(positionals[0] ?? 'examples/wall-stopper', values.sketch ? readFileSync(values.sketch, 'utf8') : values.blank ? BLANK : undefined)
const save = values.save ? resolve(values.save) : join(REPO, 'runs', 'sessions', new Date().toISOString().slice(0, 19).replaceAll(':', '-'))
const lab = new Lab({ setup, seal: sealFiles(setup.root, { task: setup.taskFile, robot: setup.robotFile }), save })
console.error(`RoboRig: ${setup.robot.name}, saving to ${save}`)

const READS: ReadonlySet<ToolName> = new Set(['read_build', 'list_pins', 'read_telemetry', 'read_serial', 'camera_frame', 'check_goal'])

serveStdio(() => {
  const server = new McpServer({ name: 'roborig', version: '0.1.0' }, {
    instructions: 'A robot in a physics simulator, run by real Arduino firmware on an emulated chip. Write the firmware that does the task. Start with read_build, then write_firmware, compile, run, look at what happened, and fix it. Before you say it works, use check_goal with trials, because each layout is different.',
  })
  for (const name of Object.keys(TOOLS) as ToolName[]) {
    const { description, input } = TOOLS[name]
    server.registerTool(name, { description, inputSchema: input, annotations: { readOnlyHint: READS.has(name), destructiveHint: false, openWorldHint: false } }, async (given: unknown, ctx: { mcpReq: { _meta?: Record<string, unknown>; signal: AbortSignal; notify: (n: Notification) => Promise<void> } }) => {
      const progressToken = ctx.mcpReq._meta?.progressToken as string | number | undefined
      let progress = 0
      const tell = (message: string) => {
        if (progressToken !== undefined) ctx.mcpReq.notify({ method: 'notifications/progress', params: { progressToken, progress: ++progress, message } }).catch(() => {})
      }
      const { ok, text, png } = await lab.call(name, given, tell, ctx.mcpReq.signal)
      return { isError: !ok, content: [{ type: 'text' as const, text }, ...(png ? [{ type: 'image' as const, data: png, mimeType: 'image/png' }] : [])] }
    })
  }
  return server
}, { onerror: (error) => console.error(`RoboRig: ${error.message}`) })
