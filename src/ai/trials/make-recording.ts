// Turns a saved session into a recording: node src/ai/trials/make-recording.ts <session folder> <out.json> --title ... --made ...
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import type { ChatEvent } from '../chat/model.ts'
import { REPO } from '../lab/setup.ts'
import type { Recording } from '../recording.ts'
import type { ToolName } from '../tools.ts'

type Entry = { say: string } | { tool: ToolName; input: unknown; ok: boolean; text: string; png?: string }

/** The programs used in each run of a session, by run. */
export function programsOf(folder: string): Recording['programs'] {
  const programs: Recording['programs'] = {}
  for (let i = 1; existsSync(join(folder, `run-${i}.json`)); i++) programs[`run-${i}`] = JSON.parse(readFileSync(join(folder, `run-${i}.json`), 'utf8')).firmware
  return programs
}

/** What was said and done in a session, in order, from the log the lab keeps. */
export function eventsOf(folder: string): ChatEvent[] {
  const entries = readFileSync(join(folder, 'session.jsonl'), 'utf8').trim().split('\n').map((line) => JSON.parse(line) as Entry)
  return entries.flatMap((e, i): ChatEvent[] => {
    if ('say' in e) return [{ type: 'text', text: e.say }]
    const id = `call-${i + 1}`
    return [{ type: 'tool', id, name: e.tool, input: e.input }, { type: 'result', id, result: { ok: e.ok, text: e.text, ...(e.png ? { png: e.png } : {}) } }]
  })
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { values, positionals: [folder, out] } = parseArgs({ allowPositionals: true, options: { title: { type: 'string' }, made: { type: 'string' }, ask: { type: 'string' } } })
  if (!folder || !out || !values.title || !values.made) throw new Error('Give a session folder, an output file, --title and --made')
  const { robot, task } = JSON.parse(readFileSync(join(folder, 'run-1.json'), 'utf8')) as { robot: string; task: string }
  const recording: Recording = {
    format: 'roborig.recording/1', title: values.title,
    ask: values.ask ?? (JSON.parse(readFileSync(join(REPO, task), 'utf8')) as { ask: string }).ask,
    example: basename(dirname(robot)), made: values.made, events: eventsOf(folder), programs: programsOf(folder),
  }
  writeFileSync(out, `${JSON.stringify(recording, null, 1)}\n`)
}
