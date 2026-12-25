import { describe, expect, it } from 'vitest'
import { filesOpened, readsFiles, refuse } from './allowed.ts'

describe('what a sketch may ask of the compiler', () => {
  it.each([
    ['#include <Servo.h>  // the library'],
    ['#include "Wire.h"'],
    ['#include <avr/pgmspace.h>'],
    ['asm volatile("nop\\n\\t" "nop");'],
    ['asm("lds %0, %1" : "=r"(x) : "i"(y));'],
    ['#define TWICE(x) \\\n  { x; x; }'],
    ['int section(int a) { return a; }'],
    ['const char *path = "C:/not/an/include.txt";'],
  ])('allows %j', (sketch) => expect(refuse(sketch)).toBeNull())

  it.each([
    ['a path', '#include "C:/secret.txt"'],
    ['a path from the root', '#include </etc/passwd>'],
    ['a path upwards', '#include "../../x.h"'],
    ['a hidden path upwards', '#include "avr/../../x.h"'],
    ['a name from a macro', '#define F "C:/secret.txt"\n#include F'],
    ['a split line', '#inc\\\nlude "C:/secret.txt"'],
    ['a split line with spaces after the backslash', '#inc\\  \nlude "C:/secret.txt"'],
    ['a comment in the way', '# /* \n */ include "C:/secret.txt"'],
    ['a comment before the name', '#include /* */ "C:/secret.txt"'],
    ['another spelling of #', '%:include "C:/secret.txt"'],
    ['import', '#import "C:/secret.txt"'],
    ['a check for a file', '#if __has_include("C:/secret.txt")\n#endif'],
    ['a renamed line, which errors would quote', '#line 1 "C:/secret.txt"'],
    ['a renamed line, short form', '# 1 "C:/secret.txt"'],
    ['assembly that reads a file', 'asm(".incbin \\"C:/secret.txt\\"");'],
    ['assembly in pieces', 'asm(".inc" "bin \\"x\\"");'],
    ['assembly spelled in codes', 'asm("\\x2eincbin");'],
    ['assembly from a macro', '#define S ".incbin"\nasm("nop\\n" S);'],
    ['joined names', '#define J(a, b) a##b\nJ(as, m)(".incbin");'],
    ['a section name that carries assembly', '__attribute__((section("a\\n.incbin \\"x\\""))) int x;'],
  ])('refuses %s', (_name, sketch) => expect(refuse(sketch)).not.toBeNull())

  it('names the line as the person sees it', () => {
    expect(refuse('int a;\n#define X \\\n  1\n#include "C:/x"\n')?.line).toBe(4)
  })
})

describe('what the compiler made of it', () => {
  it.each(['\t.incbin "x"', 'a: .INCLUDE "x"', 'nop $ .incbin "x"', '\t.macro m', '\t.irpc c, abc', '\t.rept 2', '\t.mri 1', '\t.string ".incbin"'])('refuses %j', (line) => expect(readsFiles(`\t.text\n${line}\n`)).toMatch(/^\.[a-z]+$/))
  it('allows what it normally writes', () => expect(readsFiles('\t.section\t.text.setup,"ax",@progbits\n.global\tsetup\n\t.type\tsetup, @function\nsetup:\n\tldi r24,lo8(.LC0)\n\t.string\t"include"\n')).toBeNull())
  it('lists the files it opened', () => {
    expect(filesOpened('# 1 "sketch.cpp"\n# 1 "<built-in>"\n# 1 "<command-line>"\n# 1 "C:\\\\a\\\\b.h" 1 3 4\nint x;\n# 2 "sketch.cpp" 2\n')).toEqual(['sketch.cpp', 'C:\\a\\b.h'])
  })
})
