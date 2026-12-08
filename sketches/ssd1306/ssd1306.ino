// Dual SSD1306 demo for vmTest
// Two panels on the same I2C bus: 0x3C and 0x3D
// U8g2 page-buffer mode so it fits in Uno's 2 KB SRAM.

#include <Wire.h>
#include <U8g2lib.h>

// _1_ = 128-byte page buffer (low RAM; needed for two displays on Uno)
U8G2_SSD1306_128X64_NONAME_1_HW_I2C disp0(U8G2_R0, /* reset=*/ U8X8_PIN_NONE);
U8G2_SSD1306_128X64_NONAME_1_HW_I2C disp1(U8G2_R0, /* reset=*/ U8X8_PIN_NONE);

const char *msg0 = "  Hello from 0x3C  **  scrolling  **  ";
const char *msg1 = "  Hello from 0x3D  <<  reverse  <<  ";

int16_t x0 = 0;
int16_t x1 = 0;
uint16_t w0 = 0;
uint16_t w1 = 0;

void setup() {
  Serial.begin(115200);
  delay(50);

  // U8g2 uses 8-bit I2C addresses (7-bit << 1)
  disp0.setI2CAddress(0x3C << 1);
  disp1.setI2CAddress(0x3D << 1);

  disp0.begin();
  disp1.begin();

  disp0.setFont(u8g2_font_6x12_tf);
  disp1.setFont(u8g2_font_6x12_tf);

  w0 = disp0.getStrWidth(msg0);
  w1 = disp1.getStrWidth(msg1);

  // start just off the right edge
  x0 = 128;
  x1 = - (int16_t)w1;

  Serial.println(F("dual SSD1306 ready (0x3C / 0x3D)"));
}

void drawScrolling(U8G2 &d, const char *msg, int16_t x, const char *tag) {
  d.firstPage();
  do {
    // label at top
    d.setCursor(0, 12);
    d.print(tag);

    // scrolling line in the middle
    d.setCursor(x, 36);
    d.print(msg);

    // thin baseline
    d.drawHLine(0, 48, 128);
  } while (d.nextPage());
}

void loop() {
  drawScrolling(disp0, msg0, x0, "0x3C");
  drawScrolling(disp1, msg1, x1, "0x3D");

  // 0x3C: scroll left
  x0 -= 2;
  if (x0 < - (int16_t)w0) {
    x0 = 128;
  }

  // 0x3D: scroll right
  x1 += 2;
  if (x1 > 128) {
    x1 = - (int16_t)w1;
  }

  delay(40);
}
