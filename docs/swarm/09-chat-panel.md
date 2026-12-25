# 09 Chat panel

Say what the robot should do, and watch the AI write code, run it, see it fail and fix it.

**Your files:** `src/ai/chat/`.

**Starts from:** `ChatModel`, the one door to any model, `RecordedModel`, which plays back a saved conversation for free, and an empty AI tab at
`/?panels`. Job 06 is making a real recording. Until it lands, write one by hand from what `Lab` returns.

**Build**
1. **The panel.** What you asked, what the AI said, and a card for each tool call: what it did, in words, and what came back. Runs show their
   verdict. Firmware changes show as a diff.
2. **It drives the bench.** When the AI writes code or runs it, the real robot in the 3D view does it, so the person sees what it sees.
   `bench.open` loads a recording's compiled programs with no compiler, and `setSeed` picks the same layout the AI ran.
3. **Undo this turn,** which puts back the firmware from before.
4. **Stop,** at any moment, cleanly.
5. **A local connection to Claude Code,** in `server.ts`: it would start `claude -p` with only our tools. **Build it switched off, and never run it.**
   It uses Warren's own plan, and nobody has confirmed that's allowed for a panel like this. Remove `ANTHROPIC_API_KEY` from what it starts,
   accept requests only from our own page (see `src/chips/compile/server.ts`), and test it against a pretend `claude`.
6. **With no model,** the panel plays a recording and says so plainly. The public demo will work that way.

**Done when**
- The recording plays from start to finish with the robot moving, and passes its task.
- Stop leaves the robot, firmware and panel in a state you can carry on from. Tested at five random moments.
- Another website can't start anything through the local connection. Test it with a wrong origin, a wrong host and no origin.
- Text from the model or a sketch can't run as code in the page. Test it with HTML and a `javascript:` link.
- A screen reader hears new messages without being flooded.
