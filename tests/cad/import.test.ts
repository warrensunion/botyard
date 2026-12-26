// CAD files in, parts out. Weights are compared with sums done by hand, never with what the code gave last time.
import { zipSync } from 'three/addons/libs/fflate.module.js'
import { beforeAll, describe, expect, it } from 'vitest'
import { readGlb, writeGlb } from '../../src/cad/glb.ts'
import { finish, openFile } from '../../src/cad/import/import.ts'
import { loadKernel, meshOf, type OcctKernel, type ShapeHandle } from '../../src/cad/kernel.ts'
import { massOfMesh, type MassProperties, type TriMesh } from '../../src/cad/solid.ts'
import type { Vec3 } from '../../src/core/format.ts'
import { binaryStl } from './shapes.ts'

let k: OcctKernel
beforeAll(async () => {
  k = await loadKernel()
})

const bytesOf = (text: string) => new TextEncoder().encode(text)
const stepOf = (shape: ShapeHandle) => k.exportStep(shape)
const stlOf = (shape: ShapeHandle, turn = 0.03) => binaryStl(meshOf(k, shape, 2e-6, turn))

/** A simple solid worked out by hand, in millimetres. `sign` is -1 for a piece cut away. */
interface Lump { sign: 1 | -1; volume: number; at: Vec3; /** ∫xx, yy, zz, xy, xz, yz about its own centre, per unit volume. */ spread: number[] }
const block = (a: Vec3, b: Vec3, sign: 1 | -1 = 1): Lump => {
  const [x, y, z] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
  return { sign, volume: x * y * z, at: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], spread: [(x * x) / 12, (y * y) / 12, (z * z) / 12, 0, 0, 0] }
}
/** Along z, standing on `base`. */
const rod = (base: Vec3, r: number, h: number, sign: 1 | -1 = 1): Lump => ({ sign, volume: Math.PI * r * r * h, at: [base[0], base[1], base[2] + h / 2], spread: [(r * r) / 4, (r * r) / 4, (h * h) / 12, 0, 0, 0] })
/** A right-angled triangle with legs a and b along x and y from the origin, h thick. */
const ramp = (a: number, b: number, h: number): Lump => ({ sign: 1, volume: (a * b * h) / 2, at: [a / 3, b / 3, h / 2], spread: [(a * a) / 18, (b * b) / 18, (h * h) / 12, (-a * b) / 36, 0, 0] })

function byHand(lumps: Lump[]): MassProperties {
  const volume = lumps.reduce((s, l) => s + l.sign * l.volume, 0)
  const com = [0, 1, 2].map((i) => lumps.reduce((s, l) => s + l.sign * l.volume * l.at[i]!, 0) / volume) as Vec3
  const [xx, yy, zz, xy, xz, yz] = ([[0, 0], [1, 1], [2, 2], [0, 1], [0, 2], [1, 2]] as const).map(([i, j], n) =>
    lumps.reduce((s, l) => s + l.sign * l.volume * (l.spread[n]! + (l.at[i] - com[i]) * (l.at[j] - com[j])), 0) * 1e-15) as [number, number, number, number, number, number]
  return { volume: volume * 1e-9, com: com.map((c) => c / 1000) as Vec3, inertia: [yy + zz, xx + zz, xx + yy, -xy, -xz, -yz] }
}

const cube = (a: Vec3, b: Vec3) => k.makeBoxFromCorners({ x: a[0], y: a[1], z: a[2] }, { x: b[0], y: b[1], z: b[2] })
const post = (at: Vec3, r: number, h: number) => k.translate(k.makeCylinder(r, h), ...at)
const triangle = (a: number, b: number, h: number) => k.extrude(k.makeFace(k.makeWire([[0, 0, a, 0], [a, 0, 0, b], [0, b, 0, 0]].map(([p, q, r, s]) => k.makeLineEdge({ x: p!, y: q!, z: 0 }, { x: r!, y: s!, z: 0 })))), 0, 0, h)

