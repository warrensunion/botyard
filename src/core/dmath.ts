// exp, log, sin and cos built only from + − × ÷. Browsers may round Math.exp and friends
// differently, which would break "same seed, same result". These give the same bits everywhere.
const LN2 = 0.6931471805599453
const HALF_PI = Math.PI / 2

function scale(x: number, power: number): number {
  let f = power < 0 ? 0.5 : 2
  for (let n = Math.abs(power); n > 0; n >>= 1) {
    if (n & 1) x *= f
    f *= f
  }
  return x
}

export function exp(x: number): number {
  if (x < -700) return 0
  if (x > 700) return Infinity
  const k = Math.round(x / LN2)
  const r = x - k * LN2
  let sum = 1
  for (let n = 16; n > 0; n--) sum = 1 + (sum * r) / n
  return scale(sum, k)
}

export function log(x: number): number {
  if (!(x > 0)) return x === 0 ? -Infinity : NaN
  let k = 0
  while (x > 1.5) { x /= 2; k++ }
  while (x < 0.75) { x *= 2; k-- }
  const t = (x - 1) / (x + 1)
  const t2 = t * t
  let sum = 0
  for (let n = 31; n > 0; n -= 2) sum = sum * t2 + 1 / n
  return 2 * t * sum + k * LN2
}

export function sin(x: number): number {
  const q = Math.round(x / HALF_PI)
  const r = x - q * HALF_PI
  const quadrant = ((q % 4) + 4) % 4
  const value = quadrant % 2 === 0 ? odd(r) : even(r)
  return quadrant < 2 ? value : -value
}

export const cos = (x: number): number => sin(x + HALF_PI)

function odd(r: number): number {
  let sum = 1
  for (let n = 19; n > 1; n -= 2) sum = 1 - (sum * r * r) / (n * (n - 1))
  return r * sum
}

function even(r: number): number {
  let sum = 1
  for (let n = 20; n > 0; n -= 2) sum = 1 - (sum * r * r) / (n * (n - 1))
  return sum
}
