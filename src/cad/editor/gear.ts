// The outline of a real gear. Its teeth are involutes, the curve that lets two gears turn at a steady ratio.
import type { Point } from './design.ts'

/** The standard for nearly every hobby gear. */
const PRESSURE = (20 * Math.PI) / 180
/** How much thinner each tooth is than half the pitch, in millimetres, so two gears turn without jamming. */
export const PLAY = 0.1
/** Under this many teeth, the tooth of the other gear digs into the root unless the root is cut away. */
export const FEWEST = 17

export interface GearSize { teeth: number; module: number }
export interface GearCircles { pitch: number; base: number; tip: number; root: number }

/** Radii in millimetres. Two gears of one module mesh when their pitch circles touch. */
export function circlesOf({ teeth, module }: GearSize): GearCircles {
  const pitch = (teeth * module) / 2
  return { pitch, base: pitch * Math.cos(PRESSURE), tip: pitch + module, root: pitch - 1.25 * module }
}

const polar = (r: number, a: number): Point => [r * Math.cos(a), r * Math.sin(a)]

/**
 * One tooth, lying along the x axis: where its lower flank starts at the root, then points up the involute to the tip.
 * The other flank is its mirror image.
 */
export function flankOf(size: GearSize, points = 12): Point[] {
  const { pitch, base, tip, root } = circlesOf(size)
  /** How far round from its foot an involute has gone by radius r. */
  const turned = (r: number) => {
    const t = Math.sqrt(Math.max(0, (r / base) ** 2 - 1))
    return t - Math.atan(t)
  }
  const half = (Math.PI * size.module / 2 - PLAY) / 2 / pitch + turned(pitch)
  const from = Math.max(base, root)
  const flank = Array.from({ length: points }, (_, i) => {
    // Closer together near the foot, where it bends most.
    const r = from + (tip - from) * (i / (points - 1)) ** 2
    return polar(r, turned(r) - half)
  })
  return root < base ? [polar(root, -half), ...flank] : flank
}

/** The whole outline as short straight lines, for checking how two gears turn together. */
export function gearOutline(size: GearSize, points = 24): Point[] {
  const flank = flankOf(size, points)
  const tooth = [...flank, ...flank.map(([x, y]): Point => [x, -y]).reverse()]
  return Array.from({ length: size.teeth }, (_, i) => (2 * Math.PI * i) / size.teeth).flatMap((a) => tooth.map(([x, y]): Point => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)]))
}
