export const mm = (metres: number) => {
  const v = metres * 1000
  return `${+v.toFixed(v < 10 ? 1 : 0)}`
}
export const sizeText = (extent: readonly number[]) => `${extent.map(mm).join(' × ')} mm`
export const weightText = (kg: number) => (kg < 1 ? `${+(kg * 1000).toPrecision(3)} g` : `${+kg.toPrecision(3)} kg`)
