# Status

Updated 2026-12-25.

## See it

Install and start:

    npm install
    npm run dev

Open http://localhost:5173 and press Run. The robot drives to the wall and stops. Open **Pick up the wood** to see the arm find a block and drop it in a bin, or **Brown-out** to see weak batteries reset the Uno. Click a part to see its datasheet numbers; click the battery to swap it. Open **Import** and press **Try the sample bracket** to put a CAD part on the robot.

To make your own part, open **Pick up the can**, then **Shapes**, then **Notched finger**. Change it, press **Use it**, choose the left jaw, **Use the underside**, **Put it on**, and Run. **World** adds things of your own around the robot.

Edit the code and press Upload to compile it and put it on the chip. That needs the Arduino compiler, once: `npm run setup:arduino`. The examples run without it, from the `.hex` files beside them.

Without the browser: `node scripts/run.ts examples/wall-stopper --serial`. Tests: `npm test`.

## Works

- Milestone 1: real avr-gcc firmware on an emulated ATmega328P, through a solved circuit, to motors in MuJoCo, with an ultrasonic sensor reporting back. The wall stopper passed on **50 of 50 layouts**.
- Milestone 2: an arm with three MG996R servos sweeps an ultrasonic sensor to find a 30 g wooden block, squeezes it, lifts it and drops it in a bin. Only friction holds it. It worked on **50 of 50 layouts**, which move the block but never turn it. Details in [the arm's results](swarm/results/03-arm-and-gripper.md).
- Milestone 3: Claude Code reads a robot, writes its firmware, runs it and sees what went wrong, through nine tools over MCP. It did the wall stopper and the arm **by itself, each from one sentence**, and both passed 10 of 10 new layouts. That's one try each. Changed task, robot, part or goal files are never scored. Details in [its results](swarm/results/06-ai-tools.md).
- Milestone 4: drop in a STEP, STL, 3MF or GLB file and it becomes a part. The app weighs it, mends small damage, works out what it collides with, and puts it on a robot where you click. An imported bracket carries the wall stopper's sensor, and the robot still stops before the wall. Details in [its results](swarm/results/04-cad-import.md).
- Milestone 5: draw a part in the app and use it. Fingers designed there lift a soup can that the standard gripper can't get round, because
  it opens to 63.4 mm and the can is 65.3 mm. Sketches with rules, solids you can go back and change, gears, and STL and STEP to take
  away. Details in [its results](swarm/results/08-shape-editor.md).
- Your own objects: add boxes, balls, cylinders, ramps or any part you made to the world, drag them about, and swap one for the thing the
  robot is meant to pick up.
- Brown-out: motor load sags the battery, the 5 V rail falls below 2.7 V, and the chip resets and restarts.
- Parts checked against datasheets or hand calculations: TT motor, TB6612FNG, 4 x AA pack, HC-SR04, and the SG90, MG90S and MG996R servos.
- Three MG996Rs on the Uno's own 5 V pin reset it. Three SG90s only pull it down to 3.84 V, which matches the hand calculation.
- Upload, clicked through in the browser: compiles, runs, and passes at the same 3.64 s as the headless run.
- Sketches can use Arduino's Servo library. Its pulses on the emulated chip are within 6 µs of 544, 1472 and 2400 µs.
- Holding by friction: a rubber clamp holds a 30 g wooden block at 1.25 times the force friction needs and drops it at 0.8 times.
- One seed gives one result, to the last bit, in Node. Not yet compared between browsers.

## Speed on this laptop

The wall stopper, on December 24 with other programs holding the CPU at 100%. **We haven't had a quiet moment to measure it properly yet.** Repeat it with `npm run heavy -- node scripts/speed.ts`, which also prints how busy the computer was.

| Where | Real time | For each second of CPU it got |
|---|---|---|
| Node, steady running | 1.3x | 2.3x |
| The app, with the 3D view open | about 0.9x | not measured |

On a quiet computer the Node figure should land near the last column. That's an expectation, not a measurement. Job 02 is there to raise it, because the chip emulator is most of the work.

## Not done yet

- **You can't build your own robot from nothing yet.** You can only change the ones here. That's next: [the Builder](swarm/05-builder.md) for
  copying your robot by hand, then [build specs](swarm/11-build-specs.md) for reading one in.
- The rest of the work is written up as jobs in [swarm/](swarm/README.md), done one after another rather than all at once. [QUEUE.md](swarm/QUEUE.md) says which are done.
- AI is an empty tab, hidden unless the address ends in `?panels`.
- Imported parts, shapes and things you add are gone when the page is reloaded. Save a shape with **Design, to change later**. Nothing in the app saves robots yet.

## Known differences from reality

- The chip runs normally between 2.7 V and 4.5 V. A real Uno at 16 MHz is outside its rating there and may misbehave.
- AA cell voltage is a straight line against charge, and motor rotor inertia and inductance are estimates. Each is marked in its part file.
- Gear losses are judged on current averaged over 10 ms. There is no backlash, so a real arm will wobble a little more than this one.
- How stiffly a servo holds its angle, and how it slows itself down, are estimates. No datasheet gives either.
- How far an MG996R turns: its maker says 159°, its datasheet about 120°. We use 159°. The arm leans past what the shorter figure allows, though refitting two horns would fix that.
- A servo that's holding, not moving, draws its current in short bursts that we average. A weak 5 V rail would really dip in each one.
- Servos never overheat. One that pushes at full power without moving for a second gets a warning instead.
- The Uno's regulator limits its current but never overheats. A real one shuts down when hot.
- An imported part collides as 32 convex pieces at most, and weighs as if it were solid. The app says how far the pieces are from the real shape.
- Printed plastic on steel has a friction of 0.3 here. We found no measured figure, so it's set low on purpose. The can's 350 g is also our estimate.
- How light a surface looks to a sensor comes from its drawn colour. Real sensors use infrared, where some black things are bright.

## Open questions for Warren

- The brief says nobody combines these ideas. FloMotion already runs compiled Arduino code on emulated chips with robots in MuJoCo. The research did not find another tool where motor load browns out the chip. Is that the headline?
- What does one of your build specs look like? Job 11 should be built around a real one.
- May the chat panel use your own Claude login? Until you say so it only plays recordings.
