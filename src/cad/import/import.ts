// From the bytes of a CAD file to everything a part needs: weight, balance, surface, places to fix it, and collision pieces.
import { countedWrong } from '../crossing.ts'
import { featuresOf, type Features } from '../features.ts'
import { loadKernel, massOf, meshOf, readStep, type OcctKernel, type ShapeHandle } from '../kernel.ts'
import { countSolids, fromManifold, loadManifold, thin, toManifold } from '../manifold.ts'
import { piecesOf, type Collision, type PieceOptions } from '../pieces.ts'
import { Problem } from '../problem.ts'
import { massOfMesh, type MassProperties, type TriMesh } from '../solid.ts'
import { readMesh } from './read-mesh.ts'
import { repair } from './repair.ts'

export type Kind = 'step' | 'stl' | '3mf' | 'glb'

/** What a file holds, before anyone has said how big it is. */
export interface Opened {
  kind: Kind
  solids: TriMesh[]
  /** The kernel's own answer for a STEP file, in metres. Null when it has to come from the triangles. */
  exact: MassProperties | null
  /** Null if the file doesn't say, as an STL never does. */
  metresPerUnit: number | null
  /** Width, depth and height in the file's own units. */
  extent: [number, number, number]
  notes: string[]
}

/** A part, all but its name and what it's made of. */
export interface Imported {
  /** At 1 kg/m³. */
  mass: MassProperties
  /** Metres. */
  surface: TriMesh
  extent: [number, number, number]
  features: Features
  collision: Collision
  notes: string[]
}

/** Where the two WebAssembly files are, in a browser. */
export interface Wasm { kernel?: string; manifold?: string }

export const MOST_BYTES = 50e6
const CAN_READ = 'RoboRig reads STEP, STL, 3MF and GLB files'

export function kindOf(name: string, bytes: Uint8Array): Kind {
  const start = new TextDecoder('latin1').decode(bytes.subarray(0, 2000))
  if (start.startsWith('glTF')) return 'glb'
  if (/^ISO-10303-21\s*;/.test(afterRemarks(start))) return 'step'
  const ending = /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase() ?? ''
  if (start.startsWith('PK') && ending !== 'stl') {
    if (ending === '3mf') return '3mf'
    throw new Problem(`This is a zip file. Unpack it first, then drop in the part. ${CAN_READ}`)
  }
  if (ending === 'stl') return 'stl'
  if (!bytes.length) throw new Problem('This file is empty')
  if (['step', 'stp', '3mf', 'glb'].includes(ending)) {
    throw new Problem(`This has a name ending in .${ending}, but it isn’t a ${ending === '3mf' || ending === 'glb' ? ending.toUpperCase() : 'STEP'} file inside. Export it again from your CAD program`)
  }
  throw new Problem(`${CAN_READ}. Your CAD program can export one of those`)
}

/** What's left of a STEP file after any comments at the start. */
function afterRemarks(text: string): string {
  let left = text.trimStart()
  while (left.startsWith('/*')) {
    const end = left.indexOf('*/', 2)
    left = end < 0 ? '' : left.slice(end + 2).trimStart()
  }
  return left
}

export async function openFile(name: string, bytes: Uint8Array, wasm: Wasm = {}): Promise<Opened> {
  if (bytes.length > MOST_BYTES) throw tooBig(bytes.length)
  const kind = kindOf(name, bytes)
  return kind === 'step' ? openStep(bytes, wasm) : openMesh(kind, bytes)
}

export const tooBig = (bytes: number) => new Problem(`This file is ${Math.round(bytes / 1e6)} MB, and the most RoboRig can take is ${MOST_BYTES / 1e6} MB. Export it with less detail`)

function openMesh(kind: 'stl' | '3mf' | 'glb', bytes: Uint8Array): Opened {
  const raw = readMesh(kind, bytes)
  const { solids, fixes } = repair(raw)
  return { kind, solids, exact: null, metresPerUnit: raw.metresPerUnit, extent: extentOf(solids), notes: fixes }
}

async function openStep(bytes: Uint8Array, wasm: Wasm): Promise<Opened> {
  const text = new TextDecoder().decode(bytes)
  if (!/END-ISO-10303-21\s*;/.test(text.slice(-4000))) throw new Problem('This STEP file stops partway through. Export or download it again')
  const k = await loadKernel(wasm.kernel)
  const notes: string[] = []
  let found: ReturnType<typeof readStep>
  try {
    found = readStep(k, text)
  } catch {
    throw new Problem('This STEP file is damaged, and the CAD kernel can’t read it. Export it again')
  }
  if (!found.solids.length) throw new Problem('This STEP file has surfaces but no solid, so it has no weight. Make it a solid in your CAD program, then export it again')
  if (found.sewn) notes.push('This file had loose surfaces, so they were joined into a solid')
  if (found.loose > 0) notes.push(`It also has ${found.loose === 1 ? 'one loose surface that isn’t' : `${found.loose} loose surfaces that aren’t`} part of a solid. Surfaces weigh nothing, so ${found.loose === 1 ? 'it was' : 'they were'} left out`)

  return measured(k, found.solids, notes)
}

