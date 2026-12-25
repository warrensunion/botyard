# Decisions

Newest first. Each says what we chose, why, and what would change our mind.

## December 24, 2026

- **A mesh's collision points live in the part file.** Physics, tests and the AI's tools then need no file loading. It costs up to about
  40 KB a part. Change if parts often need more than 32 pieces.
- **Friction comes from pairs of materials** for anything that holds things. MuJoCo's default takes the grippier side, which would let
  a slick jaw grip like rubber. Unknown pairs get 0.3, low on purpose.
- **Each job registers parts in its own set.** One shared list would conflict in every merge.
- **occt-wasm is called directly.** It loads in about 2 s in Node and matched a hand calculation to nine digits, with inertia signs the
  same way round as MuJoCo's. Replicad stays the fallback, since occt-wasm is close to a one-person project.
- **Swarm jobs get their own git worktrees,** inside `.claude/worktrees/`. They borrow the main folder's installed packages and Arduino
  compiler, so each costs only its source files.

- **Sketches can't use `##`, `#line`, assembly directives or includes by path.** Each could make the compiler read any file on this
  computer into the program or an error message, and sketches can come from an AI. Real sketches almost never need them.
- **When only one surface names a material, the object being touched decides the friction.** MuJoCo would take the grippier side.
- **The Uno's regulator stops at 1.5 A,** the typical figure in its datasheet. Real ones range from 1.0 to 2.2 A.

## December 23, 2026

- **We solve motor current ourselves** and give MuJoCo the torque. Its own DC motor gets the stall current of a geared motor wrong, so a
  battery would never sag.
- **Gear losses are judged on current averaged over 10 ms.** Within one PWM pulse the current reverses, but the rotor smooths that out
  before the gears feel it. Judging each pulse made a half-speed motor run 40% slow.
- **Our own circuit solver, not SPICE.** Every part we need is a resistor, source, switch, diode, coil or capacitor, and we need the
  answer at an exact chip cycle.
- **Time counts chip cycles.** Fractions of a second drift, and 1 ms is exactly 16,000 cycles.
- **Our own `exp`, `log`, `sin` and `cos`.** Browsers are allowed to round them differently, which would break "same seed, same result".
- **avr-gcc is called directly.** arduino-cli gives the same bytes but took 30 to 42 s per sketch here.
- **Arduino core 1.8.6, not 1.8.8.** It's the version the in-browser compiler for the public demo is tested against, so a sketch will
  behave the same in both places.
- **Plain three.js, not React Three Fiber.** The scene is one component that draws poses from a worker, so React would only add work
  per frame.
- **Exact versions** for MuJoCo, avr8js, occt-wasm, planegcs, manifold and the MCP server. MuJoCo had breaking changes in each of its
  last three releases.
