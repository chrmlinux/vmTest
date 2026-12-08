// Dual SSD1306 = one virtual 256x64 screen (Uno-friendly)
// Left  0x3C : virtual x =   0 .. 127
// Right 0x3D : virtual x = 128 .. 255
//
// Two page-buffer instances (small RAM) so each panel gets a full init.
// Tiny ASCII font to keep flash usage low.

#include <Wire.h>
#include <U8g2lib.h>

U8G2_SSD1306_128X64_NONAME_1_HW_I2C disp0(U8G2_R0, /* reset=*/ U8X8_PIN_NONE);
U8G2_SSD1306_128X64_NONAME_1_HW_I2C disp1(U8G2_R0, /* reset=*/ U8X8_PIN_NONE);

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

  disp0.setI2CAddress(0x3C << 1);
  disp1.setI2CAddress(0x3D << 1);

  disp0.begin();
  disp1.begin();

  disp0.setFont(u8g2_font_6x12_tf);
  disp1.setFont(u8g2_font_6x12_tf);

  strcpy_P(bufTop, msgTop);
  strcpy_P(bufBot, msgBot);

  wTop = disp0.getStrWidth(bufTop);
  wBot = disp0.getStrWidth(bufBot);

  xTop = 256;
  xBot = - (int16_t)wBot;

  Serial.println(F("dual SSD1306 virtual 256px"));
}

// panelOffset: 0 = left (0x3C), 128 = right (0x3D)
void drawPanel(U8G2 &d, int16_t panelOffset) {
  d.firstPage();
  do {
    d.drawStr(xTop - panelOffset, 28, bufTop);
    d.drawHLine(0, 36, 128);
    d.drawStr(xBot - panelOffset, 54, bufBot);
  } while (d.nextPage());
}

void loop() {
  drawPanel(disp0, 0);     // 0x3C left
  drawPanel(disp1, 128);   // 0x3D right

  // Top: scroll left across both panels
  xTop -= 2;
  if (xTop < - (int16_t)wTop) xTop = 256;

  // Bottom: scroll right across both panels
  xBot += 2;
  if (xBot > 256) xBot = - (int16_t)wBot;

  delay(40);
}
