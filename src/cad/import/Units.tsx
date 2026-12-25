import { useEffect, useState } from 'react'
import type { Opened } from './import.ts'
import type { Preview } from './preview.ts'
import { sizeText } from './text.ts'

const UNITS = [{ label: 'Millimetres', metres: 1e-3 }, { label: 'Centimetres', metres: 1e-2 }, { label: 'Inches', metres: 0.0254 }, { label: 'Metres', metres: 1 }]

/** Asks how big the part is, by showing it at each likely size beside something of known size. */
export function Units({ opened, preview, onChoose, onCancel }: { opened: Opened; preview: Preview; onChoose: (metres: number) => void; onCancel: () => void }) {
  const [pictures, setPictures] = useState<string[]>([])
  const [chosen, setChosen] = useState<number | null>(null)
  const longest = Math.max(...opened.extent)
  const likely = UNITS.filter((u) => longest * u.metres >= 0.002 && longest * u.metres <= 1)
  const shown = likely.length ? likely : UNITS
  useEffect(() => setPictures(preview.pictures(opened.solids, shown.map((u) => u.metres))), [opened, preview])
  return (
    <div className="import-units">
      <h2>How big is it?</h2>
      <p>The file doesn’t say its units. Pick the one that looks right beside an Arduino Uno.</p>
      <ul>
        {shown.map((u, i) => (
          <li key={u.label}>
            <button type="button" disabled={chosen !== null} onClick={() => {
              setChosen(i)
              onChoose(u.metres)
            }}>
              {pictures[i] ? <img src={pictures[i]} alt="" /> : <i />}
              <strong>{chosen === i ? 'Working…' : u.label}</strong>
              <span>{sizeText(opened.extent.map((v) => v * u.metres))}</span>
            </button>
          </li>
        ))}
      </ul>
      <div className="import-buttons"><button type="button" onClick={onCancel}>Cancel</button></div>
    </div>
  )
}
