# Queue

Kept by the lead session. [README.md](README.md) says who owns what.

On December 24 Warren chose to have one session do these in turn, not a swarm. The order followed the milestones: 03, 06, 04, 08.
Next are 05 and 11, the two ways Warren wants to get a robot in, then the rest.

## Jobs

| Job | State |
|---|---|
| 01 Physics | Ready |
| 02 Chips | Ready |
| 03 Arm and gripper | Done. [Results](results/03-arm-and-gripper.md) |
| 04 CAD import | Done. [Results](results/04-cad-import.md) |
| 05 Builder | Next. It's one of the two ways to get your own robot in, see "What it's for" in [KICKOFF.md](../KICKOFF.md) |
| 06 AI tools | Done. [Results](results/06-ai-tools.md) |
| 07 Sensors and power | Ready |
| 08 Shape editor | Done. [Results](results/08-shape-editor.md) |
| 09 Chat panel | Ready |
| 11 Build specs | After 05. Needs Warren to show what a spec looks like |
| 10 Red team | After the others land |

## When a job finishes

1. Read its results file and its diff.
2. An agent that didn't write it reviews it, runs its tests and uses the feature in the real app.
3. Merge into `main` with a merge commit, make the shared changes it asked for, run every test, push.
4. Update the table, `docs/STATUS.md`, and any job it unblocks.

## Later

| What | Why not yet |
|---|---|
| Repulsors | Milestone 6. KICKOFF.md says what they are: electromagnets against magnets, and ducted fans. RESEARCH.md section 4 has both |
| Servo current in real bursts | Part of 07. Averaging hides brown-outs from servos that are only holding. Needs the timing of a real one, best measured |
| Belts and gear trains | After 01 proves gears |
| Camera, and tasks that need vision | 03 is done, so there's something to look at |
| Pico and Raspberry Pi | The Pico emulator's timing needs real work first. See RESEARCH.md section 3 |
| Machines from `../RepliCore` | After 04, which reads the files they'd come in |
| A public demo | Needs the in-browser compiler and the licence notes in RESEARCH.md section 6 |
