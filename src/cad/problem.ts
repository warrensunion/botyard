/** Something wrong with a person's file, in words meant for them. Any other error is botyard's own fault. */
export class Problem extends Error {}

export const TOO_DETAILED = 'This file has more than 500,000 triangles, which is more detail than botyard can use. Export it again with a coarser mesh'
