# 04 CAD import

Milestone 4: drop in a STEP file, attach it to a robot, and it works.

**Your files:** `src/cad/` except `src/cad/editor/`, and `tests/cad/`. Job 08 builds on `kernel.ts`, `solid.ts` and `make-part.ts`, so add
to them but don't change what's there.

**Starts from:** the OpenCascade kernel loading in Node, exact mass checked against a hand calculation, and `makePart`, which turns a solid
into a part file. A part collides as one lump until you improve it. An empty Import tab shows at `/?panels`.

**Build**
1. **The kernel in the browser,** in its own worker, loaded only when the tab opens. Start a new one for each file, and stop it after.
2. **Readers:** STEP, STL, 3MF and GLB. Ask for units when the file doesn't say, and show the part beside an Uno at each likely size.
3. **Check and repair** meshes with `manifold-3d`. Say what was wrong and what you changed. Refuse what you can't fix.
4. **Collision shapes,** in this order: boxes and cylinders where they fit, exact wedges around round holes, then automatic splitting. Aim for
   1 to 8 pieces and never more than 32. RESEARCH.md section 7 says why.
5. **Mounting.** Find flat faces and round holes, and let the person click one to make it a port.
6. **The panel:** drop a file, see it, answer at most three questions, and it's in the library.

**Done when**
- Seven solids you can work out by hand match their volume, centre and inertia to 0.1%, from STEP and from STL: a box, a cylinder, a tube, a
  plate with a hole, an L-bracket, a wedge, and a lopsided one.
- A peg drops through a 16 mm hole, and doesn't through a filled one.
- Broken files each give a plain message, never a crash: a missing triangle, one flipped, one doubled, an inside-out shell, a cut-off file, a
  200 MB file and a text file renamed `.step`.
- An imported bracket carries a sensor on the wall stopper, and the robot still passes.
- Your results give the time from drop to ready for a small and a large part.
