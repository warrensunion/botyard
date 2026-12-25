import { parentPort, workerData } from 'node:worker_threads'
import { LIBRARY } from '../../parts/library.ts'
import { Simulation } from '../../sim/simulation.ts'
import type { Job, TrialResult } from './pool.ts'

const job = workerData as Job

parentPort!.on('message', async (seed: number) => {
  const sim = await Simulation.create({ ...job, library: LIBRARY, seed })
  try {
    // The task's own time limit ends every run.
    while (sim.goalReport.outcome === 'running') sim.run(0.1)
    const { outcome, time, reason, goals } = sim.goalReport
    const events = new Map<string, TrialResult['events'][number]>()
    for (const { source, severity, message } of sim.events) {
      const key = `${source} ${message.replace(/-?\d+(\.\d+)?/g, '#')}`
      const seen = events.get(key)
      if (seen) seen.count++
      else events.set(key, { source, severity, message, count: 1 })
    }
    parentPort!.postMessage({ seed, outcome: outcome as TrialResult['outcome'], time, reason, goals: goals.map(({ met, detail }) => ({ met, detail })), events: [...events.values()] } satisfies TrialResult)
  } finally {
    sim.dispose()
  }
})