const SOLIDS: [string, () => ShapeHandle, Lump[]][] = [
  ['a box', () => cube([1, 2, 3], [31, 22, 13]), [block([1, 2, 3], [31, 22, 13])]],
  ['a cylinder', () => post([5, -3, 2], 9, 25), [rod([5, -3, 2], 9, 25)]],
  ['a tube', () => k.cut(post([0, 0, 0], 12, 30), post([0, 0, -1], 8, 32)), [rod([0, 0, 0], 12, 30), rod([0, 0, 0], 8, 30, -1)]],
  ['a plate with a hole', () => k.cut(cube([0, 0, 0], [60, 40, 6]), post([20, 15, -1], 8, 8)), [block([0, 0, 0], [60, 40, 6]), rod([20, 15, 0], 8, 6, -1)]],
  ['an L-bracket', () => k.fuse(cube([0, 0, 0], [40, 30, 3]), cube([0, 0, 3], [3, 30, 25])), [block([0, 0, 0], [40, 30, 3]), block([0, 0, 3], [3, 30, 25])]],
  ['a wedge', () => triangle(40, 20, 15), [ramp(40, 20, 15)]],
  // Nothing about this one is symmetrical, so a swapped axis or a wrong sign shows up.
  ['a lopsided one', () => k.cut(k.fuse(k.fuse(cube([0, 0, 0], [50, 20, 8]), cube([0, 0, 8], [12, 7, 40])), cube([30, 20, 0], [50, 45, 5])), post([38, 9, -1], 4, 10)),
    [block([0, 0, 0], [50, 20, 8]), block([0, 0, 8], [12, 7, 40]), block([30, 20, 0], [50, 45, 5]), rod([38, 9, 0], 4, 8, -1)]],
]

function expectWithin(got: MassProperties, want: MassProperties, share: number) {
  expect(Math.abs(got.volume / want.volume - 1)).toBeLessThan(share)
  // A distance has no share of its own, so compare with the size of the part.
  const reach = Math.cbrt(want.volume)
  got.com.forEach((c, i) => expect(Math.abs(c - want.com[i]!) / reach).toBeLessThan(share))
  const most = Math.max(...want.inertia.slice(0, 3))
  got.inertia.forEach((v, i) => expect(Math.abs(v - want.inertia[i]!) / (i < 3 ? want.inertia[i]! : most)).toBeLessThan(share))
}

describe('weight, balance and inertia match sums done by hand to 0.1%', () => {
  it.each(SOLIDS)('%s', async (_, make, lumps) => {
    const shape = make()
    const want = byHand(lumps)
    for (const [name, bytes, unit] of [['a.step', bytesOf(stepOf(shape)), 1], ['a.stl', stlOf(shape), 1e-3]] as const) {
      const opened = await openFile(name, bytes)
      expect(opened.notes).toEqual([])
      expect(opened.metresPerUnit).toBe(name === 'a.step' ? 1 : null)
      expectWithin((await finish(opened, unit)).mass, want, 0.001)
    }
  })
  it('a STEP file in inches comes out the right size', async () => {
    const doc = k.createXCAFDocument()
    doc.addShape(cube([0, 0, 0], [25.4, 50.8, 10]))
    const text = doc.exportSTEP({ unit: 'inch' })
    expect(text).toContain('INCH')
    expect((await openFile('a.step', bytesOf(text))).extent.map((v) => +(v * 1000).toFixed(4))).toEqual([25.4, 50.8, 10])
  })
})

