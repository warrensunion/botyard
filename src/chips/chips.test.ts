import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { haveToolchain } from '../../tests/bench.ts'
import { compileSketch } from './compile/compile.ts'
import { findPrototypes } from './compile/prototypes.ts'
import { isOwnPage } from './compile/server.ts'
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
    const { declarations, at } = findPrototypes(sketch)
    expect(sketch.slice(at)).toMatch(/^void setup\(\) \{ if/)
    expect(declarations).toEqual(['void setup();', 'float helper(int a, float b);', 'unsigned long *table(byte n);', 'void loop();'])
  })
})

describe.runIf(haveToolchain)('compiler', () => {
  it.each(readdirSync('examples'))('turns the %s sketch into exactly the hex file that ships beside it', { timeout: 60_000 }, async (id) => {
    const read = (type: string) => readFileSync(`examples/${id}/${id}.${type}`, 'utf8').replaceAll('\r\n', '\n')
    const result = await compileSketch(read('ino'))
    expect(result.ok && result.hex.replaceAll('\r\n', '\n')).toBe(read('hex'))
  })
  it('points at the line that is wrong', { timeout: 60_000 }, async () => {
    const result = await compileSketch('void setup() {}\nvoid loop() {\n  int x = missing;\n}\n')
    expect(result).toMatchObject({ ok: false, diagnostics: [{ line: 3, message: expect.stringContaining('missing') }] })
  })
  it('lets functions take a library type or one of your own, and still points at the right line', { timeout: 60_000 }, async () => {
    const sketch = `#include <Servo.h>
struct Pose { int angle; };
Servo arm;
void setup() { arm.attach(9); move(arm, { 90 }); }
void move(Servo &servo, Pose to) { servo.write(to.angle); }
void loop() {}
`
    expect(await compileSketch(sketch)).toMatchObject({ ok: true })
    expect(await compileSketch(sketch.replace('to.angle', 'to.angel'))).toMatchObject({ ok: false, diagnostics: [{ line: 5 }] })
  })
  it('will not read files off this computer', async () => {
    expect(await compileSketch('#define F "C:/Windows/win.ini"\n#include F\nvoid setup() {}\nvoid loop() {}\n')).toMatchObject({ ok: false, diagnostics: [{ line: 2, message: expect.stringContaining('by path') }] })
  })
})

describe('compile endpoint', () => {
  const ok = { host: 'localhost:5173', origin: 'http://localhost:5173', 'content-type': 'application/json' }
  it('answers only its own page on this computer', () => {
    expect(isOwnPage(ok)).toBe(true)
    expect(isOwnPage({ ...ok, origin: 'https://evil.example' })).toBe(false)
    expect(isOwnPage({ host: ok.host, 'content-type': ok['content-type'] })).toBe(false)
    expect(isOwnPage({ ...ok, 'content-type': 'text/plain' })).toBe(false)
    // Another site's name pointed at this computer.
    expect(isOwnPage({ ...ok, host: 'evil.example:5173', origin: 'http://evil.example:5173' })).toBe(false)
  })
})
