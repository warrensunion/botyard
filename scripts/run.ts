// Runs a robot headless and prints what happened: node scripts/run.ts examples/wall-stopper --seed 3
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { compileSketch } from '../src/chips/compile/compile.ts'
import { parseHex } from '../src/chips/hex.ts'
import { ExampleFile, RobotFile, TaskFile } from '../src/core/format.ts'
import { LIBRARY } from '../src/parts/library.ts'
import { Simulation } from '../src/sim/simulation.ts'

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { task: { type: 'string' }, seed: { type: 'string', default: '0' }, serial: { type: 'boolean', default: false } },
})
const folder = positionals[0] ?? 'examples/wall-stopper'
const robot = RobotFile.parse(JSON.parse(readFileSync(join(folder, 'robot.json'), 'utf8')))
const taskId = values.task ?? ExampleFile.parse(JSON.parse(readFileSync(join(folder, 'example.json'), 'utf8'))).task
const task = TaskFile.parse(JSON.parse(readFileSync(join('tasks', `${taskId}.json`), 'utf8')))

const programs: Record<string, Uint8Array> = {}
for (const [board, file] of Object.entries(robot.firmware)) {
  const began = performance.now()
  const result = await compileSketch(readFileSync(join(folder, file), 'utf8'))
  if (!result.ok) {
    for (const d of result.diagnostics) console.error(`${file}:${d.line ?? '?'}: ${d.message}`)
    process.exit(1)
  }
  programs[board] = parseHex(result.hex)
  console.log(`compiled ${file} in ${((performance.now() - began) / 1000).toFixed(1)} s: ${result.flashBytes} bytes of flash, ${result.ramBytes} of RAM`)
}

const sim = await Simulation.create({ robot, task, library: LIBRARY, programs, seed: Number(values.seed) })
const began = performance.now()
const cpu = process.cpuUsage()
while (sim.goalReport.outcome === 'running') {
  sim.run(0.25)
  const serial = sim.takeSerial()
  if (values.serial) process.stdout.write(serial)
  if (sim.steps % 500 === 0) console.log(sim.probes.map((p) => `${p.id}=${p.read().toFixed(2)}`).join('  '))
}
const used = process.cpuUsage(cpu)
for (const e of sim.events) console.log(`[${e.time.toFixed(3)} s] ${e.severity} ${e.source}: ${e.message}`)
const { outcome, time, reason, goals } = sim.goalReport
console.log(`${outcome} at ${time.toFixed(2)} s. ${reason}`)
for (const g of goals) console.log(`  ${g.met ? 'yes' : 'no '} ${g.detail}`)
console.log(`speed: ${(time / ((performance.now() - began) / 1000)).toFixed(2)}x real time, ${(time / ((used.user + used.system) / 1e6)).toFixed(2)}x per CPU-second`)
sim.dispose()
