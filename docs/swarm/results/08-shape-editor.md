# 08 Shape editor: results

December 25, 2026. **Fingers designed in the app lift a soup can that the standard gripper can't get round.** This page also covers your own
objects in the world, which Warren asked for along the way.

## Try it

`npm run dev`, open **Pick up the can** and press Run. Then **Shapes**, **Notched finger**, change it, **Use it**, sit it on the left jaw,
**Use the underside**, **Put it on**, Run. Its mirror image goes on the other jaw. Go back and change the shape, and both fingers follow.

Tests: `npx vitest run tests/editor tests/world tests/arm/fingers.test.ts tests/cad/pair.test.ts`.

## What it does

- **Sketches** with lines, arcs, circles and rectangles that snap as you draw. Rules for length, angle, parallel, equal, touching and more.
  A rule that can't hold is refused, and it names what it clashes with.
- **Solids:** pull up, spin, drill, round or bevel an edge, add, cut, keep the overlap. Every step can be changed later. If a later step
  breaks, it says which and keeps the rest.
- **Gears** from a tooth count and size, with a warning when teeth would be undercut.
- **Use it:** pick a material, put it on the robot, or save it as STL, STEP or a design to open again.
- **World:** add boxes, balls, cylinders, ramps or your own parts, drag them about, and swap one for the thing the robot has to pick up.
  They rest on whatever is under them, so a ball can start on a ramp. It rolls down at 5/7 of g sin θ, as a solid ball should.
- **Your changes stay** while you look at another example, until the page is reloaded. **Start over** undoes them.

## The can

It's a No. 1 picnic can, 65.3 mm across the body. `tasks/lift-can.json` has the sources. We put it at 350 g, an estimate for soup and can
together.

| Gripper | Can as it is, friction 0.3 | Slippery can, friction 0.15 |
|---|---|---|
| Standard | Can't get round it: it opens to 63.4 mm | |
| Notched fingers | Lifted, squeezing under 8 N a side | Lifted |
| The same fingers with the notch filled in | Held, squeezing over twice as hard | Dropped, at the full 11 N |

So the notch isn't the only thing that helps: these fingers also open wider. The notch is what lets them squeeze gently and hold a slippery can. The
0.3 is a low guess, because we found no measured figure for printed plastic on steel.

## Numbers

| Asked for | Got |
|---|---|
| Two gears at the right ratio within 0.5% | Within 0.5%, over any quarter of a tooth |
| A saved design gives the same solid to 9 digits | It does |
| Dragging in a sketch of 30 rules, over 30 updates a second | 0.8 ms of processor time a move with 34 rules, where 33 ms is allowed. Drawing the page isn't in that, and the frame rate wasn't measured |
| The biggest sketch allowed: 120 lines, 120 rules | Up to 0.22 s a move in the browser when every line has a length |
| A bracket with two holes | About 15 clicks and one or two typed numbers from nothing. Two clicks with the ready-made one |

The computer was 75 to 97% busy with other projects.

The clicks, from nothing: Shapes, Nothing yet, Drawing, Standing facing you, seven for the outline, Done, type how far to pull it, click a
face, Drill here, click again for the second hole. **We counted these ourselves.** Nobody new to it has tried.

## What the reviews found

An agent that didn't write the code used the app five times and found 37 faults: designs that could be lost, files that froze or blanked the page,
things starting inside each other or the robot, and one part breaking another example's robot. All are fixed but two small ones, listed below, and this: the task's sentence still says "soup
can" after you swap the can, with a line under it saying what's there instead. Each fix that could be tested outside the page has a test.
Then 30,000 random changes to the world left nothing overlapping or in the air, and 50,000 parts put on and taken off never lost a piece of the robot.

## Not there, or not checked

- Imported parts, and where your parts go on a robot, are gone when the page is reloaded. Designs are kept.
- A new part put on the robot can start inside something in the world.
- With things packed close round the robot, some layouts come out the same as Layout 0, because there's no room to move anything.
- Two of your parts can each be in the other's way, so neither comes off (2 of 7,566 random tries). **Start over** clears it.
- With three of your parts on the arm, taking one off can take another's mirror finger with it. The arm's own fingers always come back.
- A pile of 30 parts on the robot takes about 2 s to settle after each change. 8 take about 0.1 s.
- Not checked: frame rate, touch screens, two tabs changing one design at once.
