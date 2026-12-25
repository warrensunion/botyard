// Writes examples/parts/sensor-bracket.step, the bracket the Import tab offers to people with no CAD file to hand.
import { writeFileSync } from 'node:fs'
import { loadKernel } from '../src/cad/kernel.ts'

const k = await loadKernel()
const box = (a: [number, number, number], b: [number, number, number]) => k.makeBoxFromCorners({ x: a[0], y: a[1], z: a[2] }, { x: b[0], y: b[1], z: b[2] })
const across = (y: number, z: number, r: number) => k.transform(k.makeCylinder(r, 10), [0, 0, 1, 17, 1, 0, 0, y, 0, 1, 0, z])
// 45 mm wide, like the HC-SR04's board. Millimetres.
const [ell] = k.getSubShapes(k.fuse(box([0, -22.5, 0], [22, 22.5, 3]), box([19, -22.5, 0], [22, 22.5, 28])), 'solid')
const corner = k.getSubShapes(ell!, 'edge').filter((e) => {
  const c = k.getLinearCenterOfMass(e)
  return Math.hypot(c.x - 19, c.y, c.z - 3) < 0.01
})
const screws = [-14, 14].map((y) => k.translate(k.makeCylinder(1.6, 5), 7, y, -1))
const bracket = k.cutAll(k.fillet(ell!, corner, 3), [...screws, across(0, 16, 5), across(-18, 24, 1.6), across(18, 24, 1.6)])
writeFileSync('examples/parts/sensor-bracket.step', k.exportStep(k.getSubShapes(bracket, 'solid')[0]!).replace(/'Open CASCADE Shape Model'/, "'sensor-bracket'"))
