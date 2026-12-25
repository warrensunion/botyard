import { DENSITY } from '../../core/materials.ts'
import type { Material } from '../../core/format.ts'
import type { Imported } from './import.ts'
import { mm, sizeText, weightText } from './text.ts'

const PLAIN = { box: 'A plain box', cylinder: 'A plain cylinder', sphere: 'A ball', mesh: '' }

export function Facts({ part, material, pieces, onPieces }: { part: Imported; material: Material; pieces: boolean; onPieces: (on: boolean) => void }) {
  const { simple, hulls, gap, filled, blocked } = part.collision
  const notes = [...part.notes, ...(blocked ? [`It has more detail than can be followed, so some openings up to about ${mm(blocked)} mm wide are blocked. Nothing will fit through those`] : [])]
  const count = simple ? PLAIN[simple.type] : hulls.length === 1 ? 'One piece' : `${hulls.length} pieces`
  return (
    <div className="import-facts">
      <dl>
        <dt>Size</dt><dd>{sizeText(part.extent)}</dd>
        <dt>Weight</dt><dd title={DENSITY[material].note}>{weightText(part.mass.volume * DENSITY[material].value)} if solid</dd>
        <dt>Touches as</dt>
        <dd>{count}{gap > 5e-5 && `, within ${mm(gap)} mm`}{filled.length > 0 && `. ${filled.length === 1 ? 'One small hole is' : `${filled.length} small holes are`} filled in`}</dd>
      </dl>
      {!simple && hulls.length > 1 && <label className="tick"><input type="checkbox" checked={pieces} onChange={(e) => onPieces(e.target.checked)} />Show the pieces</label>}
      {notes.length > 0 && <ul className="import-notes">{notes.map((n) => <li key={n}>{n}.</li>)}</ul>}
    </div>
  )
}
