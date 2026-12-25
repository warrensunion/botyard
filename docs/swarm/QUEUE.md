# Queue

Kept by the lead session. [README.md](README.md) says who owns what.

## Jobs

| Job | State |
|---|---|
| 01 Physics | Ready |
| 02 Chips | Ready |
| 03 Arm and gripper | Ready |
| 04 CAD import | Ready |
| 05 Builder | Ready |
| 06 AI tools | Ready |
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
| Belts and gear trains | After 01 proves gears |
| Camera, and tasks that need vision | After 03, which gives it something to look at |
| Pico and Raspberry Pi | The Pico emulator's timing needs real work first. See RESEARCH.md section 3 |
| Machines from `../innards` | After 04, which reads the files they'd come in |
| A public demo | After milestones 2 and 3. Needs the in-browser compiler and the licence notes in RESEARCH.md section 6 |
