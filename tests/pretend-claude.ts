// Stands in for the Claude Code program: takes the same arguments, starts the real MCP server it is given, and plays a script.
// node tests/pretend-claude.ts <script.json> <behave|extra-tool|no-server|api-key|limit|too-many-turns|silent> ...claude's own arguments
import { readFileSync } from 'node:fs'
import { McpClient } from '../src/ai/mcp/client.ts'

const [script, manner, ...args] = process.argv.slice(2)
const after = (flag: string) => args[args.indexOf(flag) + 1]!
const say = (line: object) => console.log(JSON.stringify(line))
const { command, args: serverArgs } = JSON.parse(readFileSync(after('--mcp-config'), 'utf8')).mcpServers.botyard as { command: string; args: string[] }
const client = await McpClient.start(command, serverArgs)
const tools = manner === 'no-server' ? [] : (await client.tools()).map((t) => `mcp__botyard__${t.name}`)
if (manner === 'extra-tool') tools.push('Bash')

console.log('A line that is not JSON, which has to be ignored.')
if (manner !== 'silent') say({ type: 'system', subtype: 'init', tools, mcp_servers: [{ name: 'botyard', status: manner === 'no-server' ? 'failed' : 'connected' }], apiKeySource: manner === 'api-key' ? 'ANTHROPIC_API_KEY' : 'none' })
// Gives whoever started this a moment to object, as a real first answer from the model would.
await new Promise((done) => setTimeout(done, 300))
let turns = 0
for (const [i, step] of (JSON.parse(readFileSync(script!, 'utf8')) as { say?: string; tool?: string; input?: unknown }[]).entries()) {
  turns++
  if (step.say) {
    say({ type: 'assistant', message: { content: [{ type: 'text', text: step.say }] } })
    continue
  }
  say({ type: 'assistant', message: { content: [{ type: 'tool_use', id: `t${i}`, name: `mcp__botyard__${step.tool}`, input: step.input }] } })
  const reply = await client.call(step.tool!, step.input)
  say({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: `t${i}`, is_error: reply.isError, content: reply.content }] } })
}
const ending = manner === 'limit' ? { subtype: 'success', is_error: true, result: 'You have hit your limit' } : manner === 'too-many-turns' ? { subtype: 'error_max_turns', is_error: true } : { subtype: 'success', is_error: false, result: 'Done.' }
say({ type: 'result', ...ending, num_turns: turns, total_cost_usd: 0.12, usage: { input_tokens: 10, output_tokens: 20, service_tier: 'standard' } })
await client.close()
