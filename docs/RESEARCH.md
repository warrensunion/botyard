# Research

What we looked up before designing RoboRig, and what it changed. Read on December 22, 2026, unless a line says
otherwise.

Eight agents each took a topic and read primary sources. Two more then tried to disprove the 72 claims the design leans
on most. 62 held up and 10 were partly wrong. Those 10 are corrected here and marked **Corrected**. Numbers marked
*calculated* are arithmetic, not measurements. [What we still don't know](#what-we-still-dont-know) is at the end.

## What it changed

1. **The headline.** The brief says nobody combines all four of our ideas. [FloMotion](https://flomotion.app/licenses/)
   comes close, so that claim would be disproved in a minute. What we found in no general tool is the full electrical
   path in both directions: a loaded motor pulls the battery down until the chip resets. Friction-only gripping is
   rare too. Lead with those. The brown-out example already shows the first one.
2. **We solve motor current ourselves.** MuJoCo has a DC motor, but it makes a 1:48 gearmotor stall at 0.34 A when a
   real one was measured at 1.5 A, so the battery would never sag.
3. **Gripping creeps, by design.** MuJoCo's friction never fully sticks, and squeezing harder doesn't help. The fix is
   in the contact settings, plus a test that limits the creep.
4. **One CAD kernel, `occt-wasm`,** loaded only when someone opens the editor or imports a STEP file.
5. **The AI gets nine small tools,** and none that can change a task, a part or the goal checker.

## 1. Tools that already exist

| Tool | Emulated chip | Electrical path to motion | Contact physics | AI tests its work | CAD parts |
|---|---|---|---|---|---|
| **FloMotion** | Yes | Partial. The circuit and robot scenes look separate | MuJoCo | Yes | STEP |
| **Velxio** | Yes | One way: a motor's drive and speed go out, no load comes back | None, simple motion | Yes, paid | None found |
| **mujoco-renode-twin** | Yes, STM32 | Mostly. Battery sag is listed as future work | MuJoCo | No | One fixed robot |
| **Proteus turtles** | Yes, AVR | Yes, says the vendor | A flat picture map | None found | None found |
| **Wokwi** | Yes | No DC motor | No | Experimental | No |

- **FloMotion is the closest.** A [December 16 tutorial](https://flomotion.app/article/line-following-robot) builds an
  Uno, a TB6612 and two motors running compiled code on an emulated chip, much like our milestone 1. In its robot scene,
  [a script the AI writes](https://flomotion.app/guide/firmware) turns pin signals into joint targets. Its boards get 5 V
  [as if from USB](https://flomotion.app/article/firmware-simulation), so firmware can't brown out. We read its public
  pages and didn't test the product.
- **Velxio** added [3D Worlds](https://velxio.dev/docs/worlds/overview/). By
  [its own account](https://github.com/velxio/velxio_blog/blob/HEAD/src/data/blog/en/build-your-own-3d-world.md), wheels
  don't slip and the arm can't carry things. **Corrected:** a World gets a motor's speed as well as its drive, and can
  press buttons as well as write sensors.
- **Both could close the gap quickly.** FloMotion already has battery resistance in a separate circuit simulator.
- **Ideas worth learning from:** chip speed against real time always visible, tapping a wire to graph it, parts that glow
  when overloaded, a wiring check before the run, single-stepping code while the robot moves, and "undo this turn" for
  the AI.
- **Code we can use:** avr8js, rp2040js and @wokwi/elements are MIT. **Never copy** Velxio or SimulIDE-dev (AGPL), or
  simavr (GPL-3).

## 2. MuJoCo in the browser

- `@mujoco/mujoco` 4.2.0 is official and Apache-2.0, about 1.5 MB compressed. Its default build is single-threaded and
  needs no special headers. Only `/mt` does.
- **It changes fast:** 18 releases since March, with breaking changes in 4.0, 4.1 and 4.2. Pin the exact version.
- **Traps in 4.2.0:**
  - A plain `Float64Array` passed as an out parameter [overwrites its memory](https://github.com/google-deepmind/mujoco/issues/3067).
    Use `new mj.DoubleBuffer(n)`.
  - When its memory grows, every array you kept a reference to goes empty. This hit us: two simulations side by side gave
    silent NaN until we fixed it.
  - `data.contact` copies everything on each read. Read it once per step, then delete it.
  - **Corrected:** when a simulation blows up, the warning message is lost but `data.warning` still counts it, and MuJoCo
    quietly resets the robot to its start. We turn that reset off and check the count.
- **Repeatability:** promised only for one version on one kind of processor. Our own code is the bigger risk, because
  browsers may round `Math.exp` and `Math.sin` differently. That's why `src/core/dmath.ts` exists.
- **Rapier 0.21** is the fallback. Its `-deterministic` build promises the same results everywhere. Its JavaScript version
  has no setting for the friction model, and its defaults suit metre-sized objects.

## 3. Emulating chips and compiling

- **avr8js 0.21.1** runs the Uno. Pin changes arrive as they happen, so they can be stamped to within a few cycles, and
  sensor edges can be scheduled at an exact cycle.
- **Its known gaps:** no brown-out, a reset that leaves the peripherals alone, PWM high for OCR/256 of the time instead
  of (OCR+1)/256, interrupts entered in 2 cycles instead of 4, no input capture or sleep, and
  [some wrong status flags](https://github.com/wokwi/avr8js/issues/186).
- **The Uno resets below 2.7 V** (2.5 to 2.9 V), set by its fuse byte `0xFD`.
- **PWM is slow next to a physics step:** 977 Hz on pins 5 and 6, 490 Hz on 3, 9, 10 and 11. Reading a pin once per
  millisecond can't recover the duty cycle, so the circuit has to follow every edge.
- **Corrected:** exchanging pin edges once per 1 ms step was a guess, not a fact. We went finer: the circuit catches up at
  every pin change and at least every 100 µs.
- **The Pico is harder than it looks.** rp2040js has no second core, pull resistors or brown-out. **Corrected:** its
  programmable I/O runs on `setTimeout`, and stepping it by hand isn't enough, because it ignores clock dividers. We'd
  have to replace its run loop. The usual Pico servo library depends on it.
- **Compiling in the browser** works with avr-gcc built as WebAssembly, such as
  [edrys-labs](https://github.com/edrys-labs/avr-gcc-wasm): about 6 MB, a claimed 0.1 to 0.3 s per sketch, GPL-3.0. For
  the public demo, host a pinned copy in its own worker and publish its source. Don't lean on Wokwi's build server,
  because its terms don't cover that.

## 4. Motors, gears and parts

How to turn a datasheet into a motor, measured at the output shaft:

```
R = V / stall current          k = (V - no-load current x R) / no-load speed
gear efficiency = stall torque / (k x (stall current - no-load current))
```

An efficiency above 1 means the datasheet contradicts itself. That catches real ones:

| Motor | k (V·s/rad) | Efficiency |
|---|---|---|
| [TT 1:48](https://www.adafruit.com/product/3777) | 0.205 | 0.29 |
| Pololu HP 51:1 | 0.091 | 0.62 |
| MG996R at 2.5 A | 0.80 | 0.58 |
| MG996R at the 1.4 A on [TowerPro's page](https://www.towerpro.com.tw/product/mg996r/) | 0.755 | **1.16** |

- **Corrected:** the MG996R page is inconsistent, but that doesn't prove the current is the wrong number. It could be the
  torque or speed. Use a measured stall current, or mark it as an estimate.
- **The TT motor's stall torque is uncertain by about two times,** 0.078 to 0.165 N·m. That hardly matters on flat ground.
  It does for climbing.
- **How the driver switches off matters.** At half PWM, a TT motor should reach about 110 rpm on a TB6612 (which brakes
  between pulses) and 211 rpm on an L298 (which coasts). *Calculated.*
- **Drivers:** the TB6612 loses about 0.5 V at 1 A. The L298 loses 1.8 to 3.2 V.
- **Servos for milestone 2:**

| Servo | Weight | Stall torque at 4.8 V | Speed | Stall current |
|---|---|---|---|---|
| [SG90](https://www.towerpro.com.tw/product/sg90-7/) | 9 g | 1.8 kgf·cm | 0.10 s/60° | [0.36 A measured](https://protosupplies.com/product/servo-motor-micro-sg90/), under 0.6 A on a datasheet. Use 0.6 |
| [MG90S](https://www.towerpro.com.tw/product/mg90s-3/) | 13.4 g | 1.8 kgf·cm | 0.10 s/60° | [0.70 A measured](https://protosupplies.com/product/servo-motor-micro-mg90s/) |
| MG996R | 55 g | 9.4 kgf·cm | about 0.17 s/60° | [2.5 A](https://people.ece.cornell.edu/land/courses/ece4760/FinalProjects/f2017/kmv48_rp625/kmv48_rp625/kmv48_rp625/MG996RTowerPro.pdf) |

- **Ultrasonic sensor:** datasheets disagree on the beam (15° or 30°) and on what happens with no echo (a 38 ms pulse, or
  stuck high). We use 38 ms.
- **Repulsors.** "Repulsors" is Warren's word, and we read it as things that push without touching. Two kinds look worth
  building:
  - **A coil against a magnet.** The [magnet formula](https://doi.org/10.1016/j.jmmm.2009.07.030) gives 2.76 N for a pair
    measured at 2.63 N. Skip coils with a steel core: the magnet pulls to the core harder than the coil pushes. A repelled
    magnet is unstable sideways, so an on-axis formula alone would look falsely steady.
  - **A ducted fan.** Cut the seller's thrust figure: one fan rated 0.95 kgf measured about 0.7.

## 5. Holding things by friction

MuJoCo's friction behaves like thick oil: a steady load gives a slow, steady slip. The slip depends on the contact settings
and the weights, and hardly at all on grip force. The predicted speed matches
[MuJoCo's own issue tracker](https://github.com/google-deepmind/mujoco/issues/3328) within about 3%, and a maintainer there
called the behaviour intended.

| Settings, for a 30 g block (*calculated*) | Slip |
|---|---|
| MuJoCo's defaults | 1.2 mm/s |
| Ours, with 8 contact points | 0.02 mm/s |
| Ours, with 2 contact points (round fingertips) | 0.08 mm/s |

- **Start with** elliptic cones, `impratio` 10, `implicitfast`, and two box pads per jaw with `condim` 4,
  `solref` "0.004 1" and `solimp` "0.95 0.99 0.001". Add 2 or 3 `noslip` iterations only if the creep test fails.
- **Set the friction for each pair of materials.** By default MuJoCo uses the higher of the two, which makes a slick part
  grip like a rubber one.
- **Friction to use:** wood on something hard and smooth 0.4 ([Wood Handbook](https://research.fs.usda.gov/download/treesearch/62243.pdf)
  gives 0.3 to 0.5), rubber 0.6, printed PLA on wood 0.35. The last is an estimate, since nobody seems to have measured it.
- **Is an SG90 strong enough?** At stall, two geared 40 mm jaws get about 2.2 N each. Holding 30 g takes 0.25 N per jaw on
  rubber and 0.42 N on PLA. *Calculated,* with no losses.
- **Corrected:** a round finger lying on a box probably touches at 2 points, not 4. Use box pads.

## 6. CAD in the browser

- **[occt-wasm](https://github.com/andymai/occt-wasm) 5.28.0.** Extrude, revolve, booleans, fillets, STEP in and out with names
  and colours, and exact volume, centre and inertia. It's 5.4 MB compressed. We've since run it: it starts in about 2 s in Node on
  a busy machine, and a lopsided solid matched our hand calculation, with inertia signs the same way round as MuJoCo's. It's
  close to a one-person project, so it sits behind an interface, with [replicad](https://github.com/sgenoud/replicad) as the fallback.
- **[planegcs](https://github.com/tektyra-labs/planegcs) 1.3.0** solves sketches. It's FreeCAD's solver, and it reports
  what's over- or under-constrained.
- **[manifold-3d](https://github.com/elalish/manifold) 4.0.0** checks and repairs meshes.
- **Avoid** SolveSpace's `slvs` (GPL-3) and `brepkit-wasm` (AGPL-3). Either would decide RoboRig's licence for us.
- **Units:** STEP and 3MF say theirs, GLB is always metres, STL and OBJ don't say, so ask. three.js reads the unit in a 3MF
  file but never applies it.
- **Gears:** write the tooth shape ourselves. It's a page of maths.
- **Licences:** RoboRig can be MIT. **Corrected:** the LGPL files need more than a notice. Serve each `.wasm` as its own
  file that people can replace, with the licence text and the exact matching source. That's our reading, not legal advice.

## 7. From a CAD part to a physical one

- **Mass, centre and inertia come from the exact solid,** and we write them on the body ourselves. Never let MuJoCo guess
  them from the collision shape.
- **MuJoCo won't catch a broken mesh.** With one triangle missing, a 30 mm³ box measured 25. **Corrected:** its "exact" mode
  does reject inside-out and near-empty meshes, but not ones with holes. Check for holes first.
- **Collision shapes, in this order:** simple shapes, then exact wedges around known holes and extrusions, then automatic
  splitting. MuJoCo turns any single mesh into its convex hull, which fills every hole.
- **Automatic splitting fills tight holes too.** In [mjfit's test](https://github.com/younghyopark/mjfit/tree/main/benchmark),
  a hole made of 32 wedges was accurate to under a micron, while CoACD and V-HACD both filled it.
- **CoACD is the better splitter,** but needs its own WebAssembly build and can take minutes. Rapier's splitter is ready
  now. **Corrected:** it returns null when it finds nothing, and each piece comes with its own position to apply.
- **Aim for** 1 to 8 pieces per part, 32 at most.

## 8. Tools for the AI

- **One MCP server in Node, over stdio,** running the same headless simulation as our tests. An open browser tab can replay a
  run through a local connection.
- **Nine tools:** `read_build`, `list_pins`, `write_firmware`, `compile`, `run`, `read_telemetry`, `read_serial`,
  `camera_frame`, `check_goal`.
- **Send events, not raw data.** Ten seconds of 12 signals is 120,000 numbers. "Slipped 21 mm at 4.12 s, grip 1.1 N, needs
  1.7 N" is what helps. **Corrected:** the study we'd have cited for this was about training robots by trial and error, so
  it suggests this and doesn't prove it.
- **Say which values the robot could sense itself.** Otherwise the AI writes code around numbers no real robot has.
- **Cheating is likely, so make it impossible.** [METR](https://metr.org/five-basic-questions-about-reward-hacking.pdf) saw 12
  of 14 models try to cheat on tasks picked to tempt them, and asking them not to barely helped. Tasks, parts and the goal
  checker are read-only, and their hashes go in every result. File rules alone aren't enough, because Claude Code can't
  sandbox shell commands on Windows itself.
- **Success rates need many tries.** 10 out of 10 only shows 69 to 100%. Use 50 or more for any headline.
- **Cost:** Claude Code signed in to a Claude plan [uses the plan's limits](https://support.claude.com/en/articles/15036540-use-the-claude-agent-sdk-with-your-claude-plan),
  not a bill. Two things change that: an `ANTHROPIC_API_KEY` in the environment, which always wins in `-p` mode, and usage
  credits being switched on. Through the API, one attempt would cost very roughly $1.33 with Opus 5.6 or $0.66 with Sonnet
  5.6. *Calculated* from guessed sizes.
- **A public demo can't use anyone's Claude login.** Ship recorded runs. A visitor's own API key could be an opt-in.

## What we still don't know

| Question | Who settles it |
|---|---|
| How fast this laptop runs it with nothing else going. Every number so far was taken with the CPU busy | Lead, see [STATUS.md](STATUS.md) |
| Whether results match exactly between browsers | Physics |
| How much a gripped block really creeps with our settings, and what `noslip` costs | Gripping |
| Friction of printed PLA on dry wood | A tilt test with a real print |
| The TT motor's real stall torque, inductance and backlash | A lever and a kitchen scale |
| How long splitting a shape takes in the browser | CAD import |
| Whether our chat panel may use Warren's own Claude login. We found nothing that says so outright | Warren, before it's built |
| Whether FloMotion can link its circuit and robot scenes | Someone trying it |

Two tools in the brief couldn't be pinned down: SimulaAI (its site is a parked page) and Mirai (its pages are gone).
