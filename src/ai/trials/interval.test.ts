import { expect, it } from 'vitest'
import { interval, passRate } from './interval.ts'

it('matches published exact intervals', () => {
  // With no failures the lower end is 0.025^(1/n), which can be checked on a calculator.
  expect(interval(10, 10)).toEqual([expect.closeTo(0.025 ** (1 / 10), 6), 1])
  expect(interval(50, 50)).toEqual([expect.closeTo(0.025 ** (1 / 50), 6), 1])
  expect(interval(0, 10)).toEqual([0, expect.closeTo(1 - 0.025 ** (1 / 10), 6)])
  // Standard Clopper-Pearson table: 5 of 10 is 18.7% to 81.3%, and 45 of 50 is 78.2% to 96.7%.
  expect(interval(5, 10)).toEqual([expect.closeTo(0.187, 3), expect.closeTo(0.813, 3)])
  expect(interval(45, 50)).toEqual([expect.closeTo(0.782, 3), expect.closeTo(0.967, 3)])
})

it('says so in words, and refuses counts that make no sense', () => {
  expect(passRate(10, 10)).toBe('10 of 10 passed. The true rate is between 69% and 100%, with 95% confidence')
  expect(() => interval(3, 2)).toThrow()
  expect(() => interval(0, 0)).toThrow()
})
