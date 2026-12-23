// What the rest of the simulator needs from an emulated microcontroller.

/** What a GPIO pin is doing to the wire it touches. */
export type PinDrive = 'low' | 'high' | 'float' | 'pullup'

export type ResetCause = 'power-on' | 'brown-out' | 'watchdog' | 'button'

export interface Chip {
  /** Clock speed in cycles per second. */
  readonly hz: number
  /** Cycles since the simulation began. Never goes back, even across a reset. */
  readonly cycle: number
  readonly pins: readonly string[]

  /**
   * Runs machine code until `cycle` reaches `until`, or until a watched pin changes what it
   * drives. Returns true if it stopped early for a pin. The last instruction may overshoot
   * `until` by a few cycles; callers must read `cycle` rather than assume.
   */
  run(until: number): boolean

  /** Only changes on these pins stop `run`. */
  watch(pins: Iterable<string>): void
  drive(pin: string): PinDrive
  setInput(pin: string, high: boolean): void
  setAnalog(pin: string, volts: number): void
  /** Supply voltage, which is also the default ADC reference. */
  setSupply(volts: number): void

  /** Stops the clock and floats every pin, as holding the reset line low does. */
  hold(): void
  /** Starts from the reset vector with fresh registers. Flash and EEPROM survive. */
  restart(cause: ResetCause): void
  readonly held: boolean

  /** Called when the firmware resets itself through the watchdog. */
  onSelfReset: (() => void) | null
  /** Called with each byte the firmware sends on its serial port. */
  onSerial: ((byte: number) => void) | null
  sendSerial(bytes: Uint8Array): void
}
