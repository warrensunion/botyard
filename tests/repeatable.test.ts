import { createHash } from 'node:crypto'
import { expect, it } from 'vitest'
import type { Simulation } from '../src/sim/simulation.ts'
import { startWallStopper } from './bench.ts'

/** Every body position and every electrical reading, to the last bit. */
const fingerprint = (sim: Simulation) => {
  const poses = new Float64Array(sim.physics.bodies.length * 7)
  sim.physics.readPoses(poses)
  return createHash('sha256').update(poses).update(Float64Array.from(sim.probes, (p) => p.read())).digest('hex')
}

it('gives the same run twice for one seed, and a different run for another', async () => {
  const runs = [7, 7, 8].map(async (seed) => {
    const sim = await startWallStopper(seed)
    sim.run(1.5)
    const print = fingerprint(sim)
    sim.dispose()
    return print
  })
  const [a, b, c] = await Promise.all(runs)
  expect(a).toBe(b)
  expect(a).not.toBe(c)
})

it('keeps working when other simulations start beside it', async () => {
  const first = await startWallStopper(0)
  const others: Simulation[] = []
  for (let i = 0; i < 4; i++) others.push(await startWallStopper(0))
  first.run(0.5)
  expect(first.probe('leftMotor.speed')).toBeGreaterThan(5)
  expect(first.events).toEqual([])
  for (const sim of [first, ...others]) sim.dispose()
})
