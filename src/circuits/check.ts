// Looks for wiring mistakes before anything is switched on.
import type { Assembly } from '../core/assembly.ts'

export interface WiringProblem {
  severity: 'warning' | 'fault'
  /** The pins to point at, as "instance.pin". */
  pins: string[]
  /** What is wrong and what to do about it, in one or two short sentences. */
  message: string
}

/** Finds mistakes that would damage a real robot or leave it dead. An empty list means none were found, not that there are none. */
export function checkWiring({ parts, netOf }: Assembly): WiringProblem[] {
  const problems: WiringProblem[] = []
  for (const [id, part] of parts) {
    const [plus, minus] = [netOf.get(`${id}.+`), netOf.get(`${id}.-`)]
    if (part.category === 'power' && plus && plus === minus) {
      problems.push({ severity: 'fault', pins: [`${id}.+`, `${id}.-`], message: `The ${part.name} is shorted: + and - are joined. Remove the wire that joins them.` })
    }
  }
  return problems
}
