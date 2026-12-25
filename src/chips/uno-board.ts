import { Capacitor, Regulator, Resistor, Switch } from '../circuits/elements.ts'
import type { PinDrive } from '../core/chip.ts'
import type { DeviceFactory, SignalOut } from '../core/device.ts'
import { UnoChip } from './uno-chip.ts'

/** The Uno around its chip: regulator, bulk capacitors, brown-out reset and pin drivers. */
export const unoBoard: DeviceFactory = (ctx, program) => {
  const chip = new UnoChip(program ?? new Uint8Array(0))
  const [vin, rail, gnd] = [ctx.node('VIN'), ctx.node('5V'), ctx.node('GND')]
  ctx.add(new Regulator(vin, rail, gnd, ctx.param('regulatorVolts'), ctx.param('regulatorDropout'), ctx.param('regulatorDropoutOhms'), ctx.param('regulatorStandingAmps'), ctx.param('regulatorLimitAmps')))
  ctx.add(new Capacitor(vin, gnd, ctx.param('bulkFarads')))
  ctx.add(new Capacitor(rail, gnd, ctx.param('bulkFarads')))
  ctx.add(new Resistor(rail, gnd, ctx.param('regulatorVolts') / ctx.param('idleAmps')))
  const railVolts = () => ctx.volts('5V', 'GND')
  ctx.probe('rail', '5 V rail', 'V', [0, 6], railVolts, { fast: true, mark: { value: ctx.param('brownOutVolts'), label: `resets below ${ctx.param('brownOutVolts')} V` } })
  ctx.probe('running', 'Chip running', '', [0, 1], () => (chip.held ? 0 : 1))

  // A pin on a purely digital wire just sends a level. A pin that shares a wire with real current
  // gets transistors and a pull-up in the circuit, so a load can drag its voltage.
  const pins: { id: string; send: (drive: PinDrive) => void; last: PinDrive }[] = []
  for (const id of chip.pins) {
    if (!ctx.connected(id)) continue
    let out: SignalOut
    if (ctx.part.pins.find((p) => p.id === id)?.kind === 'logic' && ctx.digital(id)) out = ctx.output(id)
    else {
      const node = ctx.node(id)
      const up = ctx.add(new Switch(rail, node, ctx.param('pinOhms')))
      const down = ctx.add(new Switch(node, gnd, ctx.param('pinOhms')))
      const pull = ctx.add(new Switch(rail, node, ctx.param('pullupOhms')))
      out = {
        set(drive) {
          up.closed = drive === 'high'
          down.closed = drive === 'low'
          pull.closed = drive === 'pullup'
        },
      }
    }
    // The ATmega328P reads high above 0.6 × Vcc and low below 0.3 × Vcc; one threshold sits between.
    ctx.input(id, () => 0.5 * railVolts(), (high) => chip.setInput(id, high))
    pins.push({ id, send: (drive) => out.set(drive, railVolts()), last: 'float' })
  }
  chip.watch(pins.map((p) => p.id))
  const analog = pins.filter((p) => p.id.startsWith('A')).map((p) => p.id)

  let serial = ''
  chip.onSerial = (byte) => {
    serial += String.fromCharCode(byte)
  }

  const syncPins = () => {
    for (const pin of pins) {
      const drive = chip.drive(pin.id)
      if (drive === pin.last) continue
      pin.last = drive
      pin.send(drive)
    }
  }

  // Each supply dip cancels any start that was waiting.
  let attempt = 0
  let resets = 0
  let waiting = false
  const startWhenStable = (cause: 'power-on' | 'brown-out' | 'watchdog') => {
    const mine = ++attempt
    waiting = true
    ctx.after(ctx.param('startupSeconds'), () => {
      if (mine !== attempt) return
      waiting = false
      chip.restart(cause)
      syncPins()
    })
  }
  chip.onSelfReset = () => {
    chip.hold()
    syncPins()
    ctx.report('warning', 'The watchdog reset the chip')
    startWhenStable('watchdog')
  }

  const low = ctx.param('brownOutVolts')
  return {
    chip,
    syncPins,
    takeSerial() {
      const out = serial
      serial = ''
      return out
    },
    afterSlice() {
      const volts = railVolts()
      chip.setSupply(volts)
      for (const id of analog) chip.setAnalog(id, ctx.volts(id, 'GND'))
      if (volts < low && (!chip.held || waiting)) {
        if (!chip.held) {
          resets++
          ctx.report('fault', `Brown-out: the 5 V rail fell to ${volts.toFixed(2)} V and the Uno reset`)
        }
        chip.hold()
        waiting = false
        attempt++
        syncPins()
      } else if (chip.held && !waiting && volts > low + ctx.param('brownOutHysteresis')) {
        startWhenStable(resets ? 'brown-out' : 'power-on')
      }
    },
  }
}
