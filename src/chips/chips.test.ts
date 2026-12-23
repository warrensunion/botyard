import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { haveToolchain } from '../../tests/bench.ts'
import { compileSketch } from './compile/compile.ts'
import { findPrototypes } from './compile/prototypes.ts'
import { parseHex } from './hex.ts'

describe('hex files', () => {
  it('reads data and fills gaps the way blank flash reads', () => {
    expect([...parseHex(':020000000102FB\n:01000400AA51\n:00000001FF\n')]).toEqual([1, 2, 0xff, 0xff, 0xaa])
  })
  it('refuses damaged files', () => {
    expect(() => parseHex(':020000000103FB\n:00000001FF\n')).toThrow(/line 1: checksum/)
    expect(() => parseHex(':020000000102FB\n')).toThrow(/ends early/)
  })
})

describe('function declarations', () => {
  it('declares functions used before they are written, and nothing else', () => {
    const sketch = `#define TWICE(x) { x x }
struct Point { int x; };
const char *text = "void no() {";
// void nope() {}
void setup() { if (true) { helper(1, 2.0); } }
float helper(int a, float b) { return a + b; }
unsigned long *table(byte n)
{
  return 0;
}
void loop() {}`
    expect(findPrototypes(sketch)).toEqual(['void setup();', 'float helper(int a, float b);', 'unsigned long *table(byte n);', 'void loop();'])
  })
})

describe.runIf(haveToolchain)('compiler', () => {
  it('turns the example into exactly the hex file that ships beside it', { timeout: 60_000 }, async () => {
    const result = await compileSketch(readFileSync('examples/wall-stopper/wall-stopper.ino', 'utf8').replaceAll('\r\n', '\n'))
    expect(result.ok && result.hex.replaceAll('\r\n', '\n')).toBe(readFileSync('examples/wall-stopper/wall-stopper.hex', 'utf8').replaceAll('\r\n', '\n'))
  })
  it('points at the line that is wrong', { timeout: 60_000 }, async () => {
    const result = await compileSketch('void setup() {}\nvoid loop() {\n  int x = missing;\n}\n')
    expect(result).toMatchObject({ ok: false, diagnostics: [{ line: 3, message: expect.stringContaining('missing') }] })
  })
  it('will not read files off this computer', async () => {
    for (const line of ['#include "C:/secret.txt"', '#include </etc/passwd>', '#include "../../x.h"', 'asm(".incbin \\"x\\"");']) {
      expect(await compileSketch(`${line}\nvoid setup() {}\nvoid loop() {}\n`)).toMatchObject({ ok: false, diagnostics: [{ line: 1 }] })
    }
  })
})
