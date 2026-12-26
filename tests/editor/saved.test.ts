// Designs kept in the browser, and what's refused before it can be kept.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Design, Sketch } from '../../src/cad/editor/design.ts'
import { forgetDesign, saveDesign, savedDesigns, ownCopy } from '../../src/cad/editor/saved.ts'

let store: Map<string, string>
beforeEach(() => {
  store = new Map()
  vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) })
  return () => vi.unstubAllGlobals()
})
const design = (id: string, name: string, high = 10) => Design.parse({ format: 'roborig.design/1', units: 'mm', id, name, steps: [{ type: 'box', id: 'box-1', size: [10, 10, high] }] })

describe('designs kept in this browser', () => {
  it('come back newest first, and one saved again takes its own place', () => {
    saveDesign(design('plate', 'Plate'))
    saveDesign(design('bracket', 'Bracket'))
    saveDesign(design('plate', 'Plate', 20))
    expect(savedDesigns()).toEqual([design('plate', 'Plate', 20), design('bracket', 'Bracket')])
    forgetDesign('plate')
    expect(savedDesigns()).toEqual([design('bracket', 'Bracket')])
  })

  it('aren’t replaced by someone else’s that happens to have the same id', () => {
    const mine = design('plate', 'Plate', 20)
    saveDesign(mine)
    const theirs = ownCopy(design('plate', 'Friend plate'))
    expect(theirs.name).toBe('Friend plate')
    expect(theirs.id).toMatch(/^friend-plate-/)
    saveDesign(theirs)
    expect(savedDesigns()).toEqual([theirs, mine])
    // Two with one name would look the same in the list.
    expect(ownCopy(design('plate', 'Plate')).name).toBe('Plate 2')
    saveDesign(design('long', 'P'.repeat(60), 20))
    expect(Design.parse(ownCopy(design('plate', 'P'.repeat(60)))).name).toMatch(/P 2$/)
  })

  it('aren’t replaced by a new one, whatever else is kept or being made in another tab', () => {
    // Too long for this version, so it isn't in the list.
    const long = { ...design('wheel', 'Wheel'), steps: Array.from({ length: 301 }, (_, i) => ({ type: 'box', id: `box-${i}`, size: [1, 1, 1] })) }
    store.set('roborig.designs', JSON.stringify([long]))
    const [one, two] = [ownCopy(design('wheel', 'Wheel')), ownCopy(design('wheel', 'Wheel'))]
    expect(one.id).not.toBe(two.id)
    saveDesign(one)
    saveDesign(two)
    expect(JSON.parse(store.get('roborig.designs')!)).toEqual([two, one, long])
  })

  it('open as themselves from a file, if nothing changed since', () => {
    const mine = ownCopy(design('plate', 'Plate'))
    saveDesign(mine)
    expect(ownCopy(mine)).toEqual(mine)
    // Or from the same start again, if it was only looked at.
    expect(ownCopy(design('plate', 'Plate'))).toEqual(mine)
  })

  it('stay put when this version can’t read one of them', () => {
    const later = { ...design('later', 'Later'), format: 'roborig.design/2' }
    store.set('roborig.designs', JSON.stringify([later, design('plate', 'Plate')]))
    expect(savedDesigns()).toEqual([design('plate', 'Plate')])
    saveDesign(design('bracket', 'Bracket'))
    forgetDesign('plate')
    expect(JSON.parse(store.get('roborig.designs')!)).toEqual([design('bracket', 'Bracket'), later])
  })

  it('never keep one that couldn’t be opened again', () => {
    saveDesign(design('plate', 'Plate'))
    expect(saveDesign({ ...design('plate', 'Plate'), steps: [{ type: 'gear', id: 'gear-1', teeth: 20.5, module: 1, width: 5, bore: 0, at: [0, 0, 0], turn: [0, 0, 0], how: 'add' }] })).toBe(false)
    expect(savedDesigns()).toEqual([design('plate', 'Plate')])
  })
})

describe('a sketch from a file', () => {
  const base = {
    points: { a: [0, 0], b: [10, 0], c: [5, 5] },
    curves: [{ type: 'line', id: 'l', a: 'a', b: 'b' }, { type: 'line', id: 'm', a: 'b', b: 'c' }, { type: 'circle', id: 'k', c: 'c', r: 2 }, { type: 'circle', id: 'j', c: 'a', r: 2 }],
  }
  const ok = (rule: object) => Sketch.safeParse({ ...base, rules: [{ id: 'r', ...rule }] }).success

  it('can’t have a rule about the wrong kind of thing', () => {
    expect(ok({ type: 'diameter', curve: 'k', value: 4 })).toBe(true)
    expect(ok({ type: 'diameter', curve: 'l', value: 4 })).toBe(false)
    expect(ok({ type: 'diameter', curve: 'x', value: 4 })).toBe(false)
    for (const type of ['parallel', 'square']) {
      expect(ok({ type, a: 'l', b: 'x' })).toBe(true)
      expect(ok({ type, a: 'l', b: 'k' })).toBe(false)
    }
    expect(ok({ type: 'angle', a: 'k', b: 'l', value: 30 })).toBe(false)
    expect(ok({ type: 'equal', a: 'l', b: 'm' })).toBe(true)
    expect(ok({ type: 'equal', a: 'k', b: 'j' })).toBe(true)
    expect(ok({ type: 'equal', a: 'l', b: 'k' })).toBe(false)
    expect(ok({ type: 'touch', a: 'l', b: 'k' })).toBe(true)
    expect(ok({ type: 'touch', a: 'k', b: 'j' })).toBe(true)
    expect(ok({ type: 'touch', a: 'l', b: 'y' })).toBe(false)
    expect(ok({ type: 'mirror', a: 'a', b: 'b', line: 'y' })).toBe(true)
    expect(ok({ type: 'mirror', a: 'a', b: 'b', line: 'k' })).toBe(false)
  })

  it('has a most of everything', () => {
    const points = Object.fromEntries(Array.from({ length: 2000 }, (_, i) => [`p${i}`, [i, 0]]))
    expect(Sketch.safeParse({ points, curves: [], rules: [] }).success).toBe(false)
  })
})
