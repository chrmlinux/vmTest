// Dual SSD1306 = one virtual 256x64 screen (Uno-friendly)
// Left  0x3C : virtual x =   0 .. 127
// Right 0x3D : virtual x = 128 .. 255
//
// One U8g2 instance + address switch  ->  saves RAM
// Small font, no large Japanese glyph set ->  saves Flash

#include <Wire.h>
#include <U8g2lib.h>

// Single instance, page buffer (_1_)
U8G2_SSD1306_128X64_NONAME_1_HW_I2C u8g2(U8G2_R0, /* reset=*/ U8X8_PIN_NONE);

// Keep messages short (ASCII to fit Uno flash; same scroll behaviour)
const char msgTop[] PROGMEM = "AIUEO KAKIKUKEKO SASHISUSESO TATITUTETO ";
const char msgBot[] PROGMEM = "NANINUNENO HAHIHUHEHO MAMIMUMEMO YAYUYO ";

char bufTop[48];
char bufBot[48];

int16_t xTop = 256;
int16_t xBot = 0;
uint16_t wTop = 0;
uint16_t wBot = 0;

void setup() {
  Serial.begin(115200);
  delay(50);

  // Start on left panel; we switch address per draw
  u8g2.setI2CAddress(0x3C << 1);
  u8g2.begin();
  u8g2.setFont(u8g2_font_6x12_tf);  // tiny font

  strcpy_P(bufTop, msgTop);
  strcpy_P(bufBot, msgBot);

  wTop = u8g2.getStrWidth(bufTop);
  wBot = u8g2.getStrWidth(bufBot);

  xTop = 256;
  xBot = - (int16_t)wBot;

  Serial.println(F("dual SSD1306 virtual 256px (low mem)"));
}

// panelOffset: 0 = left (0x3C), 128 = right (0x3D)
void drawPanel(uint8_t addr7, int16_t panelOffset) {
  u8g2.setI2CAddress(addr7 << 1);
  u8g2.firstPage();
  do {
    u8g2.drawStr(xTop - panelOffset, 28, bufTop);
    u8g2.drawHLine(0, 36, 128);
    u8g2.drawStr(xBot - panelOffset, 54, bufBot);
  } while (u8g2.nextPage());
}

void loop() {
  drawPanel(0x3C, 0);     // left
  drawPanel(0x3D, 128);   // right

  // Top: scroll left across both panels
  xTop -= 2;
  if (xTop < - (int16_t)wTop) xTop = 256;

  // Bottom: scroll right across both panels
  xBot += 2;
  if (xBot > 256) xBot = - (int16_t)wBot;

  delay(40);
}
