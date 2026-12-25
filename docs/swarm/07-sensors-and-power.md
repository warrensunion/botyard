# 07 Sensors and power

More real electronics, and a warning before someone wires them up wrong.

**Your files:** `src/circuits/`, `src/parts/electronics/`, `src/parts/models/`, `tests/parts/`, and every folder in `parts/` that job 03 didn't create.

**Starts from:** a circuit solver, five devices checked against datasheets, and a wiring check that only spots a shorted battery. The test bench
in `tests/bench.ts` holds a part still and feeds it power.

**Build**
1. **Motor drivers:** L298N and DRV8833. The L298 loses 2 to 3 V and lets a motor coast between pulses, where the TB6612 brakes it. That should
   show: at half power RESEARCH.md section 4 works out 211 rpm on an L298 for a TT motor, far more than on a TB6612.
2. **Sensors:** potentiometer, wheel encoder, infrared line sensor, button, and a load cell with an HX711.
3. **Outputs:** LED with a resistor, and a buzzer.
4. **Batteries.** Replace the straight-line AA curve with a sourced one, if you can find one, and add a 2S LiPo.
5. **The wiring check.** At least: a signal with no shared ground, too much voltage on a pin, more current than a pin or driver can give, a power
   pin left empty, an LED with no resistor, a motor on a logic pin, and servos on the Uno's 5 V. Each message says what's wrong and what to do.
   Keep the function's shape, because jobs 05 and 06 use it.
6. **Solver speed.** It's the second biggest cost after the chip. Measure it, then see what helps.

**Done when**
- Every new part is compared with its datasheet or a hand calculation, on the bench.
- The wiring check catches 12 planted mistakes and says nothing about the example robots.
- A line follower with your sensor and encoder parts drives a loop of black tape on white card, in a test. Tape and card are task objects with
  `collide: false`, and a ray's `shade` says how light the surface is.
- The circuit solver costs no more per step than it did, measured with `npm run speed`.
