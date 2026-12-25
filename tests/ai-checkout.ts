// A throwaway git checkout with a copy of everything that decides how a run turns out.
import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { REPO } from '../src/ai/lab/setup.ts'

const FILES = ['tasks', 'parts', 'examples', 'src/core', 'src/sim']

export function checkout(): { root: string; git: (...args: string[]) => string; remove: () => void } {
  const root = mkdtempSync(join(tmpdir(), 'botyard-seal-'))
  for (const file of FILES) {
    mkdirSync(dirname(join(root, file)), { recursive: true })
    cpSync(join(REPO, file), join(root, file), { recursive: true })
  }
  const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'core.autocrlf=false', ...args], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
  git('init', '-q')
  git('add', '-A')
  git('commit', '-q', '-m', 'Start')
  return { root, git, remove: () => rmSync(root, { recursive: true, force: true }) }
}
