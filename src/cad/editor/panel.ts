import type { Panel } from '../../app/panel.ts'

export const panel: Panel = { id: 'shapes', title: 'Shapes', ready: true, load: () => import('./ShapesPanel.tsx') }
