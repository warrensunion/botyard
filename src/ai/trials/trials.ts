// How often does a sketch work? npm run -s heavy -- node src/ai/trials/trials.ts examples/wall-stopper --count 50
// Stop it with Ctrl+C whenever you like. The same command carries on from there.
import { readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { parseArgs } from 'node:util'
import { compileSketch } from '../../chips/compile/compile.ts'
import { parseHex } from '../../chips/hex.ts'
import { describeTrials } from '../lab/lab.ts'
import { sealFiles, sealLine } from '../lab/seal.ts'
import { REPO, readSetup } from '../lab/setup.ts'
import { tally, UNSEEN } from './tally.ts'

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { sketch: { type: 'string' }, count: { type: 'string', default: '50' }, from: { type: 'string', default: String(UNSEEN) }, workers: { type: 'string', default: '2' } },
})
const setup = readSetup(positionals[0] ?? 'examples/wall-stopper', values.sketch && readFileSync(values.sketch, 'utf8'))
const seal = sealFiles(setup.root, { task: setup.taskFile, robot: setup.robotFile })
const programs: Record<string, Uint8Array> = {}
for (const [board, source] of Object.entries(setup.sketches)) {
  const built = await compileSketch(source)
  if (!built.ok) {
    console.error(built.diagnostics.map((d) => `line ${d.line ?? '?'}: ${d.message}`).join('\n'))
    process.exit(1)
  }
  programs[board] = parseHex(built.hex)
}
try {
  const began = performance.now()
  const { results, file, kept } = await tally(setup, seal, programs, Number(values.count), join(REPO, 'runs', 'trials'), {
    from: Number(values.from), workers: Number(values.workers),
    onResult: (r, done) => console.log(`${done} of ${values.count}: seed ${r.seed} ${r.outcome} at ${r.time.toFixed(2)} s${r.outcome === 'failed' ? `. ${r.reason}` : ''}`),
  })
  console.log(['', ...describeTrials(results), sealLine(seal), `${kept ? `${kept} were already done. ` : ''}Took ${((performance.now() - began) / 1000).toFixed(0)} s. Each result is in ${relative(REPO, file)}`].join('\n'))
} catch (error) {
  console.error(error instanceof Error ? error.message : error)
  process.exit(1)
}
