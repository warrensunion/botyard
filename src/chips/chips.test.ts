import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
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
  // examples/parts holds CAD files, not a robot.
  it.each(readdirSync('examples').filter((id) => id !== 'parts'))('turns the %s sketch into exactly the hex file that ships beside it', { timeout: 60_000 }, async (id) => {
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

  it('says which word is the trouble when a sketch only prints it', { timeout: 60_000 }, async () => {
    const result = await compileSketch('void setup() { Serial.begin(9600); Serial.println("see .include"); }\nvoid loop() {}\n')
    expect(result).toMatchObject({ ok: false, diagnostics: [{ message: expect.stringMatching(/"\.include".*only in text/) }] })
  })
  // Each of these gets past the look at the sketch itself, and once printed the file from the robot.
  const TAKE = 'extern "C" const char taken[];\nvoid setup() { Serial.begin(9600); Serial.write(pgm_read_byte(taken)); }\nvoid loop() {}\n'
  it.each<[string, (file: string) => string]>([
    ['a macro that changes what an Arduino header says', (file) => `#include <avr/cpufunc.h>\n#define __volatile__ ("rjmp 1f\\n.global taken\\ntaken:\\n.incbin \\"${file}\\"\\n.balign 2\\n1:\\n");\nvoid grab() { _NOP(); }\n#undef __volatile__\n${TAKE.replace('Serial.begin', 'grab(); Serial.begin')}`],
    ['a header macro that writes its input into assembly', (file) => `#include <avr/interrupt.h>\nISR_ALIAS(INT0_vect, 0 $ .global taken $ taken: .incbin "${file}" $ .balign 2)\n${TAKE}`],
    ['a name with assembly in it', (file) => `static void w() __attribute__((weakref("main\\n.text\\n.global taken\\ntaken:\\n.incbin \\"${file}\\"\\n.balign 2\\n")));\n${TAKE.replace('Serial.begin', 'if (w) Serial.begin')}`],
    ['a file the assembler reads aloud in its errors', (file) => `static void w() __attribute__((weakref("main\\n.include \\"${file}\\"\\n")));\nvoid setup() { if (w) Serial.begin(9600); }\nvoid loop() {}\n`],
  ])('will not read them through %s', { timeout: 60_000 }, async (_name, sketch) => {
    const folder = mkdtempSync(join(tmpdir(), 'roborig-secret-'))
    try {
      const file = join(folder, 'secret.txt').replaceAll('\\', '/')
      writeFileSync(file, 'SECRET-e4c1\n')
      const result = await compileSketch(sketch(file))
      expect(result).toMatchObject({ ok: false, diagnostics: [{ message: expect.stringMatching(/"\.(incbin|include)", which can read files/) }] })
      expect(JSON.stringify(result)).not.toContain('SECRET')
    } finally {
      rmSync(folder, { recursive: true, force: true })
    }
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