/** The same box as text, with a chance to spoil its triangles first. */
const boxStl = (spoil: (triangles: Vec3[][]) => Vec3[][] = (t) => t) => textStl(spoil(trianglesOf(meshOf(k, cube([0, 0, 0], [30, 20, 10])))))
/** In millimetres. */
function trianglesOf({ positions: p, indices }: TriMesh): Vec3[][] {
  const at = (i: number): Vec3 => [p[i * 3]! * 1000, p[i * 3 + 1]! * 1000, p[i * 3 + 2]! * 1000]
  return Array.from({ length: indices.length / 3 }, (_, t) => [0, 1, 2].map((c) => at(indices[t * 3 + c]!)))
}
const textStl = (triangles: Vec3[][], name = 'box') => bytesOf(`solid ${name}\n${triangles.map((t) => `facet normal 0 0 0\nouter loop\n${t.map((v) => `vertex ${v.join(' ')}`).join('\n')}\nendloop\nendfacet`).join('\n')}\nendsolid ${name}\n`)
/** A box as twelve triangles, with its square sides split along one diagonal or the other. */
function boxOf(a: Vec3, b: Vec3, other = false): Vec3[][] {
  const at = (x: number, y: number, z: number): Vec3 => [x ? b[0] : a[0], y ? b[1] : a[1], z ? b[2] : a[2]]
  const side = (p: Vec3, q: Vec3, r: Vec3, s: Vec3) => (other ? [[p, q, s], [q, r, s]] : [[p, q, r], [p, r, s]])
  return [
    ...side(at(0, 0, 0), at(0, 1, 0), at(1, 1, 0), at(1, 0, 0)), ...side(at(0, 0, 1), at(1, 0, 1), at(1, 1, 1), at(0, 1, 1)),
    ...side(at(0, 0, 0), at(1, 0, 0), at(1, 0, 1), at(0, 0, 1)), ...side(at(0, 1, 0), at(0, 1, 1), at(1, 1, 1), at(1, 1, 0)),
    ...side(at(0, 0, 0), at(0, 0, 1), at(0, 1, 1), at(0, 1, 0)), ...side(at(1, 0, 0), at(1, 1, 0), at(1, 1, 1), at(1, 0, 1)),
  ]
}
/** Divides every triangle in four, so that losing one leaves a small gap and not half a side. */
const finer = (triangles: Vec3[][]): Vec3[][] => triangles.flatMap(([a, b, c]) => {
  const mid = (p: Vec3, q: Vec3): Vec3 => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2]
  const [ab, bc, ca] = [mid(a!, b!), mid(b!, c!), mid(c!, a!)]
  return [[a!, ab, ca], [ab, b!, bc], [ca, bc, c!], [ab, bc, ca]]
})
const flip = (t: Vec3[]) => t.toReversed()

describe('a damaged file is mended, and says how', () => {
  const mended = async (bytes: Uint8Array) => {
    const opened = await openFile('box.stl', bytes)
    const { mass } = await finish(opened, 1e-3)
    expect(mass.volume * 1e9).toBeCloseTo(6000, 3)
    return opened.notes
  }
  it('is left alone when nothing is wrong', async () => expect(await mended(boxStl())).toEqual([]))
  it('a missing triangle', async () => expect(await mended(boxStl((t) => finer(finer(t)).slice(1)))).toEqual(['Filled one small gap in the surface']))
  // Two of these four are neighbours across an edge of the box, so they leave one bent gap between them.
  it('several missing in different places', async () => expect(await mended(boxStl((t) => finer(finer(t)).filter((_, i) => i % 48 !== 5)))).toEqual(['Filled 3 small gaps in the surface, 2% of it']))
  it('one triangle flipped', async () => expect(await mended(boxStl((t) => t.map((x, i) => (i === 3 ? flip(x) : x))))).toEqual(['Turned round one triangle facing the wrong way']))
  it('one triangle doubled', async () => expect(await mended(boxStl((t) => [...t, t[4]!]))).toEqual(['Removed one triangle drawn more than once']))
  it('everything inside out', async () => expect(await mended(boxStl((t) => t.map(flip)))).toEqual(['The surface was inside out, so it was turned the right way']))
  it('corners a hair apart', async () => expect(await mended(boxStl((t) => t.map((x, i) => x.map(([a, b, c]) => [a + (i % 3) * 5e-6, b, c - (i % 2) * 5e-6]))))).toEqual([]))
  it('a long gap, without taking all day', async () => {
    // The rim of a round post, with its flat top gone.
    const rim = 1000
    const at = (i: number, z: number): Vec3 => [10 * Math.cos((i * 2 * Math.PI) / rim), 10 * Math.sin((i * 2 * Math.PI) / rim), z]
    const post = Array.from({ length: rim }, (_, i) => [[at(i, 0), at(i + 1, 0), at(i + 1, 200)], [at(i, 0), at(i + 1, 200), at(i, 200)], [at(i + 1, 0), at(i, 0), [0, 0, 0]]] as Vec3[][]).flat()
    // The last step round has to come back to the very same numbers.
    const closed = post.map((t) => t.map((v): Vec3 => (Math.abs(v[1]) < 1e-9 && v[0] > 0 ? [10, 0, v[2]] : v)))
    const before = process.cpuUsage().user
    const { notes, solids } = await openFile('post.stl', textStl(closed))
    expect((process.cpuUsage().user - before) / 1e6).toBeLessThan(3)
    expect(notes.join()).toContain('Filled one small gap')
    expect(massOfMesh(solids[0]!).volume / (Math.PI * 100 * 200)).toBeCloseTo(1, 4)
  })
  it.each([['round', () => post([0, 0, 0], 2, 100)], ['square', () => cube([0, 0, 0], [4, 4, 100])], ['bevelled', () => k.fuse(k.fuse(post([0, 0, 1], 3, 98), k.makeCone(2, 3, 1)), k.translate(k.makeCone(3, 2, 1), 0, 0, 99))]] as const)('a thin %s rod with both its ends gone', async (_, make) => {
    const whole = trianglesOf(meshOf(k, make(), 2e-6, 0.03))
    const { solids } = await openFile('rod.stl', textStl(whole.filter((t) => new Set(t.map((v) => v[2])).size > 1)))
    // An STL comes in as plain numbers, here millimetres.
    expect((massOfMesh(solids[0]!).volume * 1e-9) / massOfMesh(meshOf(k, make(), 2e-6, 0.03)).volume).toBeCloseTo(1, 6)
  })
  it('a thin plate that has lost triangles here and there', async () => {
    const plate = finer(finer(finer(boxOf([0, 0, 0], [60, 40, 3]))))
    let seed = 3
    const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647
    for (let run = 0; run < 6; run++) {
      const { solids } = await openFile('plate.stl', textStl(plate.filter(() => random() > 0.03)))
      expect(solids.reduce((sum, s) => sum + massOfMesh(s).volume, 0) / 7200).toBeCloseTo(1, 1)
    }
  })
  it('a STEP solid inside out', async () => {
    const opened = await openFile('a.step', bytesOf(stepOf(k.reverseShape(cube([0, 0, 0], [30, 20, 10])))))
    expect((await finish(opened, 1)).mass.volume * 1e9).toBeCloseTo(6000, 6)
  })
})

