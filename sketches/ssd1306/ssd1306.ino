// Dual SSD1306 = one virtual 256x64 screen
// Left panel  0x3C : virtual x =   0 .. 127
// Right panel 0x3D : virtual x = 128 .. 255
//
// Top line  : あいうえお... scrolls left  ( -> )
// Bottom line: さしすせそ... scrolls right ( <- )

#include <Wire.h>
#include <U8g2lib.h>

// Page buffer (_1_) so two panels fit in Uno SRAM
U8G2_SSD1306_128X64_NONAME_1_HW_I2C disp0(U8G2_R0, /* reset=*/ U8X8_PIN_NONE);
U8G2_SSD1306_128X64_NONAME_1_HW_I2C disp1(U8G2_R0, /* reset=*/ U8X8_PIN_NONE);

// Messages (long enough to see the cross-panel effect)
const char *msgTop = "あいうえおかきくけこさしすせそたちつてとなにぬねの ";
const char *msgBot = "はひふへほまみむめもやゆよらりるれろわをん ";

int16_t xTop = 0;   // virtual X of top string (scrolls left)
int16_t xBot = 0;   // virtual X of bottom string (scrolls right)
uint16_t wTop = 0;
uint16_t wBot = 0;

void setup() {
  Serial.begin(115200);
  delay(50);

  disp0.setI2CAddress(0x3C << 1);  // U8g2 wants 8-bit address
  disp1.setI2CAddress(0x3D << 1);
  disp0.begin();
  disp1.begin();

  // Japanese-capable font (hiragana + ASCII)
  disp0.setFont(u8g2_font_b10_t_japanese1);
  disp1.setFont(u8g2_font_b10_t_japanese1);

  wTop = disp0.getUTF8Width(msgTop);
  wBot = disp0.getUTF8Width(msgBot);

  xTop = 256;                 // start off the right edge of the pair
  xBot = - (int16_t)wBot;     // start off the left edge

  Serial.println(F("dual SSD1306 virtual 256px scroll"));
}

// Draw one panel: show the slice of the virtual 256-wide canvas
// panelOffset = 0 for left (0x3C), 128 for right (0x3D)
void drawPanel(U8G2 &d, int16_t panelOffset) {
  d.firstPage();
  do {
    // Top line (scroll left across both panels)
    d.drawUTF8(xTop - panelOffset, 28, msgTop);

    // Separator
    d.drawHLine(0, 36, 128);

    // Bottom line (scroll right across both panels)
    d.drawUTF8(xBot - panelOffset, 54, msgBot);
  } while (d.nextPage());
}

void loop() {
  // Left = virtual 0..127 , Right = virtual 128..255
  drawPanel(disp0, 0);
  drawPanel(disp1, 128);

  // Top: move left  (文字が左へ流れる)
  xTop -= 2;
  if (xTop < - (int16_t)wTop) {
    xTop = 256;
  }

  // Bottom: move right (文字が右へ流れる)
  xBot += 2;
  if (xBot > 256) {
    xBot = - (int16_t)wBot;
  }

  delay(40);
}
