# RoboRig: kickoff

You're the lead session for this repo. Read this to the end, then start. I'm on winter break and will be prompting most days, so plan for a couple of weeks of hard building, not a weekend demo.

## What I want

A sandbox in the browser where I build a robot out of real components, tell an AI what I want it to do, and watch it do it in a simulation close enough to reality that the same code would run on the real parts.

For example: I snap together a base, an arm, a gripper, two servos, an Arduino, a camera and a distance sensor. I type "pick up the piece of wood and put it in the bin". The AI looks at what I built, writes the firmware, runs it, sees the gripper slip, fixes the grip, and tries again until it works.

I also want to:

- Drop in a CAD file, or any custom part made in CAD software, and have it become a physical part with mass and collisions.
- Make my own shapes in the sandbox, in a simple CAD-style editor.
- Use motors, servos, gears, belts, grippers, sensors, cameras, batteries, Arduino and Raspberry Pi boards, and repulsors.

By repulsors I mean parts that push things away without touching them. Model them on real physics: electromagnets against magnets, and ducted fans that give thrust.

It's for my portfolio, and I want people to open a link and be able to play with it.

## What it's for

Added December 25, from Warren: "My idea is that this just tests your robot designs and will read your build specs or you make an exact copy manually on the website."

So a robot gets in one of two ways, and then gets tested:

1. **RoboRig reads your build spec** and puts the robot together from it.
2. **You build an exact copy by hand** on the website.

You can also put your own objects in the world, and make them from simple shapes.

## What makes it different

