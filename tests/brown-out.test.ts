import { describe, expect, it } from 'vitest'
import { startWallStopper } from './bench.ts'

describe('brown-out', () => {
  const FULL = 'tests/firmware/full-throttle.hex'

  it('resets the Uno when half-used AA cells have to start both motors at once', async () => {
    const sim = await startWallStopper(0, { firmware: FULL, battery: 'battery-4xaa-used' })
    sim.run(1)
    const resets = sim.events.filter((e) => /Brown-out/.test(e.message))
    expect(resets.length).toBeGreaterThan(0)
    // MCUSR: 1 is power-on, 4 is brown-out. The firmware reads it, so the chip itself knows.
    const causes = [...sim.takeSerial().matchAll(/reset cause (\d+)/g)].map((m) => m[1])
    expect(causes[0]).toBe('1')
    expect(causes[1]).toBe('4')
    sim.dispose()
  })

  it('does not happen on a healthy 18650 pack with the same program', async () => {
    const sim = await startWallStopper(0, { firmware: FULL })
    sim.run(1)
    expect(sim.events.filter((e) => /Brown-out/.test(e.message))).toEqual([])
    expect(sim.takeSerial()).toBe('reset cause 1\r\n')
    sim.dispose()
  })
})
