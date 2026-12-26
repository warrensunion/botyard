// Each servo against its datasheet, driven by Arduino's own Servo library on the emulated chip.
import { describe, expect, it } from 'vitest'
import { PartFile } from '../../src/core/format.ts'
import { LIBRARY } from '../../src/parts/library.ts'
import { rig, supplyOf } from '../bench.ts'

const est = (value: number) => ({ value, source: 'estimate', note: 'Test equipment' })
const UP = [1, 0, 0, 0]
/** Port kinds start with these. */
const SIZES = ['servo', 'servo-micro']
const stand = PartFile.parse({
  format: 'roborig.part/1', id: 'stand', name: 'Servo stand', category: 'structure', summary: 'Holds a servo upright', sources: {},
  bodies: [{ id: 'block', mass: est(5), shapes: [{ type: 'box', size: [0.08, 0.04, 0.04], pos: [0, 0, 0.02] }] }],
  ports: [{ id: 'base', body: 'block', kind: 'flat', pos: [0, 0, 0], quat: [0, 1, 0, 0] },
    ...SIZES.map((size) => ({ id: size, body: 'block', kind: `${size}-mount`, pos: [0, 0, 0.04], quat: UP }))],
})
/** So heavy that the servo barely moves it, so its slow speed-up shows the stall torque. */
const INERTIA = 1
const disc = PartFile.parse({
  format: 'roborig.part/1', id: 'disc', name: 'Heavy disc', category: 'wheel', summary: 'Load', sources: {},
  bodies: [{ id: 'disc', mass: est(20), com: [0, 0, 0], inertia: [INERTIA, INERTIA, INERTIA], shapes: [{ type: 'cylinder', radius: 0.04, length: 0.01, collide: false }] }],
  ports: SIZES.map((size) => ({ id: size, body: 'disc', kind: `${size}-horn`, pos: [0, 0, 0], quat: [0, 1, 0, 0] })),
})
/** The sketch asks for 0, 90 and 180 degrees, half a second each, over and over. Without it, no pulses come. */
const start = (servo: string, size: string, volts: number, loaded: boolean, { ohms = 1e-4, pulses = true } = {}) => rig({
  parts: { stand: 'stand', servo, supply: 'supply', logic: 'logic', uno: 'uno-r3', ...(loaded ? { disc: 'disc' } : {}) },
  mounts: [['stand.base', 'bench.top'], ['servo.flange', `stand.${size}`], ['supply.base', 'bench.top'], ['logic.base', 'bench.top'], ['uno.base', 'bench.top'], ...(loaded ? [[`disc.${size}`, 'servo.horn'] as [string, string]] : [])],
  wires: [['supply.+', 'servo.V+'], ['supply.-', 'servo.GND'], ['logic.+', 'uno.5V'], ['logic.-', 'uno.GND'], ['uno.GND2', 'servo.GND'], ['uno.D9', 'servo.SIG']],
  extra: [stand, disc, supplyOf(volts, ohms), { ...supplyOf(5), id: 'logic' }], firmware: pulses ? 'servo-angles' : undefined,
})
const within = (actual: number, expected: number, percent: number) => expect(Math.abs(actual / expected - 1) * 100, `${actual} should be within ${percent}% of ${expected}`).toBeLessThan(percent)
const DEGREES = 180 / Math.PI

// Printed figures, written out again here so a slip in a part file shows up.
describe.each([
  { name: 'MG996R', part: 'servo-mg996r', size: 'servo', volts: 6, secondsPer60: 0.14, amps: 2.5, kgfCm: 11 },
  { name: 'SG90', part: 'servo-sg90', size: 'servo-micro', volts: 4.8, secondsPer60: 0.12, amps: 0.6, kgfCm: 1.8 },
  { name: 'MG90S', part: 'servo-mg90s', size: 'servo-micro', volts: 4.8, secondsPer60: 0.1, amps: 0.7, kgfCm: 1.8 },
])('$name at $volts V', ({ part, size, volts, secondsPer60, amps, kgfCm }) => {
  it('goes where the pulse says, at the speed on its datasheet', async () => {
    const p = (name: string) => LIBRARY.get(part)!.model!.params[name]!.value
    const sim = await start(part, size, volts, false)
    sim.run(0.98)
    // write(90) sends 1472 µs. It may stop short by half the dead band, by what it takes to beat friction (up to 0.8°),
    // and by the few microseconds the library itself is off.
    const slack = (p('deadBand') / p('secondsPerRadian') / 2 + (p('noLoadAmps') / p('stallAmps')) * p('fullPowerError')) * DEGREES
    expect(Math.abs(sim.probe('servo.angle') - ((0.001472 - p('centrePulse')) / p('secondsPerRadian')) * DEGREES)).toBeLessThan(slack + 0.6)
    sim.run(0.55)
    // Now it swings the whole way back.
    let fastest = 0
    for (let i = 0; i < 400; i++) {
      sim.step()
      fastest = Math.max(fastest, -sim.physics.jointSpeed('servo.shaft'))
    }
    within(fastest, Math.PI / 3 / secondsPer60, 10)
    sim.dispose()
  })

  it('stalls at the torque and current on its datasheet', async () => {
    const sim = await start(part, size, volts, true)
    sim.run(0.25)
    const before = sim.physics.jointSpeed('servo.shaft')
    within(sim.probe('servo.amps'), amps, 10)
    sim.run(0.1)
    within((-(sim.physics.jointSpeed('servo.shaft') - before) / 0.1) * INERTIA, kgfCm * 0.0980665, 10)
    sim.dispose()
  })
})

