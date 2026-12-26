import { describe, expect, it } from 'vitest'
import { PartFile, TaskFile } from './format.ts'

const shape = { type: 'box', size: [0.1, 0.1, 0.1] }
const hull = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]]
const task = (change: object) => TaskFile.safeParse({
  format: 'roborig.task/1', id: 't', title: '', ask: '', timeLimit: 1, start: { pos: [0, 0, 0] },
  objects: [{ id: 'block', shape, pos: [0, 0, 0] }], goals: [{ type: 'released', object: 'block' }], ...change,
})
const why = (r: { error?: { issues: { message: string }[] } }) => r.error?.issues.map((i) => i.message).join() ?? ''

describe('a task file', () => {
  it('is fine when every name is an object', () => expect(why(task({}))).toBe(''))
  it('lets a mesh move if it says how its weight is spread', () => {
    expect(why(task({ objects: [{ id: 'block', shape: { type: 'mesh', hulls: [hull] }, mass: 1, inertia: [1, 1, 1], pos: [0, 0, 0] }] }))).toBe('')
  })
  it.each([
    ['a goal about nothing', { goals: [{ type: 'released', object: 'blok' }] }, 'blok'],
    ['a goal inside nothing', { goals: [{ type: 'inside', object: 'block', of: 'bni', min: [0, 0, 0], max: [1, 1, 1] }] }, 'bni'],
    ['a change to nothing', { vary: { objects: { blok: [0.1, 0, 0] } } }, 'blok'],
    ['two objects with one name', { objects: [{ id: 'block', shape, pos: [0, 0, 0] }, { id: 'block', shape, pos: [1, 0, 0] }] }, 'block'],
    ['an object called floor', { objects: [{ id: 'block', shape, pos: [0, 0, 0] }, { id: 'floor', shape, pos: [1, 0, 0] }] }, 'floor'],
    ['a mesh that can move', { objects: [{ id: 'block', shape: { type: 'mesh', hulls: [hull] }, mass: 1, pos: [0, 0, 0] }] }, 'mesh'],
    ['inertia on something fixed', { objects: [{ id: 'block', shape, inertia: [1, 1, 1], pos: [0, 0, 0] }] }, 'mass'],
    ['a heavy thing nothing can touch', { objects: [{ id: 'block', shape: { ...shape, collide: false }, mass: 1, pos: [0, 0, 0] }] }, 'touch'],
    ['a colour the sensors can\'t read', { objects: [{ id: 'block', shape: { ...shape, color: 'red' }, pos: [0, 0, 0] }] }, '#'],
  ])('is refused for %s', (_name, change, says) => expect(why(task(change))).toContain(says))
})

it('a part that gives its centre of mass has to give its inertia too', () => {
  const part = { format: 'roborig.part/1', id: 'p', name: '', category: 'custom', summary: '', sources: {}, bodies: [{ id: 'b', mass: { value: 1, source: 'estimate', note: 'x' }, com: [0, 0, 0], shapes: [shape] }] }
  expect(why(PartFile.safeParse(part))).toContain('inertia')
})
