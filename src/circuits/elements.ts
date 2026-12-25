import { exp } from '../core/dmath.ts'
import type { Element, Matrix } from './solver.ts'

/** Current through a blocked junction, as a conductance. */
const OFF = 1e-9
/** Slack on switching decisions, so rounding error cannot flip a state back and forth. */
const EPS = 1e-9

export class Resistor implements Element {
  readonly nodes: readonly number[]
  ohms: number
  constructor(a: number, b: number, ohms: number) {
    this.nodes = [a, b]
    this.ohms = ohms
  }
  stamp(m: Matrix): void {
    m.conductance(this.nodes[0]!, this.nodes[1]!, 1 / this.ohms)
  }
  current(v: Float64Array): number {
    return (v[this.nodes[0]!]! - v[this.nodes[1]!]!) / this.ohms
  }
}

/** A voltage behind a resistance: a battery, or a pin that drives a wire. */
export class Source implements Element {
  readonly nodes: readonly number[]
  volts: number
  ohms: number
  /** Current out of the positive end, averaged over the last slice. */
  amps = 0
  onCommit: ((amps: number, dt: number) => void) | null = null
  constructor(plus: number, minus: number, volts: number, ohms: number) {
    this.nodes = [plus, minus]
    this.volts = volts
    this.ohms = ohms
  }
  stamp(m: Matrix): void {
    const [plus, minus] = this.nodes as [number, number]
    m.conductance(plus, minus, 1 / this.ohms)
    m.current(minus, plus, this.volts / this.ohms)
  }
  commit(v: Float64Array, dt: number): void {
    this.amps = (this.volts - (v[this.nodes[0]!]! - v[this.nodes[1]!]!)) / this.ohms
    this.onCommit?.(this.amps, dt)
  }
}

export class Capacitor implements Element {
  readonly nodes: readonly number[]
  readonly farads: number
  volts: number
  constructor(plus: number, minus: number, farads: number, volts = 0) {
    this.nodes = [plus, minus]
    this.farads = farads
    this.volts = volts
  }
  stamp(m: Matrix, dt: number): void {
    const [plus, minus] = this.nodes as [number, number]
    const g = this.farads / dt
    m.conductance(plus, minus, g)
    m.current(minus, plus, g * this.volts)
  }
  commit(v: Float64Array): void {
    this.volts = v[this.nodes[0]!]! - v[this.nodes[1]!]!
  }
}

/**
 * One-way conduction with a threshold and a slope: a diode, or a saturated transistor.
 * `enabled` false means the path is open whatever the voltage, like a transistor with no base drive.
 */
export class Junction implements Element {
  readonly nodes: readonly number[]
  readonly threshold: number
  readonly ohms: number
  enabled = true
  private on = false
  constructor(from: number, to: number, threshold: number, ohms: number) {
    this.nodes = [from, to]
    this.threshold = threshold
    this.ohms = ohms
  }
  stamp(m: Matrix): void {
    const [a, b] = this.nodes as [number, number]
    if (this.on && this.enabled) {
      m.conductance(a, b, 1 / this.ohms)
      m.current(b, a, this.threshold / this.ohms)
    } else m.conductance(a, b, OFF)
  }
  settle(v: Float64Array): boolean {
    const over = v[this.nodes[0]!]! - v[this.nodes[1]!]! - this.threshold
    const on = this.enabled && (this.on ? over > -EPS : over > EPS)
    const same = on === this.on
    this.on = on
    return same
  }
  current(v: Float64Array): number {
    if (!this.on || !this.enabled) return 0
    return (v[this.nodes[0]!]! - v[this.nodes[1]!]! - this.threshold) / this.ohms
  }
}

/** A switch that carries current both ways when closed, like a MOSFET that is turned on. */
export class Switch implements Element {
  readonly nodes: readonly number[]
  readonly ohms: number
  closed = false
  constructor(a: number, b: number, ohms: number) {
    this.nodes = [a, b]
    this.ohms = ohms
  }
  stamp(m: Matrix): void {
    m.conductance(this.nodes[0]!, this.nodes[1]!, this.closed ? 1 / this.ohms : OFF)
  }
}

/** Motor winding: resistance and inductance in series with a voltage made by the spinning rotor. */
export class Winding implements Element {
  readonly nodes: readonly number[]
  readonly ohms: number
  readonly henries: number
  /** Back-EMF in volts. Set from the rotor speed before each slice. */
  emf = 0
  amps = 0
  /** Amp-seconds and joules of heat since last cleared, for average torque and temperature. */
  charge = 0
  heat = 0
  constructor(plus: number, minus: number, ohms: number, henries: number) {
    this.nodes = [plus, minus]
    this.ohms = ohms
    this.henries = henries
  }
  /**
   * With a steady voltage, winding current follows a known exponential. `carry` is how much of the
   * old current survives the slice, so the end current is exact however long the slice is. Solving
   * for the end current, not the average, is what keeps diodes from ringing.
   */
  protected carry(dt: number): number {
    return exp((-dt * this.ohms) / this.henries)
  }
  stamp(m: Matrix, dt: number): void {
    const [plus, minus] = this.nodes as [number, number]
    const carry = this.carry(dt)
    const g = (1 - carry) / this.ohms
    m.conductance(plus, minus, g)
    m.current(plus, minus, carry * this.amps - g * this.emf)
  }
  commit(v: Float64Array, dt: number): void {
    this.settleOn(v[this.nodes[0]!]! - v[this.nodes[1]!]!, dt)
  }
  /** Moves the current on by one slice with `across` volts over the winding. */
  protected settleOn(across: number, dt: number): void {
    const carry = this.carry(dt)
    const target = (across - this.emf) / this.ohms
    const start = this.amps
    this.amps = target + (start - target) * carry
    const average = target + ((start - target) * (1 - carry) * this.henries) / (this.ohms * dt)
    this.charge += average * dt
    this.heat += average * average * this.ohms * dt
  }
}

