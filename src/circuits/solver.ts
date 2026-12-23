// Nodal analysis for the power side of a robot: batteries, bridges, windings, regulators.
//
// Every element is a straight-line relation between node voltages and currents for one short
// slice of time. Elements that switch (diodes, regulators) pick a state, the network is solved,
// and `settle` says whether the state still fits the answer. If not, it is solved again.
// Inductors and capacitors use backward Euler, which cannot ring or blow up.

export interface Element {
  /** Nodes this element touches, used to find separate circuits. */
  readonly nodes: readonly number[]
  stamp(m: Matrix, dt: number): void
  /** Updates the switching state from the solved voltages. Returns true if nothing changed. */
  settle?(v: Float64Array): boolean
  /** Called once per slice after everything has settled. */
  commit?(v: Float64Array, dt: number): void
}

/** The equations G·v = i. Positive current flows into a node. */
export class Matrix {
  readonly n: number
  readonly g: Float64Array
  readonly i: Float64Array
  /** Node number to row. Most nodes on a robot carry no current, so they get no row. */
  private readonly row: Int32Array

  constructor(n: number, row: Int32Array) {
    this.n = n
    this.row = row
    this.g = new Float64Array(n * n)
    this.i = new Float64Array(n)
  }

  clear(): void {
    this.g.fill(0)
    this.i.fill(0)
  }

  conductance(a: number, b: number, g: number): void {
    const { n } = this
    a = this.row[a]!
    b = this.row[b]!
    this.g[a * n + a]! += g
    this.g[b * n + b]! += g
    this.g[a * n + b]! -= g
    this.g[b * n + a]! -= g
  }

  /** A fixed current that leaves node `from` and enters node `to`. */
  current(from: number, to: number, amps: number): void {
    this.i[this.row[from]!]! -= amps
    this.i[this.row[to]!]! += amps
  }

  /** A current from `from` to `to` equal to g·(v[plus] − v[minus]). */
  controlled(from: number, to: number, plus: number, minus: number, g: number): void {
    const { n, row } = this
    from = row[from]!
    to = row[to]!
    plus = row[plus]!
    minus = row[minus]!
    this.g[from * n + plus]! += g
    this.g[from * n + minus]! -= g
    this.g[to * n + plus]! -= g
    this.g[to * n + minus]! += g
  }
}

/** Leakage that ties every node down, so an unconnected wire has a defined voltage. */
const LEAK = 1e-9
const MAX_PASSES = 40

export class Circuit {
  readonly v: Float64Array
  /** Slices where the switching states never agreed. Should stay at zero. */
  unsettled = 0
  solves = 0

  private readonly elements: readonly Element[]
  private readonly matrix: Matrix
  private readonly references: number[]
  private readonly lu: Float64Array
  private readonly x: Float64Array
  /** Row to node number. */
  private readonly used: number[]

  /** `grounds` are the preferred zero-volt nodes; each separate circuit uses the first it contains. */
  constructor(nodeCount: number, elements: readonly Element[], grounds: readonly number[]) {
    this.elements = elements
    this.used = [...new Set(elements.flatMap((e) => e.nodes))].sort((a, b) => a - b)
    const row = new Int32Array(nodeCount).fill(-1)
    this.used.forEach((node, i) => (row[node] = i))
    this.matrix = new Matrix(this.used.length, row)
    this.v = new Float64Array(nodeCount)
    this.lu = new Float64Array(this.used.length ** 2)
    this.x = new Float64Array(this.used.length)
    this.references = pickReferences(nodeCount, elements, grounds).map((node) => row[node]!).filter((i) => i >= 0)
  }

  /** Advances the network by `dt` seconds. Use a tiny `dt` to see the effect of a switch right away. */
  advance(dt: number): void {
    for (let pass = 0; pass < MAX_PASSES; pass++) {
      this.solve(dt)
      let settled = true
      for (const e of this.elements) if (e.settle && !e.settle(this.v)) settled = false
      if (settled) break
      if (pass === MAX_PASSES - 1) this.unsettled++
    }
    for (const e of this.elements) e.commit?.(this.v, dt)
  }

  private solve(dt: number): void {
    const { matrix: m, lu, x } = this
    const { n } = m
    this.solves++
    m.clear()
    for (let k = 0; k < n; k++) m.g[k * n + k]! += LEAK
    for (const r of this.references) m.g[r * n + r]! += 1
    for (const e of this.elements) e.stamp(m, dt)

    lu.set(m.g)
    x.set(m.i)
    for (let k = 0; k < n; k++) {
      let p = k
      for (let r = k + 1; r < n; r++) if (Math.abs(lu[r * n + k]!) > Math.abs(lu[p * n + k]!)) p = r
      if (p !== k) {
        for (let c = k; c < n; c++) {
          const t = lu[k * n + c]!
          lu[k * n + c] = lu[p * n + c]!
          lu[p * n + c] = t
        }
        const t = x[k]!
        x[k] = x[p]!
        x[p] = t
      }
      const pivot = lu[k * n + k]!
      for (let r = k + 1; r < n; r++) {
        const f = lu[r * n + k]! / pivot
        if (f === 0) continue
        for (let c = k + 1; c < n; c++) lu[r * n + c]! -= f * lu[k * n + c]!
        x[r]! -= f * x[k]!
      }
    }
    for (let k = n - 1; k >= 0; k--) {
      let s = x[k]!
      for (let c = k + 1; c < n; c++) s -= lu[k * n + c]! * x[c]!
      x[k] = s / lu[k * n + k]!
    }
    for (let k = 0; k < n; k++) this.v[this.used[k]!] = x[k]!
  }
}

function pickReferences(n: number, elements: readonly Element[], grounds: readonly number[]): number[] {
  const group = Array.from({ length: n }, (_, i) => i)
  const find = (i: number): number => (group[i] === i ? i : (group[i] = find(group[i]!)))
  for (const e of elements) for (const node of e.nodes) group[find(node)] = find(e.nodes[0]!)
  const chosen = new Map<number, number>()
  for (const g of grounds) if (!chosen.has(find(g))) chosen.set(find(g), g)
  for (let i = 0; i < n; i++) if (!chosen.has(find(i))) chosen.set(find(i), i)
  return [...chosen.values()]
}
