import type { PartSet } from '../set.ts'
import base from '../../../parts/arm-base/part.json' with { type: 'json' }
import forearm from '../../../parts/arm-forearm/part.json' with { type: 'json' }
import turret from '../../../parts/arm-turret/part.json' with { type: 'json' }
import upper from '../../../parts/arm-upper/part.json' with { type: 'json' }
import bare from '../../../parts/gripper-bare/part.json' with { type: 'json' }
import finger from '../../../parts/finger-notched/part.json' with { type: 'json' }
import mirroredFinger from '../../../parts/finger-notched-mirrored/part.json' with { type: 'json' }
import gripper from '../../../parts/gripper-parallel/part.json' with { type: 'json' }
import mg90s from '../../../parts/servo-mg90s/part.json' with { type: 'json' }
import mg996r from '../../../parts/servo-mg996r/part.json' with { type: 'json' }
import sg90 from '../../../parts/servo-sg90/part.json' with { type: 'json' }
import supply from '../../../parts/supply-5v-10a/part.json' with { type: 'json' }
import { servo } from './servo.ts'

/** Servos, arm links and grippers. */
export const ARM: PartSet = { parts: [base, turret, upper, forearm, gripper, bare, finger, mirroredFinger, mg90s, mg996r, sg90, supply], models: { servo } }
