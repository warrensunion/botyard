import type { Goal, TaskFile } from '../core/format.ts'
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
  private final: GoalReport | null = null

  constructor(task: TaskFile, physics: PhysicsEngine, rootBody: string) {
    this.task = task
    this.physics = physics
    this.root = physics.bodies.indexOf(rootBody)
    this.poses = new Float64Array(physics.bodies.length * 7)
    physics.readPoses(this.poses)
    this.start = [this.poses[this.root * 7]!, this.poses[this.root * 7 + 1]!]
  }

  check(dt: number): void {
    if (this.final) return
    this.physics.readPoses(this.poses)
    this.travelled = Math.max(this.travelled, Math.hypot(this.poses[this.root * 7]! - this.start[0], this.poses[this.root * 7 + 1]! - this.start[1]))
    const limit = this.task.goals.find((g) => g.type === 'stopped')?.below ?? 0
    this.stillFor = this.physics.rootSpeed() < limit ? this.stillFor + dt : 0
    for (const g of this.task.goals) if (g.type === 'no-touch' && this.physics.gap(g.object, 0.01) <= 0) this.touched.add(g.object)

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
      case 'no-touch': {
        const hit = this.touched.has(goal.object)
        return { goal, met: !hit, detail: hit ? `hit the ${goal.object}` : `has not touched the ${goal.object}` }
      }
    }
  }
}
