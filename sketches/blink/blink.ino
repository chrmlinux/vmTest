// Echo test: print a heartbeat and echo back received lines.
void setup() {
  Serial.begin( 115200 );
//  delay( 100 );
  pinMode(LED_BUILTIN, OUTPUT);
  Serial.println("hello");
}

void loop() {
  if (Serial.available()) {
    String s = Serial.readStringUntil('\n');
    Serial.print("got: ");
    Serial.println(s);
    digitalWrite(LED_BUILTIN, !digitalRead(LED_BUILTIN)); // toggle LED on each line
  }
}