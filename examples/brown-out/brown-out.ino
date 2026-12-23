// Slam both motors to full power on half-used cells.
//
// Starting a motor takes almost ten times the
// current it needs to keep turning. These cells
// sag so far under that load that the Uno's 5 V
// rail drops below 2.7 V and the chip resets.
// Then it starts up, tries again and resets again.
//
// Two ways to fix it: speed up gently (see the end
// of setup), or click the battery and swap it.

const int LEFT_PWM = 5, LEFT_IN1 = 4;
const int RIGHT_PWM = 6, RIGHT_IN1 = 7;
const int STANDBY = 9;

void setup() {
  byte cause = MCUSR;  // why did we last reset?
  MCUSR = 0;
  Serial.begin(115200);
  if (cause & 4) Serial.println("I browned out!");
  else Serial.println("power on");
  Serial.flush();

  pinMode(LEFT_PWM, OUTPUT);
  pinMode(LEFT_IN1, OUTPUT);
  pinMode(RIGHT_PWM, OUTPUT);
  pinMode(RIGHT_IN1, OUTPUT);
  pinMode(STANDBY, OUTPUT);
  digitalWrite(LEFT_IN1, HIGH);
  digitalWrite(RIGHT_IN1, HIGH);
  digitalWrite(STANDBY, HIGH);

  drive(255);

  // The gentle way, to use instead of drive(255):
  // for (int s = 0; s <= 255; s += 5) {
  //   drive(s);
  //   delay(15);
  // }
}

void drive(int speed) {
  analogWrite(LEFT_PWM, speed);
  analogWrite(RIGHT_PWM, speed);
}

void loop() {}
