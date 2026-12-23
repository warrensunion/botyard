// Prints how long each echo pulse lasts, in microseconds. Interrupts are off while it listens:
// the Arduino clock interrupt would otherwise make pulseIn read about 0.5% short, as on a real Uno.
void setup() {
  Serial.begin(115200);
  pinMode(12, OUTPUT); pinMode(11, INPUT);
}
void loop() {
  digitalWrite(12, HIGH); delayMicroseconds(10); digitalWrite(12, LOW);
  noInterrupts();
  unsigned long us = pulseIn(11, HIGH, 60000);
  interrupts();
  Serial.println(us);
  delay(60);
}
