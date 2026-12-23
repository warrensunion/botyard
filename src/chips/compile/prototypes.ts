/**
 * Arduino sketches may call a function before it is defined. The Arduino tools allow that by
 * declaring every function up front, so this does the same. Returns the declarations.
 */
export function findPrototypes(source: string): string[] {
  // Blank out comments, strings and preprocessor lines, keeping the length the same.
  const blank = (s: string) => s.replace(/[^\n]/g, ' ')
  const code = source
    .replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/g, blank)
    .replace(/^[ \t]*#(?:\\\r?\n|[^\n])*/gm, blank)
  const found: string[] = []
  let depth = 0
  let from = 0
  for (let i = 0; i < code.length; i++) {
    const c = code[i]
    if (c === '{') {
      if (depth === 0) {
        const head = code.slice(from, i).trim().replace(/\s+/g, ' ')
        const signature = /^((?:[A-Za-z_][\w:<>]*[\s*&]+)+)([A-Za-z_]\w*)\s*\(([^()=]*)\)$/.exec(head)
        if (signature && !/\b(?:struct|class|enum|union|namespace|template|return|else)\b/.test(signature[1]!)) found.push(`${head};`)
      }
      depth++
    } else if (c === '}') {
      depth = Math.max(0, depth - 1)
      if (depth === 0) from = i + 1
    } else if (c === ';' && depth === 0) from = i + 1
  }
  return found
}
