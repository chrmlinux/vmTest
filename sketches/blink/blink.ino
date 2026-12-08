// Minimal blink sketch used to verify the build pipeline.

#define DELAY_MSEC 500
void setup() {
  // Configure the onboard LED pin as an output.
  pinMode(LED_BUILTIN, OUTPUT);
}

void loop() {
  digitalWrite(LED_BUILTIN, HIGH);  // LED on
  delay(DELAY_MSEC);
  digitalWrite(LED_BUILTIN, LOW);   // LED off
  delay(DELAY_MSEC);
}
