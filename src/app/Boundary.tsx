import { Component, type ReactNode } from 'react'

interface Props { onBroken: () => void; children: ReactNode }

/** Keeps a fault in one tab from taking the whole page, and everything on the bench, with it. */
export class Boundary extends Component<Props, { broken: boolean }> {
  override state = { broken: false }
  static getDerivedStateFromError() {
    return { broken: true }
  }
  override componentDidCatch(error: unknown) {
    console.error(error)
    this.props.onBroken()
  }
  override render() {
    if (!this.state.broken) return this.props.children
    return (
      <div className="panel-empty">
        <p role="alert">Something went wrong in this tab, and that’s our fault. The robot on the bench is fine.</p>
        <button type="button" onClick={() => this.setState({ broken: false })}>Open it again</button>
      </div>
    )
  }
}
