// Schematic view of a diagram with drag-to-wire editing.
//   - Drag from one pin to another to connect them.
//   - Click a wire to delete it.
// This module only edits diagram.connections and reports changes through a
// callback; it knows nothing about the simulator.
//
// Presentation: the Uno is drawn as a faithful Uno R3 (blue PCB in real
// 68.6 x 53.4 mm proportions, silkscreen, DIP ATmega328P, USB-B, power
// jack, headers), parts are drawn as their real modules, and wires are
// Dupont-style jumper cables with connector plugs seated in the header
// holes.

import { LED_COLORS } from "./diagram.js";

const NS = "http://www.w3.org/2000/svg";
const UNO_W = 352;
const UNO_H = 274;

function make(tag, attrs = {}, parent = null) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  if (parent) parent.append(e);
  return e;
}

// ---- Part shapes -----------------------------------------------------------
// Pin: name, position inside the part (x, y), dir (+1 wire leaves downwards,
// -1 upwards) and ly (y of the pin label inside the part).
// Header layout of the Uno drawing (board-local units): the digital header
// runs along the top edge (D13 left, D0 right), the power and analog
// headers along the bottom edge. Entries are [silkscreen label, x, pin
// name]; a null pin name is a decorative hole with no wiring hotspot (the
// simulator only knows the named pins). Every named hole below is also a
// hotspot, at exactly the drawn position.
const UNO_TOP_Y = 15;
const UNO_BOT_Y = UNO_H - 21;
const UNO_DIGITAL = [
  ["AREF", 100, null], ["GND", 115.4, null],
  ["13", 130.8, "D13"], ["12", 146.2, "D12"], ["~11", 161.6, "D11"], ["~10", 177, "D10"],
  ["~9", 192.4, "D9"], ["8", 207.8, "D8"], ["7", 229.2, "D7"], ["~6", 244.6, "D6"],
  ["~5", 260, "D5"], ["~4", 275.4, "D4"], ["3", 290.8, "D3"], ["2", 306.2, "D2"],
  ["TX→1", 321.6, "D1"], ["RX←0", 337, "D0"],
];
const UNO_POWER = [
  ["IOREF", 98, null], ["RESET", 113.4, null], ["3.3V", 128.8, null],
  ["5V", 144.2, "5V"], ["GND", 159.6, "GND"], ["GND", 175, null], ["VIN", 190.4, null],
];
const UNO_ANALOG = [
  ["A0", 225, "A0"], ["A1", 247.8, "A1"], ["A2", 270.6, "A2"],
  ["A3", 293.4, "A3"], ["A4", 316.2, "A4"], ["A5", 339, "A5"],
];

function unoDef() {
  const byName = {};
  for (const [, x, name] of [...UNO_DIGITAL, ...UNO_POWER, ...UNO_ANALOG]) {
    if (name) byName[name] = x;
  }
  const pins = [];
  for (let i = 0; i <= 13; i++) pins.push({ name: `D${i}`, x: byName[`D${i}`], y: UNO_TOP_Y, dir: -1, ly: 0 });
  for (let i = 0; i <= 5; i++) pins.push({ name: `A${i}`, x: byName[`A${i}`], y: UNO_BOT_Y, dir: 1, ly: 0 });
  pins.push({ name: "5V", x: byName["5V"], y: UNO_BOT_Y, dir: 1, ly: 0 });
  pins.push({ name: "GND", x: byName.GND, y: UNO_BOT_Y, dir: 1, ly: 0 });
  return { w: UNO_W, h: UNO_H, pins };
}

const DEFS = {
  uno: unoDef(),
  led: {
    w: 70,
    h: 70,
    pins: [
      { name: "A", x: 20, y: 0, dir: -1, ly: 15 },
      { name: "C", x: 50, y: 0, dir: -1, ly: 15 },
    ],
  },
  ssd1306: {
    w: 110,
    h: 70,
    pins: [
      { name: "GND", x: 17, y: 0, dir: -1, ly: 15 },
      { name: "VCC", x: 41, y: 0, dir: -1, ly: 15 },
      { name: "SCL", x: 65, y: 0, dir: -1, ly: 15 },
      { name: "SDA", x: 89, y: 0, dir: -1, ly: 15 },
    ],
  },
};

