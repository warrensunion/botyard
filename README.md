# RoboRig

A browser sandbox where you build a robot from real components, tell an AI what it should do, and watch it try.

The AI writes real firmware. It runs on an emulated Arduino, which drives simulated circuits and motors, which move the robot in a physics engine. You can also drop in your own CAD parts, or draw them in the app, and put them on a robot.

**Status:** a rover that stops before a wall, an arm that finds a wooden block and puts it in a bin, and fingers you can redesign to lift a soup can. Claude Code wrote working firmware for the first two by itself, each from one sentence, through the tools in `.mcp.json`. See [docs/STATUS.md](docs/STATUS.md) for how to run it and what is missing.
