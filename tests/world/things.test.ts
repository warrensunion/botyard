// Putting your own things in the world, and using one in place of what the task came with.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { change, fromPart, loosen, plain, put, remake, remove, rename, resize, standIns, swap, tip, turn, weigh, type Thing } from '../../src/app/world/things.ts'
import { makePart } from '../../src/cad/make-part.ts'
import { assemble } from '../../src/core/assembly.ts'
import { boundsOf, stand } from '../../src/core/bounds.ts'
import { RobotFile, TaskFile } from '../../src/core/format.ts'
import { DENSITY } from '../../src/core/materials.ts'
import { LIBRARY } from '../../src/parts/library.ts'
import { inside, robotAt, settle, type Moved } from '../../src/sim/rest.ts'
import { Simulation, vary } from '../../src/sim/simulation.ts'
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
    // Or on whatever the block was standing on.
    const raised = change(t, 'block', stand(t.objects[0]!, 0.05))
    expect(boundsOf(swap(raised, 'block', 'ball').objects[0]!)[0][2]).toBeCloseTo(0.05, 9)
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
  const find = (t: TaskFile, id: string) => t.objects.find((o) => o.id === id)!
  const bottom = (t: TaskFile, id: string) => boundsOf(find(t, id))[0][2]
  const bottoms = (t: TaskFile) => Object.fromEntries(t.objects.map((o) => [o.id, +bottom(t, o.id).toFixed(4)]))
  const empty = { ...wall, objects: [] }
  const robotOf = (name: string) => assemble(RobotFile.parse(readJson(`examples/${name}/robot.json`)), LIBRARY)
  const arm = robotOf('pick-up-can')
  /** One thing changed, and everything stood up again, as the World tab does it. */
  const edit = (was: TaskFile, id: string, by: (o: Thing) => Thing, robot: Moved['was'] | null = null) => settle(change(was, id, by(find(was, id))), robot ? robotAt(arm, robot.start) : [], { id, was })
  const drop = (was: TaskFile, o: Thing) => settle(add(was, o), [], { id: o.id, was })
  const drag = (x: number, y: number) => (o: Thing) => at(o, x, y)
  /** 30 mm boxes, one on another. */
  const box = (id: string, x: number, y = 0, up = 0): Thing => stand({ ...at(plain('box', empty), x, y), id }, up)
  const stack = { ...empty, objects: [box('a', 1), box('b', 1, 0.005, 0.03), box('c', 1, 0, 0.06)] }

  it('leaves every task as it came, whatever robot it has', () => {
    for (const [name, example] of [['wood-in-bin', 'pick-up-wood'], ['stop-before-wall', 'wall-stopper'], ['lift-can', 'pick-up-can']] as const) {
      const t = read(name)
      expect(settle(t, robotAt(robotOf(example), t.start))).toBe(t)
    }
    expect(settle(stack, [])).toBe(stack)
  })

  it('is the slope, for a ball put on a ramp', () => {
    // The ramp climbs 30 mm in 200, so a ball of radius r touching it has its middle r / cos above the slope.
    const ramp = at(plain('ramp', empty), 1, 0)
    const ball = at(plain('ball', empty), 1.03, 0.02)
    const t = drop(add(empty, ramp), ball)
    const slope = Math.atan(0.03 / 0.2)
    const height = 0.13 * (0.03 / 0.2) + 0.015 / Math.cos(slope)
    expect(t.objects[1]!.pos[2]).toBeCloseTo(height, 5)
    expect(t.objects[1]!.pos[2]).toBeGreaterThanOrEqual(height)
    // Beside it, however close, is the floor.
    expect(bottom(edit(t, 'ball', drag(1.03, 0.0955)), 'ball')).toBeCloseTo(0, 9)
  })

  it('lets that ball roll down, as fast as a solid ball should', async () => {
    const task = drop(add(read('lift-can'), at(plain('ramp', empty), 1, 0)), at(plain('ball', empty), 1.07, 0))
    const sim = await Simulation.create({ robot: arm.robot, task: valid(task), library: LIBRARY, programs: { uno: program('examples/pick-up-can/pick-up-can.hex') }, seed: 0 })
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
    const bin = find(wood, 'bin')
    const ball = plain('ball', wood)
    const inside = drop(wood, at(ball, bin.pos[0], bin.pos[1]))
    const rim = boundsOf(bin)[1]
    expect(bottom(inside, 'ball')).toBeGreaterThan(0)
    expect(bottom(inside, 'ball')).toBeLessThan(0.01)
    expect(bottom(drop(wood, at(ball, rim[0] - 0.001, bin.pos[1])), 'ball')).toBeGreaterThan(rim[2] - 0.001)
  })

  it('drops when that’s taken away, and rises when it grows', () => {
    expect(bottoms(edit(stack, 'a', (o) => stand(resize(o, [0.03, 0.03, 0.05]))))).toEqual({ a: 0, b: 0.05, c: 0.08 })
    expect(bottoms(edit(stack, 'a', (o) => stand(resize(o, [0.03, 0.03, 0.01]))))).toEqual({ a: 0, b: 0.01, c: 0.04 })
    expect(bottoms(settle(remove(stack, 'a'), [], { id: 'a', was: stack }))).toEqual({ b: 0, c: 0.03 })
  })

  it('stays the same for everything nobody touched', () => {
    // Tipping, turning or fixing any box of a stack leaves the order alone.
    for (const id of ['a', 'b', 'c']) for (const by of [tip, (o: Thing) => turn(o, 15), (o: Thing) => weigh(o, null)]) {
      expect(bottoms(edit(stack, id, by)), id).toEqual({ a: 0, b: 0.03, c: 0.06 })
    }
    // What's dragged goes on top of a stack, not into the middle of it, and off again onto the floor.
    const four = { ...stack, objects: [...stack.objects, box('d', 1.2)] }
    const on = edit(four, 'd', drag(1, 0))
    expect(bottoms(on)).toEqual({ a: 0, b: 0.03, c: 0.06, d: 0.09 })
    expect(bottoms(edit(on, 'd', drag(1.2, 0)))).toEqual(bottoms(four))
    // Growing into a neighbour lifts the one that grew.
    const pair = { ...empty, objects: [box('a', 1), box('b', 1.04)] }
    expect(bottoms(edit(pair, 'a', (o) => stand(resize(o, [0.06, 0.03, 0.03]))))).toEqual({ a: 0.03, b: 0 })
  })

  it('goes along with what it stands on', () => {
    const moved = edit(stack, 'a', drag(1.3, 0.2))
    expect(bottoms(moved)).toEqual({ a: 0, b: 0.03, c: 0.06 })
    expect(find(moved, 'b').pos[0]).toBeCloseTo(1.3, 9)
    expect(find(moved, 'b').pos[1]).toBeCloseTo(0.205, 9)
    expect(find(edit(stack, 'b', drag(1.3, 0.2)), 'a')).toBe(stack.objects[0])
  })

  it('can be under a shelf or on it', () => {
    const shelf = weigh({ ...box('shelf', 1.3, 0, 0.1) }, null)
    const t = { ...empty, objects: [box('a', 1), shelf] }
    // The shelf goes over the box, and nudging the box then keeps it there.
    const over = edit(t, 'shelf', drag(1, 0))
    expect(bottoms(over)).toEqual({ a: 0, shelf: 0.1 })
    expect(bottoms(edit(over, 'a', drag(1.001, 0)))).toEqual({ a: 0, shelf: 0.1 })
    // The box dragged to the shelf goes on it, and up and down with it.
    const on = edit(t, 'a', drag(1.3, 0))
    expect(bottoms(on)).toEqual({ a: 0.13, shelf: 0.1 })
    expect(bottoms(edit(on, 'shelf', (o) => stand(o, 0.2)))).toEqual({ a: 0.23, shelf: 0.2 })
    expect(bottoms(edit(on, 'shelf', (o) => stand(o, 0)))).toEqual({ a: 0.03, shelf: 0 })
  })

  it('can be the floor under an arch', () => {
    // Two legs and a top, 60 mm high inside, all one thing.
    const leg = (y: number) => ({ ...plain('box', empty).shape, size: [0.03, 0.02, 0.06] as [number, number, number], pos: [0, y, -0.01] as [number, number, number] })
    const arch: Thing = stand({ ...box('arch', 1.5), shape: { ...plain('box', empty).shape, size: [0.03, 0.12, 0.02], pos: [0, 0, 0.03] } as Thing['shape'], more: [leg(0.05), leg(-0.05)] as Thing['more'] })
    const t = { ...empty, objects: [box('a', 1), arch] }
    expect(bottoms(edit(t, 'arch', drag(1, 0)))).toEqual({ a: 0, arch: 0 })
    expect(bottoms(edit(t, 'arch', drag(1, 0.05)))).toEqual({ a: 0, arch: 0.03 })
    // Nudging what's under it keeps it there.
    const under = edit(t, 'arch', drag(1, 0))
    expect(bottoms(edit(under, 'a', drag(1.01, 0.01)))).toEqual({ a: 0, arch: 0 })
  })

  it('holds something that hangs down lower than it', () => {
    // A cap on a box on a shelf, with a leg down past the box.
    const part = (size: [number, number, number], pos: [number, number, number]) => ({ ...plain('box', empty).shape, size, pos })
    const cap: Thing = { ...box('cap', 1, 0, 0.16), shape: part([0.03, 0.09, 0.02], [0, 0, -0.005]) as Thing['shape'], more: [part([0.03, 0.02, 0.06], [0, 0.035, -0.045])] as Thing['more'] }
    for (const order of [[0, 1, 2], [2, 1, 0]]) {
      const things = [weigh(box('shelf', 1, 0, 0.1), null), box('a', 1, 0, 0.13), cap]
      const t = { ...empty, objects: order.map((i) => things[i]!) }
      expect(bottoms(t)).toEqual({ shelf: 0.1, a: 0.13, cap: 0.1 })
      expect(settle(t, [])).toBe(t)
      const more = add(t, plain('ball', t))
      expect(t.objects.map((o) => find(more, o.id))).toEqual(t.objects)
      expect(bottoms(edit(t, 'shelf', (o) => stand(o, 0.2)))).toEqual({ shelf: 0.2, a: 0.23, cap: 0.2 })
      // On the floor the leg is too long for the cap to reach the box.
      const down = edit(t, 'a', drag(1.5, 0))
      expect(bottom(down, 'a')).toBeCloseTo(0, 9)
      expect(bottom(down, 'cap')).toBeCloseTo(0, 9)
    }
  })

  it('doesn’t change when something on it is fixed, let go, or used instead of it', () => {
    // The can has rims, so what lies on it is lower than its highest point.
    const can = read('lift-can')
    const [x, y] = find(can, 'can').pos
    const t = drop(can, at(plain('box', can), x, y))
    expect(bottom(t, 'box')).toBeGreaterThan(0.06)
    const fixed = edit(t, 'box', (o) => weigh(o, null))
    expect(find(fixed, 'can')).toBe(find(can, 'can'))
    expect(bottoms(edit(fixed, 'box', (o) => loosen(o)))).toEqual(bottoms(t))

    const block = find(wood, 'block')
    const on = drop(wood, at(plain('box', wood), block.pos[0], block.pos[1]))
    expect(bottom(on, 'box')).toBeCloseTo(boundsOf(block)[1][2], 5)
    const used = settle(swap(on, 'block', 'box'), [], { id: 'box', was: on, instead: 'block' })
    expect(bottom(used, 'box')).toBeCloseTo(0, 9)
    expect(settle(used, [])).toBe(used)
  })

  it('is still the shelf, for something tipped over on it', () => {
    const shelf = weigh(box('shelf', 1, 0, 0.1), null)
    const t = drop({ ...empty, objects: [shelf] }, stand({ ...at(plain('cylinder', empty), 1, 0) }, 0.13))
    expect(bottom(t, 'cylinder')).toBeCloseTo(0.13, 5)
    expect(bottom(edit(t, 'cylinder', tip), 'cylinder')).toBeCloseTo(0.13, 5)
  })

  it('is the floor for things exactly side by side, at any angle', () => {
    let hops = 0
    for (let i = 0; i < 200; i++) {
      const angle = (i * 7.3 * Math.PI) / 180
      const turned = (o: Thing) => turn(o, i * 7.3)
      const [x, y] = [0.3 + i * 0.0137, 0.2 - i * 0.0071]
      const t = { ...empty, objects: [turned(box('a', x, y)), turned(box('b', x + 0.03 * Math.cos(angle), y + 0.03 * Math.sin(angle)))] }
      if (settle(t, []) !== t) hops++
      // Properly overlapping, though, one has to go up.
      const close = { ...empty, objects: [t.objects[0]!, turned(box('b', x + 0.0298 * Math.cos(angle), y + 0.0298 * Math.sin(angle)))] }
      expect(bottom(settle(close, []), 'b')).toBeCloseTo(0.03, 5)
    }
    expect(hops).toBe(0)
  })

  it('can be the robot, so nothing starts inside it', async () => {
    const can = read('lift-can')
    const [x, y] = [can.start.pos[0] - 0.05, can.start.pos[1] + 0.03]
    const was = add(can, at(plain('box', can), x + 0.4, y))
    const t = edit(was, 'box', drag(x, y), can)
    expect(bottom(t, 'box')).toBeGreaterThan(0.005)
    expect(find(t, 'can')).toBe(find(can, 'can'))
    const sim = await Simulation.create({ robot: arm.robot, task: valid(t), library: LIBRARY, programs: { uno: program('examples/pick-up-can/pick-up-can.hex') }, seed: 0 })
    let fastest = 0
    for (let i = 0; i < 20; i++) {
      sim.run(0.01)
      fastest = Math.max(fastest, sim.physics.speed('box'))
    }
    // Falling for the whole 0.2 s would be 2 m/s, and being pushed out of the arm was 2.6.
    expect(fastest).toBeLessThan(0.5)
    sim.dispose()
  })

  it('holds in every layout', () => {
    // A 40 mm box a few millimetres from the block, which each layout moves by up to 35.
    const robot = robotOf('pick-up-wood')
    const block = find(wood, 'block')
    const [low, high] = boundsOf(block)
    const t = add(wood, stand(at(resize(plain('box', wood), [0.04, 0.04, 0.04]), high[0] + 0.0245, (low[1] + high[1]) / 2)))
    const plainly = Array.from({ length: 100 }, (_, seed) => vary(t, seed, robot))
    for (const v of plainly) expect(settle(v, robotAt(robot, v.start))).toBe(v)
    // It still moves nearly every time, and only the block does.
    expect(plainly.filter((v) => v !== t).length).toBeGreaterThan(80)
    for (const v of plainly) expect(find(v, 'box')).toBe(find(t, 'box'))
    // Even touching the block, it leaves room for different layouts.
    const touching = change(t, 'box', at(find(t, 'box'), high[0] + 0.02, (low[1] + high[1]) / 2))
    expect(new Set(Array.from({ length: 100 }, (_, seed) => vary(touching, seed, robot).objects[0]!.pos.join())).size).toBe(100)
  })

  it('leaves the robot clear of fixed things in every layout', async () => {
    const robot = robotOf('wall-stopper')
    const post = weigh(stand(resize(at(plain('box', wall), wall.start.pos[0] + 0.2, wall.start.pos[1]), [0.05, 0.1, 0.05])), null)
    const t = add(wall, post)
    const within = (v: TaskFile) => inside(find(v, 'box'), robotAt(robot, v.start))
    expect(within(t)).toBe(false)
    expect(inside(at(post, wall.start.pos[0] + 0.1, wall.start.pos[1]), robotAt(robot, wall.start))).toBe(true)
    const layouts = Array.from({ length: 99 }, (_, i) => vary(t, i + 1, robot))
    expect(layouts.filter(within)).toEqual([])
    expect(new Set(layouts.map((v) => v.start.pos.join())).size).toBe(99)
    // The layout that used to throw the robot 12 m.
    const sim = await Simulation.create({ robot: robot.robot, task: valid(t), library: LIBRARY, programs: { uno: program('examples/wall-stopper/wall-stopper.hex') }, seed: 72 })
    let fastest = 0
    for (let i = 0; i < 20; i++) {
      sim.run(0.01)
      fastest = Math.max(fastest, sim.physics.speed(robot.bodies[0]!.name))
    }
    expect(fastest).toBeLessThan(0.5)
    sim.dispose()
  })
})

it('says what stands in for what', () => {
  const t = put(wood, plain('ball', wood))
  expect(standIns(t)).toEqual([])
  const swapped = valid(swap(t, 'block', 'ball'))
  expect(standIns(swapped)).toEqual([['block', 'ball']])
  // A second swap is still instead of the first, and a new name is only a new name.
  expect(standIns(rename(swap(put(swapped, plain('cylinder', swapped)), 'ball', 'cylinder'), 'cylinder', 'Tin'))).toEqual([['block', 'tin']])
  expect(standIns(rename(wood, 'block', 'Cube'))).toEqual([])
})
