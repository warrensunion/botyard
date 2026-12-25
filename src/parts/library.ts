import type { PartLibrary } from '../core/assembly.ts'
import type { DeviceFactory } from '../core/device.ts'
import { PartFile } from '../core/format.ts'
import { ARM } from './arm/index.ts'
import { BASE } from './base.ts'
import { ELECTRONICS } from './electronics/index.ts'

const SETS = [BASE, ARM, ELECTRONICS]

function unique<T>(entries: (readonly [string, T])[]): Map<string, T> {
  const out = new Map(entries)
  if (out.size !== entries.length) {
    const names = entries.map(([name]) => name)
    throw new Error(`Two of these share a name: ${names.filter((n, i) => names.indexOf(n) !== i).join(', ')}`)
  }
  return out
}

/** Every part botyard ships, checked against the part format as it loads. */
export const LIBRARY: PartLibrary = unique(SETS.flatMap((s) => s.parts).map((raw) => {
  const part = PartFile.parse(raw)
  return [part.id, part] as const
}))

export const MODELS: ReadonlyMap<string, DeviceFactory> = unique(SETS.flatMap((s) => Object.entries(s.models)))

/** The shipped parts plus someone's own. Their own can't replace a shipped one. */
export function libraryWith(custom: readonly PartFile[]): PartLibrary {
  return unique([...LIBRARY, ...custom.map((p) => [p.id, p] as const)])
}
