# Queue

Kept by the lead session. [README.md](README.md) says who owns what.

On December 24 Warren chose to have one session do these in turn, not a swarm. The order now follows the milestones: 03, 06, 04, 08,
then the rest.

## Jobs

| Job | State |
|---|---|
| 01 Physics | Ready |
| 02 Chips | Ready |
| 03 Arm and gripper | Done. [Results](results/03-arm-and-gripper.md) |
| 04 CAD import | Next |
| 05 Builder | Ready |
| 06 AI tools | Built and rehearsed. A real attempt waits for Warren. [Results](results/06-ai-tools.md) |
| 07 Sensors and power | Ready |
| 08 Shape editor | Ready |
| 09 Chat panel | Ready |
| 10 Red team | After the others land |

## When a job finishes

1. Read its results file and its diff.
2. An agent that didn't write it reviews it, runs its tests and uses the feature in the real app.
3. Merge into `main` with a merge commit, make the shared changes it asked for, run every test, push.
4. Update the table, `docs/STATUS.md`, and any job it unblocks.

## Later

| What | Why not yet |
|---|---|
| Repulsors | Needs Warren to say what they mean by it. We read it as a coil against a magnet, and a ducted fan. Both are in RESEARCH.md section 4 |
| Servo current in real bursts | Part of 07. Averaging hides brown-outs from servos that are only holding. Needs the timing of a real one, best measured |
| Belts and gear trains | After 01 proves gears |
| Camera, and tasks that need vision | 03 is done, so there's something to look at |
| Pico and Raspberry Pi | The Pico emulator's timing needs real work first. See RESEARCH.md section 3 |
| Machines from `../innards` | After 04, which reads the files they'd come in |
| A public demo | After milestone 3's first real attempt. Needs the in-browser compiler and the licence notes in RESEARCH.md section 6 |