function text(cls, x, y, content, parent) {
  const t = make("text", { class: cls, x, y }, parent);
  t.textContent = content;
  return t;
}

// Rotated silkscreen label: the Uno's header pin names are printed
// vertically next to their holes, reading towards the pin.
function vtext(g, x, y, deg, content) {
  const t = text("silk-pin", x, y, content, g);
  t.setAttribute("transform", `rotate(${deg} ${x} ${y})`);
  return t;
}

// Black header socket strip with a hole at every [label, x, pin] entry.
function holeStrip(g, holes, cy) {
  const xs = holes.map((h) => h[1]);
  const x0 = Math.min(...xs) - 9;
  const x1 = Math.max(...xs) + 9;
  make("rect", { class: "socket", x: x0, y: cy - 7.5, width: x1 - x0, height: 15, rx: 2 }, g);
  for (const [, x] of holes) make("circle", { class: "socket-hole", cx: x, cy, r: 4.4 }, g);
}

// Shared gradients / filters, created once per SVG (in setDiagram).
function ensureDefs(svg) {
  const defs = make("defs", {}, svg);
  defs.innerHTML = `
    <linearGradient id="pcbGrad" x1="0" y1="0" x2="0.7" y2="1">
      <stop offset="0" stop-color="#2a9cc4"/>
      <stop offset="0.55" stop-color="#1d7fa8"/>
      <stop offset="1" stop-color="#145e80"/>
    </linearGradient>
    <linearGradient id="usbGrad" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#f4f5f7"/>
      <stop offset="0.45" stop-color="#c9ccd1"/>
      <stop offset="0.55" stop-color="#9aa0a8"/>
      <stop offset="1" stop-color="#d9dce0"/>
    </linearGradient>
    <linearGradient id="chipGrad" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#43464a"/>
      <stop offset="1" stop-color="#1d1f22"/>
    </linearGradient>
    <linearGradient id="oledGrad" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#1d6ac2"/>
      <stop offset="1" stop-color="#0d47a1"/>
    </linearGradient>
    <linearGradient id="capGrad" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#31456f"/>
      <stop offset="1" stop-color="#0d1526"/>
    </linearGradient>
    <linearGradient id="goldGrad" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#e0aa1e"/>
      <stop offset="1" stop-color="#a87e0a"/>
    </linearGradient>
    <radialGradient id="jackGrad" cx="0.4" cy="0.35" r="0.9">
      <stop offset="0" stop-color="#4a4a4a"/>
      <stop offset="1" stop-color="#0a0a0a"/>
    </radialGradient>
    <filter id="wireShadow" x="-30%" y="-30%" width="160%" height="160%">
      <feDropShadow dx="0" dy="2.2" stdDeviation="1.6" flood-color="#000000" flood-opacity="0.38"/>
    </filter>
    <radialGradient id="pcbSheen" cx="0.3" cy="0.2" r="0.9">
      <stop offset="0" stop-color="#ffffff" stop-opacity="0.13"/>
      <stop offset="0.6" stop-color="#ffffff" stop-opacity="0.03"/>
      <stop offset="1" stop-color="#000000" stop-opacity="0.10"/>
    </radialGradient>
    <clipPath id="unoClip">
      <path d="M 10 0 H 342 Q 352 0 352 10 V 264 Q 352 274 342 274 H 10 Q 0 274 0 264 V 10 Q 0 0 10 0 Z"/>
    </clipPath>`;
  return defs;
}

