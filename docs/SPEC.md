# Spec

How the pieces of RoboRig fit together. The types in the code are the real definition. This says what they mean, who owns
what, and the rules a type can't express.

## The loop

One simulated millisecond, start to finish (`src/sim/simulation.ts`):

```
read joint speeds from the physics
until 1 ms has passed:
    run the chip until it changes a pin, a part has something due, or the slice ends (12.5 to 100 µs)
    solve the circuit up to that exact moment, with the pins as they were
    tell parts about the new voltages, and the chip about its inputs
push the average motor torque onto each joint
step the physics once
```

- **Time is a whole number of chip cycles.** 1 ms is 16,000 on an Uno. Never add up fractions of a second.
- **Nothing is skipped.** A computer that can't keep up runs slower, and the app shows the true speed.
- **Same robot, code and seed, same result,** to the last bit. So no `Math.random`, no clock, and no `Math.sin`, `cos`, `exp`,
  `log` or `pow` in anything that affects a run. Use `ctx.random` and `src/core/dmath.ts`.

## Units and axes

- SI everywhere: metres, kilograms, seconds, volts, amps, radians. A file that shows millimetres to a person converts at the edge.
- Quaternions are `[w, x, y, z]`. World z is up. A robot faces +x, with +y to its left.
- The CAD kernel works in millimetres. Only `src/cad/kernel.ts` and the shape editor may know that.

## Files people and AIs write

All three are checked by `src/core/format.ts`, which refuses unknown fields.

### Part: `parts/<id>/part.json`

This is the format everything depends on.

| Field | What it means |
|---|---|
| `sources` | Where numbers come from: title, link, date read |
| `bodies` | Rigid pieces. The first is the one the others hang from |
| `joints` | How the pieces move: hinge, slide or ball |
| `gears` | Joints that turn together, such as the two jaws of a gripper |
| `ports` | Where other parts attach. Two ports snap together if their `kind` matches |
| `pins`, `ties` | Where wires go, and pins joined inside the part |
| `model` | Which behaviour runs it, with its datasheet numbers |

- **Every number has a source.** `source` is a key in `sources`, or `estimate` or `derived` with a note saying how. `as` keeps the
  figure as printed.
- **Shapes** are boxes, cylinders, spheres, or `mesh`: a list of convex pieces, each a list of points, at most 32 pieces of 64
  points. The points are inside the file, so a part never needs a second file to run. `display` can name a nicer model to draw.
- **Mass.** A body with a mesh must give its own centre and inertia. Otherwise they come from its shapes.
- **Gears** only join joints inside one part. A servo that turns two geared jaws is therefore one part, servo included.
- **Friction.** Wheels and feet use `contact`. Anything that holds or carries things names a `material`, and the friction then
  comes from the pair, in `src/core/materials.ts`. One shape can name its own, such as a rubber pad on a printed finger. If only one side names a material, the task object's own `friction` counts.
- **Ports** have z pointing out of the part. Two ports meet face to face with their x axes lined up. `area` lets a part slide on a
  flat face.
- **Port kinds in use.** Only equal kinds snap, so use these before you make one up, and put any new one in your results.

  | Kind | For |
  |---|---|
  | `flat` | Standing or lying on a flat face, screwed or taped |
  | `flat-edge` | A plate's edge, for parts that face forward |
  | `tt-mount`, `tt-shaft` | A TT motor's body, and its shaft |
  | `servo-mount`, `servo-horn` | A standard-size servo's body, and the horn on its shaft |
  | `servo-micro-mount`, `servo-micro-horn` | The same for an SG90-size servo |
  | `tool` | The end of an arm, for a gripper or anything else it carries |
  | `finger` | A jaw of the bare gripper, for a finger of your own. x points at the other jaw |

- **Ground pins** are called `GND`, or `-` on a battery or a bare sensor. A part with neither can't send or receive a digital signal.

### Robot: `robot.json`

Parts by name, one `root`, `mounts` that fix a port onto a port, `wires` from pin to pin, and which sketch each board runs. It holds
no positions, because they follow from the mounts.

### Task: `tasks/<id>.json`

