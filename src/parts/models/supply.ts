import { Source } from '../../circuits/elements.ts'
import type { DeviceFactory } from '../../core/device.ts'

/** A bench power supply: a steady voltage behind a small resistance. */
export const supply: DeviceFactory = (ctx) => {
  const source = ctx.add(new Source(ctx.node('+'), ctx.node('-'), ctx.param('volts'), ctx.param('ohms')))
  ctx.probe('amps', 'Supply current', 'A', [0, 4], () => source.amps)
  return {}
}
