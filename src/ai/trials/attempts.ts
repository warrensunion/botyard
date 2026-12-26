// How often does Claude Code do the whole job by itself, from one sentence?
//
//   node src/ai/trials/attempts.ts --tries 3                  says what it would do, and does nothing
//   node src/ai/trials/attempts.ts --tries 1 --rehearse       the same with a pretend model on this computer. Free
//   node src/ai/trials/attempts.ts --tries 3 --use-my-plan    really asks Claude, which uses up part of your plan
//
// Each try starts with an empty sketch in an empty folder and has our nine tools and nothing else. What it says about its own
// work isn't trusted: we take the last sketch it wrote and score that here, on layouts it can't have practised on.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, join, relative, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { compileSketch } from '../../chips/compile/compile.ts'
import { parseHex } from '../../chips/hex.ts'
import { sealFiles, sealLine } from '../lab/seal.ts'
import { REPO, readSetup } from '../lab/setup.ts'
import type { Recording } from '../recording.ts'
import { attempt } from './attempt.ts'
import { passRate } from './interval.ts'
import { programsOf } from './make-recording.ts'
import { pretendModel } from './pretend-model.ts'
import { tally } from './tally.ts'

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    tries: { type: 'string', default: '1' },
    model: { type: 'string', default: 'opus' },
    layouts: { type: 'string', default: '10' },
    'max-turns': { type: 'string', default: '60' },
    /** A try that takes longer is stopped, and doesn't count. */
    minutes: { type: 'string', default: '45' },
    claude: { type: 'string', multiple: true, default: ['claude'] },
    out: { type: 'string' },
    rehearse: { type: 'boolean', default: false },
    'use-my-plan': { type: 'boolean', default: false },
  },
})
const whole = (name: 'tries' | 'layouts' | 'max-turns' | 'minutes', most: number) => {
  const n = Number(values[name])
  if (!Number.isInteger(n) || n < 1 || n > most) throw new Error(`--${name} has to be a whole number from 1 to ${most}`)
  return n
}
const [tries, layouts, maxTurns, minutes] = [whole('tries', 100), whole('layouts', 50), whole('max-turns', 200), whole('minutes', 600)]
const robot = positionals[0] ?? 'examples/wall-stopper'
const setup = readSetup(robot)
const board = Object.keys(setup.sketches)[0]!
const seal = sealFiles(setup.root, { task: setup.taskFile, robot: setup.robotFile })

console.log(`${tries} fresh ${tries > 1 ? 'tries' : 'try'} by ${values.rehearse ? 'a pretend model' : `Claude Code (${values.model})`} at "${setup.task.ask}", up to ${maxTurns} turns and ${minutes} minutes each. Then ${layouts} unseen layouts to score each one.`)
if (values.rehearse && values['use-my-plan']) throw new Error('Pick one: --rehearse or --use-my-plan')
if (!values.rehearse && !values['use-my-plan']) {
  console.log('Nothing was started. This uses up part of your Claude plan, so it needs --use-my-plan. To try everything but the model for free, use --rehearse.')
  process.exit(0)
}
const refused = seal.problem()
if (refused) throw new Error(refused)

const folder = values.out ? resolve(values.out) : join(REPO, 'runs', 'attempts', new Date().toISOString().slice(0, 19).replaceAll(':', '-'))
mkdirSync(folder, { recursive: true })
const script = values.rehearse ? (JSON.parse(readFileSync(join(REPO, 'src/ai/recordings/wall-stopper.json'), 'utf8')) as Recording) : null

/** Passes on unseen layouts, or why there are none. */
async function score(sketch: string): Promise<{ passed: number; why: string | null }> {
  if (!existsSync(sketch)) return { passed: 0, why: 'It never wrote a sketch' }
  const built = await compileSketch(readFileSync(sketch, 'utf8'))
  if (!built.ok) return { passed: 0, why: `Its last sketch doesn't compile: ${built.diagnostics[0]?.message}` }
  const { results } = await tally(setup, seal, { [board]: parseHex(built.hex) }, layouts, join(folder, 'trials'))
  return { passed: results.filter((r) => r.outcome === 'passed').length, why: null }
}

let solved = 0
let counted = 0
let listPrice = 0
for (let i = 1; i <= tries; i++) {
  const here = join(folder, `try-${i}`)
  const session = join(here, 'session')
  const model = script && (await pretendModel(script.events))
  const began = performance.now()
  const a = await attempt({ claude: values.claude, robot, ask: setup.task.ask, folder: here, model: values.model, maxTurns, timeoutMs: minutes * 60_000, ...(model ? { pretendUrl: model.url } : {}) })
  model?.close()
  const recording: Recording = {
    format: 'roborig.recording/1', title: setup.task.title, ask: setup.task.ask, example: basename(robot),
    made: script ? 'A rehearsal with a pretend model.' : `Claude Code with ${values.model}, on its own from one sentence.`, events: a.events, programs: programsOf(session),
  }
  writeFileSync(join(here, 'recording.json'), JSON.stringify(recording, null, 1))
  if (model) writeFileSync(join(here, 'asked.json'), JSON.stringify(model.asked, null, 1))
  listPrice += a.listPrice
  if (a.spoiled) {
    writeFileSync(join(here, 'result.json'), JSON.stringify({ ...a, events: undefined }, null, 1))
    // Whatever went wrong would most likely happen again, and use up more of the plan.
    console.log(`Try ${i} doesn't count, so stopping here. ${a.spoiled}`)
    process.exitCode = 1
    break
  }
  const { passed, why } = await score(join(session, `${board}.ino`))
  counted++
  solved += +(passed === layouts)
  writeFileSync(join(here, 'result.json'), JSON.stringify({ ...a, events: undefined, passed, layouts, why, commit: seal.commit, hashes: seal.hashes }, null, 1))
  console.log(`Try ${i}: ${why ?? `passed ${passed} of ${layouts} unseen layouts`}. ${a.turns} turns, ${((performance.now() - began) / 60_000).toFixed(1)} minutes, ${Object.entries(a.usage).map(([k, v]) => `${k.replaceAll('_', ' ')} ${v}`).join(', ')}`)
}
if (counted) {
  console.log(`\nA try counts as solved if its sketch passes all ${layouts} layouts. ${passRate(solved, counted)}.`)
  if (!script) console.log(`At API prices these would have cost about $${listPrice.toFixed(2)}. On a plan that isn't billed, but it does count towards your limits.`)
  console.log(sealLine(seal))
}
console.log(`Everything is in ${relative(REPO, folder)}`)
