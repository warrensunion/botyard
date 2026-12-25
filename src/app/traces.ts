import { SAMPLE_SECONDS, type ProbeInfo } from '../sim/protocol.ts'

/** Recent readings from every probe. Each sample keeps a low and a high, so brief dips still show. */
export class Traces {
  readonly probes: ProbeInfo[]
  /** The pins joined by each wire. Wires come after the probes, so wire `i` is channel `probes.length + i`. */
  readonly wires: string[][]
  /** Samples received so far. */
  count = 0
  private static readonly KEEP = 4096
  private readonly data: Float32Array

  private readonly channels: number

  constructor(probes: ProbeInfo[], wires: string[][] = []) {
    this.probes = probes
    this.wires = wires
    this.channels = probes.length + wires.length
    this.data = new Float32Array(Traces.KEEP * this.channels * 2)
  }

  /** The channel with the voltage of the wire on this pin, or -1 if nothing is wired to it. */
  wire(pin: string): number {
    const at = this.wires.findIndex((pins) => pins.includes(pin))
    return at < 0 ? -1 : this.probes.length + at
  }

  push(rows: Float32Array): void {
    const width = this.channels * 2
    for (let at = 0; at < rows.length; at += width) {
      this.data.set(rows.subarray(at, at + width), (this.count % Traces.KEEP) * width)
      this.count++
    }
  }

  get seconds(): number {
    return this.count * SAMPLE_SECONDS
  }

  /** Oldest sample still held. */
  get first(): number {
    return Math.max(0, this.count - Traces.KEEP)
  }

  /** NaN where nothing was driving a wire. */
  low(sample: number, channel: number): number {
    return this.data[((sample % Traces.KEEP) * this.channels + channel) * 2]!
  }

  high(sample: number, channel: number): number {
    return this.data[((sample % Traces.KEEP) * this.channels + channel) * 2 + 1]!
  }

  latest(channel: number): number | null {
    return this.count ? this.high(this.count - 1, channel) : null
  }
}
