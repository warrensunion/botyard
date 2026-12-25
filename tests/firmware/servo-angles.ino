// Holds a servo at 0, 90 and 180 degrees, half a second each.
#include <Servo.h>

Servo servo;

void setup() {
  servo.attach(9);
}

void loop() {
  for (int angle = 0; angle <= 180; angle += 90) {
    servo.write(angle);
    delay(500);
  }
}
