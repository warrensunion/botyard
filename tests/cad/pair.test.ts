// Fingers come in pairs: a new one takes the old one's place, and its mirror image goes on the other jaw.
import { readFileSync } from 'node:fs'
import { beforeAll, describe, expect, test } from 'vitest'
import { Builder } from '../../src/cad/editor/build.ts'
import { Design } from '../../src/cad/editor/design.ts'
import { partFrom, standing } from '../../src/cad/editor/part.ts'
import { finish, measured, type Imported } from '../../src/cad/import/import.ts'
import { bestWay, otherJaw, placesOn, posesOf, putOn, putPair, takeOff, type Base } from '../../src/cad/import/mount.ts'
import { loadKernel } from '../../src/cad/kernel.ts'
import { makePart, mirrored, twinOf } from '../../src/cad/make-part.ts'
import { assemble } from '../../src/core/assembly.ts'
import { RobotFile, type PartFile } from '../../src/core/format.ts'
import { compose } from '../../src/core/math.ts'
import { LIBRARY } from '../../src/parts/library.ts'
import { readJson } from '../bench.ts'

const robot = RobotFile.parse(readJson('examples/pick-up-can/robot.json'))
let made: Imported
let finger: PartFile
let twin: PartFile
let base: Base

beforeAll(async () => {
  const k = await loadKernel()
  const design = Design.parse({ ...JSON.parse(readFileSync('parts/finger-notched/design.json', 'utf8')), id: 'mine', name: 'Mine' })
  made = await finish(measured(k, k.getSubShapes(new Builder(k).build(design).body!.solid, 'solid')), 1)
  const part = partFrom(design, made, 'mine')
  finger = makePart(part)
  twin = twinOf(part)
  base = { spot: standing(made.features).faces.filter((f) => f.normal[2] < -0.999).sort((a, b) => b.area - a.area)[0]!, to: 'gripper.left' }
})

/** Every corner of a finger as it sits on the robot, rounded to a hundredth of a millimetre and put in order. */
const corners = (r: RobotFile, library: Map<string, PartFile>, instance: string, side = 1) => {
  const at = posesOf(r, library).get(`${instance}.body`)!
  const s = library.get(r.parts[instance]!.part)!.bodies[0]!.shapes[0]!
  if (s.type !== 'mesh') throw new Error('expected a mesh')
  return s.hulls.flat().map((p) => compose(at, { pos: p, quat: [1, 0, 0, 0] }).pos).map(([x, y, z]) => [x, y * side, z].map((v) => (Math.round(v * 1e5) / 100 + 0).toFixed(2)).join()).sort()
}

test('the mirror image of a mirror image is the part again', () => {
  const once = mirrored(partFrom({ id: 'x', name: 'x', material: 'pla' } as Design, made, 'x'))
  const { mass, surface } = mirrored(once)
  expect(once.mass.com[1]).toBeCloseTo(-made.mass.com[1], 12)
  expect(mass.inertia).toEqual(made.mass.inertia.map((v) => expect.closeTo(v, 15)))
  expect([...surface.indices]).toEqual([...made.surface.indices])
})

test('one of your own parts can be replaced, and a shipped one can’t', () => {
  const places = placesOn(robot, LIBRARY)
  expect(places.find((p) => p.ref === 'gripper.left')!.label).toBe('Gripper: left, instead of the left finger')
  expect(places.map((p) => p.ref)).not.toContain('forearm.tool')
  // Free places are offered first.
  expect(places.findIndex((p) => p.label.includes('instead'))).toBeGreaterThan(places.findIndex((p) => p.ref === 'base.deck'))
})

test('a new finger takes the old one’s place, and taking it off puts the old one back', () => {
  const way = bestWay(robot, LIBRARY, finger, base, null)
  const done = putOn(robot, LIBRARY, finger, base, null, way)
  expect(Object.keys(done.robot.parts)).not.toContain('left')
  // It sits just as the shipped one did.
  const library = new Map([...LIBRARY, ['mine', done.part]])
  expect(corners(done.robot, library, 'mine')).toEqual(corners(robot, library, 'left'))
  const back = takeOff(done.robot, library, done.placed, robot)
  expect(back.parts).toEqual(robot.parts)
  expect(back.mounts).toHaveLength(robot.mounts.length)
  expect(back.mounts).toEqual(expect.arrayContaining(robot.mounts))
})

test('a finger that was on before goes on again just the same', () => {
  const way = bestWay(robot, LIBRARY, finger, base, null)
  const once = putOn(robot, LIBRARY, finger, base, null, way)
  const again = putOn(robot, new Map([...LIBRARY, ['mine', once.part]]), once.part, base, null, way)
  expect(again.part).toEqual(once.part)
  expect(again.robot).toEqual(once.robot)
})

