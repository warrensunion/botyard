// Runs one sketch over many layouts, writing each result down as it comes, so a stopped count carries on where it left off.
import { createHash } from 'node:crypto'
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Seal } from '../lab/seal.ts'
import type { Setup } from '../lab/setup.ts'
import { runTrials, type TrialResult } from './pool.ts'

/** The AI's own runs use seeds up to 999. Scores use these, so it can't have practised on them. */
export const UNSEEN = 1001

export interface Tally { results: TrialResult[]; file: string; /** How many were already done. */ kept: number }

export interface TallyOptions { from?: number; workers?: number; signal?: AbortSignal; onResult?: (result: TrialResult, done: number) => void }

/** Throws if any file that decides the outcome isn't the committed one. */
export async function tally(setup: Setup, seal: Seal, programs: Record<string, Uint8Array>, count: number, folder: string, options: TallyOptions = {}): Promise<Tally> {
  const refuse = () => {
    const problem = seal.problem()
    if (problem) throw new Error(problem)
  }
  refuse()
  const key = createHash('sha256').update(JSON.stringify(seal.hashes))
  for (const [board, bytes] of Object.entries(programs)) key.update(board).update(bytes)
  mkdirSync(folder, { recursive: true })
  const file = join(folder, `${setup.task.id}-${key.digest('hex').slice(0, 12)}.jsonl`)

  const known = new Map<number, TrialResult>()
  if (existsSync(file)) for (const line of readFileSync(file, 'utf8').split('\n')) {
    try {
      const result = JSON.parse(line) as TrialResult
      if (Number.isInteger(result.seed)) known.set(result.seed, result)
    } catch { /* The last line of a count that was cut off, or the empty one at the end. */ }
  }
  // Written afresh, so a half-written line can't run into the next one.
  writeFileSync(file, [JSON.stringify({ commit: seal.commit, hashes: seal.hashes, robot: setup.robotFile, task: setup.taskFile }), ...[...known.values()].map((r) => JSON.stringify(r)), ''].join('\n'))

  const from = options.from ?? UNSEEN
  const seeds = Array.from({ length: count }, (_, i) => from + i)
  const left = seeds.filter((seed) => !known.has(seed))
  let done = count - left.length
  const fresh = left.length ? await runTrials({ robot: setup.robot, task: setup.task, programs }, left, {
    workers: options.workers, signal: options.signal,
    onResult: (result) => {
      appendFileSync(file, `${JSON.stringify(result)}\n`)
      options.onResult?.(result, ++done)
    },
  }) : []
  refuse()
  const all = new Map([...known, ...fresh.map((r) => [r.seed, r] as const)])
  return { results: seeds.map((seed) => all.get(seed)!), file, kept: count - left.length }
}
