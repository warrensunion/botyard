# botyard

A browser sandbox for building robots from real components. An AI writes the firmware, and it runs on an emulated chip wired to a physics simulation.

- `docs/KICKOFF.md`: the goal, decisions already made, and milestones
- `docs/SPEC.md`: interfaces between lanes and who owns which folder (written during the first session)
- `docs/STATUS.md`: what works now and what's next

## Rules that keep it real

- Robot code reaches the physics only through pins, circuits and motors. No shortcuts that move parts directly.
- A gripper holds things by friction and force, never by attaching them.
- Numbers for real components come from a datasheet, with the source recorded in the part's file.
- Code written by the AI runs only in the emulator or a sandboxed worker.
- Paid model calls need Warren's OK. Use recorded responses in tests.

## This machine

- 6 cores, 16 GB of RAM, integrated Intel graphics. Other projects run on it at the same time.
- Heavy jobs, such as full builds of large dependencies and long simulation sweeps, run one at a time across all projects. Wrap them so they hold the Windows named mutex `Global\projects-heavy-job` while they run. If the holder dies, the next one waiting gets an abandoned-mutex error but does hold the lock.

## Git

- Commit each finished piece with a message that says what changed and why. Don't pad or split commits to raise the count.
- Merge lane branches into `main` with a merge commit, after tests and review pass, then push.