test('its mirror image goes on the other jaw, however it was turned', () => {
  expect(otherJaw(robot, LIBRARY, 'gripper.left')).toBe('gripper.right')
  expect(otherJaw(robot, LIBRARY, 'base.deck')).toBeNull()
  for (const turn of [0, 90, 270]) {
    const pair = putPair(robot, LIBRARY, [finger, twin], base, { turn, slide: [0, 0], heldTurn: 0 })
    const library = new Map([...LIBRARY, ...pair.parts.map((p) => [p.id, p] as const)])
    expect(pair.parts.map((p) => p.id)).toEqual(['mine', 'mine-mirrored'])
    expect(corners(pair.robot, library, 'mine-mirrored', -1)).toEqual(corners(pair.robot, library, 'mine'))
    const back = pair.placed.reduceRight((r, p) => takeOff(r, library, p, robot), pair.robot)
    expect(back.parts).toEqual(robot.parts)
    expect(back.mounts).toEqual(expect.arrayContaining(robot.mounts))
  }
})

/** The robot as it came, but for the order of its mounts. */
const asItCame = (r: RobotFile) => {
  expect(r.parts).toEqual(robot.parts)
  expect(r.mounts).toHaveLength(robot.mounts.length)
  expect(r.mounts).toEqual(expect.arrayContaining(robot.mounts))
}

test('taking one off gives back what came there, whatever else of yours was there in between', () => {
  const way = bestWay(robot, LIBRARY, finger, base, null)
  const second = { ...finger, id: 'second', name: 'Second' }
  const one = putOn(robot, LIBRARY, finger, base, null, way)
  const two = putOn(one.robot, new Map([...LIBRARY, ['mine', one.part]]), second, base, null, way)
  expect(Object.keys(two.robot.parts)).not.toContain('mine')
  asItCame(takeOff(two.robot, new Map([...LIBRARY, ['second', two.part]]), two.placed, robot))
  // The first one is somewhere else by now, so it has a face marked for that place.
  const deck = putOn(two.robot, new Map([...LIBRARY, ['mine', one.part], ['second', two.part]]), finger, { ...base, to: 'base.deck' }, null, way)
  const library = new Map([...LIBRARY, ['mine', deck.part], ['second', two.part]])
  const off = takeOff(deck.robot, library, two.placed, robot)
  assemble(off, library)
  expect(Object.keys(off.parts)).toEqual(expect.arrayContaining(['left', 'mine']))
  asItCame(takeOff(off, library, deck.placed, robot))
})

describe('the finger it came with is never lost', () => {
  const second = () => ({ ...finger, id: 'second', name: 'Second' })
  /** One of your own on the deck, holding the left finger. */
  const holding = () => {
    const [deck, held] = [{ ...base, to: 'base.deck' }, { spot: standing(made.features).faces.find((f) => f.normal[2] > 0.999)!, instance: 'left' }]
    return putOn(robot, LIBRARY, finger, deck, held, bestWay(robot, LIBRARY, finger, deck, held))
  }

  test('when another took its place on what held it', () => {
    const one = holding()
    const way = bestWay(one.robot, new Map([...LIBRARY, ['mine', one.part]]), second(), { ...base, to: 'mine.holds' }, null)
    const two = putOn(one.robot, new Map([...LIBRARY, ['mine', one.part]]), second(), { ...base, to: 'mine.holds' }, null, way)
    expect(Object.keys(two.robot.parts)).not.toContain('left')
    const library = new Map([...LIBRARY, ['mine', one.part], ['second', two.part]])
    // The second one stands on the first, so that can't come off yet.
    expect(() => assemble(takeOff(two.robot, library, one.placed, robot), library)).toThrow()
    const off = takeOff(two.robot, library, two.placed, robot)
    assemble(off, library)
    asItCame(takeOff(off, library, one.placed, robot))
  })

  test('when another took the place it came in', () => {
    const one = holding()
    const with1 = new Map([...LIBRARY, ['mine', one.part]])
    const two = putOn(one.robot, with1, second(), base, null, bestWay(one.robot, with1, second(), base, null))
    const library = new Map([...with1, ['second', two.part]])
    for (const [a, b] of [[one, two], [two, one]] as const) {
      const off = takeOff(two.robot, library, a.placed, robot)
      assemble(off, library)
      expect(off.mounts.filter((m) => m.to === 'gripper.left').length).toBeLessThan(2)
      asItCame(takeOff(off, library, b.placed, robot))
    }
  })
})
