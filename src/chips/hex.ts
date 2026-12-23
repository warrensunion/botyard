/** Reads an Intel HEX file, the format avr-gcc and arduino-cli produce for flashing. */
export function parseHex(text: string): Uint8Array {
  const chunks: { at: number; bytes: number[] }[] = []
  let base = 0
  let end = 0
  let finished = false
  for (const [i, raw] of text.split(/\r?\n/).entries()) {
    const line = raw.trim()
    if (!line || finished) continue
    const bad = (why: string) => new Error(`Hex file line ${i + 1}: ${why}`)
    if (!/^:([0-9a-fA-F]{2}){5,}$/.test(line)) throw bad('not a hex record')
    const bytes = line.slice(1).match(/../g)!.map((h) => parseInt(h, 16))
    if (bytes.reduce((a, b) => a + b, 0) & 0xff) throw bad('checksum does not match')
    const [count, hi, lo, type] = bytes as [number, number, number, number]
    const data = bytes.slice(4, -1)
    if (data.length !== count) throw bad('wrong length')
    if (type === 0) {
      const at = base + (hi << 8) + lo
      chunks.push({ at, bytes: data })
      end = Math.max(end, at + count)
    } else if (type === 1) finished = true
    else if (type === 2) base = ((data[0]! << 8) | data[1]!) << 4
    else if (type === 4) base = ((data[0]! << 8) | data[1]!) * 0x10000
  }
  if (!finished) throw new Error('Hex file ends early: no end-of-file record')
  const out = new Uint8Array(end).fill(0xff)
  for (const { at, bytes } of chunks) out.set(bytes, at)
  return out
}
