# 02 Chips

The emulated Arduino takes more time than everything else put together, so it decides how big a robot can be. It's also slightly wrong in
ways that would look like bugs in someone's code.

**Your files:** `src/chips/`, `tests/chips/`.

**Starts from:** avr8js behind the `Chip` interface in `src/core/chip.ts`, a compiler that calls avr-gcc directly, and the Servo library.
`tests/servo-pulses.test.ts` and `tests/firmware/echo-timer.ino` show how to time pins.

**Build**
1. **Measure first.** Profile `scripts/speed.ts`. Write down where the time goes before you change anything.
2. **A faster core.** Try the cheap ideas first: decode the program once instead of at every instruction, and skip ahead through delay loops
   only when nothing could happen in them. Then, if it's worth it, a core of our own in TypeScript or WebAssembly. Keep avr8js as the
   reference.
3. **A referee.** Run both cores side by side on the same program and compare every register, flag and pin at each step. Use the example
   sketches and thousands of random instruction streams.
4. **Fix what avr8js gets wrong,** listed in RESEARCH.md section 3: PWM high for one count too few, interrupts entered in 2
   cycles instead of 4, wrong status flags. Check each against the ATmega328P datasheet or Microchip's instruction manual. Then add input
   capture and sleep.
5. **More libraries** in the compiler: Wire, SPI and EEPROM, which come with the Arduino core. Keep `allowed.ts` as strict as it is: sketches
   can come from an AI or a stranger.
6. **Friendlier compile errors** for the five mistakes beginners make most, keeping the compiler's own words beside them.

**Done when**
- `npm run speed` shows at least twice the "per CPU-second" figure it does now, or your results explain why that can't be done.
- The referee finds no difference over 10 million instructions, apart from the fixes you list.
- The wall stopper and brown-out examples still pass with the same `.hex` files.
- `analogWrite(128)` is high for 129 of 256 counts, as on a real Uno, or your results show the datasheet says otherwise.
