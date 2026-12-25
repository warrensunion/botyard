// What a sketch may ask of the compiler. Sketches can come from an AI or a stranger, and a C++ compiler
// will happily read any file on this computer into the program or into an error message.

export interface Refusal { line: number; message: string }

const HEADER = /^\s*[<"](?!\/)(?!.*\.\.)[\w./-]+[>"]/
/** Assembly made only of plain text can't contain a directive, since those start with a dot. */
const PLAIN_ASM = /^\s*(?:(?:volatile|__volatile__|goto)\s*)*\(\s*(?:"(?:[^"\\.\n]|\\[nt])*"\s*)+[:)]/
const PLAIN_SECTION = /^\s*\(\s*"[\w.]+"\s*\)/

/** Assembler directives that read a file, or that could spell the name of one that does. */
const READS_FILES = /\.(?:incbin|include|macro|altmacro|irpc?|irepc?|rept?|mri)\b/i

/**
 * The word in this assembly, written by the compiler from a sketch, that could make it read a file, or null. This is the check that counts: macros and
 * attributes can put text here that `refuse` never sees in the sketch. It looks inside strings and comments too, so nothing can
 * hide in one. The cost is that a sketch can't print ".include" either.
 */
export const readsFiles = (assembly: string): string | null => READS_FILES.exec(assembly)?.[0].toLowerCase() ?? null

/** Every file the preprocessor opened, from its own output. */
export function filesOpened(preprocessed: string): string[] {
  const names = [...preprocessed.matchAll(/^# \d+ "((?:[^"\\]|\\.)*)"/gm)].map((m) => m[1]!.replace(/\\(.)/g, '$1'))
  return [...new Set(names)].filter((name) => !/^<[\w -]+>$/.test(name))
}

/**
 * The first thing in a sketch that could make the compiler read a file other than an Arduino header, or null.
 * It doesn't try to skip comments or strings, because being wrong about where one ends would open a hole.
 */
export function refuse(source: string): Refusal | null {
  // A backslash at the end of a line joins it to the next, before anything else is looked at. Line numbers still count the original.
  const lineOf: number[] = []
  let code = ''
  let line = 1
  for (let i = 0; i < source.length; i++) {
    const splice = source[i] === '\\' ? /^\\[ \t\v\f\r]*\n/.exec(source.slice(i, i + 200)) : null
    if (splice) {
      i += splice[0].length - 1
      line++
      continue
    }
    code += source[i]
    lineOf.push(line)
    if (source[i] === '\n') line++
  }
  const at = (index: number, message: string): Refusal => ({ line: lineOf[index] ?? line, message })
  const bad = (pattern: RegExp, message: string, fine?: (rest: string) => boolean): Refusal | null => {
    for (const m of code.matchAll(pattern)) if (!fine?.(code.slice(m.index + m[0].length))) return at(m.index, message)
    return null
  }
  const problems = [
    bad(/\0/g, 'The sketch has a blank (zero) character in it'),
    bad(/(?:#|%:)(?:\s|\/\*[\s\S]*?\*\/)*(?:include_next|include|import)\b/g, 'Sketches can only include Arduino headers by name, not files by path', (rest) => HEADER.test(rest.split('\n')[0]!)),
    bad(/\b__has_include/g, "Sketches can't check for files"),
    bad(/(?:#|%:)(?:\s|\/\*[\s\S]*?\*\/)*(?:line\b|\d)/g, "Sketches can't use #line"),
    // Joining names could spell any of the words looked for here.
    bad(/##|%:%:|\?\?[=/]/g, "Sketches can't use ## to join names here"),
    bad(/\b(?:__asm__|__asm|asm)\b/g, 'Assembly in a sketch has to be plain instructions, with no directives', (rest) => PLAIN_ASM.test(rest)),
    /__attribute|\[\[/.test(code) ? bad(/\b(?:__section__|section)\b/g, 'A section needs a plain name', (rest) => PLAIN_SECTION.test(rest)) : null,
  ]
  return problems.filter((p) => p !== null).sort((a, b) => a.line - b.line)[0] ?? null
}
