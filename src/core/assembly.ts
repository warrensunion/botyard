// Works out how a robot's parts fit together: a tree of bodies, and wires joined into nets.
import type { Joint, PartFile, RobotFile } from './format.ts'
import { IDENTITY, mountPose, type Pose } from './math.ts'
import type { z } from 'zod'

export type PartLibrary = ReadonlyMap<string, PartFile>

export interface AssembledBody {
  /** "instance.body" */
  name: string
  instance: string
  part: PartFile
  body: PartFile['bodies'][number]
  parent: string | null
  /** Relative to the parent body. */
  pose: Pose
  joint: z.infer<typeof Joint> | null
}

export interface Net {
  id: number
  /** "instance.pin" */
  pins: string[]
  /** True if every pin on it is a digital signal, so no circuit solving is needed. */
  logicOnly: boolean
}

export interface Assembly {
  robot: RobotFile
  parts: Map<string, PartFile>
  /** Parents always come before their children. */
  bodies: AssembledBody[]
  nets: Net[]
  netOf: Map<string, Net>
}

const split = (ref: string): [string, string] => {
  const dot = ref.indexOf('.')
  if (dot < 1) throw new Error(`"${ref}" should look like part.port`)
  return [ref.slice(0, dot), ref.slice(dot + 1)]
}

export function assemble(robot: RobotFile, library: PartLibrary): Assembly {
  const parts = new Map<string, PartFile>()
  for (const [instance, { part }] of Object.entries(robot.parts)) {
    const file = library.get(part)
    if (!file) throw new Error(`${instance}: there is no part called "${part}"`)
    parts.set(instance, file)
  }
  return { robot, parts, bodies: placeBodies(robot, parts), ...joinWires(robot, parts) }
}

function placeBodies(robot: RobotFile, parts: Map<string, PartFile>): AssembledBody[] {
  const port = (ref: string) => {
    const [instance, id] = split(ref)
    const part = parts.get(instance)
    if (!part) throw new Error(`Mount names "${instance}", which is not in the robot`)
    const found = part.ports.find((p) => p.id === id)
    if (!found) throw new Error(`${instance} (${part.id}) has no port called "${id}"`)
    return { instance, part, port: found }
  }

  const bodies: AssembledBody[] = []
  const placed = new Set<string>()

  /** Adds a part starting from `entry`, walking out along its joints from there. */
  const addPart = (instance: string, entry: string, parent: string | null, pose: Pose) => {
    const part = parts.get(instance)!
    placed.add(instance)
    const seen = new Set<string>()
    const add = (id: string, parentName: string | null, at: Pose, joint: AssembledBody['joint']) => {
      seen.add(id)
      const name = `${instance}.${id}`
      bodies.push({ name, instance, part, body: part.bodies.find((b) => b.id === id)!, parent: parentName, pose: at, joint })
      for (const j of part.joints) {
        if (j.parent === id && !seen.has(j.child)) add(j.child, name, IDENTITY, j)
        else if (j.child === id && !seen.has(j.parent)) {
          throw new Error(`${instance} is held by its moving body "${id}". Mount it by "${j.parent}" instead`)
        }
      }
    }
    add(entry, parent, pose, null)
    const loose = part.bodies.find((b) => !seen.has(b.id))
    if (loose) throw new Error(`${part.id}: body "${loose.id}" has no joint to the rest of the part`)
  }

  const root = parts.get(robot.root)
  if (!root) throw new Error(`Root part "${robot.root}" is not in the robot`)
  addPart(robot.root, root.bodies[0]!.id, null, IDENTITY)

  let waiting = [...robot.mounts]
  while (waiting.length) {
    const next: typeof waiting = []
    for (const mount of waiting) {
      const child = port(mount.port)
      const parent = port(mount.to)
      if (!placed.has(parent.instance)) {
        next.push(mount)
        continue
      }
      if (placed.has(child.instance)) throw new Error(`${child.instance} is mounted twice`)
      if (child.port.kind !== parent.port.kind) {
        throw new Error(`${mount.port} (${child.port.kind}) does not fit ${mount.to} (${parent.port.kind})`)
      }
      const [dx, dy] = mount.offset
      const [ax, ay] = parent.port.area ?? [0, 0]
      if (Math.abs(dx) > ax + 1e-9 || Math.abs(dy) > ay + 1e-9) throw new Error(`${mount.port} is off the edge of ${mount.to}`)
      addPart(child.instance, child.port.body, `${parent.instance}.${parent.port.body}`, mountPose(parent.port, child.port, mount.offset, mount.turn))
    }
    if (next.length === waiting.length) throw new Error(`Not connected to the robot: ${next.map((m) => split(m.port)[0]).join(', ')}`)
    waiting = next
  }
  const floating = [...parts.keys()].filter((p) => !placed.has(p))
  if (floating.length) throw new Error(`Not mounted on anything: ${floating.join(', ')}`)
  return bodies
}

function joinWires(robot: RobotFile, parts: Map<string, PartFile>): Pick<Assembly, 'nets' | 'netOf'> {
  const group = new Map<string, string>()
  const kind = new Map<string, string>()
  for (const [instance, part] of parts) for (const pin of part.pins) {
    group.set(`${instance}.${pin.id}`, `${instance}.${pin.id}`)
    kind.set(`${instance}.${pin.id}`, pin.kind)
  }
  const find = (p: string): string => {
    const up = group.get(p)
    if (up === undefined) {
      const [instance, id] = split(p)
      throw new Error(parts.has(instance) ? `${instance} has no pin called "${id}"` : `Wire names "${instance}", which is not in the robot`)
    }
    return up === p ? p : find(up)
  }
  const join = (a: string, b: string) => group.set(find(a), find(b))
  for (const [instance, part] of parts) for (const tie of part.ties) for (const pin of tie) join(`${instance}.${pin}`, `${instance}.${tie[0]}`)
  for (const wire of robot.wires) join(wire.from, wire.to)

  const nets: Net[] = []
  const netOf = new Map<string, Net>()
  const byRoot = new Map<string, Net>()
  for (const pin of group.keys()) {
    const root = find(pin)
    let net = byRoot.get(root)
    if (!net) {
      net = { id: nets.length, pins: [], logicOnly: true }
      byRoot.set(root, net)
      nets.push(net)
    }
    net.pins.push(pin)
    if (kind.get(pin) !== 'logic') net.logicOnly = false
    netOf.set(pin, net)
  }
  return { nets, netOf }
}