it('a servo holds its angle against a push, but hangs loose if no pulses come', async () => {
  const shove = async (pulses: boolean) => {
    const sim = await start('servo-mg996r', 'servo', 6, false, { pulses })
    // It was told to go to 90 degrees at 0.57 s, has settled there by 0.95 s, and is told to move on at 1.07 s.
    sim.run(0.95)
    const before = sim.probe('servo.angle')
    for (let i = 0; i < 100; i++) {
      sim.physics.push('servo.shaft', 0.3)
      sim.step()
    }
    const turned = sim.probe('servo.angle') - before
    sim.dispose()
    return turned
  }
  expect(await shove(true)).toBeLessThan(2)
  // 0.3 N·m less 0.08 of friction, on the motor's own inertia seen through its gears, turns it 6.8 degrees in 0.1 s.
  expect(await shove(false)).toBeGreaterThan(5)
})

it('on a supply too weak to turn it, a servo twitches: it starts, browns out, and waits for its chip to start over', async () => {
  // Stalled, an MG996R is 2.4 ohms. Behind 1.2 ohms, 5 V sags to 3.3 V, below the 3.5 V it needs.
  const sim = await start('servo-mg996r', 'servo', 5, true, { ohms: 1.2 })
  sim.run(0.1)
  let tries = 0
  let on = false
  for (let i = 0; i < 300; i++) {
    sim.step()
    const now = sim.probe('servo.amps') > 0.5
    if (now && !on) tries++
    on = now
  }
  // It misses the pulse that comes while it starts over and acts on the next, so it tries every second pulse: about 40 ms apart.
  expect(tries).toBeGreaterThanOrEqual(6)
  expect(tries).toBeLessThanOrEqual(9)
  expect(sim.events.filter((e) => e.source === 'servo').map((e) => e.message)).toEqual(['Its supply dipped to 3.3 V, so it let go and started over'])
  sim.dispose()
})

describe("three servos on the Uno's own 5 V pin, all told to move at once", () => {
  const three = async (servo: string, size: string) => {
    const names = ['a', 'b', 'c']
    const sim = await rig({
      parts: { uno: 'uno-r3', supply: 'supply', ...Object.fromEntries(names.flatMap((n) => [[n, servo], [`${n}Stand`, 'stand']])) },
      mounts: [['uno.base', 'bench.top'], ['supply.base', 'bench.top'], ...names.flatMap((n): [string, string][] => [[`${n}Stand.base`, 'bench.top'], [`${n}.flange`, `${n}Stand.${size}`]])],
      wires: [['supply.+', 'uno.VIN'], ['supply.-', 'uno.GND'], ...names.flatMap((n): [string, string][] => [['uno.5V', `${n}.V+`], ['uno.GND2', `${n}.GND`], ['uno.D9', `${n}.SIG`]])],
      extra: [stand, supplyOf(9)], firmware: 'servo-angles',
    })
    let lowest = Infinity
    let highest = 0
    sim.run(0.06)
    sim.onSlice = () => {
      lowest = Math.min(lowest, sim.probe('uno.rail'))
      highest = Math.max(highest, sim.probe('uno.rail'))
    }
    // Long enough to start, stop and turn back again.
    sim.run(1.2)
    const resets = sim.events.filter((e) => e.message.startsWith('Brown-out')).length
    sim.dispose()
    return { lowest, highest, resets }
  }

  it('resets it with MG996Rs', async () => {
    expect((await three('servo-mg996r', 'servo')).resets).toBeGreaterThan(0)
  })

  it('only sags with SG90s, to the voltage worked out by hand', async () => {
    const { lowest, highest, resets } = await three('servo-sg90', 'servo-micro')
    expect(resets).toBe(0)
    // Slowing down again must not pump the rail up: the braking happens inside each servo.
    expect(highest).toBeLessThan(5.1)
    // From a standstill each motor is a 4.8 / 0.6 = 8 ohm resistor. The regulator gives 1.5 A, the Uno takes 5 V / 45 mA = 111 ohms,
    // and each servo's own chip 480 ohms. So V x (3/8 + 1/111 + 3/480) = 1.5, which is 3.84 V.
    within(lowest, 3.84, 4)
  })
})
