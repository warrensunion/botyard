# 01 Physics

Everything else stands on this. If a grip or a wheel is wrong here, every robot is.

**Your files:** `src/physics/`, `tests/physics/`.

**Starts from:** a working MuJoCo engine, with friction per pair of materials, geared joints, shapes made of convex pieces and contact
forces. `src/physics/physics.test.ts` shows each one working on a test clamp.

**Build**
1. **Grip tests,** on that clamp. RESEARCH.md section 5 has the background.
   - Hold 30 g for 10 s at 1.5 N per jaw. Creep stays under 50 µm/s.
   - Lift at 2 m/s². The force needed goes up 20%.
   - After 1 s, the block shakes against the pads by less than 1 mm/s RMS.
   - Gripped 15 mm from its centre, it turns less than 2°.
   - Measure creep with 0 and 3 `noslip` iterations, and what each costs in time. Pick one and say why.
2. **Wheels.** A wheel that spins faster than it rolls slips with the right force. A robot parked on a 10° slope stays put. Report its creep.
3. **Gears with play.** An optional `backlash` in radians. Write the exact format change you want in your results.
4. **Blow-ups.** Find three robots that make the simulation unstable. Each must stop the run with a message a person can act on.
5. **Speed.** Measure where a step's time goes: MuJoCo itself, looking things up by name, or copying contacts out. Then fix what matters.
6. **Many runs.** Start and throw away 200 simulations. Memory must not grow.
7. **Other browsers.** A page or test that runs the wall stopper for 3 s and prints a hash of every position. Compare Node with the app's
   built-in browser, and with any other browser you can open.

**Done when**
- A 30 g block held with 1.5 N per jaw slips less than 0.5 mm in 10 s, at 1 ms steps.
- It drops at 0.8 times the force friction needs, and holds at 1.25 times, for three pairs of materials.
- The vertical contact force equals m(g + a) within 2% during a lift.
- The hash matches between Node and the browser, or you can say exactly where they part.
- Your results give microseconds per physics step for the wall stopper and for the clamp, before and after.
