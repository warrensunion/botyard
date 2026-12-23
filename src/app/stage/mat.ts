// The floor: a cutting mat printed with a centimetre grid, lying on a pale bench. The print is to
// scale, so distances can be read off it.
import * as THREE from 'three'

const GREEN = '#1f5b50'
const LINE = '163, 214, 196'

/** One 10 cm square, repeated across the mat. */
function gridTexture(anisotropy: number): THREE.Texture {
  const size = 1024
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const g = canvas.getContext('2d')!
  g.fillStyle = GREEN
  g.fillRect(0, 0, size, size)
  const line = (at: number, width: number, alpha: number) => {
    g.fillStyle = `rgba(${LINE}, ${alpha})`
    // Lines on the tile's edge are split between neighbours.
    for (const p of at === 0 ? [0, size] : [at]) {
      g.fillRect(p - width / 2, 0, width, size)
      g.fillRect(0, p - width / 2, size, width)
    }
  }
  for (let i = 1; i < 10; i++) line((i * size) / 10, 3, i === 5 ? 0.3 : 0.13)
  line(0, 9, 0.55)
  const texture = new THREE.CanvasTexture(canvas)
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = anisotropy
  return texture
}

/** Distance marks every 10 cm, printed along the mat's near edge. */
function ruler(length: number, anisotropy: number): THREE.Mesh {
  const height = 0.05
  const scale = 1600
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(length * scale)
  canvas.height = height * scale
  const g = canvas.getContext('2d')!
  g.fillStyle = `rgba(${LINE}, 0.95)`
  g.font = `600 ${0.017 * scale}px "Martian Mono Variable", monospace`
  g.textAlign = 'center'
  g.textBaseline = 'top'
  for (let cm = 0; cm <= Math.round(length * 100) - 10; cm++) {
    const x = (cm / 100 + 0.05) * scale
    const tall = cm % 10 === 0 ? 0.016 : cm % 5 === 0 ? 0.011 : 0.006
    g.fillRect(x - 1.5, 0, 3, tall * scale)
    if (cm % 10 === 0) g.fillText(String(cm), x, 0.022 * scale)
  }
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = anisotropy
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(length, height), new THREE.MeshStandardMaterial({ map: texture, transparent: true, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -2 }))
  mesh.receiveShadow = true
  return mesh
}

export function cuttingMat(anisotropy: number): THREE.Group {
  const group = new THREE.Group()
  const [x0, x1, half] = [-0.4, 2.1, 0.6]
  const r = 0.03
  const outline = new THREE.Shape()
  outline.moveTo(x0 + r, -half)
  outline.lineTo(x1 - r, -half)
  outline.absarc(x1 - r, -half + r, r, -Math.PI / 2, 0, false)
  outline.lineTo(x1, half - r)
  outline.absarc(x1 - r, half - r, r, 0, Math.PI / 2, false)
  outline.lineTo(x0 + r, half)
  outline.absarc(x0 + r, half - r, r, Math.PI / 2, Math.PI, false)
  outline.lineTo(x0, -half + r)
  outline.absarc(x0 + r, -half + r, r, Math.PI, Math.PI * 1.5, false)
  // Shape geometry uses metres as texture coordinates. Ten tiles per metre makes each one 10 cm.
  const texture = gridTexture(anisotropy)
  texture.repeat.set(10, 10)
  const mat = new THREE.Mesh(new THREE.ShapeGeometry(outline, 12), new THREE.MeshStandardMaterial({ map: texture, roughness: 0.88 }))
  mat.receiveShadow = true
  group.add(mat)

  const scale = ruler(2.05, anisotropy)
  scale.position.set(2.05 / 2 - 0.05, -0.375, 0.0002)
  group.add(scale)

  // Only the shadow is drawn, so the bench is exactly the page's own colour.
  const bench = new THREE.Mesh(new THREE.CircleGeometry(12, 48), new THREE.ShadowMaterial({ opacity: 0.16 }))
  bench.position.z = -0.002
  bench.receiveShadow = true
  group.add(bench)
  return group
}
