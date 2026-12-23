// Draws each wire as a tube between the two pins it joins.
import * as THREE from 'three'
import type { Assembly } from '../../core/assembly.ts'
import { material } from './solids.ts'

interface End { body: string; point: THREE.Vector3; out: THREE.Vector3 }

/** Where a pin is on its body, and which way a wire leaves it. */
function endAt(assembly: Assembly, ref: string): End | null {
  const dot = ref.indexOf('.')
  const instance = ref.slice(0, dot)
  const pin = assembly.parts.get(instance)?.pins.find((p) => p.id === ref.slice(dot + 1))
  const body = assembly.bodies.find((b) => b.instance === instance)
  if (!pin?.pos || !body) return null
  const point = new THREE.Vector3(...pin.pos)
  // Header pins point up from a flat board. On anything else, leave by the nearest side.
  const size = new THREE.Box3()
  for (const s of body.body.shapes) {
    const half = s.type === 'box' ? new THREE.Vector3(...s.size).multiplyScalar(0.5) : new THREE.Vector3().setScalar(s.type === 'mesh' ? 0.01 : s.radius)
    const centre = new THREE.Vector3(...s.pos)
    size.expandByPoint(centre.clone().sub(half)).expandByPoint(centre.clone().add(half))
  }
  const rel = point.clone().sub(size.getCenter(new THREE.Vector3())).divide(size.getSize(new THREE.Vector3()))
  const axis = instanceIsFlat(size) ? 'z' : (['x', 'y', 'z'] as const).reduce((a, b) => (Math.abs(rel[b]) > Math.abs(rel[a]) ? b : a))
  const out = new THREE.Vector3()
  out[axis] = Math.sign(rel[axis]) || 1
  return { body: body.name, point, out }
}

const instanceIsFlat = (box: THREE.Box3) => {
  const s = box.getSize(new THREE.Vector3())
  return s.z < 0.35 * Math.min(s.x, s.y)
}

/** Wires hang on the root body, using where each pin sits before anything moves. */
export function drawWires(assembly: Assembly, bodies: Map<string, THREE.Object3D>, root: THREE.Object3D): void {
  root.updateWorldMatrix(true, true)
  const toRoot = root.matrixWorld.clone().invert()
  const place = (end: End) => {
    const m = toRoot.clone().multiply(bodies.get(end.body)!.matrixWorld)
    return { at: end.point.clone().applyMatrix4(m), out: end.out.clone().transformDirection(m) }
  }
  assembly.robot.wires.forEach((wire, i) => {
    const [a, b] = [endAt(assembly, wire.from), endAt(assembly, wire.to)]
    if (!a || !b) return
    const [from, to] = [place(a), place(b)]
    const span = from.at.distanceTo(to.at)
    // A little spread, so a bundle reads as separate wires.
    const spread = ((i * 7) % 5) / 5
    const reach = 0.012 + span * (0.22 + 0.12 * spread)
    const curve = new THREE.CubicBezierCurve3(from.at, from.at.clone().addScaledVector(from.out, reach), to.at.clone().addScaledVector(to.out, reach), to.at)
    const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 28, 0.00085, 7), material(wire.color ?? '#555a60', 'plastic'))
    tube.castShadow = true
    tube.userData.wire = wire
    root.add(tube)
    for (const end of [from, to]) {
      const plug = new THREE.Mesh(new THREE.CylinderGeometry(0.0012, 0.0012, 0.007, 8), material('#17181a', 'plastic'))
      plug.position.copy(end.at).addScaledVector(end.out, 0.003)
      plug.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), end.out)
      plug.castShadow = true
      root.add(plug)
    }
  })
}
