// Compiles an Arduino sketch with the real avr-gcc, on this machine. Node only.
// Same compiler, flags and core library as arduino-cli, so the bytes are the ones you would flash.
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readdirSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { findPrototypes } from './prototypes.ts'

export interface Diagnostic {
  line: number | null
  column: number | null
  message: string
}

export type CompileResult =
  | { ok: true; hex: string; flashBytes: number; ramBytes: number }
  | { ok: false; diagnostics: Diagnostic[]; output: string }

/** The nearest .tools folder, so a git worktree inside this repo uses the main checkout's. */
function findTools(from: string): string {
  const here = join(from, '.tools')
  return existsSync(join(here, 'avr', 'uno-core.a')) || dirname(from) === from ? here : findTools(dirname(from))
}
const TOOLS = findTools(fileURLToPath(new URL('.', import.meta.url)))
const SKETCH = 'sketch.ino'
const STEP_TIMEOUT_MS = 60_000
const FLASH_LIMIT = 32_256
const RAM_LIMIT = 2_048
const DEFINES = ['-mmcu=atmega328p', '-DF_CPU=16000000L', '-DARDUINO=10607', '-DARDUINO_AVR_UNO', '-DARDUINO_ARCH_AVR']

/** Arduino libraries a sketch can include, with the files that go with them. `npm run setup:arduino` installs them. */
const LIBRARIES: Record<string, { folder: string; sources: string[] }> = {
  Servo: { folder: join(TOOLS, 'arduino-user', 'libraries', 'Servo', 'src'), sources: [join('avr', 'Servo.cpp')] },
}

export const toolchainReady = (): boolean => existsSync(join(TOOLS, 'avr', 'uno-core.a'))

function paths() {
  if (!toolchainReady()) throw new Error('The Arduino toolchain is not installed. Run: npm run setup:arduino')
  const only = (...at: string[]) => {
    const dir = join(TOOLS, 'arduino', 'packages', 'arduino', ...at)
    return join(dir, readdirSync(dir)[0]!)
  }
  const gcc = join(only('tools', 'avr-gcc'), 'bin')
  const core = only('hardware', 'avr')
  const exe = process.platform === 'win32' ? '.exe' : ''
  return { tool: (name: string) => join(gcc, name + exe), core: join(core, 'cores', 'arduino'), variant: join(core, 'variants', 'standard'), archive: join(TOOLS, 'avr', 'uno-core.a') }
}

function run(file: string, args: string[], cwd: string): Promise<{ code: number; output: string }> {
  return new Promise((resolve, reject) => {
    execFile(file, args, { cwd, timeout: STEP_TIMEOUT_MS, windowsHide: true, maxBuffer: 4 << 20 }, (error, stdout, stderr) => {
      if (error && typeof error.code !== 'number') reject(new Error(`${file} did not finish: ${error.message}`))
      else resolve({ code: error ? Number(error.code) : 0, output: `${stdout}${stderr}` })
    })
  })
}

