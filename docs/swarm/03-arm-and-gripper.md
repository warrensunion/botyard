# 03 Arm and gripper

Milestone 2: an arm lifts a wooden block into a bin, held by nothing but friction.

**Your files:** `src/parts/arm/`, `parts/` folders you create for servos, links, grippers and mounts, `examples/pick-up-wood/`,
`tasks/wood-in-bin.json`, `tests/arm/`.

**Starts from:** a compiler with the Servo library, checked on the emulated chip. Friction per pair of materials, geared jaws and the goals
`lifted`, `inside`, `released` and `resting` all work. `src/physics/physics.test.ts` has a clamp that holds a block, to copy from.
`src/parts/models/dc-gearmotor.ts` shows how a motor becomes a `Device`.

**Build**
1. **A servo** as it really is: a small DC motor, gears, a potentiometer and a controller that reads the pulse width. It draws current
   through the circuit, so three servos starting together can brown out the Uno. Include the dead band and the travel limits.
2. **Three servos** from their datasheets: SG90, MG90S and MG996R. RESEARCH.md section 4 has the numbers and says which ones to distrust.
3. **A gripper** with two geared jaws and rubber pads. Its servo is built into the part, because gears only join joints inside one part.
   Name a material on everything that touches the block. Use two box pads per jaw.
4. **An arm** with a turning base, shoulder and elbow, on a base heavy enough not to tip. Work out by hand that the servos can lift it
   with the block, and put the sum in your results.
5. **The task:** a 30 g wooden block at a spot that varies with the seed, and a bin made of five boxes with `more`.
6. **The firmware,** written by hand, that would run unchanged on a real Uno. Give the servos their own supply, sharing a ground.
   With an `example.json` beside it, the robot shows up in the app.

**Done when**
- Each servo matches its datasheet within 10% on speed, stall torque and stall current, on the test bench.
- The arm puts the block in the bin on at least 45 of 50 layouts. Report the exact number and what went wrong in the others.
- A smooth-jawed version of the gripper, or one with half the force, drops it.
- A test fails if anything but contact is holding the block up.
- Three MG996R servos on the Uno's own 5 V pin reset it, because its regulator gives 1.5 A at most. Work out by hand what three SG90s do
  there, and check the simulation agrees.
