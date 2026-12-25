# 06 AI tools: results

December 25, 2026. Everything Claude Code needs to do the job is built, and tested without a real model. **No real attempt has been
made.** That uses Warren's plan, so it waits for a yes.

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

## A real attempt

```powershell
node src/ai/trials/attempts.ts --tries 3 --use-my-plan
```

- **What it does.** Three fresh tries at "Drive forward and stop before you hit the wall." Each starts in an empty folder with an empty
  sketch and only our nine tools. We score its last sketch ourselves, on 10 layouts it can't have run.
- **What it uses up.** Estimated from the rehearsal: a try as short as the one above is about 140,000 tokens in, nearly all of them re-read
  from cache, and 5,000 to 40,000 out. At API prices that's $0.25 to $1. A try may take up to 60 turns, which could be several times
  more. The script prints the real figures.
- **Money.** It takes API keys out of the environment, and stops before the first answer unless Claude Code says no key is in use. It can't
  see whether your plan has extra usage switched on. If it does, going past your limit costs money.
- **First,** Warren has to log in once with `claude auth login`. Checked on December 25: the copy that comes with the desktop app isn't
  logged in by itself, and `claude` isn't on the PATH. `--claude <path>` points at a copy.
- **Rehearsed** with the real Claude Code 2.1.355 and a pretend model on this computer (`--rehearse`, free). It got our nine tools and no
  others, and nothing from Warren's own settings.

## How cheating is stopped

- Every result names the commit and the hashes of the task, robot, parts, goals and simulator. Change one byte and scoring refuses,
  naming the file. Installed packages, such as MuJoCo itself, aren't covered.
- The AI can run layouts 0 to 999. Scores use 1001 and up. The app can show those too.
- **A review found a real hole:** a sketch could make the compiler copy any file on this computer into the program, and print it. We now
  check every file the compiler opened and all the assembly it wrote. The reviewer then tried to get past that and couldn't. One cost: a
  sketch can't contain the text ".include", even to print it.

## Not tested, or not good

- Whether Claude can do it alone. The one that played these by hand had built the simulator, so it says nothing about that.
- Whether a plan login works with the flags the script uses. The rehearsal used a stand-in login.
- Solving pick-up-wood through these tools. Only its build and a run of its finished sketch were looked at.
