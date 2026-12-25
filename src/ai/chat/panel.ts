import type { Panel } from '../../app/panel.ts'

export const panel: Panel = { id: 'ai', title: 'AI', ready: false, load: () => import('./ChatPanel.tsx') }
