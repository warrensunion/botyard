import { Source } from '../../circuits/elements.ts'
import { exp } from '../../core/dmath.ts'
import type { DeviceContext, DeviceFactory } from '../../core/device.ts'

/** Open-circuit voltage of one lithium-ion cell at `s` of full charge (Chen and Rincón-Mora 2006, eq. 2). */
export const lithiumVolts = (s: number): number => -1.031 * exp(-35 * s) + 3.685 + 0.2156 * s - 0.1178 * s * s + 0.3201 * s * s * s

const battery = (cellVolts: (ctx: DeviceContext, charge: number) => number): DeviceFactory => (ctx) => {
  const cells = ctx.param('cells')
  const capacity = ctx.param('capacity')
  let charge = ctx.param('charge')
  const source = ctx.add(new Source(ctx.node('+'), ctx.node('-'), cells * cellVolts(ctx, charge), cells * ctx.param('cellOhms') + ctx.param('contactOhms')))
  let sum = 0
  let seconds = 0
  let amps = 0
  source.onCommit = (now, dt) => {
    sum += now * dt
    seconds += dt
  }
  ctx.probe('volts', 'Battery', 'V', [0, 9], () => ctx.volts('+', '-'), { fast: true })
  ctx.probe('amps', 'Battery current', 'A', [0, 4], () => amps)
  return {
    endStep() {
      amps = seconds > 0 ? sum / seconds : 0
      if (charge > 0 && charge - sum / capacity <= 0) ctx.report('fault', 'The battery is empty')
      charge = Math.max(0, charge - sum / capacity)
      source.volts = cells * cellVolts(ctx, charge)
      sum = seconds = 0
    },
  }
}

export const lithiumBattery = battery((_, charge) => lithiumVolts(charge))

export const alkalineBattery = battery((ctx, charge) => ctx.param('flatVolts') + charge * (ctx.param('fullVolts') - ctx.param('flatVolts')))
