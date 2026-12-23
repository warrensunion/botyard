// Runs one motor at half duty on a 490 Hz pin.
void setup() {
  pinMode(4, OUTPUT); pinMode(2, OUTPUT); pinMode(7, OUTPUT); pinMode(10, OUTPUT);
  digitalWrite(4, HIGH); digitalWrite(2, LOW); digitalWrite(7, HIGH);
  analogWrite(10, 128);
}
void loop() {}