describe('hollows, overlaps and loose pieces are weighed properly', () => {
  const shell = (a: Vec3, b: Vec3, out: boolean) => {
    const { positions: p, indices } = meshOf(k, cube(a, b))
    return Array.from({ length: indices.length / 3 }, (_, t) => {
      const corners = [0, 1, 2].map((c): Vec3 => [0, 1, 2].map((m) => p[indices[t * 3 + c]! * 3 + m]! * 1000) as Vec3)
      return out ? corners : corners.reverse()
    })
  }
  const weigh = async (...shells: Vec3[][][]) => {
    const opened = await openFile('a.stl', boxStl(() => shells.flat()))
    const part = await finish(opened, 1e-3)
    return [Math.round(part.mass.volume * 1e9), part.notes] as const
  }
  it('a cavity takes weight away', async () => expect(await weigh(shell([0, 0, 0], [30, 30, 30], true), shell([10, 10, 10], [20, 20, 20], false))).toEqual([26000, []]))
  it('even when the whole file is inside out', async () => expect((await weigh(shell([0, 0, 0], [30, 30, 30], false), shell([10, 10, 10], [20, 20, 20], true)))[0]).toBe(26000))
  it('an overlap counts once', async () => {
    const [volume, notes] = await weigh(shell([0, 0, 0], [20, 10, 10], true), shell([10, 0, 0], [30, 10, 10], true))
    expect(volume).toBe(3000)
    expect(notes.join()).toContain('overlap counted once')
  })
  it('separate pieces are one rigid part, and it says so', async () => {
    const [volume, notes] = await weigh(shell([0, 0, 0], [10, 10, 10], true), shell([20, 0, 0], [30, 10, 10], true))
    expect(volume).toBe(2000)
    expect(notes.join()).toContain('2 separate pieces')
  })
  it.each([false, true])('two boxes face to face are two solids that touch, split alike or not (%s)', async (other) => {
    expect((await weigh(boxOf([0, 0, 0], [10, 10, 10]), boxOf([10, 0, 0], [20, 10, 10], other)))[0]).toBe(2000)
  })
  it('two that only share an edge', async () => expect((await weigh(boxOf([0, 0, 0], [10, 10, 10]), boxOf([10, 10, 0], [20, 20, 10])))[0]).toBe(2000))
})

