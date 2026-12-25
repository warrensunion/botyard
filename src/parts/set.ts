import type { DeviceFactory } from '../core/device.ts'

/** A group of parts and the behaviours they need. Each job adds to its own set, so no two edit the same list. */
export interface PartSet {
  /** Parsed part.json files. They are checked against the format when the library loads. */
  parts: unknown[]
  /** `model.type` in a part file picks one of these. */
  models: Record<string, DeviceFactory>
}
