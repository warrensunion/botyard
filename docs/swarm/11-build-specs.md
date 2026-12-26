# 11 Build specs

Warren's idea for RoboRig is that it tests your robot designs. One way in is building a copy by hand (job 05). This is the other: hand over
the build spec, and the robot is on the bench.

**Your files:** `src/spec/`, `tests/spec/`.

**Starts from:** `robot.json` already holds a whole robot: its parts, how they're fixed together and every wire. `src/core/assembly.ts` and
`checkWiring` say what's wrong with one. Import turns CAD files into parts. After job 05, the bench can show a half-finished robot.

**Settle first, with Warren:** what a build spec looks like. A parts list with wiring? A written document? A CAD assembly? Get a real one
and build for that.

**Build**
1. **Read it.** A file with a fixed layout is read by plain code. Free text needs a model, so that goes through Claude Code and the MCP
   server, which adds no bill. Paid calls need Warren's OK.
2. **Match each part** to one in the library by its name or number. Say how sure the match is. **Never swap in a similar part without
   saying so.**
3. **List what's missing** before anything runs: parts we don't have, sizes the spec leaves out, wires that go nowhere. The person fills
   each one in, on the bench.
4. **Show it beside the spec,** so a person can check the copy is exact.
5. **Then test it,** the same as any robot.

A spec is an untrusted file. It can describe a robot, but it can't run code, name files on this computer or change a task's goals.

**Done when**
- The wall stopper, written as a spec by someone who hasn't seen `robot.json`, comes in with the same parts, mounts and wires, and passes.
- A spec with a part we don't have, a missing wire and a wrong part number gets all three named, and nothing is guessed in silence.
- One of Warren's own specs comes in.
