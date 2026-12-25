// The robot, its task and its limits, in words an engineer would use.
import type { AssembledBody } from '../../core/assembly.ts'
import type { Goal, PartFile, Shape, TaskFile, Vec3 } from '../../core/format.ts'
import { rotate, type Pose } from '../../core/math.ts'
import type { Simulation } from '../../sim/simulation.ts'
import type { Setup } from './setup.ts'

const cm = (m: number) => `${+(m * 100).toFixed(1)}`
const at = (p: Vec3) => `(${p.map(cm).join(', ')})`

function goalWords(g: Goal): string {
  switch (g.type) {
    case 'gap': return `the gap between the robot and the ${g.object} is ${cm(g.min)} to ${cm(g.max)} cm`
    case 'stopped': return `the robot has been slower than ${cm(g.below)} cm/s for ${g.for} s`
    case 'moved': return `the robot has got at least ${cm(g.atLeast)} cm from its start`
    case 'no-touch': return `the robot has never touched the ${g.object}. Touching it ends the run as a failure`
    case 'lifted': return `the ${g.object} has been ${cm(g.atLeast)} cm or more above its start for ${g.for} s, at least once`
    case 'inside': return `the centre of the ${g.object} is inside the ${g.of}`
    case 'resting': return `the ${g.object} has been slower than ${cm(g.below)} cm/s for ${g.for} s`
    case 'released': return `no part of the robot touches the ${g.object}`
  }
}

function size(shapes: readonly Shape[]): string {
  const low: Vec3 = [Infinity, Infinity, Infinity]
  const high: Vec3 = [-Infinity, -Infinity, -Infinity]
  const reach = (p: Vec3) => p.forEach((v, i) => {
    low[i] = Math.min(low[i]!, v)
    high[i] = Math.max(high[i]!, v)
  })
  for (const s of shapes) {
    const half: Vec3 = s.type === 'box' ? [s.size[0] / 2, s.size[1] / 2, s.size[2] / 2] : s.type === 'cylinder' ? [s.radius, s.radius, s.length / 2] : s.type === 'sphere' ? [s.radius, s.radius, s.radius] : [0, 0, 0]
    const corners: Vec3[] = s.type === 'mesh' ? s.hulls.flat() : [-1, 1].flatMap((x) => [-1, 1].flatMap((y) => [-1, 1].map((z): Vec3 => [x * half[0], y * half[1], z * half[2]])))
    for (const c of corners) {
      const p = rotate(s.quat, c)
      reach([p[0] + s.pos[0], p[1] + s.pos[1], p[2] + s.pos[2]])
    }
  }
  return low.map((v, i) => cm(high[i]! - v)).join(' x ')
}

function vary(task: TaskFile): string {
  if (!task.vary) return 'Every seed starts the same way.'
  const spread = (by: Vec3) => ['forward or back', 'left or right', 'up or down'].flatMap((way, i) => (by[i] ? [`${cm(by[i]!)} cm ${way}`] : [])).join(' and ')
  const parts = [
    ...(task.vary.startPos.some(Boolean) ? [`the robot by up to ${spread(task.vary.startPos)}`] : []),
    ...(task.vary.startYaw ? [`its direction by up to ${((task.vary.startYaw * 180) / Math.PI).toFixed(1)}°`] : []),
    ...Object.entries(task.vary.objects).map(([id, by]) => `the ${id} by up to ${spread(by)}`),
  ]
  return `Each seed moves ${parts.join(', ')}. Seed 0 is the layout below. The sketch is judged on seeds you haven't seen, so measure and don't assume.`
}

const words = (key: string) => key.replace(/([A-Z])/g, ' $1').toLowerCase()

/** Datasheet numbers, one line per kind of part. `~` marks our own estimates. */
function partLines(part: PartFile, ids: string[]): string[] {
  const limits = Object.entries(part.model?.params ?? {}).map(([key, q]) => `${words(key)} ${q.source === 'estimate' ? '~' : ''}${q.value}${q.as ? ` [${q.as}]` : ''}`)
  const pins = part.pins.flatMap((p) => (p.maxVolts ? [`${p.id} takes at most ${p.maxVolts.value} V`] : []))
  return [`- ${ids.join(', ')}: ${part.name}. ${part.summary}`, ...(limits.length || pins.length ? [`  ${[...limits, ...pins].join('; ')}`] : [])]
}

