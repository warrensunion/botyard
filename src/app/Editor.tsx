import { cpp } from '@codemirror/lang-cpp'
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language'
import { lintGutter, setDiagnostics } from '@codemirror/lint'
import { EditorState } from '@codemirror/state'
import { EditorView, keymap } from '@codemirror/view'
import { tags as t } from '@lezer/highlight'
import { basicSetup } from 'codemirror'
import { useEffect, useRef } from 'react'
import type { Diagnostic } from '../chips/compile/compile.ts'

const colours = syntaxHighlighting(HighlightStyle.define([
  { tag: [t.keyword, t.controlKeyword, t.modifier, t.typeName, t.standard(t.typeName)], color: '#1f6f60', fontWeight: '600' },
  { tag: [t.number, t.bool, t.null], color: '#a8480f' },
  { tag: [t.string, t.character], color: '#2a62a3' },
  { tag: [t.comment], color: '#6d7a77' },
  { tag: [t.function(t.variableName), t.function(t.definition(t.variableName))], color: '#6d4aa3' },
  { tag: [t.processingInstruction, t.meta], color: '#8a5a12' },
]))

const look = EditorView.theme({
  '&': { height: '100%', fontSize: '12px', backgroundColor: 'transparent' },
  '.cm-scroller': { fontFamily: 'var(--mono)', lineHeight: '1.7', fontVariationSettings: '"wdth" 75' },
  '.cm-gutters': { backgroundColor: 'transparent', border: 'none', color: '#98a3a0' },
  '.cm-activeLine, .cm-activeLineGutter': { backgroundColor: 'rgba(31, 91, 80, 0.06)' },
  '&.cm-focused': { outline: 'none' },
  '.cm-content': { paddingBlock: '10px' },
})

export function Editor({ text, diagnostics, onChange, onUpload }: { text: string; diagnostics: Diagnostic[]; onChange: (text: string) => void; onUpload: () => void }) {
  const host = useRef<HTMLDivElement>(null)
  const view = useRef<EditorView | null>(null)
  const latest = useRef({ onChange, onUpload })
  latest.current = { onChange, onUpload }

  useEffect(() => {
    const upload = () => {
      latest.current.onUpload()
      return true
    }
    const v = (view.current = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: text,
        extensions: [
          keymap.of([{ key: 'Mod-Enter', run: upload }, { key: 'Mod-s', run: upload }]),
          basicSetup, EditorView.lineWrapping, cpp(), colours, look, lintGutter(),
          EditorView.contentAttributes.of({ 'aria-label': 'Arduino sketch' }),
          EditorView.updateListener.of((u) => u.docChanged && latest.current.onChange(u.state.doc.toString())),
        ],
      }),
    }))
    return () => v.destroy()
    // The editor owns its text after this; the next effect handles changes from outside.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    const v = view.current!
    if (v.state.doc.toString() !== text) v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: text }, scrollIntoView: true })
  }, [text])

  useEffect(() => {
    const v = view.current!
    const { doc } = v.state
    const marks = diagnostics.filter((d) => d.line !== null).map((d) => {
      const line = doc.line(Math.min(d.line!, doc.lines))
      const from = Math.min(line.to, line.from + Math.max(0, (d.column ?? 1) - 1))
      const word = /^\w+/.exec(doc.sliceString(from, line.to))?.[0].length ?? 0
      return { from, to: Math.min(line.to, from + word), severity: 'error' as const, message: d.message }
    })
    v.dispatch(setDiagnostics(v.state, marks))
    if (marks[0]) v.dispatch({ effects: EditorView.scrollIntoView(marks[0].from, { y: 'center' }) })
  }, [diagnostics])

  return <div className="editor" ref={host} />
}
