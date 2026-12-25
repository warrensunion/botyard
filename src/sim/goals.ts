import type { Goal, TaskFile } from '../core/format.ts'
import { compose, invert, type Pose } from '../core/math.ts'
import type { PhysicsEngine } from '../core/physics.ts'

export interface GoalStatus {
  goal: Goal
  met: boolean
  /** What was measured, in words. */
  detail: string
}

export interface GoalReport {
  /** running until every goal holds at once, a rule is broken, or time runs out. */
  outcome: 'running' | 'passed' | 'failed'
  /** Simulated time of the verdict, or now. */
  time: number
  reason: string
  goals: GoalStatus[]
}

const FAR = 100
/** What has been seen of one object so far. */
interface Watch {
  startHeight: number
  /** Highest it has been above its start, for the messages. */
  best: number
  /** Seconds in a row, by goal. */
  held: Map<Goal, number>
  done: Set<Goal>
}

const cm = (m: number) => `${(m * 100).toFixed(1)} cm`

/** Watches a run and decides whether the task is done. Measures the physics, never what the robot says. */
export class GoalTracker {
  private readonly task: TaskFile
  private readonly physics: PhysicsEngine
  private readonly root: number
  private readonly poses: Float64Array
  private readonly start: [number, number]
  private travelled = 0
  private stillFor = 0
  private readonly touched = new Set<string>()
  private readonly watched = new Map<string, Watch>()
  private readonly rootBody: string
  private final: GoalReport | null = null

  constructor(task: TaskFile, physics: PhysicsEngine, rootBody: string) {
    this.task = task
    this.physics = physics
    this.rootBody = rootBody
    this.root = physics.bodies.indexOf(rootBody)
    this.poses = new Float64Array(physics.bodies.length * 7)
    physics.readPoses(this.poses)
    this.start = [this.poses[this.root * 7]!, this.poses[this.root * 7 + 1]!]
    for (const g of task.goals) if (g.type === 'lifted' || g.type === 'resting') {
      if (!this.watched.has(g.object)) this.watched.set(g.object, { startHeight: this.pose(g.object).pos[2], best: 0, held: new Map(), done: new Set() })
    }
  }

  private pose(body: string): Pose {
    const at = this.physics.bodies.indexOf(body) * 7
    if (at < 0) throw new Error(`The task has a goal about "${body}", which isn't in it`)
    const p = this.poses
    return { pos: [p[at]!, p[at + 1]!, p[at + 2]!], quat: [p[at + 3]!, p[at + 4]!, p[at + 5]!, p[at + 6]!] }
  }

  check(dt: number): void {
    if (this.final) return
    this.physics.readPoses(this.poses)
    this.travelled = Math.max(this.travelled, Math.hypot(this.poses[this.root * 7]! - this.start[0], this.poses[this.root * 7 + 1]! - this.start[1]))
    const limit = this.task.goals.find((g) => g.type === 'stopped')?.below ?? 0
    this.stillFor = this.physics.speed(this.rootBody) < limit ? this.stillFor + dt : 0
    for (const g of this.task.goals) if (g.type === 'no-touch' && this.physics.gap(g.object, 0.01) <= 0) this.touched.add(g.object)
    for (const g of this.task.goals) {
      if (g.type !== 'lifted' && g.type !== 'resting') continue
      const w = this.watched.get(g.object)!
      const rise = this.pose(g.object).pos[2] - w.startHeight
      w.best = Math.max(w.best, rise)
      const holds = g.type === 'lifted' ? rise >= g.atLeast : this.physics.speed(g.object) < g.below
      const held = holds ? (w.held.get(g) ?? 0) + dt : 0
      w.held.set(g, held)
      if (g.type === 'lifted' && held >= g.for - 1e-9) w.done.add(g)
    }

    const goals = this.task.goals.map((g) => this.measure(g))
    const time = this.physics.time
    const broken = goals.find((s) => s.goal.type === 'no-touch' && !s.met)
    if (broken) this.final = { outcome: 'failed', time, reason: broken.detail, goals }
    else if (goals.every((s) => s.met)) this.final = { outcome: 'passed', time, reason: 'Every goal held at the same moment', goals }
    else if (time >= this.task.timeLimit) {
      this.final = { outcome: 'failed', time, reason: `Out of time: ${goals.filter((s) => !s.met).map((s) => s.detail).join('; ')}`, goals }
    }
  }

  report(): GoalReport {
    return this.final ?? { outcome: 'running', time: this.physics.time, reason: '', goals: this.task.goals.map((g) => this.measure(g)) }
  }

  private measure(goal: Goal): GoalStatus {
    switch (goal.type) {
      case 'gap': {
        const gap = this.physics.gap(goal.object, FAR)
        return { goal, met: gap >= goal.min && gap <= goal.max, detail: `${cm(gap)} from the ${goal.object}, needs ${+(goal.min * 100).toFixed(1)} to ${+(goal.max * 100).toFixed(1)}` }
      }
      case 'stopped':
        return { goal, met: this.stillFor >= goal.for - 1e-9, detail: `still for ${this.stillFor.toFixed(1)} s, needs ${goal.for}` }
      case 'moved':
        return { goal, met: this.travelled >= goal.atLeast, detail: `moved ${cm(this.travelled)}, needs ${+(goal.atLeast * 100).toFixed(1)}` }
      case 'lifted': {
        const w = this.watched.get(goal.object)!
        return { goal, met: w.done.has(goal), detail: `lifted the ${goal.object} ${cm(w.best)}, needs ${+(goal.atLeast * 100).toFixed(1)} for ${goal.for} s` }
      }
      case 'inside': {
        const at = compose(invert(this.pose(goal.of)), this.pose(goal.object)).pos
        const met = at.every((v, i) => v >= goal.min[i]! && v <= goal.max[i]!)
        return { goal, met, detail: `the ${goal.object} is ${met ? '' : 'not '}in the ${goal.of}` }
      }
      case 'resting': {
        const held = this.watched.get(goal.object)!.held.get(goal) ?? 0
        return { goal, met: held >= goal.for - 1e-9, detail: `the ${goal.object} has been still for ${held.toFixed(1)} s, needs ${goal.for}` }
      }
      case 'released': {
        // Robot bodies are named "instance.body". Nothing else has a dot.
        const met = !this.physics.touching(goal.object).some((other) => other.includes('.'))
        return { goal, met, detail: met ? `let go of the ${goal.object}` : `still touching the ${goal.object}` }
      }
      case 'no-touch': {
        const hit = this.touched.has(goal.object)
        return { goal, met: !hit, detail: hit ? `hit the ${goal.object}` : `has not touched the ${goal.object}` }
      }
    }
  }
}