// Black header socket strip straddling the board edge, with a hole per pin.
function headerStrip(g, def, yTop, yBottom) {
  const top = def.pins.filter((p) => p.y === yTop);
  const bottom = def.pins.filter((p) => p.y === yBottom);
  const strip = (pins, cy) => {
    if (!pins.length) return;
    const x0 = Math.min(...pins.map((p) => p.x)) - 11;
    const x1 = Math.max(...pins.map((p) => p.x)) + 11;
    make("rect", { class: "socket", x: x0, y: cy - 5.5, width: x1 - x0, height: 11, rx: 2 }, g);
    for (const p of pins) make("circle", { class: "socket-hole", cx: p.x, cy, r: 4.6 }, g);
  };
  strip(top, yTop);
  strip(bottom, yBottom);
}

// Draw the body of a part (origin = top-left corner of the part).
function drawBody(g, part, def) {
  if (part.type === "uno") {
    // PCB: blue solder mask, rounded corners, real Uno proportions.
    make("rect", {
      class: "body uno",
      fill: "url(#pcbGrad)",
      x: 0, y: 0, width: def.w, height: def.h, rx: 10,
    }, g);
    const sheen = make("rect", { x: 0, y: 0, width: def.w, height: def.h, fill: "url(#pcbSheen)", "clip-path": "url(#unoClip)" }, g);
    sheen.setAttribute("pointer-events", "none");

    // Header socket strips, with a hole at every header position.
    holeStrip(g, UNO_DIGITAL, UNO_TOP_Y);
    holeStrip(g, UNO_POWER, UNO_BOT_Y);
    holeStrip(g, UNO_ANALOG, UNO_BOT_Y);

    // USB-B connector, protruding from the left edge (silver shell, dark mouth).
    make("rect", { x: -14, y: 72, width: 66, height: 60, rx: 4, fill: "url(#usbGrad)", stroke: "#6d7278", "stroke-width": 1 }, g);
    make("rect", { x: -14, y: 88, width: 54, height: 28, fill: "#26282c" }, g);
    make("rect", { x: -14, y: 99, width: 54, height: 5, fill: "#8f959c" }, g);

    // Power jack, protruding from the bottom-left edge.
    make("rect", { x: -16, y: 216, width: 52, height: 38, rx: 4, fill: "url(#jackGrad)", stroke: "#000" }, g);

    // Electrolytic capacitors (dark cans, silver tops) above the jack.
    for (const cx of [24, 50]) {
      make("circle", { cx, cy: 207, r: 10.5, fill: "url(#capGrad)", stroke: "#060a14" }, g);
      make("ellipse", { cx, cy: 204, rx: 6.8, ry: 3.6, fill: "#c9ccd1", opacity: 0.85 }, g);
    }

    // Voltage regulator (black body, silver tab) right of the jack.
    make("rect", { x: 44, y: 226, width: 15, height: 20, rx: 1.5, fill: "#1d1f22", stroke: "#0c0d0f" }, g);
    make("rect", { x: 48, y: 220, width: 7, height: 7, fill: "#b9bec5" }, g);
    make("circle", { cx: 51.5, cy: 223.5, r: 1.8, fill: "#101114" }, g);

    // Reset button, top-left corner (gray body, red plunger).
    make("rect", { x: 10, y: 12, width: 30, height: 30, rx: 3, fill: "#d3d7db", stroke: "#878d94" }, g);
    make("circle", { cx: 25, cy: 27, r: 8, fill: "#c23a30", stroke: "#8e2a22" }, g);

    // USB-serial ICSP pads: two small gray bars right of the reset button.
    for (const bx of [54, 66]) {
      make("rect", { x: bx, y: 30, width: 9, height: 28, rx: 1.5, fill: "#9aa1a8", stroke: "#767c83", "stroke-width": 0.7 }, g);
      for (const dy of [36, 44, 52]) make("circle", { cx: bx + 4.5, cy: dy, r: 1.6, fill: "#565d64" }, g);
    }

    // Gold polyfuse and the 16 MHz crystal (silver can).
    make("rect", { x: 108, y: 58, width: 16, height: 14, rx: 2, fill: "url(#goldGrad)", stroke: "#7c5f06" }, g);
    make("ellipse", { cx: 122, cy: 112, rx: 12, ry: 8, fill: "url(#usbGrad)", stroke: "#7a7f85" }, g);
    text("silk-sm txt-dark", 122, 114, "16.0", g);

    // L / TX / RX indicator LEDs with silkscreen labels.
    for (const [ly, label] of [[66, "L"], [90, "TX"], [108, "RX"]]) {
      make("rect", { x: 79, y: ly, width: 7, height: 5, fill: "#e8e8e8", opacity: 0.9 }, g);
      text("silk-pinl", 90, ly + 5, label, g);
    }

    // Infinity logo, brand and model silkscreen.
    make("circle", { cx: 140, cy: 90, r: 12.5, fill: "none", stroke: "#ffffff", "stroke-width": 3, opacity: 0.95 }, g);
    make("circle", { cx: 158, cy: 90, r: 12.5, fill: "none", stroke: "#ffffff", "stroke-width": 3, opacity: 0.95 }, g);
    make("line", { x1: 134.5, y1: 90, x2: 145.5, y2: 90, stroke: "#ffffff", "stroke-width": 2.6 }, g);
    make("line", { x1: 158, y1: 84.5, x2: 158, y2: 95.5, stroke: "#ffffff", "stroke-width": 2.6 }, g);
    make("line", { x1: 152.5, y1: 90, x2: 163.5, y2: 90, stroke: "#ffffff", "stroke-width": 2.6 }, g);
    text("silk-lg", 149, 138, "ARDUINO", g);
    make("rect", { x: 190, y: 68, width: 62, height: 42, rx: 6, fill: "none", stroke: "#ffffff", "stroke-width": 2.4, opacity: 0.95 }, g);
    text("silk-uno", 221, 97, "UNO", g);

    // Power LED (lit green) and its label.
    make("rect", { x: 266, y: 86, width: 11, height: 6, rx: 1, fill: "#3ddc6b", filter: "drop-shadow(0 0 3px #3ddc6b)" }, g);
    text("silk-pinl", 283, 92, "ON", g);

    // ICSP header (2x3 gray pads) on the right.
    for (let r = 0; r < 3; r++) for (let c = 0; c < 2; c++) {
      make("rect", { x: 318 + c * 14, y: 128 + r * 14, width: 10, height: 10, fill: "#7d848c", stroke: "#5b6167", "stroke-width": 0.7 }, g);
      make("circle", { cx: 323 + c * 14, cy: 133 + r * 14, r: 2, fill: "#3c4147" }, g);
    }

    // ATmega328P DIP-28: body, top notch, pin-1 dot, pin ticks, markings.
    make("rect", { x: 64, y: 164, width: 228, height: 42, rx: 3, fill: "url(#chipGrad)", stroke: "#0c0d0f" }, g);
    make("path", { d: "M 128 164 A 6 6 0 0 0 140 164 Z", fill: "#0f4a63" }, g);
    make("circle", { cx: 82, cy: 185, r: 3.5, fill: "#101114" }, g);
    make("circle", { cx: 178, cy: 185, r: 5, fill: "none", stroke: "#101114", "stroke-width": 1.5, opacity: 0.6 }, g);
    for (let i = 0; i < 14; i++) {
      const x = 72 + i * 16.2;
      make("rect", { x, y: 159.5, width: 6, height: 4.5, fill: "#b9bec5" }, g);
      make("rect", { x, y: 206, width: 6, height: 4.5, fill: "#b9bec5" }, g);
    }
    text("silk-chip", 178, 182, "ATMEGA328P-PU", g);
    text("silk-sm", 178, 196, "ATMEL", g);

    // Header group titles and one rotated silkscreen label per hole.
    text("silk-hdr", 219, 69, "DIGITAL (PWM ~)", g);
    text("silk-hdr", 144, 217, "POWER", g);
    text("silk-hdr", 282, 217, "ANALOG IN", g);
    for (const [label, x] of UNO_DIGITAL) vtext(g, x + 2, 47, -90, label);
    for (const [label, x] of [...UNO_POWER, ...UNO_ANALOG]) vtext(g, x - 2, 227, 90, label);

    // Mounting holes in the bottom corners.
    for (const [cx, cy] of [[11, 265], [344, 265]]) {
      make("circle", { cx, cy, r: 5, fill: "#0f5d75", stroke: "#ffffff55", "stroke-width": 1 }, g);
    }
  } else if (part.type === "led") {
    const grp = make("g", { class: "led-body", "data-led": part.id }, g);
    grp.style.setProperty("--on", LED_COLORS[part.attrs?.color] || LED_COLORS.red);
    // Leads from the pins down into the dome.
    make("rect", { x: 18.6, y: 0, width: 2.8, height: 36, fill: "#b9bec5" }, grp);
    make("rect", { x: 48.6, y: 0, width: 2.8, height: 30, fill: "#b9bec5" }, grp);
    // Inner posts (anode flag + cathode cup), seen through the lens.
    make("rect", { x: 24, y: 30, width: 5, height: 18, fill: "#ffffff", opacity: 0.22 }, grp);
    make("path", { d: "M 38 30 h 10 l -3 8 h -4 Z", fill: "#ffffff", opacity: 0.22 }, grp);
    // Glossy dome + flange rim.
    make("path", { class: "led-dome", d: "M 20 56 L 20 37 A 15 15 0 0 1 50 37 L 50 56 Z" }, grp);
    make("rect", { class: "led-dome", x: 16.5, y: 54, width: 37, height: 5, rx: 2 }, grp);
    make("ellipse", { cx: 28, cy: 31, rx: 4.6, ry: 7.5, fill: "#ffffff", opacity: 0.4, transform: "rotate(-18 28 31)" }, grp);
    text("title dark", 35, 68, part.id, g);
  } else if (part.type === "ssd1306") {
    make("rect", { class: "body oled", fill: "url(#oledGrad)", x: 0, y: 0, width: def.w, height: def.h, rx: 4 }, g);
    headerStrip(g, def, 0, def.h);
    // Screen bezel (true 2:1, matching the 128x64 panel) with the live
    // display canvas embedded via foreignObject: the simulator draws into
    // this canvas, so the screen inside the module *is* the display.
    make("rect", { x: 13, y: 19, width: 84, height: 46, rx: 2, fill: "#0a0a0c", stroke: "#000" }, g);
    const fo = make("foreignObject", { x: 17, y: 23, width: 76, height: 38 }, g);
    const div = document.createElementNS("http://www.w3.org/1999/xhtml", "div");
    const canvas = document.createElement("canvas");
    canvas.setAttribute("class", "oled-live");
    canvas.setAttribute("width", "128");
    canvas.setAttribute("height", "64");
    canvas.setAttribute("data-oled", part.id);
    div.append(canvas);
    fo.append(div);
    // Mounting holes.
    for (const cx of [7, 103]) make("circle", { cx, cy: 63, r: 3, fill: "#0b2a52", stroke: "#cfd8dc", "stroke-width": 1 }, g);
    const cap = text("title", def.w / 2, 67.5, `${part.id}  ${part.attrs?.address ?? "0x3C"}`, g);
    cap.setAttribute("data-oled-cap", part.id);
  }
}

