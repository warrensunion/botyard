# Status

Updated 2026-12-24.

## See it

Install and start:

    npm install
    npm run dev

Open http://localhost:5173 and press Run. The robot drives to the wall and stops. Open **Brown-out** to see weak batteries reset the Uno. Click a part to see its datasheet numbers; click the battery to swap it.

Edit the code and press Upload to compile it and put it on the chip. That needs the Arduino compiler, once: `npm run setup:arduino`. The examples run without it, from the `.hex` files beside them.

Without the browser: `node scripts/run.ts examples/wall-stopper --serial`. Tests: `npm test`.

## Works

- Milestone 1: real avr-gcc firmware on an emulated ATmega328P, through a solved circuit, to motors in MuJoCo, with an ultrasonic sensor reporting back.
- Brown-out: motor load sags the battery, the 5 V rail falls below 2.7 V, and the chip resets and restarts.
- Parts checked against datasheets or hand calculations: TT motor, TB6612FNG, 4 x AA pack, HC-SR04.
- Upload, clicked through in the browser: compiles, runs, and passes at the same 3.64 s as the headless run.
- Sketches can use Arduino's Servo library. Its pulses on the emulated chip are within 6 µs of 544, 1472 and 2400 µs.
- Holding by friction: a rubber clamp holds a 30 g wooden block at 1.25 times the force friction needs and drops it at 0.8 times.
- A CAD solid can become a part, with exact mass and inertia. So far it collides as one lump, and there is no screen for it.
- One seed gives one result, to the last bit, in Node. Not yet compared between browsers.

## Speed on this laptop

The wall stopper, on December 24 with other programs holding the CPU at 100%. **We haven't had a quiet moment to measure it properly yet.** Repeat it with `npm run heavy -- node scripts/speed.ts`, which also prints how busy the computer was.

| Where | Real time | For each second of CPU it got |
|---|---|---|
| Node, steady running | 1.3x | 2.3x |
| The app, with the 3D view open | about 0.9x | not measured |

On a quiet computer the Node figure should land near the last column. That's an expectation, not a measurement. Job 02 is there to raise it, because the chip emulator is most of the work.

## Not done yet

- Ten jobs are written and ready in [swarm/](swarm/README.md). None has started. [QUEUE.md](swarm/QUEUE.md) tracks them.
- Import, Shapes and AI are empty tabs, hidden unless the address ends in `?panels`.

## Known differences from reality

- The chip runs normally between 2.7 V and 4.5 V. A real Uno at 16 MHz is outside its rating there and may misbehave.
- AA cell voltage is a straight line against charge, and motor rotor inertia and inductance are estimates. Each is marked in its part file.
- Gear losses are judged on current averaged over 10 ms. There is no backlash.
- The Uno's regulator limits its current but never overheats. A real one shuts down when hot.
- How light a surface looks to a sensor comes from its drawn colour. Real sensors use infrared, where some black things are bright.

## Open questions for Warren

- The brief says nobody combines these ideas. FloMotion already runs compiled Arduino code on emulated chips with robots in MuJoCo. The research did not find another tool where motor load browns out the chip. Is that the headline?
- What should a "repulsor" be? We read it as a coil pushing on a magnet, or a small ducted fan.
- May the chat panel use your own Claude login? Until you say so it only plays recordings.
