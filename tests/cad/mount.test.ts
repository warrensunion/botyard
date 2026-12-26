// A bracket from a CAD file goes between the wall stopper's chassis and its distance sensor, and the robot still does its job.
import { readFileSync } from 'node:fs'
import { beforeAll, expect, test } from 'vitest'
import { finish, openFile } from '../../src/cad/import/import.ts'
import { clashes } from '../../src/cad/import/clash.ts'
import { bestWay, boxesFrom, movable, placesOn, putOn, roomAt, stillOn, takeOff, type Base, type Held } from '../../src/cad/import/mount.ts'
import { toDataUrl, writeGlb } from '../../src/cad/glb.ts'
import { makePart } from '../../src/cad/make-part.ts'
import { assemble } from '../../src/core/assembly.ts'
import { RobotFile, TaskFile, type PartFile } from '../../src/core/format.ts'
import { compose, rotate } from '../../src/core/math.ts'
import { LIBRARY, libraryWith } from '../../src/parts/library.ts'
import { Simulation } from '../../src/sim/simulation.ts'
import { program, readJson } from '../bench.ts'

const robot = RobotFile.parse(readJson('examples/wall-stopper/robot.json'))
const task = TaskFile.parse(readJson('tasks/stop-before-wall.json'))
let bracket: PartFile
let base: Base
let held: Held
/** The top of the foot, which is easy to click by mistake because it's in plain view. */
let wrongWayUp: Base
/** The far side of the upright. */
let back: Base['spot']

beforeAll(async () => {
  const file = await openFile('sensor-bracket.step', readFileSync('examples/parts/sensor-bracket.step'))
  const part = await finish(file, file.metresPerUnit!)
  bracket = makePart({ id: 'sensor-bracket', name: 'Sensor bracket', summary: 'Imported', material: 'pla', mass: part.mass, surface: part.surface, hulls: part.collision.hulls, display: toDataUrl(writeGlb(part.surface)) })
  const facing = (x: number, y: number, z: number) => part.features.faces.filter((f) => f.normal[0] * x + f.normal[1] * y + f.normal[2] * z > 0.999).sort((a, b) => b.area - a.area)[0]!
  base = { spot: facing(0, 0, -1), to: 'chassis.deck' }
  held = { spot: facing(1, 0, 0), instance: 'sensor' }
  wrongWayUp = { spot: facing(0, 0, 1), to: 'chassis.deck' }
  back = facing(-1, 0, 0)
})

/** Where the sensor is and which way it looks, with the robot standing still. */
function sensor(r: RobotFile, library = LIBRARY as ReturnType<typeof libraryWith>) {
  const { bodies } = assemble(r, library)
  const at = (name: string): ReturnType<typeof compose> => {
    const b = bodies.find((x) => x.name === name)!
    return b.parent ? compose(at(b.parent), b.pose) : b.pose
  }
  const pose = at(bodies.find((b) => b.instance === 'sensor')!.name)
  return { pos: pose.pos, looks: rotate(pose.quat, [1, 0, 0]), up: rotate(pose.quat, [0, 0, 1]) }
}

const footprints = (r: RobotFile, library: ReturnType<typeof libraryWith>) => boxesFrom(r, library, 'chassis.deck')

test('offers places with room, and the one the sensor would leave', () => {
  const refs = (holding: string | null) => placesOn(robot, LIBRARY, holding).map((p) => p.ref)
  expect(refs(null)).toContain('chassis.deck')
  expect(refs(null)).not.toContain('chassis.front')
  expect(refs('sensor')).toContain('chassis.front')
  expect(placesOn(robot, LIBRARY)[0]!.label).toMatch(/^Two-wheel chassis plate: /)
  expect(movable(robot, LIBRARY).map((m) => m.instance)).toContain('sensor')
  expect(movable(robot, LIBRARY).map((m) => m.label)).toContain('63 mm wheel for TT motors (left wheel)')
  expect(movable(robot, LIBRARY).map((m) => m.instance)).not.toContain('chassis')
})

test('starts with the sensor facing as it did, near where it was', () => {
  const way = bestWay(robot, LIBRARY, bracket, base, held)
  const on = putOn(robot, LIBRARY, bracket, base, held, way)
  const [before, after] = [sensor(robot), sensor(on.robot, libraryWith([on.part]))]
  for (let i = 0; i < 3; i++) {
    expect(after.looks[i]).toBeCloseTo(before.looks[i]!, 6)
    expect(after.up[i]).toBeCloseTo(before.up[i]!, 6)
  }
  expect(Math.abs(after.pos[0] - before.pos[0])).toBeLessThan(0.02)
  expect(Math.abs(after.pos[1] - before.pos[1])).toBeLessThan(0.001)
  const [x, y] = roomAt(robot, LIBRARY, 'chassis.deck')
  expect(Math.abs(way.slide[0])).toBeLessThanOrEqual(x)
  expect(Math.abs(way.slide[1])).toBeLessThanOrEqual(y)
})

