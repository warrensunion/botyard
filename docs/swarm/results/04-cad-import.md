# 04 CAD import: results

December 25, 2026. **Drop in a CAD file and it becomes a part you can put on a robot.** An imported bracket carries the wall stopper's
distance sensor, and the robot still stops before the wall: layouts 0, 1 and 2 in the tests, and layout 0 clicked through in the app.

## Try it

`npm run dev`, then **Import**. Drop a STEP, STL, 3MF or GLB, or press **Try the sample bracket**. Add it, click the face that sits on
the robot (or **Use the underside**), choose the distance sensor under **Holds**, click the face for that, and **Put it on**. Then Run.

Tests: `npx vitest run tests/cad`.

## What it does

- **Weight and balance.** Box, cylinder, tube, plate with a hole, L-bracket, wedge and a lopsided solid all match a hand calculation of
  volume, centre and inertia within 0.1%, from STEP and from STL. A STEP in inches does too.
- **Units.** STEP, 3MF and GLB files say theirs. For an STL it shows the part beside an Uno at each likely size, and you pick.
- **Broken files.** A missing, flipped or doubled triangle and an inside-out surface are mended, and it says so. A cut-off file, a text
  file renamed `.step`, a 200 MB file and an empty one each get a plain message. A file can be cancelled at any time.
- **Holes stay holes.** A 15.8 mm peg drops through a 16 mm hole, from STEP and from STL, and stays on top when the hole is filled.
- **Putting it on.** It starts with the sensor facing as it did, near where it was. If the part goes through something, it says what.
  Taking it off undoes only that, so a battery swapped in between stays swapped.

## Numbers

**From drop to ready, in the app.** Other projects were using all six cores the whole time, so expect better on a quiet computer. The last
column is the same import in Node, counted in processor time, which depends less on that.

| File | In the app | Processor time |
|---|---|---|
| Small: the sample bracket, a 59 KB STEP | 1.8 to 2.3 s, three runs | 1.8 s |
| Large: a 1.2 MB STEP with 96 screw holes, 24 posts and 4 ribs | 18 to 20 s, two runs | 14 s |
| Large: a 20 MB STL with 399,420 triangles | 7 s to the question about units, then 23 s, one run | 20 s |

| Shape | Pieces it collides as | Furthest from the real surface |
|---|---|---|
| Box, cylinder, ball, wedge | 1 | 0 |
| L-bracket | 2 | 0 |
| Plate with a 16 mm hole | 8 | 0.61 mm |
| Nut | 8 | 0.38 mm |
| Plate with one keyhole | 15 | 0.15 mm |
| 16-tooth gear with an 8 mm bore | 24 | 0.31 mm |
| Plate with 25 holes | 28 | 1.18 mm |
| Plate with 96 screw holes, 24 posts and 4 ribs | 23 | 9.6 mm: too much detail for 32 pieces, and it says so |

## What the reviews changed

An agent that didn't write the code reviewed it three times, with its own parts and its own measuring. The first two found real faults:
**open holes could turn solid without a word**, first a small hole in a big plate, then a cable hole in the wall of a box. Now every
opening is measured against the real part. In its last round none of 180 random parts had one shut without the app saying so.

## What it doesn't do

- **Round holes under 6 mm are filled in** for collisions unless you tick the box. They still show, and can still be clicked.
- **Some openings get blocked** when a part has very many, or when bores cross at right angles in one block: 10 of those 180 parts, nearly
  all plates with a drilled post. The app says how wide the widest is.
- A round hole becomes flats that just touch the circle, so what fits still fits. A peg up to 1 mm too wide sits about half a
  millimetre into the hole, not flat on top. A bore that's open to the edge, like a clamp, comes out up to 0.9 mm tight.
- Parts are gone when the page is reloaded. Nothing in RoboRig saves robots yet either.
- A hole that opens onto a curved surface can't be clicked, and faces can't be chosen from the keyboard.
- Weight assumes solid material. A 3D print with sparse infill weighs less.
- Real 3D scans weren't tried, only made-up rough meshes. We didn't measure what more pieces cost in simulation speed.
- The kernel is a 21.5 MB file (7 MB compressed), fetched the first time someone opens a STEP. It's LGPL, so the public demo has to
  serve it as its own file with its licence and source.
