# 05 Builder

Right now you can only run the robots we made. This lets a person make an exact copy of their own by hand. The other way in, reading a build
spec, is [job 11](11-build-specs.md), and it opens what it reads here.

**Your files:** `src/app/` except `panel.ts` and `panels.ts`.

**Starts from:** a 3D view, graphs, an editor, and `Session`, which already has `setRobot` and `addPart`. `src/core/assembly.ts` works out where
parts go and explains what's wrong when they don't fit. `checkWiring` in `src/circuits/check.ts` lists wiring mistakes. Job 07 is making it
smarter, and its shape won't change.

**Build**
1. **An empty bench** to start from, and **a parts drawer** with a search box. Drag a part in and it snaps to the nearest port that fits. Show
   which ports fit while dragging.
2. **Move, turn and remove** parts, with undo and redo for everything.
3. **Wiring.** Click a pin, then another. Show pin names on hover, colour wires by what they carry, and never let a wire hide the pins.
4. **A check before Run.** Show each wiring problem at the pin it's about. A fault asks before running. A warning doesn't.
5. **Tap a wire to graph its voltage.** Every wire's voltage already arrives with the probes. `Traces.wire(pin)` finds it.
6. **Save and open** robots as files, and keep the person's work and own parts if the page closes.
7. **Draw `display` models** for imported parts, falling back to the collision pieces.
8. **Phones.** Watching and running should work at 375 px wide. Building may ask for a bigger screen.
9. **When a build fails,** take the person to the line. Upload works, but only a good sketch has been clicked through.

**Keep the look.** Pale bench, green cutting mat, light panels. Warren cares how this feels, so spend time on the drag.

**Done when**
- The wall stopper can be built from an empty bench using only the interface, and it passes. Record the clicks in your results.
- Everything works by keyboard, with visible focus.
- Undo gets back to the start from any point in that build.
- The 3D view holds 50 frames a second while a robot runs, on a quiet machine.
- Screenshots at 1440 and 375 px are in your results folder.