describe('a file that can’t be used says why, in plain words', () => {
  const refused = async (name: string, bytes: Uint8Array, unit = 1e-3) => openFile(name, bytes).then((o) => finish(o, o.metresPerUnit ?? unit)).then(() => 'it was accepted', (e: Error) => e.message)
  const step = () => stepOf(cube([0, 0, 0], [30, 20, 10]))
  it('a cut-off STEP file', async () => expect(await refused('a.step', bytesOf(step().slice(0, 9000)))).toContain('stops partway'))
  it('a STEP file with its middle missing', async () => expect(await refused('a.step', bytesOf(step().slice(0, 4000) + step().slice(9000)))).toMatch(/damaged|no solid/))
  it('text renamed .step', async () => expect(await refused('a.step', bytesOf('Dear diary, today I built a robot.'))).toContain('isn’t a STEP file inside'))
  it('a cut-off STL, of both kinds', async () => {
    expect(await refused('a.stl', stlOf(cube([0, 0, 0], [30, 20, 10])).slice(0, 400))).toContain('stops partway')
    expect(await refused('a.stl', boxStl().slice(0, 700))).toContain('stops partway')
  })
  it('200 MB', async () => expect(await refused('a.stl', new Uint8Array(200e6))).toContain('200 MB'))
  it('an STL claiming more triangles than it has', async () => {
    const bytes = stlOf(cube([0, 0, 0], [30, 20, 10]))
    new DataView(bytes.buffer).setUint32(80, 4_000_000_000, true)
    expect(await refused('a.stl', bytes)).toContain('not an STL')
  })
  it('a side missing', async () => expect(await refused('a.stl', boxStl((t) => t.slice(2)))).toContain('whole side'))
  it('a flat sheet', async () => expect(await refused('a.stl', boxStl((t) => finer(t.slice(0, 2))))).toMatch(/sheet|side/))
  it('a STEP file with only a surface', async () => expect(await refused('a.step', bytesOf(stepOf(k.getSubShapes(cube([0, 0, 0], [30, 20, 10]), 'face')[0]!)))).toContain('no solid'))
  it('positions that aren’t numbers', async () => expect(await refused('a.stl', boxStl((t) => [[[NaN, 0, 0], [1, 0, 0], [0, 1, 0]], ...t]))).toContain('damaged'))
  it('nothing at all', async () => expect(await refused('a.stl', new Uint8Array(0))).toMatch(/not an STL|empty/))
  it('another program’s own format', async () => expect(await refused('bracket.sldprt', bytesOf('\u0000\u0001stuff'))).toContain('STEP, STL, 3MF and GLB'))
  it('a STEP file with loose surfaces as well as a solid', async () => {
    const extra = k.makeCompound([cube([0, 0, 0], [30, 20, 10]), k.translate(k.getSubShapes(cube([0, 0, 0], [9, 9, 9]), 'face')[0]!, 0, 0, 30)])
    const opened = await openFile('a.step', bytesOf(stepOf(extra)))
    expect(opened.notes.join()).toContain('one loose surface')
    expect(opened.extent.map((v) => Math.round(v * 1000))).toEqual([30, 20, 10])
  })
  it('a hole that has lost its wall', async () => {
    const plate = trianglesOf(meshOf(k, k.cut(cube([0, 0, 0], [60, 40, 6]), post([20, 15, -1], 8, 8)), 1e-5, 0.1))
    const wall = (t: Vec3[]) => t.every((v) => Math.abs(Math.hypot(v[0] - 20, v[1] - 15) - 8) < 0.01) && new Set(t.map((v) => v[2])).size > 1
    expect(plate.some(wall)).toBe(true)
    expect(await refused('a.stl', textStl(plate.filter((t) => !wall(t))))).toContain('lost its wall')
  })
  it('even when the hole is wide for the rod it goes through', async () => {
    const rod = trianglesOf(meshOf(k, k.cut(post([0, 0, 0], 5, 40), k.transform(k.makeCylinder(4, 40), [0, 0, 1, -20, 1, 0, 0, 0, 0, 1, 0, 20])), 1e-5, 0.1))
    const wall = (t: Vec3[]) => t.every((v) => Math.abs(Math.hypot(v[1], v[2] - 20) - 4) < 0.01) && Math.max(...t.map((v) => v[0])) - Math.min(...t.map((v) => v[0])) > 1
    expect(rod.some(wall)).toBe(true)
    expect(await refused('a.stl', textStl(rod.filter((t) => !wall(t))))).toContain('lost its wall')
  })
  it('even when the hole runs through at a slant', async () => {
    // A plate 5 thick, with a hole that leans over by 36 degrees.
    const [lean, turn] = [Math.tan(Math.PI / 5), Math.PI / 5]
    const rod = k.transform(k.makeCylinder(4, 40), [Math.cos(turn), 0, Math.sin(turn), 30 - 20 * Math.sin(turn), 0, 1, 0, 20, -Math.sin(turn), 0, Math.cos(turn), -20 * Math.cos(turn)])
    const plate = trianglesOf(meshOf(k, k.cut(cube([0, 0, 0], [60, 40, 5]), rod), 1e-5, 0.1))
    const wall = (t: Vec3[]) => new Set(t.map((v) => +v[2].toFixed(4))).size > 1 && t.every((v) => Math.hypot(v[0] - 30 - v[2] * lean, v[1] - 20) < 6)
    expect(plate.some(wall)).toBe(true)
    expect(await refused('a.stl', textStl(plate.filter((t) => !wall(t))))).toContain('lost its wall')
  })
  it('a surface that crosses itself', async () => {
    // A strip bent round until its end runs through its start, 10 mm thick. 1,200 mm³ if the crossing counts twice.
    const left = [[0, 1], [19, 1], [19, 9], [11, 9], [11, -10]] as const
    const right = [[0, -1], [21, -1], [21, 11], [9, 11], [9, -10]] as const
    const wall = (a: readonly [number, number], b: readonly [number, number]): Vec3[][] => [[[...a, 0], [...b, 0], [...b, 10]], [[...a, 0], [...b, 10], [...a, 10]]]
    const strip = [0, 1, 2, 3].flatMap((i) => [
      ...wall(right[i]!, right[i + 1]!), ...wall(left[i + 1]!, left[i]!),
      ...([[right[i]!, right[i + 1]!, left[i + 1]!], [right[i]!, left[i + 1]!, left[i]!]] as const).flatMap((t): Vec3[][] => [t.map(([x, y]): Vec3 => [x, y, 10]), t.map(([x, y]): Vec3 => [x, y, 0]).reverse()]),
    ])
    expect(await refused('a.stl', textStl([...strip, ...wall(left[0], right[0]), ...wall(right[4], left[4])]))).toContain('crosses itself')
  })
  it('a part kilometres long', async () => expect(await refused('a.stl', boxStl(), 1000)).toContain('too big'))
})

