// Schematic view of a diagram with drag-to-wire editing.
//   - Drag from one pin to another to connect them.
//   - Click a wire to delete it.
// This module only edits diagram.connections and reports changes through a
// callback; it knows nothing about the simulator.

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

// Draw the body of a part (origin = top-left corner of the part).
function drawBody(g, part, def) {
  if (part.type === "uno") {
    make("rect", { class: "body uno", x: 0, y: 0, width: def.w, height: def.h, rx: 6 }, g);
    text("title", def.w / 2, def.h / 2 + 4, "Arduino Uno", g);
  } else if (part.type === "led") {
    const c = make("circle", { class: "led-body", cx: 35, cy: 40, r: 15, "data-led": part.id }, g);
    c.style.setProperty("--on", LED_COLORS[part.attrs?.color] || LED_COLORS.red);
    text("title dark", 35, 67, part.id, g);
  } else if (part.type === "ssd1306") {
    make("rect", { class: "body oled", x: 0, y: 0, width: def.w, height: def.h, rx: 4 }, g);
    text("title", def.w / 2, 40, "SSD1306", g);
    text("title", def.w / 2, 56, `${part.id} ${part.attrs?.address ?? "0x3C"}`, g);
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

// Vertical-tangent curve between two pins.
function curve(p1, p2) {
  const dy = Math.max(28, Math.abs(p2.y - p1.y) / 2);
  return `M ${p1.x} ${p1.y} C ${p1.x} ${p1.y + p1.dir * dy}, ${p2.x} ${p2.y + p2.dir * dy}, ${p2.x} ${p2.y}`;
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
      const wrap = make("g", { class: "wirewrap" }, gWires);
      make("path", { class: `wire ${wireClass(a, b)}`, d }, wrap);
      make("path", { class: "wire-hit", d }, wrap);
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
        make("circle", { class: "pin-hit", cx: x, cy: y, r: 9 }, pg);
        make("circle", { class: "pin-dot", cx: x, cy: y, r: 4 }, pg);
        const title = make("title", {}, pg);
        title.textContent = node;
      }
      maxX = Math.max(maxX, p.x + p.def.w);
      maxY = Math.max(maxY, p.y + p.def.h);
    }
    svg.setAttribute("viewBox", `0 0 ${maxX + 10} ${maxY + 10}`);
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
    if (drag.hot) drag.hot.classList.remove("hot");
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
      temp: make("path", { class: "wire temp" }, gWires),
      hot: null,
    };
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

  // The SVG circle that shows an LED's state (for the simulator to toggle).
  function ledEl(id) {
    for (const c of svg.querySelectorAll("[data-led]")) {
      if (c.getAttribute("data-led") === id) return c;
    }
    return null;
  }

  return { setDiagram, ledEl };
}
