import type { DeviceFactory } from '../../core/device.ts'
import { unoBoard } from '../../chips/uno-board.ts'
import { alkalineBattery, lithiumBattery } from './battery.ts'
import { dcGearmotor } from './dc-gearmotor.ts'
import { mosfetDualBridge } from './mosfet-dual-bridge.ts'
import { supply } from './supply.ts'
import { ultrasonicRanger } from './ultrasonic-ranger.ts'

/** `model.type` in a part file picks one of these. */
export const MODELS: Record<string, DeviceFactory> = {
  'alkaline-battery': alkalineBattery,
  battery: lithiumBattery,
  'dc-gearmotor': dcGearmotor,
  'mosfet-dual-bridge': mosfetDualBridge,
  supply,
  'ultrasonic-ranger': ultrasonicRanger,
  'uno-board': unoBoard,
}
