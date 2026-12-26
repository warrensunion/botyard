import { describe, expect, it } from 'vitest'
import { TaskFile } from '../core/format.ts'
import type { PhysicsEngine } from '../core/physics.ts'
import { GoalTracker } from './goals.ts'

/** A stand-in for the physics: the test says where the block is and what touches it. */
function world() {
  const at = { block: [0, 0, 0.02], bin: [0.3, 0, 0] } as Record<string, number[]>
  const state = { at, speed: 0, touching: [] as string[], time: 0 }
  const engine = {
    bodies: ['arm.base', 'block', 'bin'],
    get time() {
      return state.time
    },
    readPoses(out: Float64Array) {
      out.set([0, 0, 0, 1, 0, 0, 0])
      out.set([...at.block!, 1, 0, 0, 0], 7)
      // The bin is turned a quarter turn, so "inside" has to be judged in its own axes.
      out.set([...at.bin!, Math.SQRT1_2, 0, 0, Math.SQRT1_2], 14)
    },
    speed: () => state.speed,
    touching: () => state.touching,
    gap: () => 1,
  }
  return { state, engine: engine as unknown as PhysicsEngine }
}

const object = (id: string) => ({ id, shape: { type: 'box', size: [0.03, 0.03, 0.03] }, pos: [0, 0, 0] })
const task = TaskFile.parse({
  format: 'roborig.task/1', id: 'pick', title: 'Pick', ask: 'Put the block in the bin', timeLimit: 10, start: { pos: [0, 0, 0] }, objects: [object('block'), object('bin')],
  goals: [
    { type: 'lifted', object: 'block', atLeast: 0.05, for: 0.5 },
    { type: 'inside', object: 'block', of: 'bin', min: [-0.05, -0.02, 0], max: [0.05, 0.02, 0.08] },
    { type: 'released', object: 'block' },
    { type: 'resting', object: 'block', below: 0.01, for: 0.5 },
  ],
})

function start() {
  const { state, engine } = world()
  const tracker = new GoalTracker(task, engine, 'arm.base')
  return {
    state,
    met: () => tracker.report().goals.map((g) => g.met),
    outcome: () => tracker.report().outcome,
    wait(seconds: number) {
      for (let i = 0; i < Math.round(seconds * 100); i++) {
        state.time += 0.01
        tracker.check(0.01)
      }
    },
  }
}

describe('pick and place goals', () => {
  it('pass only once the block was lifted, placed, let go and still', () => {
    const w = start()
    w.wait(0.1)
    expect(w.met()).toEqual([false, false, true, false])
    Object.assign(w.state, { speed: 0.2, touching: ['gripper.left'] })
    w.state.at.block = [0.1, 0, 0.1]
    w.wait(0.6)
    expect(w.met()).toEqual([true, false, false, false])
    w.state.at.block = [0.3, 0.04, 0.02]
    Object.assign(w.state, { speed: 0, touching: ['bin'] })
    w.wait(0.3)
    expect(w.outcome()).toBe('running')
    w.wait(0.3)
    expect(w.outcome()).toBe('passed')
  })

  it('a quick hop does not count as lifting', () => {
    const w = start()
    for (let hop = 0; hop < 5; hop++) {
      w.state.at.block = [0, 0, 0.1]
      w.wait(0.3)
      w.state.at.block = [0, 0, 0.02]
      w.wait(0.05)
    }
    expect(w.met()[0]).toBe(false)
  })

  it('beside the bin is not in it', () => {
    const w = start()
    w.state.at.block = [0.34, 0, 0.02]
    w.wait(0.1)
    expect(w.met()[1]).toBe(false)
  })
})
