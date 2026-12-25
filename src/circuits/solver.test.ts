import { describe, expect, it } from 'vitest'
import { Circuit } from './solver.ts'
import { BridgedWinding, Capacitor, Junction, Regulator, Resistor, Source, Switch, Winding } from './elements.ts'

const run = (c: Circuit, seconds: number, dt: number) => { for (let i = 0; i < Math.round(seconds / dt); i++) c.advance(dt) }

describe('circuit solver against hand calculations', () => {
  it('sags a battery: 6 V behind 1 ohm into 5 ohms gives 5 V and 1 A', () => {
    const battery = new Source(1, 0, 6, 1)
    const c = new Circuit(2, [battery, new Resistor(1, 0, 5)], [0])
    c.advance(1e-3)
    expect(c.v[1]).toBeCloseTo(5, 6)
    expect(battery.amps).toBeCloseTo(1, 6)
  })

  it('charges a capacitor to 63.2% in one time constant', () => {
    const c = new Circuit(2, [new Source(1, 0, 10, 100), new Capacitor(1, 0, 1e-4)], [0])
    run(c, 0.01, 1e-5)
    expect(c.v[1]).toBeCloseTo(10 * (1 - Math.exp(-1)), 1)
  })

  it('builds winding current to 63.2% in L/R, and to V/R in the end', () => {
    const w = new Winding(1, 0, 4, 2e-3)
    const c = new Circuit(2, [new Source(1, 0, 6, 1e-3), w], [0])
    run(c, 0.0005, 1e-6)
    expect(w.amps).toBeCloseTo(1.5 * (1 - Math.exp(-1)), 2)
    run(c, 0.02, 1e-5)
    expect(w.amps).toBeCloseTo(1.5, 3)
  })

  it('gets winding current and charge right in one coarse slice as well as in many fine ones', () => {
    const [coarse, fine] = [1, 1000].map((slices) => {
      const w = new Winding(1, 0, 4, 6e-4)
      const c = new Circuit(2, [new Source(1, 0, 6, 1e-6), w], [0])
      run(c, 1.5e-4, 1.5e-4 / slices)
      return w
    }) as [Winding, Winding]
    // One time constant from rest at 6 V, 4 ohm, 0.6 mH: 0.948 A
    expect(coarse.amps).toBeCloseTo(0.948, 3)
    expect(coarse.amps).toBeCloseTo(fine.amps, 5)
    expect(coarse.charge).toBeCloseTo(fine.charge, 9)
  })

  it('takes the back-EMF off the winding voltage', () => {
    const w = new Winding(1, 0, 4, 2e-3)
    w.emf = 4
    const c = new Circuit(2, [new Source(1, 0, 6, 1e-3), w], [0])
    run(c, 0.02, 1e-4)
    expect(w.amps).toBeCloseTo(0.5, 3)
  })

  // 6 V behind 0.5 ohm, driving a 4 ohm winding.
  const bridge = (duty: number, emf: number) => {
    const [source, w] = [new Source(1, 0, 6, 0.5), new BridgedWinding(1, 0, 4, 4e-4)]
    Object.assign(w, { duty, emf, open: false })
    const c = new Circuit(2, [source, w], [0])
    run(c, 0.01, 1e-4)
    Object.assign(w, { supplied: 0, charge: 0, heat: 0 })
    run(c, 0.01, 1e-4)
    return { volts: c.v[1]!, supply: w.supplied / 0.01, winding: w.charge / 0.01, heat: w.heat / 0.01 }
  }

  it('drives a bridged winding in bursts: at 40% it takes 40% of the stall current, with the winding averaging the same', () => {
    // V = 6 - 0.5 I and I = 0.4 V / 4, so I = 0.5714 A.
    const { supply, winding } = bridge(0.4, 0)
    expect(supply).toBeCloseTo(0.5714, 3)
    expect(winding).toBeCloseTo(0.5714, 3)
  })

  it('is an ordinary motor at full duty', () => {
    const { supply, winding } = bridge(1, 1.5)
    expect(supply).toBeCloseTo(1, 4)
    expect(winding).toBeCloseTo(1, 4)
  })

  it('brakes a bridged winding without pushing current back into the supply, and accounts for every watt', () => {
    for (const [duty, emf] of [[0.1, 4], [-0.1, -4], [-0.5, 4], [0, 3], [0.7, 2]] as const) {
      const { volts, supply, winding, heat } = bridge(duty, emf)
      expect(supply).toBeGreaterThanOrEqual(0)
      expect(volts * supply).toBeCloseTo(emf * winding + heat, 6)
    }
    // Turning at 4 V with a 10% push forwards, the winding's current runs backwards. That is the braking.
    expect(bridge(0.1, 4).winding).toBeLessThan(-0.8)
  })

  it('drops the threshold across a junction one way and blocks the other', () => {
    const r = new Resistor(2, 0, 100)
    const battery = new Source(1, 0, 5, 0.01)
    const c = new Circuit(3, [battery, new Junction(1, 2, 0.7, 0.1), r], [0])
    c.advance(1e-3)
    expect(r.current(c.v)).toBeCloseTo((5 - 0.7) / 100.11, 6)
    battery.volts = -5
    c.advance(1e-3)
    expect(Math.abs(r.current(c.v))).toBeLessThan(1e-7)
  })

  it('lets winding current die away through a diode when the switch opens, never reversing', () => {
    // node 1 supply, node 2 motor. Flyback diode from ground to node 2.
    const sw = new Switch(1, 2, 0.1)
    const w = new Winding(2, 0, 4, 2e-3)
    const c = new Circuit(3, [new Source(1, 0, 6, 0.01), sw, w, new Junction(0, 2, 0.7, 0.05)], [0])
    sw.closed = true
    run(c, 0.01, 1e-5)
    const start = w.amps
    sw.closed = false
    const seen: number[] = []
    for (let i = 0; i < 400; i++) { c.advance(1e-5); seen.push(w.amps) }
    // i(t) = (I0 + Vf/R) e^(-tR/L) - Vf/R with R including the diode slope
    const R = 4.05
    const expected = (start + 0.7 / R) * Math.exp((-0.0005 * R) / 2e-3) - 0.7 / R
    // The winding update is exact on its own; the diode's slope resistance adds a tiny error.
    expect(Math.abs(seen[49]! - expected)).toBeLessThan(2e-4)
    expect(Math.min(...seen)).toBeGreaterThan(-1e-6)
    expect(Math.abs(seen.at(-1)!)).toBeLessThan(1e-6)
    expect(c.unsettled).toBe(0)
  })

  it('holds 5 V from 9 V, and follows the input down once it is too low', () => {
    const battery = new Source(1, 0, 9, 0.1)
    const reg = new Regulator(1, 2, 0, 5, 1, 0.2, 0.005)
    const c = new Circuit(3, [battery, reg, new Resistor(2, 0, 100)], [0])
    c.advance(1e-3)
    expect(c.v[2]).toBeCloseTo(5, 2)
    expect(battery.amps).toBeCloseTo(0.05 + 0.005 * (9 / 5), 3)
    battery.volts = 4.5
    c.advance(1e-3)
    expect(c.v[2]).toBeCloseTo((c.v[1]! - 1) * (100 / 100.2), 3)
    battery.volts = 0
    c.advance(1e-3)
    expect(c.v[2]).toBeCloseTo(0, 6)
    expect(c.unsettled).toBe(0)
  })

  it('gives no more than its limit, however hard it is loaded, and recovers', () => {
    const load = new Resistor(2, 0, 100)
    const reg = new Regulator(1, 2, 0, 5, 1, 0.2, 0.005, 1.5)
    const c = new Circuit(3, [new Source(1, 0, 9, 0.1), new Capacitor(2, 0, 47e-6), reg, load], [0])
    const settle = () => { for (let i = 0; i < 200; i++) c.advance(1e-4) }
    settle()
    expect(c.v[2]).toBeCloseTo(5, 2)
    load.ohms = 2
    settle()
    expect(c.v[2]).toBeCloseTo(3, 3)
    expect(reg.amps).toBeCloseTo(1.5, 6)
    load.ohms = 100
    settle()
    expect(c.v[2]).toBeCloseTo(5, 2)
    expect(c.unsettled).toBe(0)
  })

  it('keeps two unconnected circuits apart', () => {
    const c = new Circuit(4, [new Source(1, 0, 6, 1), new Resistor(1, 0, 5), new Source(3, 2, 9, 1), new Resistor(3, 2, 8)], [0, 2])
    c.advance(1e-3)
    expect(c.v[1]! - c.v[0]!).toBeCloseTo(5, 6)
    expect(c.v[3]! - c.v[2]!).toBeCloseTo(8, 6)
  })
})

describe('regulator at the edge of conducting', () => {
  it('settles for every input voltage, new or falling', () => {
    // Input behind a sagging battery, output held up by its capacitor, as when motors switch.
    for (let start = 3; start <= 9; start += 0.01) {
      const battery = new Source(1, 0, start, 1.25)
      const circuit = new Circuit(3, [battery, new Capacitor(1, 0, 47e-6, start - 0.4), new Capacitor(2, 0, 47e-6, 3.9), new Regulator(1, 2, 0, 5, 0.93, 0.17, 0.006, 1.5), new Resistor(2, 0, start < 6 ? 111 : 2.5)], [0])
      for (let i = 0; i < 200; i++) {
        battery.volts = start + (i % 20 < 10 ? 0 : -0.8)
        circuit.advance(1e-5 * (1 + (i % 7)))
      }
      expect(circuit.unsettled, `starting at ${start.toFixed(2)} V`).toBe(0)
    }
  })
})
