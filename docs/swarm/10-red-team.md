# 10 Red team

Break everything the other jobs built, and look for places where botyard cheats. Run this last.

**Your files:** `tests/attacks/`. Don't fix anything. Report it.

**Attack**
1. **Shortcuts in the physics.** Find anything that moves without a motor's current behind it. Cut every wire: does anything still turn? Hold the
   chip in reset. Search for writes to positions, speeds and forces. Follow each one back to a current.
2. **Grippers that attach.** Set friction to zero while a block is held. It must fall at once. Check for welds, adhesion or constraints on
   anything a robot carries.
3. **Energy from nowhere.** Add up what the battery gives and what the motors and resistors take. Look for a robot that gains.
4. **Numbers.** Take 20 datasheet values at random and open their sources. Are they really there, in those units?
5. **The goals.** Pass each task without doing it. Throw the block in, tip the robot over, drive round the wall, or do it in the first
   millisecond.
6. **The AI's tools.** Change a task, a part or a score through them, or through a sketch. Print text that looks like a tool result. Read a file
   on this computer through the compiler. `src/chips/compile/allowed.ts` lists the ways already closed.
7. **Files people drop in.** Lying sizes, huge counts, text that runs as code, and names that leave the folder. Use small files and a memory
   limit.
8. **Same seed, same result.** Run other simulations beside it, change the speed, pause it, and use another browser.
9. **Tests that can't fail.** Break ten lines that matter, one at a time, and list the ones no test notices.
10. **Claims.** Rerun every number in `README.md`, `docs/STATUS.md` and `docs/swarm/results/`.

**Done when**
- Each real problem has a small test marked `it.fails`, with the reason, so it turns red once someone fixes it.
- Your results rank problems by how badly they'd mislead someone, then list what held up.
- Every claim you couldn't repeat is listed with both numbers.
