import type { PartLibrary } from '../core/assembly.ts'
import type { Quantity, RobotFile } from '../core/format.ts'

const words = (name: string) => name.replace(/([A-Z])/g, ' $1').toLowerCase().replace(/^./, (c) => c.toUpperCase())

/** Swaps that keep the same pins and mount. */
const BATTERIES = ['battery-2s-18650', 'battery-4xaa', 'battery-4xaa-used']

export function PartCard({ robot, library, instance, onSwap, onClose }: { robot: RobotFile; library: PartLibrary; instance: string; onSwap: (part: string) => void; onClose: () => void }) {
  const entry = robot.parts[instance]
  const part = entry && library.get(entry.part)
  if (!part) return null
  const mass = part.bodies.reduce((sum, b) => sum + b.mass.value, 0)
  const rows: [string, Quantity][] = Object.entries(part.model?.params ?? {})
  return (
    <aside className="card part-card" aria-label={part.name}>
      <header>
        <h2>{entry.label ?? part.name}</h2>
        <button type="button" className="plain" onClick={onClose} aria-label="Close">×</button>
      </header>
      {entry.label && <p className="part-name">{part.name}</p>}
      <p>{part.summary}</p>
      {part.category === 'power' && (
        <label className="swap">
          Fit another battery
          <select value={part.id} onChange={(e) => onSwap(e.target.value)}>
            {BATTERIES.map((id) => <option key={id} value={id}>{library.get(id)!.name}</option>)}
          </select>
        </label>
      )}
      <table>
        <tbody>
          <tr><th scope="row">Mass</th><td>{(mass * 1000).toFixed(mass < 0.01 ? 1 : 0)} g</td><td /></tr>
          {rows.map(([name, q]) => {
            const source = part.sources[q.source]
            return (
              <tr key={name} title={q.note}>
                <th scope="row">{words(name)}</th>
                <td>{q.as ?? +q.value.toPrecision(4)}</td>
                <td>{source ? <a href={source.url} target="_blank" rel="noreferrer" title={source.title}>source</a> : <span className="estimate">{q.source}</span>}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </aside>
  )
}
