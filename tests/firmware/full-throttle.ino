// Slams both motors to full power, which weak batteries cannot survive. Prints why it last reset.
void setup() {
  byte cause = MCUSR;
  MCUSR = 0;
  Serial.begin(115200);
  Serial.print("reset cause ");
  Serial.println(cause);
  Serial.flush();
  const byte pins[] = {4, 5, 6, 7, 9};
  for (byte pin : pins) { pinMode(pin, OUTPUT); digitalWrite(pin, HIGH); }
}
void loop() {}
