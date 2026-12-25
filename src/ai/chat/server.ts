import type { Plugin } from 'vite'

/** The local side of the AI panel. It answers nothing yet, and must never call a paid model without being switched on by hand. */
export function chatServer(): Plugin {
  return { name: 'botyard-chat' }
}