/** Sketches are only ever compiled, but the compiler can still be told to read files. Keep it to its own headers. */
function unsafeLine(source: string): number | null {
  const lines = source.split('\n')
  const at = lines.findIndex((l) => /^\s*#\s*include(?:_next)?\s*[<"]\s*(?:[A-Za-z]:|[\\/]|.*\.\.)/.test(l) || /\.\s*(?:incbin|include)\b/.test(l))
  return at < 0 ? null : at + 1
}

const cache = new Map<string, Promise<CompileResult>>()

export function compileSketch(source: string): Promise<CompileResult> {
  const key = createHash('sha256').update(source).digest('hex')
  let result = cache.get(key)
  if (!result) {
    result = build(source)
    cache.set(key, result)
    result.catch(() => cache.delete(key))
    if (cache.size > 200) cache.delete(cache.keys().next().value!)
  }
  return result
}

async function build(source: string): Promise<CompileResult> {
  const unsafe = unsafeLine(source)
  if (unsafe !== null) {
    const message = 'Sketches can only include Arduino headers, not files by path'
    return { ok: false, diagnostics: [{ line: unsafe, column: 1, message }], output: message }
  }
  const p = paths()
  await mkdir(join(TOOLS, 'build'), { recursive: true })
  const dir = await mkdtemp(join(TOOLS, 'build', 'sketch-'))
  try {
    const cpp = ['#include <Arduino.h>', ...findPrototypes(source), `#line 1 "${SKETCH}"`, source, ''].join('\n')
    await writeFile(join(dir, 'sketch.cpp'), cpp)
    const used = Object.entries(LIBRARIES).filter(([name]) => new RegExp(`^\\s*#\\s*include\\s*[<"]${name}\\.h[>"]`, 'm').test(source)).map(([, library]) => library)
    const includes = [p.core, p.variant, ...used.map((l) => l.folder)].map((folder) => `-I${folder}`)
    const jobs = [['sketch.cpp', 'sketch.o'], ...used.flatMap((l) => l.sources.map((file) => join(l.folder, file))).map((file, i) => [file, `library${i}.o`])] as [string, string][]
    const compiled = await Promise.all(jobs.map(([from, to]) =>
      run(p.tool('avr-g++'), ['-c', '-g', '-Os', '-w', '-std=gnu++11', '-fpermissive', '-fno-exceptions', '-ffunction-sections', '-fdata-sections', '-fno-threadsafe-statics', '-Wno-error=narrowing', '-flto', ...DEFINES, ...includes, from, '-o', to], dir)))
    const broken = compiled.find((c) => c.code)
    if (broken) return failure(broken.output)
    const linked = await run(p.tool('avr-gcc'), ['-w', '-Os', '-g', '-flto', '-fuse-linker-plugin', '-Wl,--gc-sections', '-mmcu=atmega328p', '-o', 'sketch.elf', ...jobs.map(([, to]) => to), p.archive, '-lm'], dir)
    if (linked.code) return failure(linked.output)
    const [copied, sized] = await Promise.all([
      run(p.tool('avr-objcopy'), ['-O', 'ihex', '-R', '.eeprom', 'sketch.elf', 'sketch.hex'], dir),
      run(p.tool('avr-size'), ['-A', 'sketch.elf'], dir),
    ])
    if (copied.code) return failure(copied.output)
    const section = (name: string) => Number(new RegExp(`^\\.${name}\\s+(\\d+)`, 'm').exec(sized.output)?.[1] ?? 0)
    const flashBytes = section('text') + section('data')
    const ramBytes = section('data') + section('bss') + section('noinit')
    if (flashBytes > FLASH_LIMIT) return failure(`The sketch needs ${flashBytes} bytes of flash and the Uno has ${FLASH_LIMIT}`)
    if (ramBytes > RAM_LIMIT) return failure(`Global variables need ${ramBytes} bytes of RAM and the Uno has ${RAM_LIMIT}`)
    return { ok: true, hex: await readFile(join(dir, 'sketch.hex'), 'utf8'), flashBytes, ramBytes }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

function failure(output: string): CompileResult {
  const diagnostics: Diagnostic[] = []
  for (const m of output.matchAll(/^(.*?):(\d+):(?:(\d+):)?\s*(?:fatal )?error:\s*(.+)$/gm)) {
    const inSketch = m[1]!.endsWith(SKETCH)
    diagnostics.push({ line: inSketch ? Number(m[2]) : null, column: inSketch && m[3] ? Number(m[3]) : null, message: m[4]!.trim() })
  }
  if (!diagnostics.length) {
    const missing = /undefined reference to `([^']+)'/.exec(output)
    diagnostics.push({ line: null, column: null, message: missing ? `${missing[1]} is used but never defined` : output.trim().split('\n').at(-1) || 'The compiler failed without saying why' })
  }
  return { ok: false, diagnostics, output: output.slice(0, 8000) }
}