/**
 * A winding behind its own H-bridge, as in a hobby servo, where only the supply wires come out. The servo's chip drives the
 * motor in bursts that last milliseconds, while the current settles in about 0.1 ms. During a burst the whole supply is
 * across the winding. Between bursts the bridge shorts it, which brakes the motor. `duty` is the share of time spent in
 * bursts, and both the winding's current and the supply's are averaged over them. That hides how far a weak supply dips during
 * each burst, unless the motor is on full power and the burst never ends.
 *
 * So braking turns the motor's energy into heat. Current only flows back into the supply if the motor outruns it.
 * The bridge's own resistance is part of `ohms`.
 */
export class BridgedWinding extends Winding {
  /** -1 to 1. Negative turns it backwards. */
  duty = 0
  /** True when every transistor is off, so the motor spins freely. */
  open = true
  /** Amp-seconds taken from the supply since last cleared. */
  supplied = 0
  /** Back-EMF as the supply meets it during a burst: against it when the motor turns the way it is driven. */
  private get facing(): number {
    return this.duty < 0 ? -this.emf : this.emf
  }
  override stamp(m: Matrix): void {
    if (this.open) return
    const [plus, minus] = this.nodes as [number, number]
    const g = Math.abs(this.duty) / this.ohms
    m.conductance(plus, minus, g)
    m.current(plus, minus, -g * this.facing)
  }
  override commit(v: Float64Array, dt: number): void {
    if (this.open) {
      this.amps = 0
      return
    }
    const across = v[this.nodes[0]!]! - v[this.nodes[1]!]!
    const share = Math.abs(this.duty)
    const burst = (across - this.facing) / this.ohms
    const between = this.emf / this.ohms
    this.supplied += share * burst * dt
    const heat = this.heat + (share * burst * burst + (1 - share) * between * between) * this.ohms * dt
    this.settleOn(this.duty * across, dt)
    this.heat = heat
  }
}

/**
 * Linear regulator. Holds its output at `volts` while the input is high enough, then follows the
 * input down, less the dropout. It gives at most `limit` amps, and the output falls if more is asked of it.
 * What flows out also flows in, plus a small standing current that never stops.
 */
export class Regulator implements Element {
  readonly nodes: readonly number[]
  readonly volts: number
  readonly dropout: number
  readonly dropoutOhms: number
  readonly standing: number
  readonly limit: number
  private readonly outputOhms = 0.05
  private mode: 'off' | 'regulating' | 'dropout' | 'limiting' = 'off'
  amps = 0
  constructor(input: number, output: number, ground: number, volts: number, dropout: number, dropoutOhms: number, standing: number, limit = Infinity) {
    this.nodes = [input, output, ground]
    this.volts = volts
    this.dropout = dropout
    this.dropoutOhms = dropoutOhms
    this.standing = standing
    this.limit = limit
  }
  stamp(m: Matrix): void {
    const [input, output, ground] = this.nodes as [number, number, number]
    m.conductance(input, output, OFF)
    // Drawn even when nothing flows to the output. If it came and went with the output current,
    // turning on would pull the input down and turn it off again, with no answer in between.
    m.conductance(input, ground, this.standing / this.volts)
    if (this.mode === 'off') return
    if (this.mode === 'regulating') {
      // Current from input to output = (target − (output − ground)) / outputOhms
      m.controlled(input, output, ground, output, 1 / this.outputOhms)
      m.current(input, output, this.volts / this.outputOhms)
    } else if (this.mode === 'limiting') m.current(input, output, this.limit)
    else {
      m.conductance(input, output, 1 / this.dropoutOhms)
      m.current(output, input, this.dropout / this.dropoutOhms)
    }
  }
  settle(v: Float64Array): boolean {
    const [input, output, ground] = this.nodes as [number, number, number]
    const vin = v[input]! - v[ground]!
    const vout = v[output]! - v[ground]!
    // The pass transistor gives whichever current is smallest, and never sinks.
    const amps = {
      regulating: (this.volts - vout) / this.outputOhms,
      dropout: (vin - vout - this.dropout) / this.dropoutOhms,
      limiting: this.limit,
    }
    const smallest = amps.regulating < amps.dropout ? 'regulating' : 'dropout'
    const next = amps.limiting < amps[smallest] ? 'limiting' : smallest
    const before = this.mode
    if (before === 'off') {
      if (amps[smallest] > EPS) this.mode = next
    } else if (amps[before] < -EPS && (before === 'regulating' || vout <= this.volts)) this.mode = 'off'
    else if (amps[next] < amps[before] - EPS) this.mode = next
    this.amps = this.mode === 'off' ? 0 : Math.max(0, amps[next])
    return this.mode === before
  }
}
