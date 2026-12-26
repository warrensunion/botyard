import { useEffect, useState } from 'react'

interface Props {
  label: string
  value: number
  unit?: string
  min?: number
  max?: number
  step?: number
  /** Only whole numbers will do. */
  whole?: boolean
  /** Shown greyed until someone types, for a number that is only measured. */
  measured?: boolean
  focus?: boolean
  onChange: (value: number) => void
}

/** A number that takes effect as it's typed, and quietly keeps the last good one while it's half typed. */
export function NumberField({ label, value, unit = 'mm', min = -5000, max = 5000, step = 1, whole = false, measured, focus, onChange }: Props) {
  const [draft, setDraft] = useState<string | null>(null)
  useEffect(() => setDraft(null), [value])
  const typed = draft === null ? value : Number(draft.replace(',', '.'))
  const fits = (v: number) => (whole ? Number.isInteger(v) : Number.isFinite(v)) && v >= min && v <= max
  const bad = draft !== null && (draft.trim() === '' || !fits(typed))
  const nudge = (by: number) => onChange(Math.min(max, Math.max(min, +(value + by).toFixed(6))))
  return (
    <label className="number" data-measured={measured || undefined}>
      <span>{label}</span>
      <input
        inputMode="decimal" autoFocus={focus} value={draft ?? `${+value.toFixed(3)}`} aria-invalid={bad || undefined}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => {
          setDraft(e.target.value)
          const v = Number(e.target.value.replace(',', '.'))
          if (!measured && e.target.value.trim() !== '' && fits(v) && !/[.,]$/.test(e.target.value)) onChange(v)
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault()
            nudge((e.key === 'ArrowUp' ? step : -step) * (e.shiftKey ? 10 : 1))
          } else if (e.key === 'Enter') {
            if (measured && !bad) onChange(typed)
            setDraft(null)
            e.currentTarget.select()
          } else if (e.key === 'Escape') setDraft(null)
        }}
        onBlur={() => {
          if (measured && draft !== null && !bad && typed !== value) onChange(typed)
          setDraft(null)
        }}
      />
      <i>{unit}</i>
    </label>
  )
}
