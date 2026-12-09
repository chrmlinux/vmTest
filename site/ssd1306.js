// Minimal SSD1306 (128x64, I2C) model for avr8js, plus a tiny I2C bus that
// connects the simulated TWI peripheral to slave devices.
//
// Scope: the commands used by common libraries (Adafruit SSD1306, U8g2) for
// a 128x64 panel. Hardware scrolling, 128x32 panels and SPI are not modelled.

const W = 128;　
const H = 64;
const PAGES = H / 8;

// Commands that take extra argument bytes: command -> number of arguments.
const ARG_COUNT = {
  0x20: 1,  // memory addressing mode
  0x21: 2,  // column start / end
  0x22: 2,  // page start / end
  0x26: 6,  // right horizontal scroll (ignored)
  0x27: 6,  // left horizontal scroll (ignored)
  0x29: 5,  // vertical + right scroll (ignored)
  0x2a: 5,  // vertical + left scroll (ignored)
  0x81: 1,  // contrast (ignored)
  0x8d: 1,  // charge pump (ignored)
  0xa3: 2,  // vertical scroll area (ignored)
  0xa8: 1,  // multiplex ratio (ignored)
  0xd3: 1,  // display offset (ignored)
  0xd5: 1,  // clock divide (ignored)
  0xd9: 1,  // pre-charge (ignored)
  0xda: 1,  // COM pins (ignored)
  0xdb: 1,  // VCOMH level (ignored)
};

// Lit / unlit pixel colours (RGBA).
const LIT = [214, 236, 255, 255];
const DARK = [0, 0, 0, 255];

export class SSD1306 {
  constructor(canvas) {
    this.ctx = canvas.getContext("2d");
    this.image = this.ctx.createImageData(W, H);

    // Graphic display RAM: one byte per column per page, bit 0 = top row of the page.
    this.gddram = new Uint8Array(W * PAGES);

    // State after power-on reset.
    this.displayOn = false;
    this.allOn = false;
    this.inverse = false;
    this.segRemap = false;   // A0 = normal, A1 = remapped
    this.comDec = false;     // C0 = normal, C8 = reversed
    this.addrMode = 2;       // 0 horizontal, 1 vertical, 2 page
    this.colStart = 0;
    this.colEnd = W - 1;
    this.pageStart = 0;
    this.pageEnd = PAGES - 1;
    this.col = 0;
    this.page = 0;

    // Multi-byte commands may continue across I2C transactions
    // (Adafruit sends each command byte in its own transaction).
    this.pending = null;

    // Per-transaction control byte state.
    this.needControl = true;
    this.coBit = false;
    this.dataMode = false;

    this.dirty = true;
  }

  // ---- I2C slave interface -------------------------------------------------
  connect(_write) {
    this.needControl = true;   // the first byte of a transaction is a control byte
  }

  disconnect() {}

  write(byte) {
    if (this.needControl) {
      this.coBit = (byte & 0x80) !== 0;     // Co: next byte is another control byte
      this.dataMode = (byte & 0x40) !== 0;  // D/C#: 1 = data, 0 = command
      this.needControl = false;
      return;
    }
    if (this.dataMode) this.data(byte);
    else this.command(byte);
    if (this.coBit) this.needControl = true;
  }

  // ---- Command / data handling ---------------------------------------------
  command(b) {
    if (this.pending) {
      const p = this.pending;
      p.args.push(b);
      if (p.args.length >= p.need) {
        this.applyArgs(p.cmd, p.args);
        this.pending = null;
      }
      return;
    }
    const need = ARG_COUNT[b];
    if (need !== undefined) {
      this.pending = { cmd: b, need, args: [] };
      return;
    }
    this.single(b);
  }

