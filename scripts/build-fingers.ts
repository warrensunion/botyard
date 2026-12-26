// Builds the shipped gripper fingers from their design. Run after changing it: node scripts/build-fingers.ts
import { readFileSync, writeFileSync } from 'node:fs'
import { Design } from '../src/cad/editor/design.ts'
import { fingersFrom } from '../src/cad/editor/shipped.ts'

const design = Design.parse(JSON.parse(readFileSync('parts/finger-notched/design.json', 'utf8')))
for (const part of await fingersFrom(design)) {
  const text = `${JSON.stringify(part, null, 2)}\n`
  writeFileSync(`parts/${part.id}/part.json`, text)
  console.log(`${part.id}: ${(part.bodies[0]!.mass.value * 1000).toFixed(1)} g, ${part.bodies[0]!.shapes[0]!.type}, ${text.length} bytes`)
}
