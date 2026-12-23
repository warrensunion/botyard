import { cos, log, sin } from './dmath.ts'

/** Small seeded random generator (mulberry32). Same seed, same sequence, on every machine. */
export class Random {
  private state: number
  private spare: number | null = null
  constructor(seed: number) {
    this.state = seed >>> 0
  }
  /** Uniform in [0, 1). */
  next(): number {
    this.state = (this.state + 0x6d2b79f5) >>> 0
    let t = this.state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  /** Uniform in [-size, size). */
  spread(size: number): number {
    return (this.next() * 2 - 1) * size
  }
  /** Normal distribution with mean 0 and standard deviation 1. */
  normal(): number {
    if (this.spare !== null) {
      const s = this.spare
      this.spare = null
      return s
    }
    let u = 0
    while (u === 0) u = this.next()
    const r = Math.sqrt(-2 * log(u))
    const a = 2 * Math.PI * this.next()
    this.spare = r * sin(a)
    return r * cos(a)
  }
  /** A separate stream for one component, so adding a part doesn't change another part's noise. */
  static named(seed: number, name: string): Random {
    let h = 2166136261 ^ seed
    for (let i = 0; i < name.length; i++) h = Math.imul(h ^ name.charCodeAt(i), 16777619)
    return new Random(h)
  }
}
