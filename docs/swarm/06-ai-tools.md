# 06 AI tools

Milestone 3: Claude Code gets the job done from one sentence, and fixes its own failures on the way.

**Your files:** `src/ai/lab/`, `src/ai/mcp/`, `src/ai/trials/`, `.mcp.json`.

**Starts from:** the nine tools' names and inputs in `src/ai/tools.ts`, and a `Lab` that already writes, compiles, runs and judges the wall
stopper. Four tools answer "isn't built yet", and `camera_frame` will need a small renderer of its own, since Node has no screen.

**Build**
1. **Finish the nine tools.** Events come first ("5 V rail fell to 2.6 V for 4 ms; two motors starting"), then a short table, then details on
   request. Mark what the robot could sense and what only the simulator knows. Keep to the sizes in the AI research.
2. **An MCP server** over stdio with `@modelcontextprotocol/server`, started by `.mcp.json`. Log to stderr only. Save each run as it ends.
3. **No way to cheat.** Hash the task, robot, parts and goal code, put the hashes in every result, and refuse to score if any differ from the
   committed versions.
4. **Trials.** One command runs a fixed sketch over many seeds and reports k out of n with a 95% interval, resuming if it's stopped.
5. **Attempts.** A script that would run many fresh Claude Code tries from one sentence, with only our tools. **Don't run it.** It uses Warren's
   plan, so it needs their OK. Test it with a pretend model that plays back recorded answers.

**Done when**
- Every tool is tested with good input, bad input and a run that doesn't exist.
- A session you play yourself, calling the tools by hand, takes the wall stopper from an empty sketch to a pass, with at least one failure it
  worked out from what the tools said. Save it as a recording for job 09, with the compiled program for each run.
- A second session stops `examples/brown-out` resetting on 20 of 20 seeds. Start it from a sketch without the comments, which give the answer
  away. It can't pass the whole task: those batteries leave the distance sensor under its 4.5 V, so it never answers.
- Changing one byte of a task, part or goal file makes scoring refuse, with a message that names the file.
- The wall stopper's pass rate over 50 seeds is in your results, with its interval.
- The exact command for a real attempt is in your results, with what it would use up, ready for Warren to approve.
