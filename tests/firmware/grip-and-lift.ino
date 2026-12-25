// Picks up a 35 mm block from 180 mm straight ahead of the arm and holds it 150 mm up.
#include <Servo.h>

Servo shoulder, elbow, gripper;
int shoulderAt = 1500, elbowAt = 1500;

void glide(int toShoulder, int toElbow, int steps) {
  int fromShoulder = shoulderAt, fromElbow = elbowAt;
  for (int i = 1; i <= steps; i++) {
    float part = (1 - cos(PI * i / steps)) / 2;
    shoulderAt = fromShoulder + (toShoulder - fromShoulder) * part;
    elbowAt = fromElbow + (toElbow - fromElbow) * part;
    shoulder.writeMicroseconds(shoulderAt);
    elbow.writeMicroseconds(elbowAt);
    delay(20);
  }
}

void setup() {
  shoulder.attach(5, 500, 2500);
  elbow.attach(6, 500, 2500);
  gripper.attach(9, 500, 2400);
  gripper.writeMicroseconds(2357);  // 62 mm open
  glide(1910, 1500, 30);     // 90 mm above the table
  glide(2211, 1379, 25);     // round the block
  gripper.writeMicroseconds(1510);  // 34 mm, so 1 mm tighter than the block
  delay(400);
  glide(1615, 1594, 40);
}

void loop() {}
