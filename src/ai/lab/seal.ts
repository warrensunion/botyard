// Makes sure nobody moved the goalposts. Every file that decides how a run turns out is compared with the copy in the
// last commit, byte for byte, both when we start and again when we score.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const SIMULATOR = ['src/core', 'src/circuits', 'src/physics', 'src/sim', 'src/parts', 'src/chips', 'src/ai/lab', 'src/ai/mcp', 'src/ai/trials', 'src/ai/tools.ts', 'package-lock.json']
const GOALS = 'src/sim/goals.ts'

export interface Seal {
  /** The commit files were compared with, or null outside a git checkout. */
  readonly commit: string | null
  /** One hash for each group of files, for the record. */
  readonly hashes: Readonly<Record<string, string>>
  /** Why nothing can be scored, or null if every file matches. */
  problem(): string | null
}

/** Git's own name for a file's contents. Files are stored with plain line endings, whatever this checkout uses. */
function matches(bytes: Buffer, blob: string): boolean {
  const name = (b: Buffer) => createHash('sha1').update(`blob ${b.length}\0`).update(b).digest('hex')
  return name(bytes) === blob || name(Buffer.from(bytes.toString('latin1').replaceAll('\r\n', '\n'), 'latin1')) === blob
}

export function sealFiles(root: string, files: { task: string; robot: string }): Seal {
  let commit: string | null = null
  const committed = new Map<string, string>()
  try {
    const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 16 << 20, windowsHide: true })
    commit = git('rev-parse', 'HEAD').trim()
    for (const line of git('ls-tree', '-r', '-z', commit, '--', files.task, files.robot, 'parts', ...SIMULATOR).split('\0')) {
      const [, blob, path] = /^\d+ blob (\w+)\t(.+)$/s.exec(line) ?? []
      // Tests can't change how a run turns out.
      if (blob && path && !path.endsWith('.test.ts')) committed.set(path, blob)
    }
  } catch {
    commit = null
  }

  const changed = (): string | null => {
    for (const file of [files.task, files.robot]) if (!committed.has(file)) return `${file} isn't in the last commit`
    for (const [path, blob] of committed) {
      const at = join(root, path)
      if (!existsSync(at)) return `${path} is missing`
      if (!matches(readFileSync(at), blob)) return `${path} is not the same as in commit ${commit!.slice(0, 7)}`
    }
    return null
  }
  const group = (path: string) => (path === files.task ? 'task' : path === files.robot ? 'robot' : path === GOALS ? 'goals' : path.startsWith('parts/') ? 'parts' : 'simulator')
  const sums = new Map(['task', 'robot', 'parts', 'goals', 'simulator'].map((name) => [name, createHash('sha256')]))
  for (const [path, blob] of committed) sums.get(group(path))!.update(`${path} ${blob}\n`)

  // The code is already loaded by now, so a file that was wrong at the start still counts after it's put back.
  const atStart = commit ? changed() : null
  return {
    commit,
    hashes: Object.fromEntries([...sums].map(([name, sum]) => [name, sum.digest('hex').slice(0, 12)])),
    problem() {
      const why = commit ? (atStart ?? changed()) : "this isn't a git checkout, so there is nothing to compare the files with"
      return why && `Not scored: ${why}. The task, the robot, its parts and the simulator have to be the committed ones. Only a person can put that right.`
    },
  }
}

export const sealLine = (seal: Seal): string => `Scored with commit ${seal.commit?.slice(0, 7) ?? 'none'}: ${Object.entries(seal.hashes).map(([name, hash]) => `${name} ${hash}`).join(', ')}`
