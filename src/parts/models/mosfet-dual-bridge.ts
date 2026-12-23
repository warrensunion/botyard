import { Junction, Resistor, Switch } from '../../circuits/elements.ts'
import type { DeviceContext, DeviceFactory } from '../../core/device.ts'

type Leg = 'high' | 'low' | 'off'

/** Output pair for each input state, from the TB6612FNG control function table. */
export function bridgeState(in1: boolean, in2: boolean, pwm: boolean, standby: boolean): [Leg, Leg] {
  if (!standby) return ['off', 'off']
  if (in1 && in2) return ['low', 'low']
  if (!in1 && !in2) return ['off', 'off']
  if (!pwm) return ['low', 'low']
  return in1 ? ['high', 'low'] : ['low', 'high']
}

function makeLeg(ctx: DeviceContext, pin: string) {
  const [out, vm, gnd] = [ctx.node(pin), ctx.node('VM'), ctx.node('GND')]
  const ohms = ctx.param('onOhms') / 2
  const up = ctx.add(new Switch(vm, out, ohms))
  const down = ctx.add(new Switch(out, gnd, ohms))
  // Body diodes carry the winding current when both transistors are off.
  ctx.add(new Junction(out, vm, ctx.param('diodeVolts'), 0.1))
  ctx.add(new Junction(gnd, out, ctx.param('diodeVolts'), 0.1))
  return (state: Leg) => {
    up.closed = state === 'high'
    down.closed = state === 'low'
  }
}

export const mosfetDualBridge: DeviceFactory = (ctx) => {
  const logicVolts = () => ctx.volts('VCC', 'GND')
  const threshold = () => Math.max(ctx.param('highFraction') * logicVolts(), 0.5)
  let powered = false
  ctx.add(new Resistor(ctx.node('VCC'), ctx.node('GND'), 5 / ctx.param('logicAmps')))

  const update = () => {
    for (const c of channels) {
      const [a, b] = powered ? bridgeState(c.in1.high, c.in2.high, c.pwm.high, standby.high) : (['off', 'off'] as const)
      c.leg1(a)
      c.leg2(b)
    }
  }
  const input = (pin: string) => ctx.input(pin, threshold, () => update())
  const channels: { in1: { high: boolean }; in2: { high: boolean }; pwm: { high: boolean }; leg1: (s: Leg) => void; leg2: (s: Leg) => void }[] = []
  const standby = input('STBY')
  for (const x of ['A', 'B']) {
    channels.push({ in1: input(`${x}IN1`), in2: input(`${x}IN2`), pwm: input(`PWM${x}`), leg1: makeLeg(ctx, `${x}O1`), leg2: makeLeg(ctx, `${x}O2`) })
  }

  return {
    afterSlice() {
      const now = logicVolts() >= ctx.param('minLogicVolts')
      if (now === powered) return
      powered = now
      update()
    },
  }
}