The world, the start, how much each seed moves things, and the goals. `sources` says where the sizes of real things come from. **The AI
can read a task but never change one.**

An object with no `mass` is fixed in place. One made of a mesh gives its own `inertia` about its origin, which must be its centre of mass. A shape with `collide: false` is a mark, such as black tape: light sensors see its colour,
and nothing touches it.

| Goal | Passes when |
|---|---|
| `moved`, `stopped`, `gap`, `no-touch` | For driving robots |
| `lifted` | The object went up this far and stayed there this long, at least once |
| `inside` | Its centre is in a box fixed to another object |
| `released`, `resting` | The robot isn't touching it, and it has stopped moving |

A run passes when every goal holds at the same moment. Goals measure the physics, never what the robot reports.

### Example: `examples/<id>/`

`robot.json`, a sketch, the same sketch compiled (`npm run build:hex`), and `example.json` with its name and task. A folder with those four
shows up in the app by itself.

## How a part behaves

A part with a `model` gets one `Device` (`src/core/device.ts`), made by the function its set registers under that name. It gets a
`DeviceContext` and nothing else. Through it a part can:

- add circuit elements between its pins, and read voltages after each slice
- read and drive digital wires
- schedule something for an exact moment
- read its own joints and cast rays, for sensors. A ray says how far, at what angle, and how light the surface is
- **push on its own joints.** This is the only way anything in RoboRig moves.

`push` is for motors, and its size must come from a current that was solved. A part never sets a position or a speed, and never
joins two bodies. If a job seems to need that, the answer is a missing motor model, not a new method.

**Wires.** A wire that touches only `logic` pins is digital and costs nothing. One `power` or `analog` pin on it makes it a real
circuit node. Two outputs fighting over a wire is reported as a short. A signal between parts that share no ground does nothing,
and says so.

**Probes** are the values people can graph and the AI can read. Give each a plain label, a unit and a sensible range.

**Contact forces** (`contacts` in `src/core/physics.ts`) are for tests, goals and reports. A sensor may use them only if the real
sensor feels that force, and then through its own noise and limits.

## Between the page and the simulation

The simulation runs in a worker. `src/sim/protocol.ts` has every message. The page sends the robot, any parts the person made, the
task, the compiled programs and a seed. The worker sends poses about 60 times a second, with the lowest and highest value of each
probe for every 4 ms, so a brief dip always shows on a graph. Every wire's voltage comes with them. `Traces.wire(pin)` finds it.

## Panels

Import, Shapes, World and AI are tabs beside the firmware. Each has a `panel.ts` that says its title and whether it's `ready`. Until it's
ready, only `http://localhost:5173/?panels` shows it. A panel gets one thing, `bench`, defined in `src/app/panel.ts`: what's on the bench
now, and a few ways to change it: `open` a whole setup with its compiled program, `setRobot` (with new parts, if it needs them), `setTask`,
`addPart`, `edit`, `upload`, `setSeed`,
`toggle` and `restart`. A panel loads when first opened and then stays loaded behind the other tabs, with `open` false.

- **More room.** `onSpace(true)` asks for the whole left side of the page, and `space` is where to draw. The bench waits behind it.
- **Picking things on the bench.** `arrange` lets a person choose and drag what's in the world. Give it null when the panel is left.
- **The world.** `setTask` changes the objects around the robot and puts everything back at the start. It's the person's to change, never the AI's. `settle` in
  `src/sim/rest.ts` first stands the changed thing on whatever is under it, the robot included, and takes along what it holds up. Nothing
  else moves. Something fixed can't be put inside the robot. A layout that would put one thing inside or on top of another, or start the robot
  inside something, is drawn again, in the end with smaller moves. With no room at all it's Layout 0.
- **Changes last until the page is reloaded.** Each example is kept as it was left while another is open, with its own copy of any part of
  the person's that's on its robot, because the places a part is held by are marked on the part. Taking one off puts back what
  the example came with there. A program still compiling is dropped when something else goes on the bench.

## CAD

- `loadKernel`, `massOf` and `meshOf` in `src/cad/kernel.ts` wrap the kernel. It loads only when someone needs it.
- `makePart` in `src/cad/make-part.ts` turns a solid into a part file. Import and the shape editor both end there, so the rest of
  RoboRig never sees CAD.
