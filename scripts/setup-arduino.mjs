// Downloads a pinned arduino-cli and the Arduino AVR core into .tools/ (gitignored).
// Nothing is installed outside this folder. Run with: npm run setup:arduino
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const CLI_VERSION = '1.6.1'
const AVR_CORE = 'arduino:avr@1.8.6'

// sha256 values from the release's own checksums file.
const BUILDS = {
  'win32-x64': ['Windows_64bit.zip', 'af2575009a30a0e7963985322857c8ec2439f8ed026c06f293219ee314f99d87'],
  'linux-x64': ['Linux_64bit.tar.gz', 'dfc19ec8da960ac5ab8b527a8964ce1ba9252b29bf025971c496efc3294f24c4'],
  'darwin-x64': ['macOS_64bit.tar.gz', 'b8573ef13a7bac853028d70dcb286df98ca925f5f747c03f3f3adebf012c8271'],
  'darwin-arm64': ['macOS_ARM64.tar.gz', 'cd697d98d9ae4453e20d3858cb10526180a6cf1d56bf410894ffaee74a8e1c72'],
}

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const tools = join(root, '.tools')
const bin = join(tools, 'bin')
const cli = join(bin, process.platform === 'win32' ? 'arduino-cli.exe' : 'arduino-cli')

const build = BUILDS[`${process.platform}-${process.arch}`]
if (!build) throw new Error(`No pinned arduino-cli build for ${process.platform}-${process.arch}`)

if (!existsSync(cli)) {
  const [suffix, sha256] = build
  const url = `https://github.com/arduino/arduino-cli/releases/download/v${CLI_VERSION}/arduino-cli_${CLI_VERSION}_${suffix}`
  console.log(`Downloading ${url}`)
  const res = await fetch(url)
  if (!res.ok) throw new Error(`Download failed: ${res.status}`)
  const bytes = Buffer.from(await res.arrayBuffer())
  const got = createHash('sha256').update(bytes).digest('hex')
  if (got !== sha256) throw new Error(`Checksum mismatch: expected ${sha256}, got ${got}`)
  mkdirSync(bin, { recursive: true })
  const archive = join(tools, `arduino-cli-${suffix}`)
  writeFileSync(archive, bytes)
  // Windows ships bsdtar as tar.exe, which also reads zip files.
  const tar = process.platform === 'win32' ? 'C:/Windows/System32/tar.exe' : 'tar'
  execFileSync(tar, ['-xf', archive, '-C', bin], { stdio: 'inherit' })
  rmSync(archive)
}

const env = {
  ...process.env,
  ARDUINO_DIRECTORIES_DATA: join(tools, 'arduino'),
  ARDUINO_DIRECTORIES_DOWNLOADS: join(tools, 'arduino', 'staging'),
  ARDUINO_DIRECTORIES_USER: join(tools, 'arduino-user'),
  ARDUINO_BUILD_CACHE_PATH: join(tools, 'arduino-cache'),
  ARDUINO_METRICS_ENABLED: 'false',
}
const run = (...args) => execFileSync(cli, args, { stdio: 'inherit', env })
const installed = join(tools, 'arduino', 'packages', 'arduino', 'hardware', 'avr', AVR_CORE.split('@')[1])
if (!existsSync(installed)) {
  run('core', 'update-index')
  run('core', 'install', AVR_CORE)
}

// Libraries the compiler knows how to include. See LIBRARIES in src/chips/compile/compile.ts.
for (const [name, version] of [['Servo', '1.3.0']]) {
  if (!existsSync(join(tools, 'arduino-user', 'libraries', name))) run('lib', 'install', `${name}@${version}`)
}

// Build an empty sketch once, to get the compiled Arduino core that every sketch links against.
// The app then calls avr-gcc directly, which gives the same bytes in a tenth of the time.
const core = join(tools, 'avr', 'uno-core.a')
if (!existsSync(core)) {
  const empty = join(tools, 'empty')
  mkdirSync(empty, { recursive: true })
  mkdirSync(dirname(core), { recursive: true })
  writeFileSync(join(empty, 'empty.ino'), 'void setup() {}\nvoid loop() {}\n')
  run('compile', '-b', 'arduino:avr:uno', empty)
  const cores = join(tools, 'arduino-cache', 'cores')
  const built = readdirSync(cores).find((d) => d.startsWith('arduino_avr_uno_'))
  if (!built) throw new Error(`arduino-cli left no compiled core in ${cores}`)
  copyFileSync(join(cores, built, 'core.a'), core)
}
console.log('Arduino toolchain ready in .tools/')
