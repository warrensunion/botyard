/** Something wrong with a person's file, in words meant for them. Any other error is RoboRig's own fault. */
export class Problem extends Error {}

export const TOO_DETAILED = 'This file has more than 500,000 triangles, which is more detail than RoboRig can use. Export it again with a coarser mesh'
