// Runs one compiled sketch on many layouts, a few at a time, each in its own thread.
import { Worker } from 'node:worker_threads'
import type { RobotFile, TaskFile } from '../../core/format.ts'

export interface Job { robot: RobotFile; task: TaskFile; programs: Record<string, Uint8Array> }

export interface TrialResult {
  seed: number
  outcome: 'passed' | 'failed'
  time: number
  reason: string
  goals: { met: boolean; detail: string }[]
  /** Each kind of event, with its first wording and how often it came. */
  events: { source: string; severity: string; message: string; count: number }[]
}

/** This laptop has six cores and other work to do. */
export const WORKERS = 2

export async function runTrials(job: Job, seeds: readonly number[], options: { workers?: number; signal?: AbortSignal; onResult?: (result: TrialResult) => void } = {}): Promise<TrialResult[]> {
  const waiting = [...seeds]
  const results: TrialResult[] = []
  const crew = Array.from({ length: Math.min(options.workers ?? WORKERS, seeds.length) }, () => new Worker(new URL('./trial-worker.ts', import.meta.url), { workerData: job }))
  try {
    await Promise.all(crew.map((worker) => new Promise<void>((done, failed) => {
      const next = () => {
        const seed = waiting.shift()
        if (seed === undefined) done()
        else worker.postMessage(seed)
      }
      options.signal?.addEventListener('abort', () => failed(options.signal!.reason), { once: true })
      worker.on('error', failed)
      worker.on('exit', (code) => failed(new Error(`A trial stopped early (code ${code})`)))
      worker.on('message', (result: TrialResult) => {
        results.push(result)
        options.onResult?.(result)
        next()
      })
      options.signal?.throwIfAborted()
      next()
    })))
  } finally {
    await Promise.all(crew.map((worker) => worker.terminate()))
  }
  return results.sort((a, b) => a.seed - b.seed)
}
