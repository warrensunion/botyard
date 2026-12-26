import { useEffect, useState } from 'react'

interface Props { label: string; ask: string; about: string; className?: string; onSure: () => void }

/** A button for something there's no way back from. The first click asks, in the same place, and the second does it. */
export function Sure({ label, ask, about, className = 'plain', onSure }: Props) {
  const [sure, setSure] = useState(false)
  useEffect(() => {
    if (!sure) return
    const id = setTimeout(() => setSure(false), 4000)
    return () => clearTimeout(id)
  }, [sure])
  return <button type="button" className={sure ? 'sure' : className} aria-label={sure ? `${about}, for good` : about} onClick={() => (sure ? (setSure(false), onSure()) : setSure(true))}>{sure ? ask : label}</button>
}
