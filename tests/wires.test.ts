import { expect, it } from 'vitest'
import { startWallStopper } from './bench.ts'

it('every wire can be read, digital or not', async () => {
  const sim = await startWallStopper(0)
  const on = (pin: string) => sim.wires.find((w) => w.pins.includes(pin))!
  const seen = { low: Infinity, high: -Infinity }
  sim.run(0.5)
  sim.onSlice = () => {
    const v = on('uno.D5').volts()
    seen.low = Math.min(seen.low, v)
    seen.high = Math.max(seen.high, v)
  }
  sim.run(0.02)
  // Pin 5 drives a motor with PWM, so it's at both ends within a few cycles.
  expect(seen.low).toBe(0)
  expect(seen.high).toBeCloseTo(5, 1)
  expect(on('battery.+').volts()).toBeCloseTo(sim.probe('battery.volts'), 1)
  expect(on('battery.-').volts()).toBeCloseTo(0, 6)
  sim.dispose()
})
