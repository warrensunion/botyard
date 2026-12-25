// What the rest of the simulator needs from a physics engine. MuJoCo sits behind this.
import type { Vec3 } from './format.ts'

export interface RayHit {
  distance: number
  /** 1 if the ray met the surface head-on, 0 if it only grazed it. */
  facing: number
  /** "instance.body" for robot parts, or the task object's id, or "floor". */
  body: string
  /** How much light the surface sends back, 0 for black to 1 for white. Worked out from its colour, so it's an estimate. */
  shade: number
}

export interface ContactForce {
  /** What it is touching: "instance.body", a task object's id, or "floor". */
  other: string
  /** Newtons on the body that was asked about, in world axes. */
  force: Vec3
  /** Where, in world axes. */
  pos: Vec3
}

export interface PhysicsEngine {
  readonly timestep: number
  /** Seconds since the start. */
  readonly time: number
  /** Names in the order `readPoses` writes them. */
  readonly bodies: readonly string[]

  step(): void
  /** Radians per second for hinges, metres per second for slides. */
  jointSpeed(joint: string): number
  jointPosition(joint: string): number
  /** Torque or force on a joint for the next step only. Its reaction goes to the parent body. */
  push(joint: string, amount: number): void

  /** Writes [x, y, z, qw, qx, qy, qz] per body. */
  readPoses(out: Float32Array | Float64Array): void
  /** Casts a ray from a point fixed to a body, ignoring that body. Null if nothing is in range. */
  ray(fromBody: string, origin: Vec3, direction: Vec3, maxDistance: number): RayHit | null
  /** Names of bodies in contact with `body` right now. */
  touching(body: string): string[]
  /** Every contact on a body right now, with its force. For tests, goals and what the AI is told, never for robot code. */
  contacts(body: string): ContactForce[]
  /** Smallest gap between any part of the robot and an object, or `cap` if further. */
  gap(object: string, cap: number): number
  /** Speed of a body's own centre, metres per second. */
  speed(body: string): number
  warnings(): string[]
  dispose(): void
}