- **Without `hulls`, `makePart` makes one lump with every hollow filled in.** A notch, hole or gear tooth only exists if you pass convex
  pieces that leave it open. `piecesOf` in `src/cad/pieces.ts` makes those: 32 at most, and it says how far out they are.
- An opening that shuts looks fine on screen, so `piecesOf` measures for it (`src/cad/intrusion.ts`) and gives the width as `blocked`.
  Small round holes it fills on purpose are in `filled`. Show both to the person.
- `featuresOf` in `src/cad/features.ts` finds flat faces and round holes from triangles alone, so every kind of file works the same.
- Import is `openFile`, then `finish` once the units are known, in `src/cad/import/import.ts`. A new worker runs them for each file and is
  stopped after, because these files are untrusted and the kernel never gives memory back.
- Throw `Problem` for anything the person can act on, in words they'd use. Any other error is ours, and they get a general message.
- `src/cad/import/mount.ts` puts a part on a robot. The faces someone clicks become ports, of the same kind as what they meet. A new part
  can take the place of one whose `category` is `custom`, such as a finger, and never of the rest of the kit. `putPair` puts its mirror image on the other jaw.
- **Designs** (`src/cad/editor/design.ts`) are a list of steps, saved as `roborig.design/1`. They're in millimetres and degrees, because
  people read and type them. Each step can use the faces and edges of the ones before it, by name. `build` runs them in a worker and
  only repeats what changed.
- `node scripts/build-fingers.ts` makes the shipped fingers again from their design.

## AI

`src/ai/tools.ts` lists the nine tools with their inputs. `Lab` runs them without a browser. The chat panel talks to a model
through `ChatModel`, and tests use `RecordedModel`, which costs nothing.

- No tool may change a part, robot, task or goal, or say how to.
- Results put events first, say which values the robot could sense itself, and stay short.
- Firmware runs only on the emulated chip. Sketches are compiled, never run on this computer.
- **MCP.** `.mcp.json` starts `src/ai/mcp/server.ts`, which offers the nine tools and logs to stderr only. Each session is kept in
  `runs/sessions/`, which git ignores.
- **The seal** (`src/ai/lab/seal.ts`). Every result names the commit and the hashes of the task, robot, parts, goals and simulator.
  If any of those files differs from the last commit, nothing is scored, and the message names the file.
- **Layouts.** The AI can run seeds 0 to 999. Scores use 1001 and up.
- **Recordings** (`src/ai/recording.ts`) hold what was said, each tool call and result, and the compiled program for each run, so the
  chat panel can replay one without a compiler. `made` says who played it.

## Who owns what

A file has one owner at a time. The table for the current jobs is in [swarm/README.md](swarm/README.md). These belong to the lead, and
everyone else asks for changes in their results file:

`src/core/`, `src/sim/`, `src/parts/{set,base,library}.ts`, `src/ai/tools.ts`, `src/app/panel.ts`, `src/app/panels.ts`, `tests/bench.ts`, `scripts/`,
`docs/`, and the config files at the top of the repo.

To add a part, put its `part.json` in `parts/` and register it in your own set, such as `src/parts/arm/index.ts`. Nobody edits a shared
list.

## How each area is tested

| Area | Its proof |
|---|---|
| Physics | Hand calculations: weight on a resting block, the force at which a grip slips, a gear's ratio |
| Chips | The same sketch gives the same pin timings a real Uno would, from the datasheet or a logic analyser trace |
| Circuits | Hand-solved circuits, to a stated tolerance |
| Parts | Each motor, gear and sensor on the test bench (`tests/bench.ts`) against its datasheet |
| CAD | Shapes with known volume and inertia, a lopsided one included, and broken files |
| AI | Recorded answers. Every tool tested with bad input as well as good |
| Interface | Logic in plain tests, and the real app clicked through at desktop and phone widths. There's no fake browser installed |
| Everything | Same seed twice gives the same bytes |

Where the simulation is known to differ from reality, it goes in [STATUS.md](STATUS.md).
