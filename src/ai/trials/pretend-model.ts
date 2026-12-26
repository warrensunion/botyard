// Stands in for the model on this computer and plays back a recording, so everything around the model can be tried for free.
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { ChatEvent } from '../chat/model.ts'

interface Asked { system: number; tools: string[]; toolChars: number; messages: number; model: string; text: string }

/** What the model said each time it was asked, with the results left out. */
function turns(events: readonly ChatEvent[]): ChatEvent[][] {
  const out: ChatEvent[][] = []
  let open = false
  for (const e of events) {
    if (e.type === 'tool' || e.type === 'text') {
      if (!open) out.push([])
      out.at(-1)!.push(e)
      open = true
    } else open = false
  }
  // The last word has to be words, or the client would wait for one more answer.
  if (out.at(-1)?.some((e) => e.type === 'tool')) out.push([{ type: 'text', text: 'Done.' }])
  return out
}

export async function pretendModel(events: readonly ChatEvent[]): Promise<{ url: string; asked: Asked[]; close: () => void }> {
  const script = turns(events)
  const asked: Asked[] = []
  let next = 0
  const server = createServer((req, res) => {
    let body = ''
    req.on('data', (d) => (body += d)).on('end', () => {
      if (req.method !== 'POST' || !req.url?.startsWith('/v1/messages')) return void res.writeHead(404).end('{}')
      if (req.url.includes('count_tokens')) return void res.writeHead(200, { 'content-type': 'application/json' }).end('{"input_tokens":1000}')
      const given = JSON.parse(body) as { model: string; stream?: boolean; system?: unknown; tools?: { name: string }[]; messages: unknown[] }
      const main = given.tools?.some((t) => t.name.startsWith('mcp__roborig__')) ?? false
      asked.push({ system: JSON.stringify(given.system ?? '').length, tools: (given.tools ?? []).map((t) => t.name), toolChars: JSON.stringify(given.tools ?? []).length, messages: JSON.stringify(given.messages).length, model: given.model, text: body })
      const said = main ? (script[next++] ?? [{ type: 'text' as const, text: 'Done.' }]) : [{ type: 'text' as const, text: 'ok' }]
      const content = said.map((e) => (e.type === 'tool' ? { type: 'tool_use', id: `toolu_${next}_${e.id}`, name: `mcp__roborig__${e.name}`, input: e.input } : { type: 'text', text: (e as { text: string }).text }))
      const stop_reason = said.some((e) => e.type === 'tool') ? 'tool_use' : 'end_turn'
      const usage = { input_tokens: 1, output_tokens: 1, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 }
      const message = { id: `msg_${asked.length}`, type: 'message', role: 'assistant', model: given.model, stop_sequence: null, usage }
      if (!given.stream) return void res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ ...message, content, stop_reason }))
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      const send = (type: string, data: object) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`)
      send('message_start', { message: { ...message, content: [], stop_reason: null } })
      content.forEach((block, index) => {
        send('content_block_start', { index, content_block: block.type === 'text' ? { type: 'text', text: '' } : { ...block, input: {} } })
        send('content_block_delta', { index, delta: block.type === 'text' ? { type: 'text_delta', text: (block as { text: string }).text } : { type: 'input_json_delta', partial_json: JSON.stringify((block as { input: unknown }).input) } })
        send('content_block_stop', { index })
      })
      send('message_delta', { delta: { stop_reason, stop_sequence: null }, usage })
      send('message_stop', {})
      res.end()
    })
  })
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, asked, close: () => server.close() }
}
