import { PartFile } from '../core/format.ts'
import type { PartLibrary } from '../core/assembly.ts'
import ballCaster from '../../parts/ball-caster/part.json' with { type: 'json' }
import battery2s from '../../parts/battery-2s-18650/part.json' with { type: 'json' }
import battery4aa from '../../parts/battery-4xaa/part.json' with { type: 'json' }
import battery4aaUsed from '../../parts/battery-4xaa-used/part.json' with { type: 'json' }
import chassis from '../../parts/chassis-2wd/part.json' with { type: 'json' }
import hcSr04 from '../../parts/hc-sr04/part.json' with { type: 'json' }
import tb6612 from '../../parts/tb6612fng/part.json' with { type: 'json' }
import ttMotor from '../../parts/tt-motor/part.json' with { type: 'json' }
import uno from '../../parts/uno-r3/part.json' with { type: 'json' }
import wheel from '../../parts/wheel-tt/part.json' with { type: 'json' }

/** Every part the app knows, checked against the part format as it loads. */
export const LIBRARY: PartLibrary = new Map(
  [ballCaster, battery2s, battery4aa, battery4aaUsed, chassis, hcSr04, tb6612, ttMotor, uno, wheel].map((raw) => {
    const part = PartFile.parse(raw)
    return [part.id, part]
  }),
)
