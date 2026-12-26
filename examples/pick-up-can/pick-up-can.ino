// Picks up a soup can lying in front of the arm and holds it up.
// The fingers have a wide notch each. Closed round the can, their lower sides reach under it.
#include <Servo.h>

const int TURN = 3, SHOULDER = 5, ELBOW = 6, GRIPPER = 9;

// The arm, in millimetres. FOREARM runs from the elbow to the middle of the notches.
const float SHOULDER_HEIGHT = 100, UPPER_ARM = 100, FOREARM = 166;
const float CAN_REACH = 160;       // from the turning axis to the middle of the can
const float CAN_HEIGHT = 34;       // from the table to the middle of the can
const float ROUND_CAN = 53.4;      // how far apart the fingers are when both notches touch it
const float SQUEEZE = 0.9;         // how much too far to close. Enough to hold it without stalling the motor

Servo turnServo, shoulderServo, elbowServo, gripperServo;

// Where the fingers are: millimetres out from the turning axis and up from the table.
float reach = FOREARM, height = 200;

// An MG996R turns 90 degrees for every 1000 microseconds. At 1500 the upper arm points straight up
// and the forearm straight ahead.
int pulseFor(float degreesFromMiddle) {
  return 1500 + degreesFromMiddle * (1000.0 / 90);
}

// Works out the two joint angles that put the middle of the fingers at reach and height.
void pose() {
  float up = height - SHOULDER_HEIGHT;
  // Never ask for more than the arm can reach, or the angles below don't exist.
  float far = constrain(sqrt(reach * reach + up * up), FOREARM - UPPER_ARM + 1, FOREARM + UPPER_ARM - 1);
  float inside = acos((UPPER_ARM * UPPER_ARM + FOREARM * FOREARM - far * far) / (2 * UPPER_ARM * FOREARM));
  float raised = atan2(up, reach) + acos((UPPER_ARM * UPPER_ARM + far * far - FOREARM * FOREARM) / (2 * UPPER_ARM * far));
  shoulderServo.writeMicroseconds(pulseFor(90 - raised * RAD_TO_DEG));
  elbowServo.writeMicroseconds(pulseFor(90 - inside * RAD_TO_DEG));
}

// Moves the jaws in a straight line, speeding up and slowing down gently.
void glide(float toReach, float toHeight, float seconds) {
  float fromReach = reach, fromHeight = height;
  int steps = seconds * 50;
  for (int i = 1; i <= steps; i++) {
    float part = (1 - cos(PI * i / steps)) / 2;
    reach = fromReach + (toReach - fromReach) * part;
    height = fromHeight + (toHeight - fromHeight) * part;
    pose();
    delay(20);
  }
}

// Puts the fingers' flat faces this far apart, in millimetres. They are 56 apart at 1450 microseconds,
// and each moves 10 mm for every radian the servo turns.
void openTo(float width) {
  float radians = (width - 56) / 2 / 10;
  gripperServo.writeMicroseconds(1450 + radians * (1900 / PI));
}

void setup() {
  Serial.begin(115200);
  // Say where to go before attaching, or the servos would head for the middle first.
  turnServo.writeMicroseconds(1500);
  pose();
  openTo(80);
  turnServo.attach(TURN, 500, 2500);
  shoulderServo.attach(SHOULDER, 500, 2500);
  elbowServo.attach(ELBOW, 500, 2500);
  gripperServo.attach(GRIPPER, 500, 2400);
  delay(200);

  glide(CAN_REACH, 115, 0.8);
  glide(CAN_REACH, CAN_HEIGHT, 0.8);
  openTo(ROUND_CAN - SQUEEZE);
  delay(400);
  Serial.println("Closed");
  glide(140, 100, 1.2);
  Serial.println("Up");
}

void loop() {}
