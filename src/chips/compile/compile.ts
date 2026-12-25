// Compiles an Arduino sketch with the real avr-gcc, on this machine. Node only.
// Same compiler, flags and core library as arduino-cli, so the bytes are the ones you would flash.
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { filesOpened, readsFiles, refuse } from './allowed.ts'
import { withPrototypes } from './prototypes.ts'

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

/**
 * What's wrong if the compiler was made to open anything but the sketch and the Arduino files, or to write assembly that could. Null if nothing is.
 * Nothing the compiler said or made may be passed on before this has looked, because an error message can quote a file.
 */
function reachedOutside(dir: string): string | null {
  const own = (file: string) => {
    const inside = (folder: string) => {
      const way = relative(folder, resolve(dir, file))
      return !way.startsWith('..') && !isAbsolute(way)
    }
    return inside(dir) || (inside(TOOLS) && !inside(join(TOOLS, 'build')))
  }
  for (const name of readdirSync(dir)) {
    const text = () => readFileSync(join(dir, name), 'latin1')
    const word = name.endsWith('.s') ? readsFiles(text()) : null
    if (word) return `The compiled sketch contains "${word}", which can read files on this computer, so it was thrown away. If that's only in text the sketch prints, leave out the dot`
    if (name.endsWith('.ii') && !filesOpened(text()).every(own)) return 'The sketch made the compiler open files that are not part of Arduino, so it was thrown away'
  }
  return null
}

async function build(source: string): Promise<CompileResult> {
  const refused = refuse(source)
  if (refused) return { ok: false, diagnostics: [{ line: refused.line, column: 1, message: refused.message }], output: refused.message }
  const p = paths()
  await mkdir(join(TOOLS, 'build'), { recursive: true })
  const dir = await mkdtemp(join(TOOLS, 'build', 'sketch-'))
  try {
    await writeFile(join(dir, 'sketch.cpp'), `#include <Arduino.h>\n#line 1 "${SKETCH}"\n${withPrototypes(source, SKETCH)}\n`)
    const used = Object.entries(LIBRARIES).filter(([name]) => new RegExp(`^\\s*#\\s*include\\s*[<"]${name}\\.h[>"]`, 'm').test(source)).map(([, library]) => library)
    const includes = [p.core, p.variant, ...used.map((l) => l.folder)].map((folder) => `-I${folder}`)
    const jobs = [['sketch.cpp', 'sketch.o'], ...used.flatMap((l) => l.sources.map((file) => join(l.folder, file))).map((file, i) => [file, `library${i}.o`])] as [string, string][]
    const compiled = await Promise.all(jobs.map(([from, to]) =>
      run(p.tool('avr-g++'), ['-c', '-save-temps', '-g', '-Os', '-w', '-std=gnu++11', '-fpermissive', '-fno-diagnostics-show-caret', '-fno-exceptions', '-ffunction-sections', '-fdata-sections', '-fno-threadsafe-statics', '-Wno-error=narrowing', '-flto', ...DEFINES, ...includes, from, '-o', to], dir)))
    const early = reachedOutside(dir)
    if (early) return failure(early)
    const broken = compiled.find((c) => c.code)
    if (broken) return failure(broken.output)
    const linked = await run(p.tool('avr-gcc'), ['-save-temps', '-w', '-Os', '-g', '-flto', '-fuse-linker-plugin', '-Wl,--gc-sections', '-mmcu=atmega328p', '-o', 'sketch.elf', ...jobs.map(([, to]) => to), p.archive, '-lm'], dir)
    // The assembly is only written here, once every piece is known.
    const late = reachedOutside(dir)
    if (late) return failure(late)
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
