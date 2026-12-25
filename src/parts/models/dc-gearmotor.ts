import { Winding } from '../../circuits/elements.ts'
import type { DeviceFactory } from '../../core/device.ts'

/** Constants at the output shaft, worked out from the figures a datasheet gives. */
export function gearmotorConstants(sheet: { ratedVolts: number; noLoadSpeed: number; noLoadAmps: number; stallAmps: number; stallTorque: number }) {
  // Stalled, there is no back-EMF, so the winding is just a resistor.
  const ohms = sheet.ratedVolts / sheet.stallAmps
  // Unloaded, whatever voltage the winding doesn't drop is back-EMF.
  const k = (sheet.ratedVolts - sheet.noLoadAmps * ohms) / sheet.noLoadSpeed
  // The no-load current only fights friction, so it makes no useful torque at stall either.
  const efficiency = sheet.stallTorque / (k * (sheet.stallAmps - sheet.noLoadAmps))
  if (!(efficiency > 0 && efficiency <= 1)) {
    throw new Error(`These figures need a gearbox that is ${(efficiency * 100).toFixed(0)}% efficient, so at least one is wrong`)
  }
  return { ohms, k, efficiency, dryFriction: efficiency * k * sheet.noLoadAmps }
}

/** Below this speed (rad/s) the gearbox eases between driving and being driven. */
const BLEND_SPEED = 0.5
/**
 * Which way power flows through the gears is judged on current smoothed over this long (seconds).
 * Within one PWM pulse the winding pushes and brakes in turn, but the rotor's inertia soaks that up
 * and the gears only feel the average.
 */
const SMOOTHING = 0.01

/** Torque at the output shaft from the average winding current over each step. */
export function gearTorque(c: { k: number; efficiency: number }, noLoadAmps: number) {
  let smooth = 0
  return (amps: number, speed: number, seconds: number): number => {
    smooth += (amps - smooth) * Math.min(1, seconds / SMOOTHING)
    // Gears lose part of the torque when the motor drives the load. When the load drives the
    // motor, the same losses help hold it back, so the motor's braking is worth more.
    const against = Math.max(0, Math.min(1, (-Math.sign(smooth) * speed) / BLEND_SPEED)) * Math.min(1, Math.abs(smooth) / noLoadAmps)
    return c.k * amps * (c.efficiency + against * (1 / c.efficiency - c.efficiency))
  }
}

export const dcGearmotor: DeviceFactory = (ctx) => {
  const c = gearmotorConstants({
    ratedVolts: ctx.param('ratedVolts'), noLoadSpeed: ctx.param('noLoadSpeed'), noLoadAmps: ctx.param('noLoadAmps'),
    stallAmps: ctx.param('stallAmps'), stallTorque: ctx.param('stallTorque'),
  })
  const winding = ctx.add(new Winding(ctx.node('M+'), ctx.node('M-'), c.ohms, ctx.param('inductance')))
  const shaft = ctx.name('shaft')
  const torqueFrom = gearTorque(c, ctx.param('noLoadAmps'))
  let seconds = 0
  let speed = 0
  let amps = 0
  let torque = 0
  ctx.probe('amps', 'Current', 'A', [-2, 2], () => amps)
  ctx.probe('speed', 'Shaft speed', 'rad/s', [-30, 30], () => speed)
  ctx.probe('torque', 'Torque', 'N·m', [-0.1, 0.1], () => torque)

  return {
    joints: { shaft: { armature: ctx.param('gearRatio') ** 2 * ctx.param('rotorInertia'), dryFriction: c.dryFriction } },
    beginStep() {
      speed = ctx.physics.jointSpeed(shaft)
      winding.emf = c.k * speed
      winding.charge = 0
      seconds = 0
    },
    afterSlice(dt) {
      seconds += dt
    },
    endStep() {
      amps = seconds > 0 ? winding.charge / seconds : 0
      torque = torqueFrom(amps, speed, seconds)
      ctx.physics.push(shaft, torque)
    },
  }
}
