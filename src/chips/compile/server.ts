// POST /api/compile on the development server: a sketch in, a hex file or error messages out.
// It runs a compiler on this computer, so it answers only this app's own page.
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Connect, Plugin } from 'vite'
import { compileSketch, toolchainReady } from './compile.ts'

const MAX_BYTES = 200_000
const MAX_RUNNING = 2
let running = 0

async function readBody(req: IncomingMessage): Promise<string | null> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length
    if (size > MAX_BYTES) return null
    chunks.push(chunk)
  }
  return Buffer.concat(chunks).toString('utf8')
}

const reply = (res: ServerResponse, status: number, body: unknown) => {
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' })
  res.end(JSON.stringify(body))
}

/** True only for a request made by a page this same server sent, opened on this same computer. */
export function isOwnPage(headers: { host?: string; origin?: string; 'content-type'?: string }): boolean {
  const { host = '', origin } = headers
  if (!/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host)) return false
  if (origin !== `http://${host}`) return false
  return headers['content-type']?.split(';')[0]?.trim() === 'application/json'
}

const handler: Connect.NextHandleFunction = async (req, res, next) => {
  if (req.url !== '/api/compile') return next()
  try {
    if (req.method !== 'POST' || !isOwnPage(req.headers)) return reply(res, 403, { error: 'Only this app can use the compiler' })
    if (!toolchainReady()) return reply(res, 503, { error: 'The Arduino compiler is not installed. Run: npm run setup:arduino' })
    if (running >= MAX_RUNNING) return reply(res, 429, { error: 'Still compiling the last sketch. Try again in a moment.' })
    const body = await readBody(req)
    if (body === null) return reply(res, 413, { error: 'That sketch is too long' })
    const source: unknown = (JSON.parse(body) as { source?: unknown }).source
    if (typeof source !== 'string') return reply(res, 400, { error: 'Expected { "source": "..." }' })
    running++
    try {
      reply(res, 200, await compileSketch(source))
    } finally {
      running--
    }
  } catch (error) {
    reply(res, 500, { error: error instanceof Error ? error.message : 'The compiler failed' })
  }
}

export const compileServer = (): Plugin => ({
  name: 'roborig-compile',
  configureServer: (server) => void server.middlewares.use(handler),
  configurePreviewServer: (server) => void server.middlewares.use(handler),
})
