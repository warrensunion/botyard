// One fresh try at a task by Claude Code, given one sentence and nothing but our nine tools.
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import type { ChatEvent } from '../chat/model.ts'
import { REPO } from '../lab/setup.ts'
import { TOOLS, type ToolName } from '../tools.ts'

const PREFIX = 'mcp__roborig__'
const OURS: ReadonlySet<string> = new Set(Object.keys(TOOLS).map((name) => PREFIX + name))
/** Where the login can come from. Anything else means a bill, not a plan. */
const PLAN = ['none', 'oauth']

export interface AttemptOptions {
  /** The Claude Code program, and anything that goes before its own arguments. */
  claude: readonly string[]
  /** Folder of the robot, such as examples/wall-stopper. */
  robot: string
  ask: string
  /** Where the session, sketches and runs are kept. */
  folder: string
  model: string
  maxTurns: number
  timeoutMs?: number
  /** Only for a rehearsal: where the pretend model listens. */
  pretendUrl?: string
  signal?: AbortSignal
}

export interface Attempt {
  events: ChatEvent[]
  turns: number
  /** Tokens by kind, as Claude Code counts them. */
  usage: Record<string, number>
  /** What the tokens would cost at API list prices. On a plan nobody is billed this. */
  listPrice: number
  /** Why this try can't be counted either way, such as a usage limit. Null if it ended by itself. */
  spoiled: string | null
}

/**
 * This process's settings, without any that would change who pays or which Claude answers.
 * A rehearsal also gets an empty settings folder, so it can't reach the real login.
 */
export function cleanEnv(from: NodeJS.ProcessEnv, pretend?: { url: string; home: string }): NodeJS.ProcessEnv {
  const keep = ['CLAUDE_CODE_OAUTH_TOKEN', 'CLAUDE_CONFIG_DIR']
  const env = Object.fromEntries(Object.entries(from).filter(([name]) => (keep.includes(name.toUpperCase()) && !pretend) || !/^(ANTHROPIC|CLAUDE)/i.test(name)))
  env.CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC = '1'
  if (pretend) Object.assign(env, { ANTHROPIC_BASE_URL: pretend.url, ANTHROPIC_AUTH_TOKEN: 'rehearsal', CLAUDE_CONFIG_DIR: pretend.home })
  return env
}

export function claudeArgs(ask: string, config: string, { model, maxTurns }: Pick<AttemptOptions, 'model' | 'maxTurns'>): string[] {
  return [
    '-p', ask,
    '--mcp-config', config, '--strict-mcp-config',
    '--tools', '', '--allowedTools', `${PREFIX}*`, '--permission-mode', 'dontAsk',
    // Ignores personal settings, hooks and plugins, but keeps the plan's login. `--bare` would insist on an API key.
    '--restricted', '--disable-slash-commands', '--no-session-persistence',
    '--model', model, '--max-turns', String(maxTurns),
    '--output-format', 'stream-json', '--verbose',
  ]
}

interface Block { type: string; text?: string; id?: string; name?: string; input?: unknown; tool_use_id?: string; is_error?: boolean; content?: string | Block[]; source?: { data?: string } }
interface Line {
  type: string
  subtype?: string
  tools?: string[]
  mcp_servers?: { name: string; status: string }[]
  apiKeySource?: string
  message?: { content?: string | Block[] }
  is_error?: boolean
  result?: string
  num_turns?: number
  total_cost_usd?: number
  usage?: Record<string, unknown>
}

/** What is wrong with how Claude started, or null. Checked before it can do anything. */
export function badStart(line: Line, pretend: boolean): string | null {
  const extra = (line.tools ?? []).filter((name) => !OURS.has(name))
  if (extra.length) return `Claude started with tools it shouldn't have: ${extra.join(', ')}`
  const missing = [...OURS].filter((name) => !line.tools?.includes(name))
  if (missing.length) return `Claude started without our tools: ${missing.join(', ')}. The server is ${line.mcp_servers?.find((s) => s.name === 'roborig')?.status ?? 'missing'}`
  if (!pretend && !PLAN.includes(line.apiKeySource ?? '')) return line.apiKeySource ? `Claude would bill an API key (${line.apiKeySource}) and not use the plan` : "Claude didn't say whether it would bill an API key"
  return null
}

