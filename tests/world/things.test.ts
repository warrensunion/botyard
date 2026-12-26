// Putting your own things in the world, and using one in place of what the task came with.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { settle } from '../../src/app/world/rest.ts'
import { boundsOf, change, fromPart, loosen, plain, put, remake, remove, rename, resize, stand, standIns, swap, tip, turn, weigh, type Thing } from '../../src/app/world/things.ts'
import { makePart } from '../../src/cad/make-part.ts'
import { RobotFile, TaskFile } from '../../src/core/format.ts'
import { DENSITY } from '../../src/core/materials.ts'
import { LIBRARY } from '../../src/parts/library.ts'
import { Simulation } from '../../src/sim/simulation.ts'
import { program, readJson } from '../bench.ts'

const read = (name: string) => TaskFile.parse(JSON.parse(readFileSync(`tasks/${name}.json`, 'utf8')))
const wood = read('wood-in-bin')
const wall = read('stop-before-wall')
const valid = (t: TaskFile) => TaskFile.parse(JSON.parse(JSON.stringify(t)))
const kinds = ['box', 'cylinder', 'ball', 'ramp'] as const

describe('a new thing', () => {
  it.each(kinds)('a %s stands on the floor, clear of everything else', (kind) => {
    for (const task of [wood, wall]) {
      let t = task
      for (let i = 0; i < 4; i++) t = put(t, plain(kind, t))
      valid(t)
      const own = t.objects.slice(task.objects.length)
      expect(own).toHaveLength(4)
      expect(new Set(t.objects.map((o) => o.id)).size).toBe(t.objects.length)
      for (const o of own) expect(boundsOf(o)[0][2]).toBeCloseTo(0, 9)
      const apart = (a: Thing, b: Thing) => {
        const [p, q] = [boundsOf(a), boundsOf(b)]
        return p[0][0] > q[1][0] || q[0][0] > p[1][0] || p[0][1] > q[1][1] || q[0][1] > p[1][1]
      }
      for (const a of own) for (const b of t.objects) if (a !== b) expect(apart(a, b), `${a.id} and ${b.id}`).toBe(true)
    }
  })

  it('weighs what its size and material say, and keeps its own weight in proportion when it grows', () => {
    const box = plain('box', wood)
    expect(box.mass).toBeCloseTo(0.03 ** 3 * DENSITY.wood.value, 9)
    expect(resize(box, [0.06, 0.03, 0.03]).mass).toBeCloseTo(2 * box.mass!, 9)
    const light = weigh(box, 0.005)
    expect(resize(light, [0.06, 0.03, 0.03]).mass).toBeCloseTo(0.01, 9)
    // Fixing it down forgets the weight, and letting it go again gives it back its own.
    expect(weigh(box, null).mass).toBeUndefined()
  })

  it('weighs what it should when it’s let go, even if it grew or changed while it was fixed', () => {
    const ball = plain('ball', wood)
    const fixed = weigh(ball, null)
    expect(loosen(fixed, ball).mass).toBeCloseTo(ball.mass!, 12)
    expect(loosen(resize(fixed, [0.06, 0.06, 0.06]), ball).mass).toBeCloseTo(8 * ball.mass!, 9)
    expect(loosen(remake(fixed, 'steel'), ball).mass).toBeCloseTo((ball.mass! * DENSITY.steel.value) / DENSITY.rubber.value, 9)
    // A hollow one stays hollow. One nobody weighed is solid.
    expect(loosen(fixed, weigh(ball, 0.004)).mass).toBeCloseTo(0.004, 9)
    expect(loosen(resize(fixed, [0.06, 0.06, 0.06])).mass).toBeCloseTo(8 * ball.mass!, 9)
  })
})