  single(b) {
    if (b <= 0x0f) {
      this.col = (this.col & 0xf0) | b;                 // page mode: low nibble of column
    } else if (b <= 0x1f) {
      this.col = (this.col & 0x0f) | ((b & 0x0f) << 4); // page mode: high nibble of column
    } else if (b >= 0xb0 && b <= 0xb7) {
      this.page = b & 7;                                // page mode: page start
    } else {
      switch (b) {
        case 0xa0: this.segRemap = false; break;
        case 0xa1: this.segRemap = true; break;
        case 0xa4: this.allOn = false; break;
        case 0xa5: this.allOn = true; break;
        case 0xa6: this.inverse = false; break;
        case 0xa7: this.inverse = true; break;
        case 0xae: this.displayOn = false; break;
        case 0xaf: this.displayOn = true; break;
        case 0xc0: this.comDec = false; break;
        case 0xc8: this.comDec = true; break;
        default: break;                                 // unsupported: ignore
      }
    }
    this.dirty = true;
  }

  applyArgs(cmd, args) {
    switch (cmd) {
      case 0x20:
        this.addrMode = args[0] & 3;
        break;
      case 0x21:
        this.colStart = args[0] & 0x7f;
        this.colEnd = args[1] & 0x7f;
        this.col = this.colStart;
        break;
      case 0x22:
        this.pageStart = args[0] & 7;
        this.pageEnd = args[1] & 7;
        this.page = this.pageStart;
        break;
      default:
        break;                                          // accepted but not modelled
    }
  }

  data(b) {
    this.gddram[this.page * W + this.col] = b;
    this.dirty = true;
    this.advance();
  }

  // Move the RAM pointer according to the addressing mode.
  advance() {
    if (this.addrMode === 0) {
      // Horizontal: columns first, then the next page.
      if (this.col >= this.colEnd) {
        this.col = this.colStart;
        this.page = this.page >= this.pageEnd ? this.pageStart : (this.page + 1) & 7;
      } else {
        this.col++;
      }
    } else if (this.addrMode === 1) {
      // Vertical: pages first, then the next column.
      if (this.page >= this.pageEnd) {
        this.page = this.pageStart;
        this.col = this.col >= this.colEnd ? this.colStart : this.col + 1;
      } else {
        this.page++;
      }
    } else {
      // Page addressing: wrap inside the current page.
      this.col = (this.col + 1) & 0x7f;
    }
  }

  // ---- Rendering -----------------------------------------------------------
  // Draw only when something changed. With A1 + C8 (what common libraries send)
  // the buffer appears upright, matching real modules.
  render() {
    if (!this.dirty) return;
    this.dirty = false;

    const px = this.image.data;
    for (let sy = 0; sy < H; sy++) {
      const row = this.comDec ? sy : H - 1 - sy;
      for (let sx = 0; sx < W; sx++) {
        const col = this.segRemap ? sx : W - 1 - sx;
        let lit = (this.gddram[(row >> 3) * W + col] >> (row & 7)) & 1;
        if (this.allOn) lit = 1;
        if (this.inverse) lit ^= 1;
        if (!this.displayOn) lit = 0;
        const c = lit ? LIT : DARK;
        const i = (sy * W + sx) * 4;
        px[i] = c[0];
        px[i + 1] = c[1];
        px[i + 2] = c[2];
        px[i + 3] = c[3];
      }
    }
    this.ctx.putImageData(this.image, 0, 0);
  }
}

// Connects avr8js's AVRTWI to slave devices by 7-bit address.
export class I2CBus {
  constructor(twi) {
    this.twi = twi;
    this.devices = new Map();
    this.current = null;
    twi.eventHandler = this;   // avr8js calls the methods below
  }

  attach(addr, device) {
    this.devices.set(addr, device);
  }

  start(_repeated) {
    this.twi.completeStart();
  }

  stop() {
    if (this.current && this.current.disconnect) this.current.disconnect();
    this.current = null;
    this.twi.completeStop();
  }

  connectToSlave(addr, write) {
    const dev = this.devices.get(addr) || null;
    this.current = dev;
    if (dev) dev.connect(write);
    this.twi.completeConnect(dev !== null);   // ACK only when a device answers
  }

  writeByte(value) {
    if (this.current) this.current.write(value);
    this.twi.completeWrite(this.current !== null);
  }

  readByte(_ack) {
    const v = this.current && this.current.read ? this.current.read() : 0xff;
    this.twi.completeRead(v);
  }
}
