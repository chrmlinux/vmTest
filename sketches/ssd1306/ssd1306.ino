// SSD1306 demo for vmTest (Adafruit SSD1306 + GFX)
// I2C address: 0x3C  /  128x64

#include <Wire.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>

#define SCREEN_WIDTH  128
#define SCREEN_HEIGHT 64
#define OLED_RESET    -1
#define SCREEN_ADDRESS 0x3C

Adafruit_SSD1306 display(SCREEN_WIDTH, SCREEN_HEIGHT, &Wire, OLED_RESET);

int counter = 0;

void setup() {
  Serial.begin(115200);
  delay(100);

  if (!display.begin(SSD1306_SWITCHCAPVCC, SCREEN_ADDRESS)) {
    Serial.println(F("SSD1306 allocation failed"));
    for (;;);  // hang
  }

  display.clearDisplay();
  display.setTextColor(SSD1306_WHITE);
  display.setTextSize(1);
  display.setCursor(0, 0);
  display.println(F("vmTest / SSD1306"));
  display.println(F("Hello!"));
  display.display();

  Serial.println(F("SSD1306 ready"));
}

void loop() {
  display.clearDisplay();

  // Title
  display.setTextSize(1);
  display.setCursor(0, 0);
  display.print(F("SSD1306 Demo"));

  // Counter
  display.setTextSize(2);
  display.setCursor(0, 20);
  display.print(counter);

  // Simple bar
  int barW = (counter % 128);
  display.fillRect(0, 50, barW, 8, SSD1306_WHITE);

  display.display();

  Serial.print(F("count: "));
  Serial.println(counter);

  counter++;
  delay(200);
}
