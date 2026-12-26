// What steps and faces are called on the page.
import type { Design, Step, StepType } from './design.ts'

export const KINDS: Record<StepType, string> = {
  box: 'Box', cylinder: 'Cylinder', cone: 'Cone', ball: 'Ball', gear: 'Gear', sketch: 'Sketch', pull: 'Pull', spin: 'Spin', hole: 'Hole', round: 'Rounded edge',
}
const n = (v: number) => `${+v.toFixed(2)}`
const mm = (v: number) => `${n(v)} mm`

/** "foot" for a step someone named, or "Box 2" for one that got its name by itself. */
export function titleOf(step: Step): string {
  const plain = /^([a-z]+)-(\d+)$/.exec(step.id)
  if (!plain || plain[1] !== step.type) return step.id[0]!.toUpperCase() + step.id.slice(1).replaceAll('-', ' ')
  return `${step.type === 'round' && step.shape === 'bevel' ? 'Bevelled edge' : KINDS[step.type]} ${plain[2]}`
}

export function detailOf(step: Step): string {
  switch (step.type) {
    case 'box': return step.size.map(n).join(' × ')
    case 'cylinder': return `⌀ ${n(step.diameter)} × ${n(step.height)}`
    case 'cone': return `⌀ ${n(step.bottom)} to ${n(step.top)} × ${n(step.height)}`
    case 'ball': return `⌀ ${mm(step.diameter)}`
    case 'gear': return `${step.teeth} teeth, size ${n(step.module)}`
    case 'sketch': return `${step.sketch.curves.filter((c) => !c.guide).length} lines`
    case 'pull': return step.through ? 'all the way' : mm(step.distance)
    case 'spin': return `${n(step.degrees)}°`
    case 'hole': return `⌀ ${mm(step.diameter)}${step.at.length > 1 ? `, ${step.at.length} of them` : ''}`
    case 'round': return `${mm(step.radius)}${step.edges.length > 1 ? `, ${step.edges.length} edges` : ''}`
  }
}

const FACES: Record<string, string> = { top: 'top', bottom: 'bottom', left: 'left side', right: 'right side', front: 'front', back: 'back', side: 'side', start: 'near end', end: 'far end', floor: 'bottom of the hole', wall: 'wall of the hole', bore: 'bore', teeth: 'teeth', skin: 'surface' }

/** "top of Box 1". */
export function faceText(design: Design, name: string): string {
  const [id, face] = name.split('.') as [string, string]
  const step = design.steps.find((s) => s.id === id)
  const what = FACES[face.replace(/-\d+$/, '')] ?? 'side'
  return step ? `${what} of ${titleOf(step)}` : what
}
