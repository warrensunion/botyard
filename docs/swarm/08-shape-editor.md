# 08 Shape editor

Milestone 5: design a gripper finger here, and use it to pick up something the standard one can't.

**Your files:** `src/cad/editor/`, `tests/editor/`.

**Starts from:** the OpenCascade kernel (`src/cad/kernel.ts`), and `makePart`, which turns a solid into a part file. `@salusoft89/planegcs`,
FreeCAD's sketch solver, is installed and untried. An empty Shapes tab shows at `/?panels`. Job 04 is putting the kernel in a browser worker.
Until that lands, load it in your own.

**Watch out:** `makePart` fills every hollow unless you pass it `hulls`, so a notched finger would act like a flat one. Split your own solids
into convex pieces. From a sketch pulled straight up, that's cutting its outline into triangles or convex polygons. Job 04 is writing a
general splitter, but don't wait for it.

**Build**
1. **Sketches:** lines, arcs, circles and rectangles, snapped as you draw. Constraints for length, angle, parallel, equal and touching. Show what
   can still move, and name the constraint that clashes.
2. **Solids:** pull a sketch up, spin it round, cut a hole, round an edge, combine two shapes.
3. **A history** you can go back into. Change a length and everything after it follows. If a later step breaks, say which and keep the rest.
4. **Gears:** a real involute gear from its tooth count and size, with a warning when the teeth would be undercut.
5. **Use it.** Pick a material, mark where it mounts, and it's in the parts library. Export STEP and STL for printing.
6. **Starting shapes:** a gripper finger, a wheel and a bracket, so nobody faces an empty screen.

**Done when**
- A finger with a V-shaped notch, drawn in the editor, holds a round dowel that a flat finger drops. Use the clamp in
  `src/physics/physics.test.ts`, or job 03's gripper if it has landed.
- Two gears made here turn together at the right ratio, by geometry, to within 0.5%.
- A saved design opens again and gives the same solid, to 9 digits.
- Dragging a point in a sketch of 30 constraints stays above 30 updates a second on a quiet machine.
- A person who hasn't seen it can make a bracket with two holes. Write down the clicks.