/** Solids already in the kernel, weighed there and turned into clean triangles. */
export function measured(k: OcctKernel, found: ShapeHandle[], notes: string[] = []): Opened {
  let turned = false
  const shapes = found.map((s) => {
    if (k.getVolume(s) >= 0) return s
    turned = true
    return k.reverseShape(s)
  })
  if (turned) notes.push('The solid was inside out, so it was turned the right way')
  const shape = shapes.length === 1 ? shapes[0]! : k.makeCompound(shapes)
  const exact = massOf(k, shape)
  const box = k.getBoundingBox(shape)
  const across = Math.hypot(box.xmax - box.xmin, box.ymax - box.ymin, box.zmax - box.zmin) / 1000
  // Fine enough to look smooth and measure true, without a big part taking forever.
  const solids = shapes.flatMap((s) => repair(meshOf(k, s, Math.min(2e-4, Math.max(1e-5, across * 3e-4)), 0.2)).solids)

  const rough = solids.reduce((sum, s) => sum + massOfMesh(s).volume, 0)
  if (!(exact.volume > 0) || Math.abs(rough / exact.volume - 1) > 0.02) throw new Problem('The surfaces of this solid don’t close up properly, so its weight can’t be trusted. Check it in your CAD program')
  return { kind: 'step', solids, exact, metresPerUnit: 1, extent: extentOf(solids), notes }
}

export async function finish(opened: Opened, metresPerUnit: number, wasm: Wasm = {}, options: PieceOptions = {}): Promise<Imported> {
  const longest = Math.max(...opened.extent) * metresPerUnit
  if (longest < 5e-4) throw new Problem('This part is under half a millimetre long, which is too small to simulate. Its units may be wrong')
  if (longest > 5) throw new Problem('This part is over 5 metres long, which is too big for the bench. Its units may be wrong')

  const lib = await loadManifold(wasm.manifold)
  const notes = [...opened.notes]
  const scaled = opened.solids.map((s) => ({ positions: Float64Array.from(s.positions, (v) => v * metresPerUnit), indices: s.indices }))
  const bodies = scaled.map((s) => toManifold(lib, s))
  // The kernel has already checked a STEP file.
  const wrong = opened.exact ? 0 : Math.max(...bodies.map(countedWrong))
  if (wrong > 0.02) throw new Problem('This surface crosses itself, so there is no telling how much of it is solid. Join it into one clean solid in your CAD program')
  if (wrong > 0.001) notes.push(`Its surface crosses itself in places, so its weight may be about ${+(wrong * 100).toPrecision(1)}% out`)
  const whole = bodies.length === 1 ? bodies[0]! : lib.Manifold.union(bodies)
  const apart = bodies.reduce((sum, b) => sum + b.volume(), 0)
  const overlaps = apart > whole.volume() * 1.0001
  if (overlaps) notes.push('Some of its solids overlapped, so they were joined and the overlap counted once')
  const separate = countSolids(whole)
  if (separate > 1) notes.push(`It has ${separate} separate pieces. They will move together as one rigid part`)

  const surface = bodies.length === 1 ? scaled[0]! : fromManifold(whole)
  const mass = opened.exact && !overlaps ? opened.exact : massOfMesh(surface)
  const features = featuresOf(surface)
  // Every part is sent to the simulator and the 3D view, so a huge surface is thinned first.
  // That takes the roundness out of its holes, so those stay as they were found. A rough scan needs a lot of slack.
  const light = thin(whole, 20_000, longest * 0.05, longest * 30)
  // Thinning a huge one takes most of the time, so that is only done once.
  const collision = piecesOf(lib, whole.numTri() > 100_000 ? light : whole, features, options)
  return { mass, surface: light === whole ? surface : fromManifold(light), extent: opened.extent.map((v) => v * metresPerUnit) as [number, number, number], features: light === whole ? features : { ...featuresOf(fromManifold(light)), holes: features.holes }, collision, notes }
}

function extentOf(solids: readonly TriMesh[]): [number, number, number] {
  const lo = [Infinity, Infinity, Infinity]
  const hi = [-Infinity, -Infinity, -Infinity]
  for (const { positions } of solids) for (let i = 0; i < positions.length; i++) {
    lo[i % 3] = Math.min(lo[i % 3]!, positions[i]!)
    hi[i % 3] = Math.max(hi[i % 3]!, positions[i]!)
  }
  return [hi[0]! - lo[0]!, hi[1]! - lo[1]!, hi[2]! - lo[2]!]
}
