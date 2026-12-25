// How fast the simulator runs on this computer: npm run heavy -- node scripts/speed.ts
// 1.0x means one simulated second takes one real second. On a busy machine that reads low, so it also
// prints how busy the CPU was, and the speed per CPU-second, which leaves out time spent waiting for a turn.
import { cpus } from 'node:os'
import { startWallStopper } from '../tests/bench.ts'

const RUNS = 5
const SECONDS = 3

const busy = () => cpus().map(({ times: t }) => ({ idle: t.idle, all: t.user + t.nice + t.sys + t.irq + t.idle }))
/** Share of the whole CPU that was in use since `before`, from 0 to 1. */
function load(before: ReturnType<typeof busy>): number {
  const now = busy()
  const sum = (f: (i: number) => number) => now.reduce((total, _, i) => total + f(i), 0)
  return 1 - sum((i) => now[i]!.idle - before[i]!.idle) / sum((i) => now[i]!.all - before[i]!.all)
}

const quiet = busy()
await new Promise((done) => setTimeout(done, 3000))
console.log(`CPU before starting: ${(load(quiet) * 100).toFixed(0)}% busy`)

const middle = (all: number[]) => all.slice(1).sort((a, b) => a - b)[(all.length - 1) >> 1]!.toFixed(2)
const speeds: number[] = []
const perCpu: number[] = []
for (let run = 0; run < RUNS; run++) {
  const sim = await startWallStopper(0)
  const before = busy()
  const cpu = process.cpuUsage()
  const began = performance.now()
  sim.run(SECONDS)
  const speed = (SECONDS * 1000) / (performance.now() - began)
  const { user, system } = process.cpuUsage(cpu)
  const own = (SECONDS * 1e6) / (user + system)
  console.log(`run ${run + 1}: ${speed.toFixed(2)}x real time, ${own.toFixed(2)}x per CPU-second, computer ${(load(before) * 100).toFixed(0)}% busy`)
  speeds.push(speed)
  perCpu.push(own)
  sim.dispose()
}
// The first run includes the JavaScript engine warming up.
console.log(`steady: ${middle(speeds)}x real time, ${middle(perCpu)}x per CPU-second (middle of runs 2 to ${RUNS}, ${SECONDS} s of wall-stopper each)`)