describe('a part used as a thing', () => {
  // A brick whose own origin is at one corner.
  const [w, d, h] = [0.02, 0.03, 0.04]
  const hull = [0, w].flatMap((x) => [0, d].flatMap((y) => [0, h].map((z): [number, number, number] => [x, y, z])))
  const volume = w * d * h
  const part = makePart({
    id: 'brick', name: 'Brick', material: 'steel', hulls: [hull], surface: { positions: new Float64Array(hull.flat()), indices: new Uint32Array() },
    mass: { volume, com: [w / 2, d / 2, h / 2], inertia: [(volume * (d * d + h * h)) / 12, (volume * (w * w + h * h)) / 12, (volume * (w * w + d * d)) / 12, 0, 0, 0] },
  } as Parameters<typeof makePart>[0])

  it('turns about its own centre of mass, with its own weight and material', () => {
    const thing = fromPart(part, wood)!
    const t = put(wood, thing)
    valid(t)
    const own = t.objects.at(-1)!
    expect(own).toMatchObject({ id: 'brick', material: 'steel' })
    expect(own.mass).toBeCloseTo(volume * DENSITY.steel.value, 9)
    expect(own.pos[2]).toBeCloseTo(h / 2, 9)
    expect(boundsOf(own)[1][2]).toBeCloseTo(h, 9)
    expect(own.inertia![2]).toBeCloseTo((own.mass! * (w * w + d * d)) / 12, 12)
    // Half the weight is half as hard to turn.
    expect(weigh(own, own.mass! / 2).inertia![2]).toBeCloseTo(own.inertia![2]! / 2, 12)
  })

  it('can be let go again after it was fixed in place', () => {
    const own = fromPart(part, wood)!
    expect(loosen(turn(weigh(own, null), 15), own)).toMatchObject({ mass: own.mass, inertia: own.inertia })
  })

  it('stands on whichever side it is tipped onto', () => {
    const own = put(wood, fromPart(part, wood)!).objects.at(-1)!
    const heights = [own, tip(own), tip(tip(own))].map((o) => boundsOf(o)[1][2] - boundsOf(o)[0][2])
    expect(heights[0]).toBeCloseTo(h, 9)
    expect(heights[1]).toBeCloseTo(d, 9)
    expect(heights[2]).toBeCloseTo(h, 9)
    expect(boundsOf(tip(own))[0][2]).toBeCloseTo(0, 9)
  })

  it('can’t be used if it has moving pieces', () => {
    const servo = { ...part, bodies: [part.bodies[0]!, { ...part.bodies[0]!, id: 'horn' }] }
    expect(fromPart(servo, wood)).toBeNull()
  })
})

describe('the task', () => {
  it('can use your thing instead of its own', () => {
    const t = put(wood, plain('ball', wood))
    const swapped = valid(swap(t, 'block', 'ball'))
    expect(swapped.objects.map((o) => o.id)).toEqual(['ball', 'bin'])
    expect(swapped.goals.map((g) => 'object' in g && g.object)).toEqual(['ball', 'ball', 'ball', 'ball'])
    expect(swapped.vary!.objects).toEqual({ ball: [0.02, 0.035, 0] })
    // Where the block was, and standing on the floor.
    expect(swapped.objects[0]!.pos.slice(0, 2)).toEqual([0.18, 0])
    expect(boundsOf(swapped.objects[0]!)[0][2]).toBeCloseTo(0, 9)
  })

  it('keeps what it needs, and lets go of the rest', () => {
    expect(() => remove(wood, 'block')).toThrow(/needs/)
    const t = put(wood, plain('box', wood))
    expect(remove(t, t.objects.at(-1)!.id)).toEqual(wood)
  })

  it('follows a new name', () => {
    const t = valid(rename(wood, 'block', 'My cube'))
    expect(t.objects[0]!.id).toBe('my-cube')
    expect(t.goals[1]).toMatchObject({ object: 'my-cube', of: 'bin' })
    // A name that's taken gets a number, and the floor keeps its own.
    expect(rename(wood, 'block', 'bin').objects[0]!.id).toBe('bin-2')
    expect(rename(wood, 'block', 'Floor').objects[0]!.id).toBe('floor-2')
  })

  it('stands things up again after they change', () => {
    const tall = stand(resize(plain('cylinder', wood), [0.03, 0.03, 0.09]))
    expect(tall.pos[2]).toBeCloseTo(0.045, 9)
  })
})