export function describeBuild(setup: Setup, sim: Simulation, sketches: ReadonlyMap<string, { source: string; hash: string }>): string {
  const { robot, task } = setup
  const poses = new Float64Array(sim.physics.bodies.length * 7)
  sim.physics.readPoses(poses)
  const pose = (name: string): Pose => {
    const [x, y, z, w, i, j, k] = poses.subarray(sim.physics.bodies.indexOf(name) * 7) as unknown as number[]
    return { pos: [x!, y!, z!], quat: [w!, i!, j!, k!] }
  }
  const kinds = new Map<string, string[]>()
  for (const [id, { part }] of Object.entries(robot.parts)) kinds.set(part, [...(kinds.get(part) ?? []), id])
  const firstBodies = sim.assembly.bodies.filter((b, i, all) => all.findIndex((other) => other.instance === b.instance) === i)
  const joint = (b: AssembledBody): string => {
    const axis = rotate(pose(b.name).quat, b.joint!.axis).map((v) => Math.round(v * 100) / 100 + 0)
    const range = b.joint!.range?.map((v) => (b.joint!.type === 'hinge' ? `${Math.round((v * 180) / Math.PI)}°` : `${cm(v)} cm`)).join(' to ')
    return `- ${b.name} ${b.joint!.type === 'slide' ? 'slides along' : 'turns about'} [${axis.join(', ')}]${range ? `, ${range}` : ''}`
  }
  const moving = sim.assembly.bodies.filter((b) => b.joint && b.joint.type !== 'ball')

  return [
    `TASK: ${task.ask}`,
    `It passes when all of these are true at the same moment, within ${task.timeLimit} s:`,
    ...task.goals.map((g) => `- ${goalWords(g)}`),
    vary(task),
    '',
    `ROBOT: ${robot.name}. ${robot.notes ?? ''}`.trim(),
    'Parts, with datasheet limits in SI units ([as printed], ~ our estimate):',
    ...[...kinds.values()].flatMap((ids) => partLines(sim.assembly.parts.get(ids[0]!)!, ids)),
    '',
    'Where things are at the start, in cm: (forward, left, up), then size before turning:',
    ...firstBodies.map((b) => `- ${b.instance} ${at(pose(b.name).pos)}, ${size(b.body.shapes)}`),
    ...sim.task.objects.map((o) => `- ${o.id} ${at(o.pos)}, ${size([o.shape, ...o.more])}${o.mass ? `, ${(o.mass * 1000).toFixed(0)} g, loose` : ', fixed'}`),
    'What moves:',
    ...moving.map(joint),
    '',
    'WIRES:',
    ...sim.wires.map((w) => `- ${w.pins.join(' = ')}`),
    '',
    'CHANNELS for read_telemetry. The sketch can read those marked *. The rest are test equipment: use them to find out what went wrong, but the robot has no way to know them.',
    ...sim.probes.map((p) => `${p.sensed ? '*' : '-'} ${p.id}: ${p.label}${p.unit ? `, ${p.unit}` : ''}${p.mark ? ` (${p.mark.label})` : ''}`),
    '- any wired pin, such as ' + (sim.wires.find((w) => w.pins.length > 1)?.pins[0] ?? 'uno.D5') + ': its voltage',
    '',
    `FIRMWARE. The sketch is yours to write. The parts, the wiring and the task can't be changed. Arduino C++, with the core functions and the Servo library. Nothing else can be included.`,
    ...[...sketches].flatMap(([board, { source, hash }]) => [`${board}, hash ${hash}:`, source]),
  ].join('\n')
}

/** What an Uno's pins can do (Arduino Uno R3 documentation and ATmega328P datasheet). */
const UNO: Record<string, string> = {
  D0: 'digital; receives Serial', D1: 'digital; sends Serial', D2: 'digital; interrupt 0', D3: 'digital; PWM on timer 2; interrupt 1',
  D4: 'digital', D5: 'digital; PWM on timer 0, which also runs delay() and millis()', D6: 'digital; PWM on timer 0, which also runs delay() and millis()',
  D7: 'digital', D8: 'digital', D9: 'digital; PWM on timer 1, unless the Servo library is in use', D10: 'digital; PWM on timer 1, unless the Servo library is in use',
  D11: 'digital; PWM on timer 2', D12: 'digital', D13: 'digital; the LED on the board',
  A0: 'analog in or digital', A1: 'analog in or digital', A2: 'analog in or digital', A3: 'analog in or digital', A4: 'analog in or digital; I2C data', A5: 'analog in or digital; I2C clock',
}

export function describePins(sim: Simulation, board: string): string {
  const part = sim.assembly.parts.get(board)!
  const does = part.model?.type === 'uno-board' ? UNO : {}
  const lines = part.pins.map((pin) => {
    const joined = (sim.assembly.netOf.get(`${board}.${pin.id}`)?.pins ?? []).filter((p) => p !== `${board}.${pin.id}`)
    const kind = does[pin.id] ?? (pin.kind === 'power' ? 'power' : pin.kind)
    return `${pin.id}: ${pin.label && pin.label !== pin.id ? `${pin.label}; ` : ''}${kind}. ${joined.length ? `Wired to ${joined.join(', ')}` : 'Not wired'}`
  })
  return [`${board}: ${part.name}`, ...(part.model?.type === 'uno-board' ? ['In a sketch, D5 is written 5 and A0 is written A0.'] : []), ...lines].join('\n')
}