// Parts without x/y are placed automatically: Uno top-left, the rest in a row below.
function layout(diagram) {
  const placed = new Map();
  const rowY = 10 + UNO_H + 90;
  let nextX = 10;
  for (const part of diagram.parts) {
    const def = DEFS[part.type];
    if (!def) continue;   // unsupported types are reported by resolveDiagram()
    if (Number.isFinite(part.x) && Number.isFinite(part.y)) {
      placed.set(part.id, { x: part.x, y: part.y, def });
    } else if (part.type === "uno") {
      placed.set(part.id, { x: 10, y: 10, def });
    } else {
      placed.set(part.id, { x: nextX, y: rowY, def });
      nextX += def.w + 16;
    }
  }
  return placed;
}

// Colour class for a wire, from the pin names at its ends.
function wireClass(a, b) {
  const names = [a, b].map((n) => (n.split(":")[1] || "").toUpperCase());
  if (names.includes("GND")) return "gnd";
  if (names.includes("5V") || names.includes("VCC")) return "vcc";
  if (names.includes("SDA")) return "sda";
  if (names.includes("SCL")) return "scl";
  return "";
}

// Vertical-tangent curve between two pins, with a little jumper-wire sag.
function curve(p1, p2) {
  const dy = Math.max(36, Math.abs(p2.y - p1.y) / 2 + 14);
  return `M ${p1.x} ${p1.y} C ${p1.x} ${p1.y + p1.dir * dy}, ${p2.x} ${p2.y + p2.dir * dy}, ${p2.x} ${p2.y}`;
}

