// Digital wires, and the bridge between them and the circuit solver.
import type { Assembly, Net } from '../core/assembly.ts'
import type { PinDrive } from '../core/chip.ts'
import type { SignalOut } from '../core/device.ts'

interface Input {
  pin: string
  ground: number
  threshold: () => number
  onChange: (high: boolean) => void
  high: boolean
}

interface Drive {
  state: PinDrive
  volts: number
  ground: number
}

export class Wiring {
  readonly nets: readonly Net[]
  private readonly netOf: Map<string, Net>
  private readonly groundOf: (pin: string) => number
  private readonly inputs = new Map<number, Input[]>()
  private readonly drives = new Map<number, Map<string, Drive>>()
  /** Inputs that sit on wires with real current; these are read from the solved voltages. */
  private readonly analogInputs: { input: Input; node: number }[] = []
  private readonly onConflict: (pins: string[]) => void
  private readonly fighting = new Set<number>()

  /** `groundOf` gives the net of the GND pin on the part that owns a pin, or -1 if it has none. */
  constructor(assembly: Assembly, groundOf: (pin: string) => number, onConflict: (pins: string[]) => void) {
    this.nets = assembly.nets
    this.netOf = assembly.netOf
    this.groundOf = groundOf
    this.onConflict = onConflict
  }

  net(pin: string): Net {
    const net = this.netOf.get(pin)
    if (!net) throw new Error(`No pin called "${pin}"`)
    return net
  }

  output(pin: string): SignalOut {
    const net = this.net(pin)
    if (!net.logicOnly) throw new Error(`${pin} shares a wire with a power or analog pin, so it must be driven through the circuit`)
    const ground = this.groundOf(pin)
    const drive: Drive = { state: 'float', volts: 0, ground }
    let onNet = this.drives.get(net.id)
    if (!onNet) this.drives.set(net.id, (onNet = new Map()))
    onNet.set(pin, drive)
    return {
      set: (state, volts) => {
        drive.state = state
        drive.volts = volts
        this.refresh(net.id)
      },
    }
  }

  input(pin: string, threshold: () => number, onChange: (high: boolean) => void): Input {
    const net = this.net(pin)
    const input: Input = { pin, ground: this.groundOf(pin), threshold, onChange, high: false }
    if (net.logicOnly) this.inputs.set(net.id, [...(this.inputs.get(net.id) ?? []), input])
    else this.analogInputs.push({ input, node: net.id })
    return input
  }

  /** Voltage on a digital wire as seen by a part with the given ground. */
  level(net: number, ground: number): number {
    let low = false
    let high = 0
    let pull = 0
    for (const d of this.drives.get(net)?.values() ?? []) {
      // A signal means nothing to a part that doesn't share the sender's ground.
      if (d.ground !== ground) continue
      if (d.state === 'low') low = true
      else if (d.state === 'high') high = Math.max(high, d.volts)
      else if (d.state === 'pullup') pull = Math.max(pull, d.volts)
    }
    return low ? 0 : high || pull
  }

  /** Voltage on a digital wire, against its sender's own ground. NaN if nothing is driving it. */
  shown(net: number): number {
    const drives = [...(this.drives.get(net)?.values() ?? [])].filter((d) => d.state !== 'float')
    if (!drives.length) return NaN
    if (drives.some((d) => d.state === 'low')) return 0
    return Math.max(...drives.map((d) => d.volts))
  }

  private refresh(net: number): void {
    const drives = [...(this.drives.get(net) ?? [])]
    const strong = drives.filter(([, d]) => d.state === 'low' || d.state === 'high')
    const clash = strong.some(([, d]) => d.state !== strong[0]![1].state)
    if (clash && !this.fighting.has(net)) this.onConflict(strong.map(([pin]) => pin))
    if (clash) this.fighting.add(net)
    else this.fighting.delete(net)
    for (const input of this.inputs.get(net) ?? []) this.apply(input, this.level(net, input.ground))
  }

  /** Re-reads inputs on current-carrying wires. Call after each circuit slice. */
  poll(v: Float64Array): void {
    for (const { input, node } of this.analogInputs) this.apply(input, v[node]! - (input.ground >= 0 ? v[input.ground]! : 0))
  }

  private apply(input: Input, volts: number): void {
    const high = volts > input.threshold()
    if (high === input.high) return
    input.high = high
    input.onChange(high)
  }

  /** Signal wires between parts that share no ground, in words. */
  groundProblems(): string[] {
    const out: string[] = []
    for (const net of this.nets) {
      if (!net.logicOnly || net.pins.length < 2) continue
      const grounds = new Set(net.pins.map(this.groundOf))
      if (grounds.size > 1) out.push(`${net.pins.join(' and ')} are wired together but share no ground, so the signal does nothing`)
    }
    return out
  }
}
