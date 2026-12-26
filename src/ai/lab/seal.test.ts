import { mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { checkout } from '../../../tests/ai-checkout.ts'
import { sealFiles } from './seal.ts'

const files = { task: 'tasks/stop-before-wall.json', robot: 'examples/wall-stopper/robot.json' }
let copy: ReturnType<typeof checkout>
beforeAll(() => {
  copy = checkout()
})
afterAll(() => copy.remove())

/** Runs `body` while one byte of a file is different. */
function changed(file: string, body: () => void): void {
  const path = join(copy.root, file)
  const before = readFileSync(path)
  const after = Buffer.from(before)
  after[after.length >> 1]! ^= 1
  writeFileSync(path, after)
  try {
    body()
  } finally {
    writeFileSync(path, before)
  }
}

describe('scoring', () => {
  it.each([files.task, files.robot, 'parts/tt-motor/part.json', 'src/sim/goals.ts', 'src/core/materials.ts'])('refuses when one byte of %s changes, and names it', (file) => {
    const seal = sealFiles(copy.root, files)
    expect(seal.problem()).toBeNull()
    changed(file, () => expect(seal.problem()).toContain(file))
    expect(seal.problem()).toBeNull()
  })

  it('still refuses once a file that was wrong at the start is put back, because the wrong one was loaded', () => {
    let seal!: ReturnType<typeof sealFiles>
    changed(files.task, () => {
      seal = sealFiles(copy.root, files)
    })
    expect(seal.problem()).toContain(files.task)
  })

  it("isn't fooled when git is told to ignore the change", () => {
    copy.git('update-index', '--assume-unchanged', files.task)
    changed(files.task, () => {
      expect(copy.git('status', '--short')).toBe('')
      expect(sealFiles(copy.root, files).problem()).toContain(files.task)
    })
  })

  it('notices a missing file, and a task that was never committed', () => {
    const [from, to] = [join(copy.root, 'parts/wheel-tt/part.json'), join(copy.root, 'moved.json')]
    renameSync(from, to)
    expect(sealFiles(copy.root, files).problem()).toContain('parts/wheel-tt/part.json is missing')
    renameSync(to, from)
    expect(sealFiles(copy.root, { ...files, task: 'tasks/easy.json' }).problem()).toContain("tasks/easy.json isn't in the last commit")
  })

  it('accepts Windows line endings, which git adds by itself', () => {
    const path = join(copy.root, files.task)
    const before = readFileSync(path, 'utf8')
    writeFileSync(path, before.replaceAll(/\r?\n/g, '\r\n'))
    expect(sealFiles(copy.root, files).problem()).toBeNull()
    writeFileSync(path, before)
  })

  it('refuses outside a git checkout', () => {
    const empty = mkdtempSync(join(tmpdir(), 'roborig-empty-'))
    expect(sealFiles(empty, files).problem()).toContain("isn't a git checkout")
    rmSync(empty, { recursive: true })
  })

  it('gives each group of files its own hash', () => {
    const one = sealFiles(copy.root, files).hashes
    const two = sealFiles(copy.root, { ...files, task: 'tasks/wood-in-bin.json' }).hashes
    expect(Object.keys(one)).toEqual(['task', 'robot', 'parts', 'goals', 'simulator'])
    expect(two).toEqual({ ...one, task: expect.not.stringMatching(one.task!) })
  })
})