Several tools already cover parts of this, so look at them properly before designing: SimulaAI, Mirai, [Robo Sparrow](https://devpost.com/software/robo-sparrow-ai-augmented-browser-robotics-studio), [p4-robotsim](https://github.com/OpenDevice/p4-robotsim), [Velxio](https://github.com/davidmonterocrespo24/velxio) and Wokwi. In a first search, I found none that combine all of this:

1. **Real firmware on an emulated chip.** The Arduino code compiles to the same file you'd flash to a real board, and it runs on an emulated processor. The code never calls a made-up `robot.moveArm()`.
2. **An electrical path between code and motion.** A pin turns on, the motor driver switches, current flows, the motor makes torque, the gears multiply it, and the physics engine moves the arm. Too many servos on a weak battery make the board brown out and reset, as they would on a desk.
3. **An AI that tests its own work.** It reads the build, writes code, runs the simulation, looks at the sensor data and camera, and keeps going until a measurable goal passes.
4. **Your own CAD parts as working physical parts.**

If a feature would weaken the first two, leave it out.

## Already decided

- TypeScript and React. Use Vite unless you find a real need for Next.js.
- It has to run well on my laptop: 6-core Intel Core Ultra 5, 16 GB of RAM, integrated graphics, Windows 11.
- Physics: MuJoCo in the browser, through the official [`@mujoco/mujoco`](https://github.com/google-deepmind/mujoco/blob/main/wasm/README.md) package. Its README calls it a work in progress, so test it early and keep it behind an interface. Rapier is the fallback.
- Chips: [avr8js](https://github.com/wokwi/avr8js) for the Arduino Uno and [rp2040js](https://github.com/wokwi/rp2040js) for the Raspberry Pi Pico.
- A full Raspberry Pi runs Linux, which is too much to emulate in a browser. Run its Python code in the browser against stand-ins for the usual GPIO and camera libraries, and label it in the interface as simulated at the library level.
- CAD: an OpenCascade build for STEP files and solid modelling, plus STL, 3MF, OBJ and GLB import. Check the licences before you choose. Several of these are LGPL, which affects how they can be bundled.
- Robots save as plain files that work in git.

Everything else is your call.

## The AI without a bill

I don't want to pay for API calls without deciding to. Build the AI's abilities as one set of tools: read the build, list the pins, write code, compile, run for a number of seconds, read telemetry and serial output, get a camera frame, check the goal. Then connect them in two ways:

1. **An MCP server**, so a Claude Code session in this folder can drive the sandbox. Build this first, since it adds no API bill.
2. **A chat panel in the app**, with the model behind a swappable adapter and the user's own key kept out of the repo. Develop it against recorded responses. Ask me before making any paid call. Check the current official docs for whether my Claude plan can power it for personal use, and tell me what you find.

Code the AI writes runs only inside the emulator or a sandboxed worker, never directly on my machine.

## Where I expect it to get hard

- **Keeping two clocks in step.** The Uno runs at 16 MHz and physics steps around a thousand times a second. Measure how close to real time this laptop gets before designing around it. If it can't keep up, slow the simulation down and show the true speed. Never drop steps silently.
- **Gripping.** Simulated grippers tend to slip, jitter or fling things. The piece of wood should stay held because of friction and grip force, with no hidden "attach" trick.
- **CAD files are messy.** They have wrong units, no material, thousands of faces and concave shapes. Each part needs a mass, a balance point and a collision shape that's both accurate and fast.
- **Real parts aren't ideal.** Include stall torque, no-load speed, back-EMF, gear backlash and losses, sensor noise, delay and battery sag. Take the numbers from datasheets and record the source in each part's file.
- **The editor could eat the whole project.** Start with sketch, extrude, revolve, cut, fillet, holes and a gear generator. Export to STEP and STL.

## How to run this

Use workflows and parallel sessions for this project. You have my OK for both.

1. **Research (done, in `docs/RESEARCH.md`).** Run a workflow of up to 10 agents, each on a different question: what existing tools do well and badly, MuJoCo in the browser, chip emulation speed, motor and gear models, grip contact, OpenCascade options and licences, constraint solving for sketches, collision shapes from CAD, AI tool design. Have a second pass check the claims you'll rely on against the actual sources. Write it up in `docs/RESEARCH.md`.
2. **Spec (done).** Write `docs/SPEC.md` with the interfaces between lanes: the part format, the robot file, the message protocol between chip, circuit and physics, units, folder ownership, and how each lane is tested. The part format matters most, because everything depends on it. Commit it to main, because every lane branches from there.
3. **Thin slice (done).** Build milestone 1 yourself in this session. It shakes out the interfaces before several sessions depend on them.
4. **Swarm.** The lanes are split into ten jobs in `docs/swarm/`, one file each. Run one session per job, titled "RoboRig 01: Physics" and so on, each in its own worktree and touching only the files its job lists. `docs/swarm/RULES.md` is what every session follows, and `docs/swarm/QUEUE.md` says what's running. There's no fixed number at once. Before starting each job, check that at least 4 GB is free under the commit limit and the CPU isn't pinned, then start the next as others finish. If a job needs an interface changed, it asks the lead, who changes it on main.
5. **Review and merge.** When a job finishes, have an agent that didn't write the code review it, run its tests, and use the feature in the real app. Then merge it.
6. **Status.** Keep `docs/STATUS.md` current: what works and how to see it, what's in progress, what's next, and open questions. I'll often open a fresh session and say "read docs/STATUS.md and continue".

The lanes, which the ten jobs divide up:

| Lane | What it owns |
|---|---|
| Physics | Turning a robot file into a MuJoCo model, stepping it in a worker, contacts, gears, repulsors |
| Chips and circuits | Emulators, compiling, pins, motor drivers, power, keeping the clocks in step |
| Parts | The component library, datasheet numbers, a test for each part |
| CAD | Import, mass and collision shapes, the shape editor, export |
| AI | The tools, the MCP server, the chat panel, goal checking |
| Interface | The 3D view, snapping and wiring, code editor, live graphs of signals |

## Milestones

1. **Thin slice.** A two-wheeled robot with an Uno, a motor driver, two motors, a battery and a distance sensor. Real compiled Arduino code drives it forward and stops it before a wall.
2. **Pick up the wood.** An arm and gripper lift a wooden block into a bin, with hand-written firmware.
3. **The AI does it.** Claude Code, through the MCP server, gets the same result from one sentence and fixes its own failures along the way.
4. **Bring your own part.** Drop in a STEP file, attach it to a robot, and it works.
5. **Make your own part.** Design a gripper finger in the editor and use it to pick up something the standard one can't.
6. **More parts.** Camera with vision tasks, belts and gear trains, repulsors, Pico and Raspberry Pi boards.
7. **A public demo** with a few example robots, and a short video. My other project, `../RepliCore`, exports machines it has reconstructed from video, so make those importable too.

## What counts as proof

- Every motor, gear and sensor has a test that compares it with its datasheet or a hand calculation.
- The same robot, code and random seed give the same result every time.
- Keep a set of tasks with pass or fail goals, and report how often the AI succeeds over many tries with varied positions. One lucky run doesn't count.
- Where the simulation is known to differ from reality, say so in the docs.
- The strongest proof is a real robot. If a cheap one would settle it, give me a parts list with prices and I'll decide.

## Working with me

You have my OK to commit, to merge into main, and to push to this repo's `origin` once it has one. Free tools such as `arduino-cli` are fine to install. Make technical decisions yourself and keep a short log in `docs/DECISIONS.md`. Stop for me only when something costs money, goes public, or changes the direction of the project.

I care about how this looks and feels, so show me the interface early, running, once the thin slice works.

Start with the research workflow.
