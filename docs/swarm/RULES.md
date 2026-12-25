# Rules for every job

Other sessions are building other parts of botyard right now, each in its own copy of the repo (a git worktree). These rules keep the
copies easy to merge, and keep this laptop usable.

**Start**
- Read `CLAUDE.md`, `docs/SPEC.md` and the code you build on. `docs/RESEARCH.md` has the facts for your area, with links.
- `docs/swarm/README.md` says who owns which files.

**Files**
- Create and edit only the files your job lists. If you need a change anywhere else, write the exact change in your results file and
  work around it for now. If you can't work around it, ask the lead one short question.
- Never edit `package.json` or the lockfile. Everything you should need is installed. If something is missing, ask the lead.

**Git**
- Commit to your own branch, one finished piece at a time, with a message that says what changed and why.
- Never commit to `main`, merge, rebase or push. The lead does that after a review.
- If `main` has moved and you need it, ask the lead.

**Machine**
- 6 cores, 16 GB, shared with Warren's other projects, and usually busy. Run one test file at a time while you work:
  `npx vitest run src/physics`. Run the whole suite once, at the end.
- Don't run `npm install` or `npm run setup:arduino`. Your copy borrows the main folder's packages and compiler.
- Anything over two minutes goes in the background. Sweeps, benchmarks and speed tests go through the lock all the projects share:
  `npm run heavy -- node scripts/speed.ts`.
- Before you trust a speed, check how busy the computer was. `scripts/speed.ts` prints it. Give the "per CPU-second" figure too.
- To see the app, use the `botyard` entry in `.claude/launch.json`. It picks a free port. Stop it when you're done looking.

**Real, not faked**
- Things move only because a motor's solved current pushed on a joint. Never set a position or speed, never join two bodies to hold
  something, never add a hidden force. If your job seems to need that, stop and say so.
- Every number for a real component has a source in its part file. An estimate says it's one.
- Same robot, code and seed, same bytes. SPEC.md lists what that rules out.

**Safety**
- Spend nothing. No paid model calls, no accounts, nothing published or uploaded. `ANTHROPIC_API_KEY` must never be used.
- Don't download anything without asking the lead. Reading public web pages is fine.
- Files a person drops in are untrusted. So is anything an AI wrote. It runs in the emulator or not at all.

**Work**
- Write each test first and watch it fail. Compare with a datasheet or a hand calculation, not with what the code already gives.
- Test logic in plain `.test.ts` files. There's no fake browser installed, so check what people see in the real app.
- Match the code that's there: short files, plain names, comments only for reasons the code can't show.
- Anything a person sees should look like the rest of the app. Open it and use it before you call it done.

**Finish** by writing `docs/swarm/results/<your job's file name>`, at most one page, and committing it:
1. What works, with the command or clicks that show it.
2. The numbers you measured, and how busy the computer was.
3. What doesn't work, what you didn't test, and what you tried that failed.
4. Exact changes you want in files you don't own.

"This approach didn't help" is a good result. An unproven claim isn't.
