// Compiles every sketch in examples/ and tests/firmware/ to a .hex beside it, so the app and the
// tests run without the Arduino toolchain. Run: npm run build:hex
import { globSync, readFileSync, writeFileSync } from 'node:fs'
import { compileSketch } from '../src/chips/compile/compile.ts'

let failed = false
async function build(file: string) {
  const result = await compileSketch(readFileSync(file, 'utf8').replaceAll('\r\n', '\n'))
  if (result.ok) {
    writeFileSync(file.replace(/\.ino$/, '.hex'), result.hex.replaceAll('\r\n', '\n'))
    console.log(`${file}: ${result.flashBytes} bytes of flash, ${result.ramBytes} of RAM`)
  } else {
    failed = true
    for (const d of result.diagnostics) console.error(`${file}:${d.line ?? '?'}: ${d.message}`)
  }
}

const files = globSync(process.argv.length > 2 ? process.argv.slice(2) : ['examples/**/*.ino', 'tests/firmware/*.ino'])
// Three at a time leaves the rest of the machine usable.
await Promise.all([0, 1, 2].map(async () => {
  for (let file = files.shift(); file; file = files.shift()) await build(file)
}))
if (failed) process.exit(1)
