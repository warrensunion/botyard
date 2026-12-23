// Drive forward, and stop before hitting anything.
// Runs unchanged on a real Uno with a TB6612FNG
// driver, two TT motors and an HC-SR04.

const int LEFT_PWM = 5, LEFT_IN1 = 4, LEFT_IN2 = 2;
const int RIGHT_PWM = 6, RIGHT_IN1 = 7, RIGHT_IN2 = 8;
const int STANDBY = 9;
const int TRIG = 12, ECHO = 11;

const float STOP_CM = 18;
const float SLOW_CM = 45;
// The battery is 8 V and the motors are rated for
// 6 V, so never use the full 255.
const int CRUISE = 170;
const int CREEP = 95;

int speedNow = 0;

void setup() {
  Serial.begin(115200);
  pinMode(LEFT_PWM, OUTPUT);
  pinMode(LEFT_IN1, OUTPUT);
  pinMode(LEFT_IN2, OUTPUT);
  pinMode(RIGHT_PWM, OUTPUT);
  pinMode(RIGHT_IN1, OUTPUT);
  pinMode(RIGHT_IN2, OUTPUT);
  pinMode(STANDBY, OUTPUT);
  pinMode(TRIG, OUTPUT);
  pinMode(ECHO, INPUT);

  digitalWrite(LEFT_IN1, HIGH);
  digitalWrite(LEFT_IN2, LOW);
  digitalWrite(RIGHT_IN1, HIGH);
  digitalWrite(RIGHT_IN2, LOW);
  digitalWrite(STANDBY, HIGH);
  Serial.println("ready");
}

float distanceCm() {
  digitalWrite(TRIG, LOW);
  delayMicroseconds(2);
  digitalWrite(TRIG, HIGH);
  delayMicroseconds(10);
  digitalWrite(TRIG, LOW);
  unsigned long echo = pulseIn(ECHO, HIGH, 25000);
  return echo == 0 ? 400 : echo / 58.0;
}

void drive(int target) {
  // Speed up gently so the wheels don't slip.
  // Braking is immediate.
  speedNow = target > speedNow ? min(target, speedNow + 20) : target;
  analogWrite(LEFT_PWM, speedNow);
  analogWrite(RIGHT_PWM, speedNow);
}

void loop() {
  float cm = distanceCm();
  if (cm <= STOP_CM) drive(0);
  else if (cm <= SLOW_CM) drive(CREEP);
  else drive(CRUISE);

  Serial.print("distance ");
  Serial.print(cm, 1);
  Serial.print(" cm, speed ");
  Serial.println(speedNow);
  delay(40);
}
