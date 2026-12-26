// Something to begin from, so nobody faces an empty bench.
import notched from '../../../parts/finger-notched/design.json' with { type: 'json' }
import { Design } from './design.ts'

export interface Start { name: string; about: string; design: Design }

const start = (name: string, about: string, steps: object[]): Start => (
  { name, about, design: Design.parse({ format: 'roborig.design/1', units: 'mm', id: name.toLowerCase().replaceAll(' ', '-'), name, steps }) }
)

const corners = (x: number, y: number) => [[-x, -y], [x, -y], [x, y], [-x, y]]
const outline = (points: number[][]) => ({
  points: Object.fromEntries(points.map((p, i) => [`point-${i + 1}`, p])),
  curves: points.map((_, i) => ({ type: 'line', id: `line-${i + 1}`, a: `point-${i + 1}`, b: `point-${((i + 1) % points.length) + 1}` })),
})

export const STARTS: Start[] = [
  start('Bracket', 'An L with holes to screw it down', [
    { type: 'sketch', id: 'sketch-1', on: { plane: 'side', at: -20 }, sketch: {
      ...outline([[0, 0], [30, 0], [30, 3], [3, 3], [3, 25], [0, 25]]),
      rules: [
        { type: 'pin', id: 'pin-1', point: 'point-1', at: [0, 0] },
        ...[[1, 2], [4, 3], [6, 5]].map(([a, b], i) => ({ type: 'level', id: `level-${i + 1}`, a: `point-${a}`, b: `point-${b}` })),
        ...[[2, 3], [4, 5], [1, 6]].map(([a, b], i) => ({ type: 'upright', id: `upright-${i + 1}`, a: `point-${a}`, b: `point-${b}` })),
        { type: 'distance', id: 'distance-1', a: 'point-1', b: 'point-2', along: 'x', value: 30 },
        { type: 'distance', id: 'distance-2', a: 'point-1', b: 'point-6', along: 'y', value: 25 },
        { type: 'distance', id: 'distance-3', a: 'point-2', b: 'point-3', along: 'y', value: 3 },
        { type: 'distance', id: 'distance-4', a: 'point-6', b: 'point-5', along: 'x', value: 3 },
      ],
    } },
    { type: 'pull', id: 'pull-1', sketch: 'sketch-1', distance: 40 },
    { type: 'hole', id: 'hole-1', on: 'pull-1.line-3', at: [[-12, 18], [12, 18]], diameter: 3.4 },
    { type: 'round', id: 'round-1', edges: [['pull-1.line-3', 'pull-1.line-4']], radius: 3 },
  ]),
  start('Gripper finger', 'A flat one. Its bottom goes on the jaw, and its right side faces the other finger', [
    { type: 'box', id: 'foot', size: [20, 16, 4], at: [0, 0, 0] },
    { type: 'box', id: 'blade', size: [8, 16, 53], at: [8, 0, 0] },
  ]),
  { name: 'Notched finger', about: 'The one that lifts the can. Change it and try yours', design: Design.parse(notched) },
  start('Wheel', 'A tyre-sized disc with a hub and five holes', [
    { type: 'cylinder', id: 'rim', diameter: 60, height: 8 },
    { type: 'cylinder', id: 'hub', diameter: 14, height: 16 },
    { type: 'hole', id: 'axle', on: 'hub.top', at: [[0, 0]], diameter: 5 },
    { type: 'hole', id: 'holes', on: 'rim.top', at: Array.from({ length: 5 }, (_, i) => [Math.cos((i * 2 * Math.PI) / 5), Math.sin((i * 2 * Math.PI) / 5)].map((v) => +(18 * v).toFixed(3))), diameter: 12 },
  ]),
  start('Gear', '20 teeth, and it meshes with any other of the same tooth size', [
    { type: 'gear', id: 'gear-1', teeth: 20, module: 1.5, width: 6, bore: 5 },
  ]),
  start('Plate', 'A flat base with a hole in each corner', [
    { type: 'box', id: 'box-1', size: [80, 60, 4] },
    { type: 'hole', id: 'hole-1', on: 'box-1.top', at: corners(34, 24), diameter: 3.4 },
  ]),
]
