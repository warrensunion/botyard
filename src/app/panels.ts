import { panel as ai } from '../ai/chat/panel.ts'
import { panel as shapes } from '../cad/editor/panel.ts'
import { panel as imports } from '../cad/import/panel.ts'
import { panel as world } from './world/panel.ts'

const all = [imports, shapes, world, ai]
export const PANELS = new URLSearchParams(location.search).has('panels') ? all : all.filter((p) => p.ready)
