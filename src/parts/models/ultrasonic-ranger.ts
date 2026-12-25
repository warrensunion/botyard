import { Resistor } from '../../circuits/elements.ts'
import { cos, sin } from '../../core/dmath.ts'
import type { DeviceFactory } from '../../core/device.ts'
import type { Vec3 } from '../../core/format.ts'

/** Surfaces tilted further than this from the beam bounce the sound away instead of back. */
const MIN_FACING = cos((40 * Math.PI) / 180)
/** Front of the transducers, in the board's frame. The sensor looks along +x. */
const FACE: Vec3 = [0.0128, 0, 0]

/** One ray down the middle, then rings of eight at half and full beam angle. */
export function beam(halfAngle: number): Vec3[] {
  const rays: Vec3[] = [[1, 0, 0]]
  for (const angle of [halfAngle / 2, halfAngle]) for (let i = 0; i < 8; i++) {
    const turn = (i * Math.PI) / 4
    rays.push([cos(angle), sin(angle) * cos(turn), sin(angle) * sin(turn)])
  }
  return rays
}

export const ultrasonicRanger: DeviceFactory = (ctx) => {
  const board = ctx.name('board')
  const rays = beam(ctx.param('halfAngle'))
  const echo = ctx.output('ECHO')
  ctx.add(new Resistor(ctx.node('VCC'), ctx.node('GND'), 5 / ctx.param('amps')))
  const supply = () => ctx.volts('VCC', 'GND')
  let powered = false
  let complained = false
  let busy = false
  let raisedAt = 0
  let last = 0
  ctx.probe('distance', 'Measured distance', 'm', [0, 2], () => last, { sensed: true })

  /** Distance to the nearest surface that sends sound back, or null. */
  const listen = (): number | null => {
    let nearest = Infinity
    for (const direction of rays) {
      const hit = ctx.physics.ray(board, FACE, direction, ctx.param('maxRange'))
      if (hit && hit.distance < nearest && hit.facing >= MIN_FACING) nearest = hit.distance
    }
    return nearest === Infinity ? null : nearest
  }

  const ping = () => {
    busy = true
    const range = listen()
    const metres = range === null ? null : Math.max(range + ctx.random.normal() * ctx.param('noiseMetres'), ctx.param('minRange'))
    last = metres ?? ctx.param('maxRange')
    const width = metres === null ? ctx.param('noEchoSeconds') : (2 * metres) / ctx.param('soundSpeed')
    ctx.after(ctx.param('burstSeconds'), () => {
      if (powered) echo.set('high', supply())
      ctx.after(width, () => {
        echo.set('low', 0)
        busy = false
      })
    })
  }

  ctx.input('TRIG', () => 2, (high) => {
    if (high) raisedAt = ctx.now
    // One chip cycle of slack: delayMicroseconds(10) is not exact to the cycle.
    else if (!powered) {
      if (!complained) ctx.report('warning', `Asked to measure with only ${supply().toFixed(1)} V. It needs ${ctx.param('minVolts')} V, so it never answers`)
      complained = true
    } else if (!busy && ctx.now - raisedAt >= ctx.param('triggerSeconds') - 1e-7) ping()
  })

  return {
    afterSlice() {
      const now = supply() >= ctx.param('minVolts')
      if (now === powered) return
      powered = now
      echo.set('low', 0)
    },
  }
}