export function chatEvents(line: Line): ChatEvent[] {
  const { content } = line.message ?? {}
  if (!Array.isArray(content)) return []
  return content.flatMap((b): ChatEvent[] => {
    if (line.type === 'assistant' && b.type === 'text' && b.text?.trim()) return [{ type: 'text', text: b.text }]
    if (line.type === 'assistant' && b.type === 'tool_use') return [{ type: 'tool', id: b.id!, name: b.name!.replace(PREFIX, '') as ToolName, input: b.input }]
    if (line.type !== 'user' || b.type !== 'tool_result') return []
    const parts = typeof b.content === 'string' ? [{ type: 'text', text: b.content }] : (b.content ?? [])
    const png = parts.find((p) => p.type === 'image')?.source?.data
    return [{ type: 'result', id: b.tool_use_id!, result: { ok: !b.is_error, text: parts.flatMap((p) => (p.type === 'text' ? [p.text ?? ''] : [])).join('\n'), ...(png ? { png } : {}) } }]
  })
}

export async function attempt(options: AttemptOptions): Promise<Attempt> {
  // An empty folder, so there is no project, sketch or note lying around to read.
  const empty = mkdtempSync(join(tmpdir(), 'roborig-try-'))
  const home = mkdtempSync(join(tmpdir(), 'roborig-home-'))
  // Claude runs somewhere else, so this has to be the whole path.
  const folder = resolve(options.folder)
  mkdirSync(folder, { recursive: true })
  const config = join(folder, 'mcp.json')
  writeFileSync(config, JSON.stringify({ mcpServers: { roborig: { command: process.execPath, args: [join(REPO, 'src/ai/mcp/server.ts'), options.robot, '--blank', '--save', join(folder, 'session')] } } }, null, 2))

  const [program, ...before] = options.claude
  const out: Attempt = { events: [], turns: 0, usage: {}, listPrice: 0, spoiled: 'Claude ended without a result' }
  try {
    const child = spawn(program!, [...before, ...claudeArgs(options.ask, config, options)], { cwd: empty, env: cleanEnv(process.env, options.pretendUrl ? { url: options.pretendUrl, home } : undefined), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
    let errors = ''
    let ended = false
    const stop = (why: string) => {
      if (ended) return
      ended = true
      out.spoiled = why
      child.kill()
    }
    const late = setTimeout(() => stop('It took too long'), options.timeoutMs ?? 45 * 60_000)
    options.signal?.addEventListener('abort', () => stop('Stopped by hand'), { once: true })
    child.stderr.on('data', (text: Buffer) => {
      errors = (errors + text.toString()).slice(-1000)
    })
    let started = false
    createInterface({ input: child.stdout }).on('line', (text) => {
      if (ended) return
      let line: Line
      try {
        line = JSON.parse(text) as Line
      } catch {
        return
      }
      if (line.type === 'system' && line.subtype === 'init') {
        const bad = badStart(line, options.pretendUrl !== undefined)
        if (bad) return stop(bad)
        started = true
      } else if (!started && (line.type === 'assistant' || line.type === 'user')) return stop('Claude began before saying which tools it has')
      out.events.push(...chatEvents(line))
      if (line.type !== 'result') return
      ended = true
      out.turns = line.num_turns ?? 0
      out.listPrice = line.total_cost_usd ?? 0
      out.usage = Object.fromEntries(Object.entries(line.usage ?? {}).filter((e): e is [string, number] => typeof e[1] === 'number'))
      // Running out of turns is a fair failure. Anything else that stops it early says nothing about the robot.
      out.spoiled = line.subtype === 'error_max_turns' || (line.subtype === 'success' && !line.is_error) ? null : `Claude stopped: ${line.result || line.subtype}`
    })
    await new Promise<void>((done) => {
      child.on('error', (error: NodeJS.ErrnoException) => {
        out.spoiled = error.code === 'ENOENT' ? `Can't find "${program}". Install Claude Code, or say where it is with --claude` : error.message
        done()
      })
      child.on('close', () => done())
    })
    clearTimeout(late)
    if (out.spoiled && errors) out.spoiled += `. It said: ${errors.trim()}`
    return out
  } finally {
    for (const made of [empty, home]) rmSync(made, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  }
}
