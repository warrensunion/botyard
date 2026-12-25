import { expect, it } from 'vitest'
import { UnoChip } from '../src/chips/uno-chip.ts'
import { program } from './bench.ts'

it("Arduino's Servo library sends the pulses a real Uno would", () => {
  const chip = new UnoChip(program('tests/firmware/servo-angles.hex'))
  chip.setSupply(5)
  chip.restart('power-on')
  chip.watch(['D9'])
  const micros = () => chip.cycle / (chip.hz / 1e6)
  const pulses: { at: number; width: number }[] = []
  let rose = -1
  while (micros() < 1_500_000) {
    if (!chip.run(1.5 * chip.hz)) continue
    if (chip.drive('D9') === 'high') rose = micros()
    else if (rose >= 0) pulses.push({ at: rose, width: micros() - rose })
  }
  // The library's own constants: 544 µs at 0 degrees, 2400 µs at 180, one pulse every 20 ms.
  const during = (from: number) => pulses.filter((p) => p.at > from && p.at < from + 400_000)
  ;[544, 1472, 2400].forEach((want, i) => {
    const seen = during(i * 500_000 + 50_000)
    expect(seen.length).toBeGreaterThan(15)
    for (const p of seen) expect(Math.abs(p.width - want)).toBeLessThan(6)
  })
  const gaps = pulses.slice(1).map((p, i) => p.at - pulses[i]!.at)
  for (const gap of gaps) expect(Math.abs(gap - 20_000)).toBeLessThan(100)
})
