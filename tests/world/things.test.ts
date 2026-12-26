// Putting your own things in the world, and using one in place of what the task came with.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { boundsOf, fromPart, plain, put, remove, rename, resize, stand, swap, tip, weigh, type Thing } from '../../src/app/world/things.ts'
import { makePart } from '../../src/cad/make-part.ts'
import { TaskFile } from '../../src/core/format.ts'
import { DENSITY } from '../../src/core/materials.ts'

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
