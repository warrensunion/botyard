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

Measured with other programs holding the CPU at 100%.

| Where | Wall stopper |
|---|---|
| Node, steady running | 2.1-2.7x real time |
| Browser worker, pane hidden | 0.9-1.1x real time |

The chip emulator is most of the work. The browser figure needs measuring again with the window visible and the machine quiet. If it is still near 1x, a faster chip core comes before bigger robots.

## Not done yet

- Ten jobs are written and ready in [swarm/](swarm/README.md). None has started. [QUEUE.md](swarm/QUEUE.md) tracks them.
- Import, Shapes and AI are empty tabs, hidden unless the address ends in `?panels`.

## Known differences from reality

- The chip runs normally between 2.7 V and 4.5 V. A real Uno at 16 MHz is outside its rating there and may misbehave.
- AA cell voltage is a straight line against charge, and motor rotor inertia and inductance are estimates. Each is marked in its part file.
- Gear losses are judged on current averaged over 10 ms. There is no backlash.

## Open questions for Warren

- The brief says nobody combines these ideas. FloMotion already runs compiled Arduino code on emulated chips with robots in MuJoCo. The research did not find another tool where motor load browns out the chip. Is that the headline?
- What should a "repulsor" be? We read it as a coil pushing on a magnet, or a small ducted fan.
- May the chat panel use your own Claude login? Until you say so it only plays recordings.
