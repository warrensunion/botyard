// Just enough of an MCP client to start a server and call its tools. For tests and for playing back a session.
import { spawn, type ChildProcess } from 'node:child_process'
import { createInterface } from 'node:readline'

export interface Reply { content: ({ type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string })[]; isError?: boolean }
interface Message { id?: number; method?: string; params?: { message?: string }; result?: unknown; error?: { message: string } }

export class McpClient {
  readonly child: ChildProcess
  /** Anything on stdout that wasn't a protocol message. There should never be any. */
  readonly noise: string[] = []
  readonly progress: string[] = []
  private readonly waiting = new Map<number, { done: (result: unknown) => void; failed: (error: Error) => void }>()
  private next = 1

  private constructor(command: string, args: readonly string[], options: { cwd?: string; env?: NodeJS.ProcessEnv }) {
    this.child = spawn(command, args, { ...options, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true })
    let last = ''
    this.child.stderr!.on('data', (text: Buffer) => {
      last = (last + text.toString()).slice(-2000)
    })
    createInterface({ input: this.child.stdout! }).on('line', (line) => {
      let message: Message
      try {
        message = JSON.parse(line) as Message
      } catch {
        this.noise.push(line)
        return
      }
      if (message.method === 'notifications/progress') this.progress.push(message.params?.message ?? '')
      const caller = message.id === undefined ? undefined : this.waiting.get(message.id)
      if (!caller) return
      this.waiting.delete(message.id!)
      if (message.error) caller.failed(new Error(message.error.message))
      else caller.done(message.result)
    })
    const gone = (why: string) => {
      for (const { failed } of this.waiting.values()) failed(new Error(`The server ${why}. ${last}`))
      this.waiting.clear()
    }
    this.child.on('error', (error) => gone(`could not start: ${error.message}`))
    this.child.on('exit', (code) => gone(`stopped with code ${code}`))
  }

  static async start(command: string, args: readonly string[], options: { cwd?: string; env?: NodeJS.ProcessEnv } = {}): Promise<McpClient> {
    const client = new McpClient(command, args, options)
    await client.ask('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'roborig-test', version: '0' } })
    client.tell('notifications/initialized')
    return client
  }

  private send(message: object): void {
    this.child.stdin!.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`)
  }
  tell(method: string, params?: object): void {
    this.send({ method, params })
  }
  ask<T>(method: string, params?: object): Promise<T> {
    const id = this.next++
    return new Promise<T>((done, failed) => {
      this.waiting.set(id, { done: done as (result: unknown) => void, failed })
      this.send({ id, method, params })
    })
  }
  async tools(): Promise<{ name: string; description: string; inputSchema: { type: string; properties?: Record<string, unknown> } }[]> {
    return (await this.ask<{ tools: { name: string; description: string; inputSchema: { type: string } }[] }>('tools/list', {})).tools
  }
  call(name: string, input: unknown): Promise<Reply> {
    return this.ask<Reply>('tools/call', { name, arguments: input, _meta: { progressToken: `p${this.next}` } })
  }
  async close(): Promise<void> {
    if (this.child.exitCode !== null) return
    const ended = new Promise((done) => this.child.once('exit', done))
    this.child.stdin!.end()
    const slow = setTimeout(() => this.child.kill(), 3000)
    await ended
    clearTimeout(slow)
  }
}
