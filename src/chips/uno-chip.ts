// The Arduino Uno's ATmega328P, run by avr8js. This file only wires avr8js to the Chip interface.
import {
  ADCMuxInputType, AVRADC, AVRClock, AVREEPROM, AVRIOPort, AVRSPI, AVRTimer, AVRTWI, AVRUSART, AVRWatchdog, CPU,
  EEPROMMemoryBackend, PinState, adcConfig, avrInstruction, clockConfig, eepromConfig, portBConfig, portCConfig,
  portDConfig, spiConfig, timer0Config, timer1Config, timer2Config, twiConfig, usart0Config, watchdogConfig,
} from 'avr8js'
import type { Chip, PinDrive, ResetCause } from '../core/chip.ts'

const HZ = 16_000_000
const FLASH_BYTES = 32 * 1024
const SRAM_BYTES = 2 * 1024
const EEPROM_BYTES = 1024

/** Reset flags the firmware can read in MCUSR (ATmega328P datasheet, section 11.9.1). */
const MCUSR = 0x54
const RESET_FLAG: Record<ResetCause, number> = { 'power-on': 0b0001, button: 0b0010, 'brown-out': 0b0100, watchdog: 0b1000 }

type PortName = 'B' | 'C' | 'D'
const PIN_MAP: Record<string, [PortName, number]> = {}
for (let i = 0; i <= 7; i++) PIN_MAP[`D${i}`] = ['D', i]
for (let i = 8; i <= 13; i++) PIN_MAP[`D${i}`] = ['B', i - 8]
for (let i = 0; i <= 5; i++) PIN_MAP[`A${i}`] = ['C', i]

const DRIVE: Record<PinState, PinDrive> = {
  [PinState.Low]: 'low',
  [PinState.High]: 'high',
  [PinState.Input]: 'float',
  [PinState.InputPullUp]: 'pullup',
}

export class UnoChip implements Chip {
  readonly hz = HZ
  readonly pins = Object.keys(PIN_MAP)
  held = true
  onSelfReset: (() => void) | null = null
  onSerial: ((byte: number) => void) | null = null

  private readonly flash = new Uint16Array(FLASH_BYTES / 2)
  private readonly eeprom = new EEPROMMemoryBackend(EEPROM_BYTES)
  private readonly inputs = new Map<string, boolean>()
  private readonly analog = new Float64Array(8)
  private readonly watched: Record<PortName, number> = { B: 0, C: 0, D: 0 }
  private supply = 5
  /** Cycles that passed before the current CPU object was made. */
  private base = 0
  private pinChanged = false
  private selfReset = false
  private serialQueue: number[] = []

  private cpu!: CPU
  private ports!: Record<PortName, AVRIOPort>
  private adc!: AVRADC
  private usart!: AVRUSART

  constructor(program: Uint8Array) {
    if (program.length > FLASH_BYTES) throw new Error(`Program is ${program.length} bytes; the Uno has ${FLASH_BYTES}`)
    new Uint8Array(this.flash.buffer).fill(0xff)
    new Uint8Array(this.flash.buffer).set(program)
    this.build()
  }

  get cycle(): number {
    return this.base + this.cpu.cycles
  }

  run(until: number): boolean {
    if (this.held) {
      this.base = Math.max(this.base, until - this.cpu.cycles)
      return false
    }
    const cpu = this.cpu
    const end = until - this.base
    this.pinChanged = false
    while (cpu.cycles < end) {
      avrInstruction(cpu)
      cpu.tick()
      if (this.pinChanged) {
        if (this.selfReset) {
          this.selfReset = false
          this.onSelfReset?.()
        }
        return true
      }
    }
    return false
  }

  watch(pins: Iterable<string>): void {
    this.watched.B = this.watched.C = this.watched.D = 0
    for (const pin of pins) {
      const [port, bit] = this.locate(pin)
      this.watched[port] |= 1 << bit
    }
  }

  drive(pin: string): PinDrive {
    if (this.held) return 'float'
    const [port, bit] = this.locate(pin)
    return DRIVE[this.ports[port].pinState(bit)]
  }

  setInput(pin: string, high: boolean): void {
    if (this.inputs.get(pin) === high) return
    this.inputs.set(pin, high)
    const [port, bit] = this.locate(pin)
    this.ports[port].setPin(bit, high)
  }

  setAnalog(pin: string, volts: number): void {
    const [port, bit] = this.locate(pin)
    if (port !== 'C') throw new Error(`${pin} has no analog input`)
    this.analog[bit] = volts
  }

  setSupply(volts: number): void {
    this.supply = volts
    this.adc.avcc = this.adc.aref = Math.max(volts, 0.01)
  }

  hold(): void {
    this.held = true
  }

  restart(cause: ResetCause): void {
    this.base += this.cpu.cycles
    this.build()
    this.cpu.data[MCUSR] = RESET_FLAG[cause]
    this.held = false
  }

  sendSerial(bytes: Uint8Array): void {
    this.serialQueue.push(...bytes)
    this.pumpSerial()
  }

  private locate(pin: string): [PortName, number] {
    const at = PIN_MAP[pin]
    if (!at) throw new Error(`The Uno has no pin called ${pin}`)
    return at
  }

  /** Sends queued bytes one at a time, each taking its real time on the wire. */
  private pumpSerial(): void {
    const next = this.serialQueue[0]
    if (next !== undefined && this.usart.writeByte(next)) this.serialQueue.shift()
  }

  /** Makes a chip as it is just after reset: registers cleared, flash and EEPROM kept. */
  private build(): void {
    const cpu = (this.cpu = new CPU(this.flash, SRAM_BYTES))
    const clock = new AVRClock(cpu, HZ, clockConfig)
    this.ports = { B: new AVRIOPort(cpu, portBConfig), C: new AVRIOPort(cpu, portCConfig), D: new AVRIOPort(cpu, portDConfig) }
    for (const name of ['B', 'C', 'D'] as const) {
      const port = this.ports[name]
      const watched = this.watched
      let lastValue = 0
      let lastDdr = 0
      port.addListener((value) => {
        const ddr = cpu.data[port.portConfig.DDR]!
        if (((value ^ lastValue) | (ddr ^ lastDdr)) & watched[name]) this.pinChanged = true
        lastValue = value
        lastDdr = ddr
      })
    }
    for (const config of [timer0Config, timer1Config, timer2Config]) new AVRTimer(cpu, config)
    new AVRSPI(cpu, spiConfig, HZ)
    new AVRTWI(cpu, twiConfig, HZ)
    new AVREEPROM(cpu, this.eeprom, eepromConfig)
    new AVRWatchdog(cpu, watchdogConfig, clock)
    this.usart = new AVRUSART(cpu, usart0Config, HZ)
    this.usart.onByteTransmit = (byte) => this.onSerial?.(byte)
    this.usart.onRxComplete = () => this.pumpSerial()
    this.adc = new AVRADC(cpu, adcConfig)
    const readDefault = this.adc.onADCRead
    this.adc.onADCRead = (input) => {
      if (input.type === ADCMuxInputType.SingleEnded) this.adc.channelValues[input.channel] = this.analog[input.channel] ?? 0
      readDefault(input)
    }
    this.setSupply(this.supply)
    for (const [pin, high] of this.inputs) {
      const [port, bit] = this.locate(pin)
      this.ports[port].setPin(bit, high)
    }
    // avr8js resets only the CPU core on a watchdog reset. Flag it, so the board does a full restart.
    cpu.reset = () => {
      this.selfReset = this.pinChanged = true
    }
    this.pinChanged = false
    this.selfReset = false
  }
}