it('reads text STLs in capitals, and whatever the part is called', async () => {
  const capitals = bytesOf(new TextDecoder().decode(boxStl()).toUpperCase())
  const named = textStl(trianglesOf(meshOf(k, cube([0, 0, 0], [30, 20, 10]))), 'the vertex of all facet designs')
  for (const bytes of [capitals, named]) expect((await finish(await openFile('a.stl', bytes), 1e-3)).mass.volume * 1e9).toBeCloseTo(6000, 3)
})

it('looks past any number of comments at the start of a STEP file', async () => {
  const before = performance.now()
  await expect(openFile('a.step', bytesOf('/**/'.repeat(480)))).rejects.toThrow('isn’t a STEP file')
  expect(performance.now() - before).toBeLessThan(200)
})

it('says a cloud of crumbs is one lump, in good time', async () => {
  const crumbs = Array.from({ length: 2000 }, (_, i) => {
    const [x, y, z] = [(i % 20) * 10, (Math.floor(i / 20) % 10) * 10, Math.floor(i / 200) * 10]
    const [a, b, c, d]: Vec3[] = [[x, y, z], [x + 3, y, z], [x, y + 3, z], [x, y, z + 3]]
    return [[a, c, b], [a, b, d], [b, c, d], [c, a, d]] as Vec3[][]
  }).flat()
  const { collision, mass, notes } = await finish(await openFile('a.stl', textStl(crumbs)), 1e-3)
  expect(mass.volume * 1e9).toBeCloseTo(2000 * 4.5, 2)
  expect(notes.join()).toContain('2000 separate pieces')
  expect(collision.hulls).toHaveLength(1)
  expect(collision.blocked * 1000).toBeGreaterThan(5)
})

