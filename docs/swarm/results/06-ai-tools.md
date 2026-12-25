# 06 AI tools: results

December 25, 2026. **Claude Code did both jobs by itself, each from one sentence:** it stopped the rover before the wall, and it had the arm
find the block and put it in the bin. One try each, and both solved. With the arm it also found and fixed a fault of its own.

## Try it

- **In Claude Code:** open this repo. `.mcp.json` offers the `botyard` tools, with the wall stopper and an empty sketch. Set
  `BOTYARD_ROBOT=examples/pick-up-wood` for another robot.
- **How often a sketch works:** `npm run -s heavy -- node src/ai/trials/trials.ts examples/wall-stopper --count 50`. Stop it whenever you
  like; the same command carries on.
- **What the AI saw:** every session is saved in `runs/sessions/`: each call, sketch and compiled program.

## Two sessions, played by hand

Claude played both through the real MCP server, in the session that built it. They're in `src/ai/recordings/` for job 09.

| | What happened |
|---|---|
| Wall stopper, from an empty sketch | The first sketch passed once, then only **5 of 10**. The tools showed why: 7 cm between readings, then 7 cm of slide. Going slowly for the last half metre gave **10 of 10** |
| Brown-out, from its sketch without the comments | It reset 43 times in 3 s. Raising the power slowly, to 200 of 255, gave **no resets on 20 of 20**, driving at least 60 cm each time. It can't pass the whole task, because those batteries never give the distance sensor its 4.5 V |

## Numbers

The example's finished wall stopper passed on **50 of 50** layouts, 1001 to 1050, so its true rate is at least 92.9% (exact 95% interval).
It stopped 15.2 to 17.2 cm from the wall, where 5 to 30 is allowed, and took 3.19 to 4.17 s. Scored with commit `d4e3024`, in 36 s with
two workers, holding the heavy-job lock while other projects' programs were running. Load doesn't change the results, only how long they take.

## The two real tries

Warren approved both. Claude Code 2.1.355 with Opus 5.6 got the sentence, an empty sketch and our nine tools, and nothing else.

| | Stop before the wall | Pick up the wood |
|---|---|---|
| **Our score**, on layouts it hadn't seen | **10 of 10** | **10 of 10** |
| Its own check | 50 of 50 | 50 of 50, twice |
| Sketches it wrote | 1 | 3: one to test the sensor and poses, one that worked, one that was kinder to the gripper |
| Turns and time | 6, in 1.1 minutes | 17, in 23.9 minutes, nearly all simulation on a busy computer |
| At API prices, though it came from the plan | $0.13 | $0.37 |

- **The fault it fixed.** Its arm sketch already passed 50 of 50. The tools warned that the gripper servo was stalled at 0.7 A, which would
  overheat a real one. It changed the sketch to squeeze hard for half a second and then hold with 5 N a jaw, not 11. No warnings after that.
- **What that doesn't show.** No goal ever failed, so we haven't seen it recover from a run that went wrong. And one try of each says little
  about how often it works: the true rate could be anywhere from 2.5% up.
- Both are saved in `src/ai/recordings/`, as `wall-stopper-alone.json` and `pick-up-wood-alone.json`.

Any more tries need Warren's OK again:

```powershell
node src/ai/trials/attempts.ts examples/pick-up-wood --tries 1 --minutes 120 --use-my-plan --claude <path>
```

- We score the last sketch ourselves, never what Claude says about it. A usage limit ends the try without counting it.
- It takes API keys out of the environment, and stops before the first answer unless Claude Code says no key is in use. It needs
  `claude auth login` once. If a plan has extra usage switched on, going past its limit costs money.
- `--rehearse` does all of it with a pretend model, for free.

## How cheating is stopped

- Every result names the commit and the hashes of the task, robot, parts, goals and simulator. Change one byte and scoring refuses,
  naming the file. Installed packages, such as MuJoCo itself, aren't covered.
- The AI can run layouts 0 to 999. Scores use 1001 and up. The app can show those too.
- **A review found a real hole:** a sketch could make the compiler copy any file on this computer into the program, and print it. We now
  check every file the compiler opened and all the assembly it wrote. The reviewer then tried to get past that and couldn't. One cost: a
  sketch can't contain the text ".include", even to print it.

## Not tested, or not good

- Recovering from a run that failed, and how often it succeeds over many tries.
- `read_build` doesn't say how far the jaws are from the elbow. Claude measured it off the pictures as 14.8 cm. It is 15.
- `run` reports the block as slipping when the arm is only letting go of it.
