// Finds a wooden block with the distance sensor, picks it up and drops it in the bin.
// Three MG996R servos move the arm. An MG90S works the gripper.
#include <Servo.h>

const int TURN = 3, SHOULDER = 5, ELBOW = 6, GRIPPER = 9, ECHO = 11, TRIG = 12;

// The arm, in millimetres. FOREARM runs from the elbow to the middle of the jaws.
const float SHOULDER_HEIGHT = 100, UPPER_ARM = 100, FOREARM = 150;
const float SENSOR_FRONT = 38;     // from the turning axis to the front of the sensor
const float BLOCK = 35;            // how wide the block is
const float SQUEEZE = 1;           // how much too far to close, which sets how hard it grips
const float BIN_ANGLE = 75, BIN_REACH = 189;
const float TOO_FAR = 170;         // anything the sensor sees beyond this isn't the block

Servo turnServo, shoulderServo, elbowServo, gripperServo;

// Where the jaws are: degrees to the left, then millimetres out from the turning axis and up from the table.
float angle = 0, reach = 150, height = 200;

// An MG996R turns 90 degrees for every 1000 microseconds. At 1500 the upper arm points straight up
// and the forearm straight ahead.
int pulseFor(float degreesFromMiddle) {
  return 1500 + degreesFromMiddle * (1000.0 / 90);
}

// Works out the three joint angles that put the jaws at angle, reach and height.
void pose() {
  float up = height - SHOULDER_HEIGHT;
  // Never ask for more than the arm can reach, or the angles below don't exist.
  float far = constrain(sqrt(reach * reach + up * up), FOREARM - UPPER_ARM + 1, FOREARM + UPPER_ARM - 1);
  float inside = acos((UPPER_ARM * UPPER_ARM + FOREARM * FOREARM - far * far) / (2 * UPPER_ARM * FOREARM));
  float raised = atan2(up, reach) + acos((UPPER_ARM * UPPER_ARM + far * far - FOREARM * FOREARM) / (2 * UPPER_ARM * far));
  turnServo.writeMicroseconds(pulseFor(angle));
  shoulderServo.writeMicroseconds(pulseFor(90 - raised * RAD_TO_DEG));
  elbowServo.writeMicroseconds(pulseFor(90 - inside * RAD_TO_DEG));
}

// Moves the jaws in a straight line, speeding up and slowing down gently.
void glide(float toAngle, float toReach, float toHeight, float seconds) {
  float fromAngle = angle, fromReach = reach, fromHeight = height;
  int steps = seconds * 50;
  for (int i = 1; i <= steps; i++) {
    float part = (1 - cos(PI * i / steps)) / 2;
    angle = fromAngle + (toAngle - fromAngle) * part;
    reach = fromReach + (toReach - fromReach) * part;
    height = fromHeight + (toHeight - fromHeight) * part;
    pose();
    delay(20);
  }
}

// Opens the jaws this far apart, in millimetres. They are 32 apart at 1450 microseconds,
// and each moves 10 mm for every radian the servo turns.
void openTo(float width) {
  float radians = (width - 32) / 2 / 10;
  gripperServo.writeMicroseconds(1450 + radians * (1900 / PI));
}

// Distance in millimetres to whatever is in front of the sensor, or 999 for nothing.
float distance() {
  digitalWrite(TRIG, HIGH);
  delayMicroseconds(10);
  digitalWrite(TRIG, LOW);
  unsigned long echo = pulseIn(ECHO, HIGH, 12000);
  delay(50);  // let the echoes die away
  return echo ? echo * 0.17 : 999;
}

// How far away the block is, or NAN if it isn't there. Real sensors miss an echo now and then,
// so this averages only the pings that hit something close, and needs two of the six.
float blockDistance() {
  float sum = 0;
  int heard = 0;
  for (int i = 0; i < 6; i++) {
    float d = distance();
    if (d > TOO_FAR) continue;
    sum += d;
    heard++;
  }
  return heard >= 2 ? sum / heard : NAN;
}

// Turns in small steps and gives the middle of the stretch where the block is in view, or NAN if it never is.
float sweep(float from, float to) {
  float step = to > from ? 2 : -2;
  float first = NAN, last = NAN;
  for (float a = from; (to - a) * step >= 0; a += step) {
    angle = a;
    pose();
    delay(20);
    if (distance() > TOO_FAR) continue;
    if (isnan(first)) first = a;
    last = a;
  }
  return (first + last) / 2;
}

// Points at the block. The arm trails a couple of degrees behind while it turns, so it sweeps both ways to cancel that out.
bool findBlock() {
  glide(-36, 150, 200, 1);
  float leftward = sweep(-36, 36);
  float rightward = sweep(36, -36);
  if (isnan(leftward) || isnan(rightward)) return false;
  glide((leftward + rightward) / 2, reach, height, 0.8);
  delay(200);
  return true;
}

void setup() {
  Serial.begin(115200);
  pinMode(TRIG, OUTPUT);
  pinMode(ECHO, INPUT);
  // Say where to go before attaching, or the servos would head for the middle first. A real arm snaps to this pose
  // when it's switched on, so fold it roughly this way by hand beforehand: upper arm up, forearm level.
  pose();
  openTo(32);
  turnServo.attach(TURN, 500, 2500);
  shoulderServo.attach(SHOULDER, 500, 2500);
  elbowServo.attach(ELBOW, 500, 2500);
  gripperServo.attach(GRIPPER, 500, 2400);
  delay(300);

  for (int attempt = 1; attempt <= 3; attempt++) {
    openTo(62);
    float to = findBlock() ? blockDistance() + SENSOR_FRONT + BLOCK / 2 : NAN;
    if (isnan(to)) {
      Serial.println("No block in sight");
      continue;
    }
    Serial.print("Block at ");
    Serial.print(angle);
    Serial.print(" degrees, ");
    Serial.print(to);
    Serial.println(" mm out");

    glide(angle, to, 90, 1);
    glide(angle, to, 24, 0.8);
    openTo(BLOCK - SQUEEZE);
    delay(500);
    glide(angle, 160, 150, 1);

    // If the sensor still sees the block, the jaws missed it.
    if (!isnan(blockDistance())) {
      Serial.println("Missed it, trying again");
      continue;
    }
    Serial.println("Got it");
    glide(BIN_ANGLE, BIN_REACH, 120, 1.5);
    glide(BIN_ANGLE, BIN_REACH, 82, 0.6);
    delay(200);
    openTo(62);
    delay(400);
    glide(BIN_ANGLE, 160, 150, 0.8);
    Serial.println("Done");
    return;
  }
  Serial.println("Giving up");
}

void loop() {}
