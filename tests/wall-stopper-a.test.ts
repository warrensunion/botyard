// Real firmware, circuit, motors and physics together, from different starting places.
import { expect, it } from 'vitest'
import { startWallStopper } from './bench.ts'

it.each([0, 1, 2])('the wall stopper stops before the wall, seed %i', async (seed) => {
  const sim = await startWallStopper(seed)
  while (sim.goalReport.outcome === 'running') sim.run(0.1)
  expect(sim.goalReport.outcome, JSON.stringify(sim.goalReport)).toBe('passed')
  expect(sim.events.filter((e) => e.severity === 'fault')).toEqual([])
  sim.dispose()
})
