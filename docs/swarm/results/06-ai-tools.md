# 06 AI tools: results

December 25, 2026. **Claude Code did the wall stopper by itself, from one sentence, on its first sketch.** That is one try at the easy
task. Nothing went wrong in it, so Claude fixing its own failure is still to be shown.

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

## The real attempt

Warren approved one. Claude Code 2.1.355 with Opus 5.6 got "Drive forward and stop before you hit the wall.", an empty sketch and our nine
tools, and nothing else.

| | |
|---|---|
| What it did | Read the build, wrote a sketch, compiled it, ran it once, then checked it on 50 layouts by itself: 50 of 50 |
| **Our score** | **10 of 10** layouts it hadn't seen |
| What it used | 6 turns, 1.1 minutes, 32,000 tokens in (21,700 re-read from cache), 2,400 out. About $0.13 at API prices, taken from the plan |

One try out of one only puts its true rate somewhere from 2.5% to 100%. It's saved as `src/ai/recordings/wall-stopper-alone.json`. Any more
need Warren's OK again:

```powershell
node src/ai/trials/attempts.ts examples/pick-up-wood --tries 1 --use-my-plan --claude <path>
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

- Claude working out a failure of its own. The two sessions above show the tools say enough, but they were played by the one who built them.
- Anything harder than the wall stopper. The arm that picks up the wood is the real test.
