import type { Panel } from '../panel.ts'

export const panel: Panel = { id: 'world', title: 'World', ready: true, load: () => import('./WorldPanel.tsx') }
