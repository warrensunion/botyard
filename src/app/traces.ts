import { SAMPLE_SECONDS, type ProbeInfo } from '../sim/protocol.ts'

/** Recent readings from every probe. Each sample keeps a low and a high, so brief dips still show. */
export class Traces {
  readonly probes: ProbeInfo[]
  /** Samples received so far. */
  count = 0
  private static readonly KEEP = 4096
  private readonly data: Float32Array

  constructor(probes: ProbeInfo[]) {
    this.probes = probes
    this.data = new Float32Array(Traces.KEEP * probes.length * 2)
  }

  push(rows: Float32Array): void {
    const width = this.probes.length * 2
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

  low(sample: number, probe: number): number {
    return this.data[((sample % Traces.KEEP) * this.probes.length + probe) * 2]!
  }

  high(sample: number, probe: number): number {
    return this.data[((sample % Traces.KEEP) * this.probes.length + probe) * 2 + 1]!
  }

  latest(probe: number): number | null {
    return this.count ? this.high(this.count - 1, probe) : null
  }
}
