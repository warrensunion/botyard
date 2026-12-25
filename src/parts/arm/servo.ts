import { BridgedWinding, Resistor } from '../../circuits/elements.ts'
import type { DeviceFactory, JointTraits } from '../../core/device.ts'
import { gearTorque, gearmotorConstants } from '../models/dc-gearmotor.ts'

/** Pulses outside this are noise, not a position. */
const SHORTEST = 0.0003
const LONGEST = 0.003
/** With no pulse for this long, the motor is let go. Pulses normally come every 20 ms. */
const SILENCE = 0.1
/** After its supply dips too low, a servo's chip starts over. An estimate: no sheet gives it. */
const RESTART = 0.02
const DEGREES = 180 / Math.PI

/**
 * A hobby servo: a small motor, gears, a potentiometer on the output shaft, and a chip that times the pulse on the signal
 * wire and drives the motor towards the angle it stands for. The part's joint must be called "shaft". Any sliding joints,
 * such as the jaws of a gripper, get the part's `slideFriction`.
 */
export const servo: DeviceFactory = (ctx) => {
  const c = gearmotorConstants({
    ratedVolts: ctx.param('ratedVolts'), noLoadSpeed: ctx.param('noLoadSpeed'), noLoadAmps: ctx.param('noLoadAmps'),
    stallAmps: ctx.param('stallAmps'), stallTorque: ctx.param('stallTorque'),
  })
  const [plus, ground] = [ctx.node('V+'), ctx.node('GND')]
  const motor = ctx.add(new BridgedWinding(plus, ground, c.ohms, ctx.param('inductance')))
  ctx.add(new Resistor(plus, ground, ctx.param('ratedVolts') / ctx.param('idleAmps')))
  const shaft = ctx.name('shaft')
  const torqueFrom = gearTorque(c, ctx.param('noLoadAmps'))
  const volts = () => ctx.volts('V+', 'GND')

  const perRadian = ctx.param('secondsPerRadian')
  const slack = ctx.param('deadBand') / perRadian / 2
  const fullPowerError = ctx.param('fullPowerError')
  const damping = ctx.param('damping')

  /** Angle the last good pulse asked for. */
  let aim = 0
  let heardAt = -Infinity
  let roseAt = -Infinity
  let lowAt = -Infinity
  ctx.input('SIG', () => ctx.param('signalVolts'), (high) => {
    if (ctx.now - lowAt < RESTART) {
      // Its chip is still starting, so it misses this pulse.
      roseAt = -Infinity
      return
    }
    if (high) {
      roseAt = ctx.now
      return
    }
    const width = ctx.now - roseAt
    if (width < SHORTEST || width > LONGEST) return
    aim = (width - ctx.param('centrePulse')) / perRadian
    heardAt = ctx.now
  })

  let seconds = 0
  let speed = 0
  let angle = 0
  let drawn = 0
  let stalledFor = 0
  let warnedLow = false
  ctx.probe('amps', 'Servo current', 'A', [0, ctx.param('stallAmps')], () => drawn)
  ctx.probe('angle', 'Servo angle', '°', [-90, 90], () => angle * DEGREES)
  ctx.probe('aim', 'Angle asked for', '°', [-90, 90], () => aim * DEGREES)

  const joints: Record<string, JointTraits> = {
    shaft: { armature: ctx.param('gearRatio') ** 2 * ctx.param('rotorInertia'), dryFriction: c.dryFriction },
  }
  for (const j of ctx.part.joints) if (j.type === 'slide') joints[j.id] = { armature: 0, dryFriction: ctx.param('slideFriction') }

  return {
    joints,
    beginStep() {
      speed = ctx.physics.jointSpeed(shaft)
      angle = ctx.physics.jointPosition(shaft)
      motor.emf = c.k * speed
      motor.charge = 0
      motor.supplied = 0
      seconds = 0
      const supply = volts()
      if (supply < ctx.param('minVolts')) {
        if (!motor.open && !warnedLow) {
          warnedLow = true
          ctx.report('warning', `Its supply dipped to ${supply.toFixed(1)} V, so it let go and started over`)
        }
        // It forgets where it was going, so it also waits for a fresh pulse.
        lowAt = ctx.now
        heardAt = -Infinity
        roseAt = -Infinity
      }
      motor.open = ctx.now - lowAt < RESTART || ctx.now - heardAt > SILENCE
      const error = aim - angle
      const beyond = Math.sign(error) * Math.max(0, Math.abs(error) - slack)
      motor.duty = motor.open ? 0 : Math.max(-1, Math.min(1, (beyond - damping * speed) / fullPowerError))
    },
    afterSlice(dt) {
      seconds += dt
    },
    endStep() {
      const amps = seconds > 0 ? motor.charge / seconds : 0
      drawn = (seconds > 0 ? motor.supplied / seconds : 0) + (volts() / ctx.param('ratedVolts')) * ctx.param('idleAmps')
      ctx.physics.push(shaft, torqueFrom(amps, speed, seconds))
      stalledFor = Math.abs(motor.duty) > 0.95 && Math.abs(speed) < 0.05 ? stalledFor + seconds : 0
      if (stalledFor >= 1 && stalledFor - seconds < 1) {
        ctx.report('warning', `Stuck at ${(angle * DEGREES).toFixed(0)}° while told to go to ${(aim * DEGREES).toFixed(0)}°, drawing ${drawn.toFixed(1)} A. A real one would get hot`)
      }
    },
  }
}
