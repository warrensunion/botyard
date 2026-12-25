/**
 * Arduino sketches may call a function before it is defined. The Arduino tools allow that by
 * declaring every function up front, so this does the same. Returns the declarations, and where the
 * first function starts. They go there, below the includes and types they may need.
 */
export function findPrototypes(source: string): { declarations: string[]; at: number } {
  // Blank out comments, strings and preprocessor lines, keeping the length the same.
  const blank = (s: string) => s.replace(/[^\n]/g, ' ')
  const code = source
    .replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/g, blank)
    .replace(/^[ \t]*#(?:\\\r?\n|[^\n])*/gm, blank)
  const declarations: string[] = []
  let at = source.length
  let depth = 0
  let from = 0
  for (let i = 0; i < code.length; i++) {
    const c = code[i]
    if (c === '{') {
      if (depth === 0) {
        const head = code.slice(from, i).trim().replace(/\s+/g, ' ')
        const signature = /^((?:[A-Za-z_][\w:<>]*[\s*&]+)+)([A-Za-z_]\w*)\s*\(([^()=]*)\)$/.exec(head)
        if (signature && !/\b(?:struct|class|enum|union|namespace|template|return|else)\b/.test(signature[1]!)) {
          if (!declarations.length) at = from + code.slice(from).search(/\S/)
          declarations.push(`${head};`)
        }
      }
      depth++
    } else if (c === '}') {
      depth = Math.max(0, depth - 1)
      if (depth === 0) from = i + 1
    } else if (c === ';' && depth === 0) from = i + 1
  }
  return { declarations, at }
}

/** The sketch with its functions declared before the first one, and line numbers unchanged. */
export function withPrototypes(source: string, fileName: string): string {
  const { declarations, at } = findPrototypes(source)
  if (!declarations.length) return source
  const line = source.slice(0, at).split('\n').length
  return `${source.slice(0, at)}\n${declarations.join('\n')}\n#line ${line} "${fileName}"\n${source.slice(at)}`
}
