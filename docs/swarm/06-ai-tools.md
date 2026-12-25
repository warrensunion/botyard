# 06 AI tools

Milestone 3: Claude Code gets the job done from one sentence, and fixes its own failures on the way.

**Your files:** `src/ai/lab/`, `src/ai/mcp/`, `src/ai/trials/`, `.mcp.json`.

**Starts from:** the nine tools' names and inputs in `src/ai/tools.ts`, and a `Lab` that already writes, compiles, runs and judges the wall
stopper. Four tools answer "isn't built yet".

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
- A session you play yourself, calling the tools by hand, fixes `examples/brown-out` using only what the tools said. Save it as a recording for
  job 09.
- Changing one byte of a task, part or goal file makes scoring refuse, with a message that names the file.
- The wall stopper's pass rate over 50 seeds is in your results, with its interval.
- The exact command for a real attempt is in your results, with what it would use up, ready for Warren to approve.
