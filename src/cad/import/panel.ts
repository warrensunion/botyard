import type { Panel } from '../../app/panel.ts'

export const panel: Panel = { id: 'import', title: 'Import', ready: false, load: () => import('./ImportPanel.tsx') }
