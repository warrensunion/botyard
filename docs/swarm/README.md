# Swarm

Eleven jobs, most of which can run at the same time, each in its own copy of the repo. Each has its own files, so they don't collide.

For now one session does them in turn. [QUEUE.md](QUEUE.md) says which is next. What follows still holds if they're ever run side by side.

To start one by hand, open a new Claude Code session on this repo **with a worktree** and paste:

```
Read docs/swarm/RULES.md, then do docs/swarm/01-physics.md from start to finish.
```

| Job | Builds | Owns |
|---|---|---|
| [01 Physics](01-physics.md) | Contacts and gears that hold up to hand calculations | `src/physics/`, `tests/physics/` |
| [02 Chips](02-chips.md) | A faster, truer Arduino | `src/chips/`, `tests/chips/` |
| [03 Arm and gripper](03-arm-and-gripper.md) | An arm that picks up a wooden block | `src/parts/arm/`, its folders in `parts/`, `examples/pick-up-wood/`, `tasks/wood-in-bin.json`, `tests/arm/` |
| [04 CAD import](04-cad-import.md) | Drop in a STEP file, get a working part | `src/cad/` except `editor/`, `tests/cad/` |
| [05 Builder](05-builder.md) | Snap parts together and wire them by hand | `src/app/` except `panel.ts` and `panels.ts` |
| [06 AI tools](06-ai-tools.md) | Claude Code builds, runs and fixes firmware | `src/ai/lab/`, `src/ai/mcp/`, `src/ai/trials/`, `.mcp.json` |
| [07 Sensors and power](07-sensors-and-power.md) | More electronics, and a check before you switch on | `src/circuits/`, `src/parts/electronics/`, `src/parts/models/`, every other folder in `parts/`, `tests/parts/` |
| [08 Shape editor](08-shape-editor.md) | Draw your own part and use it | `src/cad/editor/`, `tests/editor/` |
| [09 Chat panel](09-chat-panel.md) | Tell it what to do and watch it work | `src/ai/chat/` |
| [11 Build specs](11-build-specs.md) | Read a robot's build spec and put it on the bench | `src/spec/`, `tests/spec/` |
| [10 Red team](10-red-team.md) | Tries to break and cheat all of the above | `tests/attacks/` |

The lead owns everything else. [SPEC.md](../SPEC.md) lists it.

**Order.** Start them from the top. The first three unlock the most. 11 needs 05, and 10 runs last.

**Pacing.** Memory runs out before anything else does. Before starting each job, check that at least 4 GB is free under the commit limit
and the CPU isn't pinned:

```powershell
$o = Get-CimInstance Win32_OperatingSystem; "{0:N1} GB free" -f ($o.FreeVirtualMemory/1MB); (Get-Counter '\Processor(_Total)\% Processor Time' -MaxSamples 3).CounterSamples.CookedValue
```

If not, wait for one to finish. [QUEUE.md](QUEUE.md) says what's running.