// Dupont connector plug seated on a pin: metal tip into the hole, plastic
// housing on the outside of the board edge.
const PLUG_FILL = { gnd: "#3f454c", vcc: "#b02f34", sda: "#2563eb", scl: "#15803d", temp: "#d9a514" };

function makePlug(parent, p, cls) {
  const tip = make("line", {
    class: "plug-tip",
    x1: p.x, y1: p.y, x2: p.x, y2: p.y - p.dir * 4.5,
  }, parent);
  const rect = make("rect", {
    class: `plug ${cls}`,
    fill: PLUG_FILL[cls] || "#f0a13a",
    x: p.x - 4, y: p.dir < 0 ? p.y - 10.5 : p.y + 0.5,
    width: 8, height: 10, rx: 2,
  }, parent);
  return [tip, rect];
}

// ---- Controller ------------------------------------------------------------
// onChange(diagram) is called after every wire added or removed.
export function createWiring(svg, onChange) {
  let diagram = null;
  let gWires = null;
  let pinPos = new Map();   // "part:pin" -> { x, y, dir } in SVG coordinates
  let drag = null;

  function renderWires() {
    gWires.replaceChildren();
    diagram.connections.forEach((conn, index) => {
      const [a, b] = conn;
      const p1 = pinPos.get(a);
      const p2 = pinPos.get(b);
      if (!p1 || !p2) return;   // unknown pin: nothing to draw
      const d = curve(p1, p2);
      const cls = wireClass(a, b);
      const wrap = make("g", { class: "wirewrap" }, gWires);
      make("path", { class: `wire ${cls}`, d, fill: "none", filter: "url(#wireShadow)" }, wrap);
      make("path", { class: "wire-hit", d, fill: "none" }, wrap);
      makePlug(wrap, p1, cls);
      makePlug(wrap, p2, cls);
      const title = make("title", {}, wrap);
      title.textContent = `${a} - ${b} (クリックで削除)`;
      wrap.addEventListener("click", () => {
        diagram.connections.splice(index, 1);
        renderWires();
        onChange(diagram);
      });
    });
  }

  // Draw everything for a (new) diagram. The diagram object is edited in place.
  function setDiagram(d) {
    diagram = d;
    svg.replaceChildren();
    ensureDefs(svg);
    const gParts = make("g", {}, svg);
    gWires = make("g", {}, svg);
    const gPins = make("g", {}, svg);
    pinPos = new Map();

    const placed = layout(d);
    let maxX = 0;
    let maxY = 0;
    for (const part of d.parts) {
      const p = placed.get(part.id);
      if (!p) continue;
      const g = make("g", { transform: `translate(${p.x} ${p.y})` }, gParts);
      drawBody(g, part, p.def);

      for (const pin of p.def.pins) {
        const node = `${part.id}:${pin.name}`;
        const x = p.x + pin.x;
        const y = p.y + pin.y;
        pinPos.set(node, { x, y, dir: pin.dir });

        // The Uno's pin names are part of its silkscreen (drawn in drawBody).
        if (part.type !== "uno") {
          text(`pin-label${part.type === "led" ? " dark" : ""}`, x, p.y + pin.ly, pin.name, gPins);
        }
        const pg = make("g", { class: "pin", "data-node": node }, gPins);
        make("circle", { class: "pin-ring", cx: x, cy: y, r: 8.5, fill: "none" }, pg);
        make("circle", { class: "pin-hit", cx: x, cy: y, r: 9 }, pg);
        make("circle", { class: "pin-dot", cx: x, cy: y, r: 4, fill: "#e6c34a" }, pg);
        const title = make("title", {}, pg);
        title.textContent = node;
      }
      maxX = Math.max(maxX, p.x + p.def.w);
      maxY = Math.max(maxY, p.y + p.def.h);
    }
    svg.setAttribute("viewBox", `-6 -6 ${maxX + 22} ${maxY + 22}`);
    renderWires();
  }

  // ---- Dragging a new wire ----
  function toSvg(e) {
    const pt = svg.createSVGPoint();
    pt.x = e.clientX;
    pt.y = e.clientY;
    return pt.matrixTransform(svg.getScreenCTM().inverse());
  }

  function pinAt(e) {
    const t = document.elementFromPoint(e.clientX, e.clientY);
    return t ? t.closest(".pin") : null;
  }

  function moveTemp(e) {
    const pt = toSvg(e);
    drag.temp.setAttribute("d", curve(drag.from, { x: pt.x, y: pt.y, dir: -drag.from.dir }));
    const hot = pinAt(e);
    if (hot !== drag.hot) {
      if (drag.hot) drag.hot.classList.remove("hot");
      if (hot) hot.classList.add("hot");
      drag.hot = hot;
    }
  }

  function endDrag() {
    if (!drag) return;
    drag.temp.remove();
    for (const el of drag.plug) el.remove();
    if (drag.hot) drag.hot.classList.remove("hot");
    svg.classList.remove("dragging");
    drag = null;
  }

  function addConnection(a, b) {
    const exists = diagram.connections.some(
      ([x, y]) => (x === a && y === b) || (x === b && y === a)
    );
    if (exists) return;
    diagram.connections.push([a, b]);
    renderWires();
    onChange(diagram);
  }

  svg.addEventListener("pointerdown", (e) => {
    const pin = e.target.closest ? e.target.closest(".pin") : null;
    if (!pin || !diagram) return;
    e.preventDefault();
    const node = pin.dataset.node;
    drag = {
      node,
      from: pinPos.get(node),
      temp: make("path", { class: "wire temp", fill: "none", filter: "url(#wireShadow)" }, gWires),
      hot: null,
    };
    drag.plug = makePlug(gWires, drag.from, "temp");
    svg.classList.add("dragging");
    svg.setPointerCapture(e.pointerId);
    moveTemp(e);
  });

  svg.addEventListener("pointermove", (e) => {
    if (drag) moveTemp(e);
  });

  svg.addEventListener("pointerup", (e) => {
    if (!drag) return;
    const target = pinAt(e);
    const from = drag.node;
    endDrag();
    if (target && target.dataset.node !== from) addConnection(from, target.dataset.node);
  });

  svg.addEventListener("pointercancel", endDrag);

  // The SVG group that shows an LED's state (for the simulator to toggle).
  function ledEl(id) {
    for (const c of svg.querySelectorAll("[data-led]")) {
      if (c.getAttribute("data-led") === id) return c;
    }
    return null;
  }

  // The live display canvas embedded in an SSD1306 part's screen, and its
  // caption text element (both for the simulator to use).
  function oledCanvas(id) {
    for (const c of svg.querySelectorAll("[data-oled]")) {
      if (c.getAttribute("data-oled") === id) return c;
    }
    return null;
  }

  function oledCap(id) {
    for (const c of svg.querySelectorAll("[data-oled-cap]")) {
      if (c.getAttribute("data-oled-cap") === id) return c;
    }
    return null;
  }

  return { setDiagram, ledEl, oledCanvas, oledCap };
}