test('starts clear of what is on the deck already, when it holds nothing', () => {
  const way = bestWay(robot, LIBRARY, bracket, base, null)
  const on = putOn(robot, LIBRARY, bracket, base, null, way)
  const boxes = footprints(on.robot, libraryWith([on.part]))
  const own = boxes.get('sensor-bracket.body')!
  // Everything that stands on the deck, which is at z = 0 here.
  for (const [name, b] of boxes) {
    if (name === 'sensor-bracket.body' || name.startsWith('chassis') || b.max[2] < 0.002 || b.min[2] > own.max[2]) continue
    const apart = own.min[0] >= b.max[0] || own.max[0] <= b.min[0] || own.min[1] >= b.max[1] || own.max[1] <= b.min[1]
    expect(apart, name).toBe(true)
  }
})

test('takes it off again without undoing anything else', () => {
  const on = putOn(robot, LIBRARY, bracket, base, held, bestWay(robot, LIBRARY, bracket, base, held))
  const library = libraryWith([on.part])
  expect(stillOn(on.robot, [on.placed], bracket)).toBe(true)
  expect(stillOn(robot, [on.placed], bracket)).toBe(false)
  expect(takeOff(on.robot, library, on.placed, robot)).toEqual(robot)
  const swapped = { ...on.robot, parts: { ...on.robot.parts, battery: { part: 'battery-2s-18650' } } }
  expect(takeOff(swapped, library, on.placed, robot)).toEqual({ ...robot, parts: { ...robot.parts, battery: { part: 'battery-2s-18650' } } })
  // Another robot, which never had it.
  expect(takeOff(robot, library, on.placed, robot)).toBe(robot)
  // While it's on, no other part of theirs can take the sensor from it.
  expect(movable(on.robot, libraryWith([on.part])).map((m) => m.instance)).not.toContain('sensor')
})

test('says what it goes through', () => {
  const through = (b: Base, h: Held | null, slide?: [number, number]) => {
    const way = bestWay(robot, LIBRARY, bracket, b, h)
    const on = putOn(robot, LIBRARY, bracket, b, h, slide ? { ...way, slide } : way)
    return clashes(on.robot, libraryWith([on.part]), on.placed.instance, h?.instance ?? null)
  }
  expect(through(base, held)).toEqual([])
  expect(through(base, null)).toEqual([])
  expect(through(wrongWayUp, null)).toContain('Two-wheel chassis plate')
  const uno = footprints(robot, LIBRARY as ReturnType<typeof libraryWith>).get('uno.board')!
  expect(through(base, null, [0, 1].map((i) => (uno.min[i]! + uno.max[i]!) / 2) as [number, number])).toEqual(['Arduino Uno R3'])
})

test('counts what a held part carries, but not against the part that carries it', () => {
  const holding = (instance: string, face: Base['spot']) => {
    const [b, h] = [{ spot: base.spot, to: 'chassis.motorLeft' }, { spot: face, instance }]
    const on = putOn(robot, LIBRARY, bracket, b, h, bestWay(robot, LIBRARY, bracket, b, h))
    return clashes(on.robot, libraryWith([on.part]), on.placed.instance, h.instance)
  }
  // On the foot everything is clear, and the motor's wheel sits on its shaft as it always did.
  expect(holding('leftMotor', wrongWayUp.spot)).toEqual([])
  // Behind the upright the shaft and the wheel go through it, and the wheel goes through the chassis too.
  expect(holding('leftMotor', back).toSorted()).toEqual(['63 mm wheel for TT motors (left wheel)', 'Left motor', 'Two-wheel chassis plate'])
})

test('says so when it would hang off the edge', () => {
  expect(() => putOn(robot, LIBRARY, bracket, base, held, { turn: 0, slide: [1, 0], heldTurn: 0 })).toThrow(/off the edge/)
})

test.each([0, 1, 2])('the wall stopper passes layout %i with its sensor on the bracket', async (seed) => {
  const on = putOn(robot, LIBRARY, bracket, base, held, bestWay(robot, LIBRARY, bracket, base, held))
  const sim = await Simulation.create({ robot: on.robot, task, library: libraryWith([on.part]), programs: { uno: program('examples/wall-stopper/wall-stopper.hex') }, seed })
  while (sim.goalReport.outcome === 'running') sim.run(0.1)
  expect(sim.goalReport.outcome, JSON.stringify(sim.goalReport)).toBe('passed')
  expect(sim.events.filter((e) => e.severity === 'fault')).toEqual([])
  sim.dispose()
})