describe('what a thing rests on', () => {
  const at = (o: Thing, x: number, y: number): Thing => ({ ...o, pos: [x, y, o.pos[2]] })
  const add = (t: TaskFile, o: Thing) => ({ ...t, objects: [...t.objects, o] })
  const bottom = (t: TaskFile, id: string) => boundsOf(t.objects.find((o) => o.id === id)!)[0][2]
  const empty = { ...wall, objects: [] }

  it('leaves every task as it came', () => {
    for (const name of ['wood-in-bin', 'stop-before-wall', 'lift-can']) {
      const t = read(name)
      expect(settle(t)).toBe(t)
    }
  })

  it('is the slope, for a ball put on a ramp', () => {
    // The ramp climbs 30 mm in 200, so a ball of radius r touching it has its middle r / cos above the slope.
    const ramp = at(plain('ramp', empty), 1, 0)
    const ball = at(plain('ball', empty), 1.03, 0.02)
    const t = settle(add(add(empty, ramp), ball), 'ball')
    const slope = Math.atan(0.03 / 0.2)
    const height = 0.13 * (0.03 / 0.2) + 0.015 / Math.cos(slope)
    expect(t.objects[1]!.pos[2]).toBeCloseTo(height, 5)
    expect(t.objects[1]!.pos[2]).toBeGreaterThanOrEqual(height)
    // Beside it, however close, is the floor.
    expect(bottom(settle(change(t, 'ball', at(ball, 1.03, 0.0955)), 'ball'), 'ball')).toBeCloseTo(0, 9)
  })

  it('lets that ball roll down, as fast as a solid ball should', async () => {
    const ramp = at(plain('ramp', empty), 1, 0)
    const task = settle(add(add(read('lift-can'), ramp), at(plain('ball', empty), 1.07, 0)), 'ball')
    const sim = await Simulation.create({ robot: RobotFile.parse(readJson('examples/pick-up-can/robot.json')), task: valid(task), library: LIBRARY, programs: { uno: program('examples/pick-up-can/pick-up-can.hex') }, seed: 0 })
    sim.run(0.05)
    expect(sim.physics.touching('ball')).toEqual(['ramp'])
    const [t0, v0] = [sim.physics.time, sim.physics.speed('ball')]
    sim.run(0.25)
    // Rolling without slipping, 2/7 of the pull goes into the spin: g sin(slope) x 5/7.
    const down = 9.81 * Math.sin(Math.atan(0.03 / 0.2)) * (5 / 7)
    expect((sim.physics.speed('ball') - v0) / (sim.physics.time - t0) / down).toBeCloseTo(1, 1)
    sim.run(1)
    expect(sim.physics.touching('ball')).toEqual(['floor'])
    sim.dispose()
  })

  it('is the floor of the bin inside it, and the rim on top of it', () => {
    const bin = wood.objects.find((o) => o.id === 'bin')!
    const ball = plain('ball', wood)
    const inside = settle(add(wood, at(ball, bin.pos[0], bin.pos[1])), 'ball')
    const rim = boundsOf(bin)[1]
    expect(bottom(inside, 'ball')).toBeGreaterThan(0)
    expect(bottom(inside, 'ball')).toBeLessThan(0.01)
    expect(bottom(settle(add(wood, at(ball, rim[0] - 0.001, bin.pos[1])), 'ball'), 'ball')).toBeGreaterThan(rim[2] - 0.001)
  })

  it('drops when that’s taken away, and rises when it grows', () => {
    const [low, high] = [at(plain('box', empty), 1, 0), { ...at(plain('box', empty), 1, 0.01), id: 'top' }]
    const t = settle(add(add(empty, low), high), 'top')
    expect(bottom(t, 'top')).toBeCloseTo(0.03, 5)
    expect(bottom(settle(change(t, 'box', stand(resize(low, [0.03, 0.03, 0.05])))), 'top')).toBeCloseTo(0.05, 5)
    expect(bottom(settle(remove(t, 'box')), 'top')).toBeCloseTo(0, 9)
  })
})

it('says what stands in for what', () => {
  const t = put(wood, plain('ball', wood))
  expect(standIns(wood, t)).toEqual([])
  expect(standIns(wood, swap(t, 'block', 'ball'))).toEqual([['block', 'ball']])
})
