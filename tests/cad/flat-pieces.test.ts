// Cutting outlines into convex pieces. Every piece must be convex, and together they must cover the outline exactly.
import { describe, expect, it } from 'vitest'
import { areaOf, convexPieces, squareOff, type P } from '../../src/cad/flat-pieces.ts'

const box = (x0: number, y0: number, x1: number, y1: number): P[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]
const ring = (x: number, y: number, r: number, n = 48): P[] => Array.from({ length: n }, (_, i): P => [x + r * Math.cos((2 * Math.PI * i) / n), y + r * Math.sin((2 * Math.PI * i) / n)])
const hole = (x: number, y: number, r: number, n = 48) => ring(x, y, r, n).toReversed()

const isConvex = (p: P[]) => p.every((b, i) => {
  const a = p[(i + p.length - 1) % p.length]!
  const c = p[(i + 1) % p.length]!
  return (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]) >= -1e-9
})

function check(loops: P[][], most: number) {
  const { loops: cut } = squareOff(loops, 8, 0)
  const pieces = convexPieces(cut, 32)!
  expect(pieces).not.toBeNull()
  expect(pieces.every(isConvex)).toBe(true)
  expect(pieces.reduce((sum, p) => sum + areaOf(p), 0)).toBeCloseTo(cut.reduce((sum, p) => sum + areaOf(p), 0), 6)
  expect(pieces.length).toBeLessThanOrEqual(most)
  return pieces
}

describe('an outline in convex pieces', () => {
  it('leaves a box whole', () => void check([box(0, 0, 4, 3)], 1))
  it('cuts an L in two', () => void check([[[0, 0], [5, 0], [5, 1], [1, 1], [1, 4], [0, 4]]], 2))
  it('cuts a plus into no more than five', () => void check([[[1, 0], [2, 0], [2, 1], [3, 1], [3, 2], [2, 2], [2, 3], [1, 3], [1, 2], [0, 2], [0, 1], [1, 1]]], 5))
  it('cuts a U in three', () => void check([[[0, 0], [5, 0], [5, 4], [4, 4], [4, 1], [1, 1], [1, 4], [0, 4]]], 3))
  it('puts eight wedges around a round hole', () => void check([box(-30, -20, 30, 20), hole(0, 0, 8)], 8))
  it('does the same for a tube', () => void check([ring(0, 0, 12, 64), hole(0, 0, 8, 64)], 8))
  it('gives a thin tube more, narrower wedges, and keeps its wall', () => void check([ring(0, 0, 8.6, 96), hole(0, 0, 8, 96)], 24))
  it('handles several holes, off centre', () => void check([box(0, 0, 100, 40), hole(15, 20, 8), hole(50, 14, 6), hole(83, 25, 9)], 24))
  it('handles a hole that is not round, with an island of its own', () => void check([box(0, 0, 40, 40), box(10, 10, 30, 30).toReversed(), box(15, 15, 25, 25)], 5))
  it('handles a slot', () => {
    const slot: P[] = [...ring(10, 10, 4, 8).slice(2, 7), ...ring(30, 10, 4, 8).slice(6), ...ring(30, 10, 4, 8).slice(0, 3)]
    void check([box(0, 0, 40, 20), slot.toReversed()], 10)
  })

  it('never lets a wedge into the round hole', () => {
    const pieces = check([box(-30, -20, 30, 20), hole(3, -2, 8, 200)], 8)
    for (const turn of Array.from({ length: 360 }, (_, i) => (i * Math.PI) / 180)) {
      const p: P = [3 + 7.999 * Math.cos(turn), -2 + 7.999 * Math.sin(turn)]
      const inside = pieces.some((loop) => loop.every((a, i) => {
        const b = loop[(i + 1) % loop.length]!
        return (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) > 0
      }))
      expect(inside, `${turn}`).toBe(false)
    }
  })
  it('fills holes that are too small to matter, and says which', () => {
    const { loops, filled, open } = squareOff([box(0, 0, 50, 50), hole(10, 10, 1.6), hole(30, 30, 8)], 8, 3)
    expect([loops.length, filled.length, open.length]).toEqual([2, 1, 1])
    expect(filled[0]!.radius).toBeCloseTo(1.6, 6)
  })
})

it('copes with a hundred plates of random holes', () => {
  // A small repeatable random number generator, so a failure can be found again.
  let state = 7
  const random = () => (state = (state * 48271) % 2147483647) / 2147483647
  for (let n = 0; n < 100; n++) {
    const holes: [number, number, number][] = []
    while (holes.length < 1 + (n % 5)) {
      const [x, y, r] = [10 + random() * 80, 10 + random() * 40, 2 + random() * 6]
      if (holes.every(([a, b, c]) => Math.hypot(x - a, y - b) > (r + c) * 1.15)) holes.push([x, y, r])
    }
    const turn = random() * 6
    const spin = ([x, y]: P): P => [x * Math.cos(turn) - y * Math.sin(turn), x * Math.sin(turn) + y * Math.cos(turn)]
    const { loops } = squareOff([box(0, 0, 100, 60).map(spin), ...holes.map(([x, y, r]) => hole(x, y, r).map(spin))], 8, 0)
    const pieces = convexPieces(loops, 99)
    expect(pieces, `plate ${n}`).not.toBeNull()
    expect(pieces!.every(isConvex)).toBe(true)
    expect(pieces!.length).toBeLessThanOrEqual(8 * holes.length + 1)
  }
})
