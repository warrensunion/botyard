# 03 Arm and gripper: results

December 24, 2026. The arm finds the block with its distance sensor, picks it up and drops it in the bin, on **50 of 50 layouts**.

**See it:** open **Pick up the wood** in the app, or run `node scripts/run.ts examples/pick-up-wood --serial`. Add `--seed 7` for
another layout.

## What it's made of

| Part | Notes |
|---|---|
| `servo-mg996r`, `servo-sg90`, `servo-mg90s` | Within 10% of their datasheets for speed, stall torque and stall current |
| `gripper-parallel` | An MG90S, one pinion and two racks. Opens 0.6 to 63 mm. Two rubber pads a jaw |
| `arm-base`, `arm-turret`, `arm-upper`, `arm-forearm` | Printed parts on a 0.96 kg steel base. 100 mm from shoulder to elbow, 150 mm from elbow to jaws |
| `supply-5v-10a` | The servos' own supply. The Uno runs from the battery, and they share a ground |

## Hand calculations

**Can the shoulder lift it?** The hardest reach is 203 mm out. Everything past the shoulder, times how far out it hangs:

| | Mass | Out | Torque |
|---|---|---|---|
| Upper arm | 22 g | 34 mm | 0.007 N·m |
| Elbow servo | 55 g | 88 mm | 0.047 N·m |
| Forearm | 30 g | 124 mm | 0.036 N·m |
| Gripper | 63 g | 171 mm | 0.107 N·m |
| Block | 30 g | 203 mm | 0.060 N·m |
| **Total** | | | **0.257 N·m** |

An MG996R gives about 0.89 N·m at 5 V, so the shoulder uses 29% of what it has. MuJoCo's own gravity term gives the same 0.197 N·m for
the arm without the block.

**How hard does it squeeze?** Closing 1 mm too far asks the servo for 2.9° more than it can reach. The pads give a little, which leaves it
2.3° short, and it answers that with 45% power. That is 5.0 N a jaw by hand, and 4.95 N in the simulation. Friction needs 0.25 N a jaw to hold 30 g on rubber.

**Three servos on the Uno's 5 V pin.** Three SG90s starting together should pull it to 3.84 V, and the simulation agrees within 4%.
Three MG996Rs reset it.

## Nothing else holds the block

- The upward force from the two jaws is measured and has to equal the block's weight.
- In the air, only the two jaws ever touch it.
- At half squeeze, rubber can carry 318 g and bare plastic 185 g. It lifts 240 g with rubber, drops it with plastic, and drops it at
  half that squeeze again.
- **The brief asked for smooth jaws, or half the force, to drop the block.** They don't drop this one: at 30 g it needs only 0.25 N a
  jaw. So the test uses a 240 g block, where friction decides.

## The 50 layouts

All 50 passed on the first try, each in about 15.4 s. With 50 of 50, the true rate is at least 92.9% (exact 95% interval).

| | Range over the 50 |
|---|---|
| Where the block started | 161 to 200 mm out, 11.1° right to 10.7° left |
| Worst error in direction | 1.7°, which is 5 mm sideways. The open jaws leave 13.5 mm each side |
| Worst error in distance | 4.6 mm |
| Highest current from the servos' supply | 2.8 A of its 10 A |

**What this doesn't show.** The layouts move the block but never turn it, so it always faces the same way. Turned blocks, other sizes and
a cluttered table are untested.

## Changes outside the job's files

- A shape can name its own `material`, so rubber pads can sit on a printed jaw.
- `BridgedWinding` in `src/circuits/elements.ts`: a motor behind its own bridge, where only the supply wires come out. Braking turns
  into heat inside the servo, so it no longer pumps up the rail. A load that pushes the servo faster than its supply would still can.
- `gearTorque` is split out of the gear motor so the servo shares it.
- The camera goes round the front of anything taller than 15 cm, and keeps it clear of the task card.
- New port kinds: `servo-micro-mount` and `servo-micro-horn`.

## What isn't real yet

- **How far an MG996R turns is disputed.** Tower Pro says 0 to 159°, their own datasheet says about 120°. As built here, one
  servo turns 36° right to 75° left and the shoulder leans up to 73°, past the 60° each way of the shorter figure. No joint covers more
  than 111° in all, so a 120° servo would still do if its horn were fitted off centre and the sketch's pulses shifted to match.
- Real distance sensors miss an echo now and then. This one never does. The sketch copes: a test blanks every fifth ping.
- **Brown-outs from a servo that's only holding are hidden.** It draws full current in short bursts, and we average them. By hand, one
  MG996R holding at 40% power on the Uno's own 5 V pin would dip it to about 3.5 V in each burst. We show a steady 5 V. Starts and stalls
  at full power are right.
- A servo thrown into reverse at full speed draws more than its graph's top, so the line goes flat there. The number beside it is right.
- No backlash, and no overheating.
- How stiffly a servo holds, and how it damps itself, are estimates.
- The sketch is told that the block is 35 mm wide. It measures where the block is, not how big.
