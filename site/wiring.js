// Schematic view of a diagram with drag-to-wire editing.
//   - Drag from one pin to another to connect them.
//   - Click a wire to delete it.
// This module only edits diagram.connections and reports changes through a
// callback; it knows nothing about the simulator.
//
// Presentation: the Uno is drawn as a fairly faithful Uno R3 (teal PCB,
// silkscreen, DIP ATmega328P, USB-B, power jack, headers), parts are drawn
// as their real modules, and wires are Dupont-style jumper cables with
// connector plugs seated in the header holes.

import { LED_COLORS } from "./diagram.js";　

const NS = "http://www.w3.org/2000/svg";
const UNO_W = 290;
const UNO_H = 120;　

function make(tag, attrs = {}, parent = null) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  if (parent) parent.append(e);
  return e;
}

// ---- Part shapes -----------------------------------------------------------
// Pin: name, position inside the part (x, y), dir (+1 wire leaves downwards,
// -1 upwards) and ly (y of the pin label inside the part).
function unoDef() {
  const pins = [];
  for (let i = 0; i <= 13; i++) pins.push({ name: `D${i}`, x: 15 + 20 * i, y: 0, dir: -1, ly: 15 });
  ["A0", "A1", "A2", "A3", "A4", "A5", "5V", "GND"].forEach((name, i) =>
    pins.push({ name, x: 15 + 20 * i, y: UNO_H, dir: 1, ly: UNO_H - 8 })
  );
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

// Shared gradients / filters, created once per SVG (in setDiagram).
function ensureDefs(svg) {
  const defs = make("defs", {}, svg);
  defs.innerHTML = `
    <linearGradient id="pcbGrad" x1="0" y1="0" x2="0.7" y2="1">
      <stop offset="0" stop-color="#12a594"/>
      <stop offset="0.55" stop-color="#0b8577"/>
      <stop offset="1" stop-color="#076356"/>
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
      <path d="M 14 0 H 284 Q 290 0 290 6 V 114 Q 290 120 284 120 H 6 Q 0 120 0 114 V 20 L 14 0 Z"/>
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
    // PCB with the Uno's chamfered top-left corner and teal solder mask.
    make("path", {
      class: "body uno",
      fill: "url(#pcbGrad)",
      d: "M 14 0 H 284 Q 290 0 290 6 V 114 Q 290 120 284 120 H 6 Q 0 120 0 114 V 20 L 14 0 Z",
    }, g);
    const sheen = make("rect", { x: 0, y: 0, width: def.w, height: def.h, fill: "url(#pcbSheen)", "clip-path": "url(#unoClip)" }, g);
    sheen.setAttribute("pointer-events", "none");
    headerStrip(g, def, 0, def.h);

    // USB-B connector (silver shell, dark mouth).
    make("rect", { x: 3, y: 44, width: 45, height: 40, rx: 3, fill: "url(#usbGrad)", stroke: "#6d7278", "stroke-width": 1 }, g);
    make("rect", { x: 7, y: 52, width: 37, height: 24, rx: 2, fill: "#26282c" }, g);
    make("rect", { x: 7, y: 62, width: 37, height: 4, fill: "#8f959c" }, g);

    // Reset button, top-left.
    make("rect", { x: 6, y: 20, width: 24, height: 14, rx: 2, fill: "#c9ccd1", stroke: "#7a7f85" }, g);
    make("circle", { cx: 18, cy: 27, r: 4, fill: "#b03a2e", stroke: "#7e2a21" }, g);
    text("silk-sm", 18, 42, "RESET", g);

    // Polyfuse (gold) and the 16 MHz crystal (silver can).
    make("rect", { x: 52, y: 46, width: 18, height: 12, rx: 2, fill: "url(#goldGrad)", stroke: "#7c5f06" }, g);
    make("rect", { x: 84, y: 52, width: 22, height: 17, rx: 5, fill: "url(#usbGrad)", stroke: "#7a7f85" }, g);
    text("silk-sm txt-dark", 95, 62.5, "16.0", g);

    // ATmega328P DIP-28: body, notch, pin-1 dot, pin ticks, markings.
    make("rect", { x: 118, y: 46, width: 88, height: 32, rx: 3, fill: "url(#chipGrad)", stroke: "#0c0d0f" }, g);
    make("circle", { cx: 162, cy: 46, r: 5, fill: "#0b8577" }, g);
    make("circle", { cx: 126, cy: 52, r: 2.2, fill: "#101114" }, g);
    for (let i = 0; i < 14; i++) {
      const x = 123 + i * 6.1;
      make("rect", { x, y: 42.5, width: 3, height: 4, fill: "#b9bec5" }, g);
      make("rect", { x, y: 77.5, width: 3, height: 4, fill: "#b9bec5" }, g);
    }
    text("silk-chip", 162, 61, "ATMEGA328P-PU", g);
    text("silk-sm", 162, 71, "ATMEL", g);

    // ICSP header (2x3 dots) and TX/RX LEDs.
    for (let r = 0; r < 3; r++) for (let c = 0; c < 2; c++)
      make("circle", { cx: 216 + c * 7, cy: 52 + r * 7, r: 2.1, fill: "#101114", stroke: "#c8a93c", "stroke-width": 0.8 }, g);
    make("rect", { x: 214, y: 74, width: 7, height: 4, fill: "#ffd84d" }, g);
    make("rect", { x: 214, y: 81, width: 7, height: 4, fill: "#3ddc6b" }, g);
    text("silk-sm", 228, 77.5, "TX", g);
    text("silk-sm", 228, 84.5, "RX", g);

    // Power jack and electrolytic capacitors, bottom-left.
    make("circle", { cx: 24, cy: 93, r: 10.5, fill: "url(#jackGrad)", stroke: "#000" }, g);
    make("circle", { cx: 24, cy: 93, r: 4.2, fill: "#000" }, g);
    for (const cx of [56, 74]) {
      make("circle", { cx, cy: 94, r: 7, fill: "url(#capGrad)", stroke: "#060a14" }, g);
      make("ellipse", { cx, cy: 91.5, rx: 4.6, ry: 2.4, fill: "#c9ccd1", opacity: 0.85 }, g);
    }

    // Silkscreen: brand, model, infinity motif, power LED, mounting hole.
    text("silk-lg", 252, 34, "ARDUINO", g);
    text("silk-md", 252, 48, "UNO", g);
    make("circle", { cx: 205, cy: 97, r: 7, class: "silk-ring", fill: "none", stroke: "#ffffff", "stroke-width": 1.6, opacity: 0.35 }, g);
    make("circle", { cx: 218, cy: 97, r: 7, class: "silk-ring", fill: "none", stroke: "#ffffff", "stroke-width": 1.6, opacity: 0.35 }, g);
    make("rect", { x: 246, y: 92, width: 11, height: 5.5, rx: 1, fill: "#3ddc6b", filter: "drop-shadow(0 0 3px #3ddc6b)" }, g);
    text("silk-sm", 252, 88, "ON", g);
    make("circle", { cx: 280, cy: 106, r: 4.2, fill: "#065043", stroke: "#ffffff66" }, g);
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

        text(`pin-label${part.type === "led" ? " dark" : ""}`, x, p.y + pin.ly, pin.name, gPins);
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