it('thins a rough scan for the screen', async () => {
  // A ball of 80,000 triangles with bumps all over.
  const [round, up] = [200, 201]
  const at = (i: number, j: number): Vec3 => {
    const [a, b] = [((i % round) * 2 * Math.PI) / round, (j * Math.PI) / (up - 1)]
    const r = 30 + (j % (up - 1) ? 0.4 * Math.sin((i % round) * 127.1 + j * 311.7) : 0)
    return [r * Math.sin(b) * Math.cos(a), r * Math.sin(b) * Math.sin(a), r * Math.cos(b)].map((v) => +v.toFixed(9)) as Vec3
  }
  const ball = Array.from({ length: round * (up - 1) }, (_, n) => {
    const [i, j] = [n % round, Math.floor(n / round)]
    return [[at(i, j), at(i, j + 1), at(i + 1, j + 1)], [at(i, j), at(i + 1, j + 1), at(i + 1, j)]]
  }).flat()
  const { surface, mass } = await finish(await openFile('a.stl', textStl(ball)), 1e-3)
  expect(surface.indices.length / 3).toBeLessThanOrEqual(20_000)
  expect(massOfMesh(surface).volume / mass.volume).toBeCloseTo(1, 1)
})

describe('3MF and GLB', () => {
  const xml = (mesh: TriMesh, unit: string, items: string, extra = '') => {
    const { positions: p, indices: t } = mesh
    const at = (i: number) => `<vertex x="${p[i * 3]! * 1000}" y="${p[i * 3 + 1]! * 1000}" z="${p[i * 3 + 2]! * 1000}"/>`
    return `<?xml version="1.0"?><model unit="${unit}" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><resources><object id="1" type="model"><mesh><vertices>${Array.from({ length: p.length / 3 }, (_, i) => at(i)).join('')}</vertices><triangles>${Array.from({ length: t.length / 3 }, (_, i) => `<triangle v1="${t[i * 3]}" v2="${t[i * 3 + 1]}" v3="${t[i * 3 + 2]}"/>`).join('')}</triangles></mesh></object>${extra}</resources><build>${items}</build></model>`
  }
  const zip = (files: Record<string, string>) => zipSync(Object.fromEntries(Object.entries(files).map(([name, text]) => [name, bytesOf(text)])))
  const box = () => meshOf(k, cube([0, 0, 0], [3, 2, 1]))

  it('a 3MF uses its own unit, and each copy where it was put', async () => {
    const file = zip({ '3D/3dmodel.model': xml(box(), 'inch', '<item objectid="1"/><item objectid="1" transform="-1 0 0 0 1 0 0 0 1 20 0 0"/>') })
    const opened = await openFile('a.3mf', file)
    expect(opened.metresPerUnit).toBe(0.0254)
    // The second copy is a mirror image, which must not come out inside out.
    expect(opened.notes).toEqual([])
    expect((await finish(opened, 0.0254)).mass.volume / 0.0254 ** 3).toBeCloseTo(12, 5)
  })
  it('a 3MF with its shape in a second file, as slicers write them', async () => {
    const main = '<model unit="millimeter"><resources><object id="8" type="model"><components><component p:path="/3D/Objects/part.model" objectid="1" transform="1 0 0 0 1 0 0 0 1 5 5 5"/></components></object></resources><build><item objectid="8"/></build></model>'
    const opened = await openFile('a.3mf', zip({ '3D/3dmodel.model': main, '3D/Objects/part.model': xml(box(), 'millimeter', '') }))
    expect((await finish(opened, 1e-3)).mass.volume * 1e9).toBeCloseTo(6, 6)
  })
  it('a 3MF that nests copies of copies is stopped', async () => {
    const levels = Array.from({ length: 15 }, (_, i) => `<object id="${i + 2}" type="model"><components>${`<component objectid="${i + 1}"/>`.repeat(10)}</components></object>`).join('')
    await expect(openFile('a.3mf', zip({ '3D/3dmodel.model': xml(box(), 'millimeter', '<item objectid="16"/>', levels) }))).rejects.toThrow(/triangles|damaged/)
  })
  it('a 3MF whose supports, hidden copies and remarks are not the part', async () => {
    const other = (type: string, id: number) => xml(box(), '', '').replace(/^.*<resources>|<\/resources>.*$/g, '').replace('id="1" type="model"', `name="a > b type='model'" type="${type}" id="${id}"`)
    const file = zip({ '3D/3dmodel.model': xml(box(), 'millimeter', '<item objectid="1"/><item objectid="1" printable="0" transform="1 0 0 0 1 0 0 0 1 9 0 0"/><!-- <item objectid="1" transform="1 0 0 0 1 0 0 0 1 20 0 0"/> --><item objectid="2"/><item objectid="3"/>', other('support', 2) + other('solidsupport', 3)) })
    const opened = await openFile('a.3mf', file)
    expect((await finish(opened, 1e-3)).mass.volume * 1e9).toBeCloseTo(6, 6)
  })
  it('asks about a 3MF with a unit nobody has heard of', async () => {
    expect((await openFile('a.3mf', zip({ '3D/3dmodel.model': xml(box(), 'inches', '<item objectid="1"/>') }))).metresPerUnit).toBeNull()
  })
  it('stops a 3MF whose files add up to far too much', async () => {
    const big = new Uint8Array(200e6).fill(32)
    await expect(openFile('a.3mf', zipSync({ '3D/3dmodel.model': bytesOf(xml(box(), 'millimeter', '<item objectid="1"/>')), 'a.model': big, 'b.model': big }))).rejects.toThrow('more detail')
  })
  it('a GLB without a list of scenes counts each part once', async () => {
    const plain = writeGlb(box())
    const [length, view] = [new DataView(plain.buffer).getUint32(12, true), new TextDecoder()]
    const gltf = JSON.parse(view.decode(plain.subarray(20, 20 + length))) as { nodes: { children?: number[] }[]; scenes?: unknown; scene?: number }
    delete gltf.scenes
    delete gltf.scene
    gltf.nodes.push({ children: [0] })
    expect(massOfMesh(readGlb(glbOf(gltf, plain.subarray(20 + length)))).volume * 1e9).toBeCloseTo(6, 5)
  })
  it('stops a GLB that repeats its points until the memory is gone', async () => {
    const plain = writeGlb(box())
    const length = new DataView(plain.buffer).getUint32(12, true)
    const gltf = JSON.parse(new TextDecoder().decode(plain.subarray(20, 20 + length))) as { nodes: object[]; scenes: { nodes: number[] }[]; accessors: object[]; meshes: { primitives: object[] }[] }
    // A hundred thousand points for every copy, and a single triangle.
    gltf.accessors.push({ bufferView: 0, componentType: 5121, type: 'VEC3', count: 100_000 }, { bufferView: 0, componentType: 5121, type: 'SCALAR', count: 3 })
    gltf.meshes.push({ primitives: [{ attributes: { POSITION: gltf.accessors.length - 2 }, indices: gltf.accessors.length - 1 }] })
    gltf.scenes[0]!.nodes = Array.from({ length: 100 }, () => gltf.nodes.push({ mesh: gltf.meshes.length - 1 }) - 1)
    const bin = new Uint8Array(300_008)
    new DataView(bin.buffer).setUint32(0, 300_000, true)
    new DataView(bin.buffer).setUint32(4, 0x004e4942, true)
    expect(() => readGlb(glbOf(gltf, bin), 500_000)).toThrow('more detail')
  })
  it('a GLB comes back the way up it went in', async () => {
    const mesh = meshOf(k, SOLIDS[6]![1]())
    const back = readGlb(writeGlb(mesh))
    expect(back.indices).toEqual(mesh.indices)
    back.positions.forEach((v, i) => expect(v).toBeCloseTo(mesh.positions[i]!, 7))
    const opened = await openFile('a.glb', writeGlb(mesh))
    expect(opened.metresPerUnit).toBe(1)
    expect((await finish(opened, 1)).mass.volume).toBeCloseTo(massOfMesh(back).volume, 12)
  })
  it('a cut-off GLB and a GLB with nonsense in it are refused', async () => {
    const glb = writeGlb(box())
    await expect(openFile('a.glb', glb.slice(0, glb.length - 20))).rejects.toThrow('stops partway')
    const bad = glb.slice()
    bad.set(bytesOf('"count":99999999'), new TextDecoder('latin1').decode(bad).indexOf('"count":'))
    await expect(openFile('a.glb', bad)).rejects.toThrow()
  })
})

/** A GLB from its description and its data, with the data's own header already on. */
function glbOf(gltf: object, bin: Uint8Array): Uint8Array {
  const text = JSON.stringify(gltf)
  const json = bytesOf(text + ' '.repeat((4 - (text.length % 4)) % 4))
  const out = new Uint8Array(20 + json.length + bin.length)
  new Uint32Array(out.buffer, 0, 5).set([0x46546c67, 2, out.length, json.length, 0x4e4f534a])
  out.set(json, 20)
  out.set(bin, 20 + json.length)
  return out
}
