// Diagram model: parses diagram.json and resolves it into simulator settings.
//
// Only connectivity is evaluated (which pin is wired to which). There is no
// electrical simulation: VCC / GND wiring is accepted but not checked.
//
// Supported part types: "uno", "led" (pins A, C), "ssd1306" (pins SDA, SCL, VCC, GND).
// Pins are written as "<partId>:<pin>", e.g. "uno:D13" or "oled1:SDA".

// Default wiring used when a sketch has no diagram.json: two SSD1306 on I2C.
export const DEFAULT_DIAGRAM = {　
  version: 1,
  parts: [
    { id: "uno", type: "uno" },
    { id: "oled1", type: "ssd1306", attrs: { address: "0x3C" } },
    { id: "oled2", type: "ssd1306", attrs: { address: "0x3D" } },
  ],
  connections: [
    ["uno:A4", "oled1:SDA"],
    ["uno:A5", "oled1:SCL"],
    ["uno:5V", "oled1:VCC"],
    ["uno:GND", "oled1:GND"],
    ["uno:A4", "oled2:SDA"],
    ["uno:A5", "oled2:SCL"],
    ["uno:5V", "oled2:VCC"],
    ["uno:GND", "oled2:GND"],
  ],
};

// Uno pin name -> AVR port and bit.
const PIN_MAP = {};
for (let i = 0; i <= 7; i++) PIN_MAP[`D${i}`] = { port: "D", bit: i };      // D0-D7  = PORTD0-7
for (let i = 8; i <= 13; i++) PIN_MAP[`D${i}`] = { port: "B", bit: i - 8 }; // D8-D13 = PORTB0-5
for (let i = 0; i <= 5; i++) PIN_MAP[`A${i}`] = { port: "C", bit: i };      // A0-A5  = PORTC0-5

export const LED_COLORS = {
  red: "#ff4d4d",
  green: "#3ddc6b",
  blue: "#4d9bff",
  yellow: "#ffd84d",
  white: "#f2f2f2",
};

// Parse and minimally validate diagram.json text. Throws on invalid input.
export function parseDiagram(text) {
  const d = JSON.parse(text);
  if (!d || typeof d !== "object" || !Array.isArray(d.parts) || !Array.isArray(d.connections)) {
    throw new Error("parts と connections が必要です");
  }
  for (const c of d.connections) {
    if (!Array.isArray(c) || c.length !== 2 || typeof c[0] !== "string" || typeof c[1] !== "string") {
      throw new Error('connections は ["部品:ピン", "部品:ピン"] の形で書いてください');
    }
  }
  return d;
}

// Union-find over "part:pin" nodes; returns find(node) -> net representative.
function makeNets(connections) {
  const parent = new Map();
  const find = (x) => {
    if (!parent.has(x)) parent.set(x, x);
    while (parent.get(x) !== x) {
      parent.set(x, parent.get(parent.get(x)));   // path halving
      x = parent.get(x);
    }
    return x;
  };
  for (const [a, b] of connections) parent.set(find(a), find(b));
  return find;
}

function parseAddress(value) {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isInteger(n) && n >= 0x08 && n <= 0x77 ? n : null;
}

// Resolve a diagram into display items (in parts order) and warnings.
export function resolveDiagram(diagram) {
  const warnings = [];
  const items = [];
  const parts = Array.isArray(diagram.parts) ? diagram.parts : [];
  const connections = Array.isArray(diagram.connections) ? diagram.connections : [];

  const uno = parts.find((p) => p.type === "uno");
  if (!uno) {
    warnings.push("uno がありません");
    return { items, warnings };
  }

  const find = makeNets(connections);
  // The Uno pin (if any) that shares a net with the given node.
  const pinOf = (node) =>
    Object.keys(PIN_MAP).find((pin) => find(`${uno.id}:${pin}`) === find(node)) || null;

  const usedAddresses = new Set();

  for (const part of parts) {
    if (part.type === "uno") continue;

    if (part.type === "led") {
      const pin = pinOf(`${part.id}:A`);
      if (!pin) warnings.push(`${part.id}: A がピンにつながっていません`);
      const color = LED_COLORS[part.attrs?.color] || LED_COLORS.red;
      items.push({
        type: "led",
        id: part.id,
        color,
        pin,
        port: pin ? PIN_MAP[pin].port : null,
        bit: pin ? PIN_MAP[pin].bit : 0,
      });
    } else if (part.type === "ssd1306") {
      const address = parseAddress(part.attrs?.address ?? "0x3C");
      let attach = true;
      if (address === null) {
        warnings.push(`${part.id}: address が正しくありません`);
        attach = false;
      } else if (pinOf(`${part.id}:SDA`) !== "A4" || pinOf(`${part.id}:SCL`) !== "A5") {
        warnings.push(`${part.id}: SDA を A4、SCL を A5 につないでください`);
        attach = false;
      } else if (usedAddresses.has(address)) {
        warnings.push(`${part.id}: I2C アドレスが重複しています`);
        attach = false;
      } else {
        usedAddresses.add(address);
      }
      items.push({ type: "ssd1306", id: part.id, address: address ?? 0x3c, attach });
    } else {
      warnings.push(`${part.id}: 未対応の部品です (${part.type})`);
    }
  }
  return { items, warnings };
}
