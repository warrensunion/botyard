// Turns the shapes in part files into meshes.
import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Shape } from '../../core/format.ts'

const materials = new Map<string, THREE.Material>()

export function material(color: string, finish: Shape['finish']): THREE.Material {
  const key = `${color} ${finish}`
  let m = materials.get(key)
  if (m) return m
  if (finish === 'acrylic') {
    m = new THREE.MeshPhysicalMaterial({ color, roughness: 0.08, transparent: true, opacity: 0.42, clearcoat: 1, side: THREE.DoubleSide, depthWrite: false })
  } else {
    const look = { plastic: [0.5, 0], metal: [0.32, 0.85], rubber: [0.92, 0], pcb: [0.38, 0.05] }[finish]
    m = new THREE.MeshStandardMaterial({ color, roughness: look[0]!, metalness: look[1]! })
  }
  materials.set(key, m)
  return m
}

/** A cylinder along z with softened rims, so edges catch the light. */
function cylinder(radius: number, length: number): THREE.BufferGeometry {
  const bevel = Math.min(0.0012, radius * 0.2, length * 0.2)
  const h = length / 2
  const profile = [[0, -h], [radius - bevel, -h], [radius, -h + bevel], [radius, h - bevel], [radius - bevel, h], [0, h]].map(([x, y]) => new THREE.Vector2(x, y))
  const lathe = new THREE.LatheGeometry(profile, radius > 0.01 ? 48 : 24)
  lathe.rotateX(Math.PI / 2)
  return toCreasedNormals(lathe, 0.6)
}

export function solid(shape: Shape): THREE.Mesh | null {
  let geometry: THREE.BufferGeometry
  if (shape.type === 'box') {
    const [x, y, z] = shape.size
    geometry = new RoundedBoxGeometry(x, y, z, 2, Math.min(0.0012, Math.min(x, y, z) * 0.3))
  } else if (shape.type === 'cylinder') geometry = cylinder(shape.radius, shape.length)
  else if (shape.type === 'sphere') geometry = new THREE.SphereGeometry(shape.radius, 32, 20)
  else return null
  const mesh = new THREE.Mesh(geometry, material(shape.color, shape.finish))
  mesh.position.set(...shape.pos)
  mesh.quaternion.set(shape.quat[1], shape.quat[2], shape.quat[3], shape.quat[0])
  mesh.castShadow = shape.finish !== 'acrylic'
  mesh.receiveShadow = true
  return mesh
}
