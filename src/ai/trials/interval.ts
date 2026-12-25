/** Chance of `k` or fewer passes in `n` tries that each pass with probability `p`. */
function atMost(k: number, n: number, p: number): number {
  if (p <= 0) return 1
  if (p >= 1) return k >= n ? 1 : 0
  let log = n * Math.log1p(-p)
  let sum = Math.exp(log)
  for (let i = 1; i <= k; i++) {
    log += Math.log((n - i + 1) / i) + Math.log(p) - Math.log1p(-p)
    sum += Math.exp(log)
  }
  return Math.min(1, sum)
}

/** The exact (Clopper-Pearson) 95% interval for a pass rate, from `k` passes in `n` tries. It errs on the wide side. */
export function interval(k: number, n: number): [number, number] {
  if (n < 1 || k < 0 || k > n) throw new Error(`${k} of ${n} is not a count of passes`)
  const solve = (tooLow: (p: number) => boolean): number => {
    let [low, high] = [0, 1]
    for (let i = 0; i < 60; i++) {
      const p = (low + high) / 2
      if (tooLow(p)) low = p
      else high = p
    }
    return (low + high) / 2
  }
  return [k === 0 ? 0 : solve((p) => 1 - atMost(k - 1, n, p) < 0.025), k === n ? 1 : solve((p) => atMost(k, n, p) > 0.025)]
}

export function passRate(k: number, n: number): string {
  const [low, high] = interval(k, n)
  return `${k} of ${n} passed. The true rate is between ${(low * 100).toFixed(0)}% and ${(high * 100).toFixed(0)}%, with 95% confidence`
}
