/*
 * patterns.js — parametric kirigami pattern library (browser + Node).
 *
 * Every generator returns a list of shapes in millimetres:
 *   { kind: "line", pts: [[x, y], ...] }          open polyline
 *   { kind: "poly", pts: [[x, y], ...] }          closed polygon
 *   { kind: "arc",  cx, cy, r, a0, a1 }           arc, radians, a0 < a1
 *   { kind: "text", x, y, size, text }            engrave label
 *   { kind: "engrave", pts: [[x, y], ...] }       closed outline, engraved (watermark)
 *
 * Size parameters may be numbers or functions (x, y) => number, which is how
 * graded (spatially varying) patterns are made.
 *
 * Lattice patterns (squares, triangles) follow one rule: cut every interior
 * edge, leaving a hinge at exactly ONE end, chosen so each hinge joins exactly
 * two pieces. A junction joining 3+ pieces locks the sheet.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./fonts/jetbrains-mono.js"));
  else root.Kirigami = factory(root.KirigamiFont);
})(typeof self !== "undefined" ? self : this, function (FONT) {
  "use strict";

  const val = (p, x, y) => (typeof p === "function" ? p(x, y) : p);
  const key = (n) => n[0] + "," + n[1];
  const rect = (x0, y0, w, h) => ({
    kind: "poly",
    pts: [[x0, y0], [x0 + w, y0], [x0 + w, y0 + h], [x0, y0 + h]],
  });

  /** Linear grade across x: value goes from a (left) to b (right). */
  function gradeX(a, b, width) {
    if (b === undefined || b === a) return a;
    return (x) => a + (b - a) * Math.min(1, Math.max(0, x / width));
  }

  function latticeCuts(nodes, pos, dirs, throughAt, cell, hinge) {
    const nd = dirs.length, half = nd / 2;
    const has = (n) => nodes.has(key(n));
    const add = (n, d) => [n[0] + d[0], n[1] + d[1]];
    const shapes = [], boundary = [];
    for (const k0 of nodes) {
      const n = k0.split(",").map(Number);
      for (let k = 0; k < half; k++) {
        const m = add(n, dirs[k]);
        if (!has(m)) continue;
        let leftOk, rightOk;
        const l = dirs[(k + 1) % nd], r = dirs[(k - 1 + nd) % nd];
        if (nd === 6) {
          leftOk = has(add(n, l));
          rightOk = has(add(n, r));
        } else {
          leftOk = has(add(n, l)) && has(add(m, l));
          rightOk = has(add(n, r)) && has(add(m, r));
        }
        if (!leftOk && !rightOk) continue;
        const p = pos(n), q = pos(m);
        if (!(leftOk && rightOk)) { boundary.push([p, q]); continue; }
        const ux = (q[0] - p[0]) / cell, uy = (q[1] - p[1]) / cell;
        // a hinge can't be longer than ~half an edge, or the cut vanishes
        const h = Math.min(val(hinge, (p[0] + q[0]) / 2, (p[1] + q[1]) / 2), cell * 0.45);
        const a = throughAt(n, k) ? 0 : h;
        const b = throughAt(m, k + half) ? 0 : h;
        shapes.push({ kind: "line", pts: [[p[0] + ux * a, p[1] + uy * a], [q[0] - ux * b, q[1] - uy * b]] });
      }
    }
    for (const [p, q] of boundary) shapes.push({ kind: "line", pts: [p, q] });
    return shapes;
  }

  function rotatingSquares({ width = 80, height = 80, cell = 8, hinge = 0.8 } = {}) {
    const EPS = 1e-9; // 3.3 / 1.1 is 2.9999… in floating point
    const nx = Math.floor(width / cell + EPS), ny = Math.floor(height / cell + EPS);
    const nodes = new Set();
    for (let i = 0; i <= nx; i++) for (let j = 0; j <= ny; j++) nodes.add(key([i, j]));
    const dirs = [[1, 0], [0, 1], [-1, 0], [0, -1]];
    const pos = (n) => [n[0] * cell, n[1] * cell];
    // checkerboard: even nodes cut through horizontally, odd nodes vertically
    const throughAt = (n, k) => (k % 2 === 0) === ((n[0] + n[1]) % 2 === 0);
    return latticeCuts(nodes, pos, dirs, throughAt, cell, hinge);
  }

  function rotatingTriangles({ width = 80, height = 80, cell = 10, hinge = 0.8 } = {}) {
    const s = Math.sqrt(3) / 2;
    const ny = Math.floor(height / (cell * s) + 1e-9);
    const nodes = new Set();
    for (let j = 0; j <= ny; j++) {
      const i0 = Math.ceil(-j / 2), i1 = Math.floor(width / cell - j / 2 + 1e-9);
      for (let i = i0; i <= i1; i++) nodes.add(key([i, j]));
    }
    const dirs = [[1, 0], [0, 1], [-1, 1], [-1, 0], [0, -1], [1, -1]]; // CCW, 60° apart
    const pos = (n) => [(n[0] + n[1] / 2) * cell, n[1] * cell * s];
    // around every node: 0°,120°,240° hinged; 60°,180°,300° cut through
    const throughAt = (n, k) => k % 2 === 1;
    return latticeCuts(nodes, pos, dirs, throughAt, cell, hinge);
  }

  function livingHinge({ width = 80, height = 60, slit = 20, bridge = 3, pitch = 2 } = {}) {
    const shapes = [rect(0, 0, width, height)];
    let x = val(pitch, 0, 0), col = 0;
    while (x < width - 0.5) {
      const b = val(bridge, x, height / 2), period = slit + b;
      let y = col % 2 === 0 ? b / 2 : b / 2 - period / 2;
      while (y < height) {
        const y0 = Math.max(y, 0), y1 = Math.min(y + slit, height);
        if (y1 - y0 > 0.5) shapes.push({ kind: "line", pts: [[x, y0], [x, y1]] });
        y += period;
      }
      x += val(pitch, x, height / 2);
      col++;
    }
    return shapes;
  }

  function spiral({ radius = 40, pitch = 4, rStart = 2, stepDeg = 3, tol = 0.02 } = {}) {
    // step so each straight segment strays at most `tol` mm from the true curve
    const pts = [], rEnd = radius - pitch, maxStep = (stepDeg * Math.PI) / 180;
    for (let th = 0; ; ) {
      const r = rStart + (pitch * th) / (2 * Math.PI);
      if (r > rEnd) break;
      pts.push([radius + r * Math.cos(th), radius + r * Math.sin(th)]);
      th += r > tol ? Math.min(maxStep, 2 * Math.acos(1 - tol / r)) : maxStep;
    }
    const outline = { kind: "arc", cx: radius, cy: radius, r: radius, a0: 0, a1: 2 * Math.PI };
    // inner radius past the last turn: no spiral fits, just the disc
    return pts.length > 1 ? [{ kind: "line", pts }, outline] : [outline];
  }

  function bridgedRings({ radius = 40, ringGap = 4, bridge = 3, bridges = 2, rStart = 4 } = {}) {
    const shapes = [{ kind: "arc", cx: radius, cy: radius, r: radius, a0: 0, a1: 2 * Math.PI }];
    const n = Math.max(1, Math.round(bridges));
    let r = rStart, ring = 0;
    while (r < radius - val(ringGap, r, 0) * 0.75) {
      const half = val(bridge, r, 0) / r / 2, seg = (2 * Math.PI) / n;
      const off = (seg / 2) * (ring % 2);
      for (let k = 0; k < n; k++) {
        const a0 = off + k * seg + half, a1 = off + (k + 1) * seg - half;
        if (a1 > a0) shapes.push({ kind: "arc", cx: radius, cy: radius, r, a0, a1 });
      }
      r += val(ringGap, r, 0);
      ring++;
    }
    return shapes;
  }

  function reentrant({ width = 80, height = 80, cell = 10, depth = 0.25, wall = 2 } = {}) {
    const shapes = [rect(0, 0, width, height)];
    wall = Math.min(wall, cell * 0.6); // a wall thicker than the cell would leave no holes
    const cw = cell, ch = cell * 0.8, hw = cw - wall, hh = ch - wall, pinch = hw * depth;
    if (hw <= 0 || hh <= 0) return shapes;
    const nx = Math.floor((width - wall) / cw), ny = Math.floor((height - wall) / ch);
    const ox = (width - nx * cw + wall) / 2, oy = (height - ny * ch + wall) / 2;
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++) {
        const x = ox + i * cw, y = oy + j * ch;
        shapes.push({ kind: "poly", pts: [[x, y], [x + hw, y], [x + hw - pinch, y + hh / 2],
          [x + hw, y + hh], [x, y + hh], [x + pinch, y + hh / 2]] });
      }
    return shapes;
  }

  /* ---------------- registry: drives the UI sliders ---------------- */
  const size = (d) => ({ min: 2, max: 400, step: 0.1, value: d, unit: "mm" });
  const PATTERNS = {
    squares: {
      label: "Rotating squares",
      note: "Alternating slits. Opens in both directions (auxetic), up to ~1.41×.",
      params: {
        width: { label: "Width", ...size(80) },
        height: { label: "Height", ...size(80) },
        cell: { label: "Cell size", min: 1, max: 40, step: 0.1, value: 8, unit: "mm" },
        hinge: { label: "Hinge (left)", min: 0.05, max: 5, step: 0.05, value: 0.8, unit: "mm" },
        hingeEnd: { label: "Hinge (right)", min: 0.05, max: 5, step: 0.05, value: 0.8, unit: "mm" },
      },
      build: (p) => fitted(rotatingSquares({ ...p, hinge: gradeX(p.hinge, p.hingeEnd, p.width) }), p),
    },
    triangles: {
      label: "Rotating triangles",
      note: "Triangular lattice, opens into hexagons, up to ~2×. Best for covering domes.",
      params: {
        width: { label: "Width", ...size(80) },
        height: { label: "Height", ...size(80) },
        cell: { label: "Triangle side", min: 1, max: 50, step: 0.1, value: 10, unit: "mm" },
        hinge: { label: "Hinge (left)", min: 0.05, max: 5, step: 0.05, value: 0.8, unit: "mm" },
        hingeEnd: { label: "Hinge (right)", min: 0.05, max: 5, step: 0.05, value: 0.8, unit: "mm" },
      },
      build: (p) => fitted(rotatingTriangles({ ...p, hinge: gradeX(p.hinge, p.hingeEnd, p.width) }), p),
    },
    hinge: {
      label: "Living hinge",
      note: "Staggered parallel slits. Bends around one axis; pulled sideways it opens into diamonds.",
      params: {
        width: { label: "Width", ...size(80) },
        height: { label: "Height", ...size(60) },
        slit: { label: "Slit length", min: 1, max: 150, step: 0.1, value: 20, unit: "mm" },
        bridge: { label: "Bridge (left)", min: 0.1, max: 15, step: 0.05, value: 3, unit: "mm" },
        bridgeEnd: { label: "Bridge (right)", min: 0.1, max: 15, step: 0.05, value: 3, unit: "mm" },
        pitch: { label: "Slit spacing", min: 0.2, max: 15, step: 0.05, value: 2, unit: "mm" },
      },
      build: (p) => ({ shapes: livingHinge({ ...p, bridge: gradeX(p.bridge, p.bridgeEnd, p.width) }), w: p.width, h: p.height }),
    },
    spiral: {
      label: "Spiral",
      note: "Archimedean spiral. Hang from the centre and it drops into a cone or helix.",
      params: {
        radius: { label: "Radius", min: 3, max: 200, step: 0.5, value: 40, unit: "mm" },
        pitch: { label: "Turn spacing", min: 0.2, max: 30, step: 0.05, value: 4, unit: "mm" },
        rStart: { label: "Inner radius", min: 0.1, max: 30, step: 0.1, value: 2, unit: "mm" },
      },
      build: (p) => ({ shapes: spiral(p), w: 2 * p.radius, h: 2 * p.radius }),
    },
    rings: {
      label: "Bridged rings",
      note: "Concentric cuts with alternating bridges. Push the centre and it pops into a dome.",
      params: {
        radius: { label: "Radius", min: 3, max: 200, step: 0.5, value: 40, unit: "mm" },
        ringGap: { label: "Ring spacing", min: 0.2, max: 30, step: 0.05, value: 4, unit: "mm" },
        bridge: { label: "Bridge length", min: 0.1, max: 15, step: 0.05, value: 3, unit: "mm" },
        bridges: { label: "Bridges per ring", min: 1, max: 8, step: 1, value: 2, unit: "" },
        rStart: { label: "Inner radius", min: 0.2, max: 40, step: 0.1, value: 4, unit: "mm" },
      },
      build: (p) => ({ shapes: bridgedRings(p), w: 2 * p.radius, h: 2 * p.radius }),
    },
    reentrant: {
      label: "Re-entrant holes",
      note: "Bow-tie perforation. Stretch it and it widens instead of narrowing.",
      params: {
        width: { label: "Width", ...size(80) },
        height: { label: "Height", ...size(80) },
        cell: { label: "Cell size", min: 1, max: 50, step: 0.1, value: 10, unit: "mm" },
        depth: { label: "Pinch", min: 0, max: 0.45, step: 0.01, value: 0.25, unit: "" },
        wall: { label: "Wall", min: 0.1, max: 10, step: 0.05, value: 2, unit: "mm" },
      },
      build: (p) => ({ shapes: reentrant(p), w: p.width, h: p.height }),
    },
  };

  function defaults(name) {
    const out = {};
    for (const [k, d] of Object.entries(PATTERNS[name].params)) out[k] = d.value;
    return out;
  }

  /* ---------------- design ID: ties a cut sample back to its settings ---------------- */
  const PREFIX = { squares: "SQ", triangles: "TR", hinge: "LH", spiral: "SP", rings: "RG", reentrant: "RE" };

  /** Short ID for a design, e.g. "TR c12 h0.5-2" (graded hinge from 0.5 to 2 mm). */
  function designId(name, p) {
    const pre = PREFIX[name];
    const r = (v) => +(+v).toFixed(2);
    switch (name) {
      case "squares":
      case "triangles": {
        const h = p.hinge === p.hingeEnd ? r(p.hinge) : `${r(p.hinge)}-${r(p.hingeEnd)}`;
        return `${pre} c${r(p.cell)} h${h}`;
      }
      case "hinge": {
        const b = p.bridge === p.bridgeEnd ? r(p.bridge) : `${r(p.bridge)}-${r(p.bridgeEnd)}`;
        return `${pre} s${r(p.slit)} b${b} p${r(p.pitch)}`;
      }
      case "spiral": return `${pre} p${r(p.pitch)}`;
      case "rings": return `${pre} g${r(p.ringGap)} b${r(p.bridge)}x${p.bridges}`;
      case "reentrant": return `${pre} c${r(p.cell)} d${r(p.depth)} w${r(p.wall)}`;
    }
    return pre;
  }

  /** Bounding box of a shape list -> { w, h } measured from the origin. */
  function bounds(shapes) {
    let w = 0, h = 0;
    for (const s of shapes) {
      if (s.pts) for (const [x, y] of s.pts) { w = Math.max(w, x); h = Math.max(h, y); }
      else if (s.kind === "arc") { w = Math.max(w, s.cx + s.r); h = Math.max(h, s.cy + s.r); }
    }
    return { w, h };
  }
  // fit the sheet to the lattice; if nothing fits (cell > sheet) keep the requested size
  const fitted = (shapes, p) => (shapes.length ? { shapes, ...bounds(shapes) } : { shapes, w: p.width, h: p.height });

  /** Shapes moved by (dx, dy). */
  function translate(shapes, dx, dy) {
    return shapes.map((s) => {
      if (s.pts) return { ...s, pts: s.pts.map(([x, y]) => [x + dx, y + dy]) };
      if (s.kind === "arc") return { ...s, cx: s.cx + dx, cy: s.cy + dy };
      if (s.kind === "text") return { ...s, x: s.x + dx, y: s.y + dy };
      return s;
    });
  }

  /* ---------------- watermark: text as engraved vector outlines ---------------- */
  // size = cap height, pad = frame-to-text margin, gap = frame-to-design spacing (mm)
  const WATERMARK = { size: 2.5, pad: 0.8, gap: 1.5 };

  /**
   * `text` drawn with the font's own glyph outlines inside a rectangular frame
   * whose top-left corner is at (x, y), all as "engrave" shapes. The frame's
   * height depends only on `size`, so every ID gets the same tag. Characters
   * the font lacks leave a blank. Returns { shapes, w, h }; blank text, nothing.
   */
  function watermark(text, { x = 0, y = 0, size = WATERMARK.size, pad = WATERMARK.pad } = {}) {
    if (!FONT) throw new Error("watermark: load fonts/jetbrains-mono.js before patterns.js");
    const chars = [...String(text).trim()];
    if (!chars.length) return { shapes: [], w: 0, h: 0 };
    const k = size / FONT.cap; // mm per font unit
    const glyphs = [];
    let pen = 0;
    for (const ch of chars) {
      const [adv, ...contours] = FONT.glyphs[ch] || FONT.glyphs[" "];
      for (const c of contours) {
        const pts = [];
        for (let i = 0; i < c.length; i += 2) pts.push([x + pad + (pen + c[i]) * k, y + pad + (FONT.top - c[i + 1]) * k]);
        glyphs.push({ kind: "engrave", pts });
      }
      pen += adv;
    }
    const w = pen * k + 2 * pad, h = (FONT.top - FONT.bottom) * k + 2 * pad;
    const frame = { kind: "engrave", pts: [[x, y], [x + w, y], [x + w, y + h], [x, y + h]] };
    return { shapes: [frame, ...glyphs], w, h };
  }

  /** Put a watermark above a design { shapes, w, h }; the design moves down by `oy`. */
  function addWatermark({ shapes, w, h }, text, { size, pad, gap = WATERMARK.gap } = {}) {
    const wm = watermark(text, { size, pad });
    if (!wm.shapes.length) return { shapes, w, h, oy: 0 };
    const oy = wm.h + gap;
    return { shapes: [...translate(shapes, 0, oy), ...wm.shapes], w: Math.max(w, wm.w), h: h + oy, oy };
  }

  /* ---------------- measurement + SVG ---------------- */
  function cutLength(shapes) {
    let L = 0;
    const seg = (pts, closed) => {
      for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
      if (closed && pts.length > 2) L += Math.hypot(pts[0][0] - pts.at(-1)[0], pts[0][1] - pts.at(-1)[1]);
    };
    for (const s of shapes) {
      if (s.kind === "line") seg(s.pts, false);
      else if (s.kind === "poly") seg(s.pts, true);
      else if (s.kind === "arc") L += s.r * (s.a1 - s.a0);
    }
    return L;
  }

  const f = (n) => (Math.round(n * 1000) / 1000).toString();
  function arcPath(s) {
    if (s.a1 - s.a0 >= 2 * Math.PI - 1e-6) return `<circle cx="${f(s.cx)}" cy="${f(s.cy)}" r="${f(s.r)}"/>`;
    const x0 = s.cx + s.r * Math.cos(s.a0), y0 = s.cy + s.r * Math.sin(s.a0);
    const x1 = s.cx + s.r * Math.cos(s.a1), y1 = s.cy + s.r * Math.sin(s.a1);
    const large = s.a1 - s.a0 > Math.PI ? 1 : 0;
    return `<path d="M${f(x0)},${f(y0)} A${f(s.r)},${f(s.r)} 0 ${large} 1 ${f(x1)},${f(y1)}"/>`;
  }

  /** All outlines (cut or engraved, not text) as a single SVG path `d` string. */
  function pathData(shapes) {
    const out = [];
    const pt = (p) => f(p[0]) + " " + f(p[1]);
    for (const s of shapes) {
      if (s.pts && s.pts.length > 1) {
        out.push("M" + pt(s.pts[0]));
        for (let i = 1; i < s.pts.length; i++) out.push("L" + pt(s.pts[i]));
        if (s.kind !== "line") out.push("Z");
      } else if (s.kind === "arc") {
        const full = s.a1 - s.a0 >= 2 * Math.PI - 1e-6;
        const a1 = full ? s.a0 + Math.PI : s.a1;
        const x0 = s.cx + s.r * Math.cos(s.a0), y0 = s.cy + s.r * Math.sin(s.a0);
        const x1 = s.cx + s.r * Math.cos(a1), y1 = s.cy + s.r * Math.sin(a1);
        const r = f(s.r), large = !full && s.a1 - s.a0 > Math.PI ? 1 : 0;
        out.push(`M${f(x0)} ${f(y0)}A${r} ${r} 0 ${large} 1 ${f(x1)} ${f(y1)}`);
        if (full) out.push(`A${r} ${r} 0 0 1 ${f(x0)} ${f(y0)}`);
      }
    }
    return out.join("");
  }

  /**
   * toSVG(shapes, w, h, {preview})
   *  export  : red 0.01 mm hairlines (cut), blue text and blue 0.01 mm
   *            hairline outlines (engrave), mm units
   *  preview : same geometry, screen-friendly non-scaling strokes
   */
  function toSVG(shapes, w, h, { preview = false, pad = 0 } = {}) {
    const cut = [], eng = [], marks = [];
    const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
    const points = (pts) => pts.map((p) => f(p[0]) + "," + f(p[1])).join(" ");
    for (const s of shapes) {
      if (s.kind === "line") cut.push(`<polyline points="${points(s.pts)}"/>`);
      else if (s.kind === "poly") cut.push(`<polygon points="${points(s.pts)}"/>`);
      else if (s.kind === "arc") cut.push(arcPath(s));
      else if (s.kind === "engrave") marks.push(s);
      else if (s.kind === "text") eng.push(`<text x="${f(s.x)}" y="${f(s.y)}" font-size="${s.size}" font-family="sans-serif">${esc(s.text)}</text>`);
    }
    const vb = `${f(-pad)} ${f(-pad)} ${f(w + 2 * pad)} ${f(h + 2 * pad)}`;
    const size = preview ? `width="100%" height="100%"` : `width="${f(w)}mm" height="${f(h)}mm"`;
    const stroke = preview
      ? `stroke="currentColor" stroke-width="1" vector-effect="non-scaling-stroke" stroke-linecap="round"`
      : `stroke="#FF0000" stroke-width="0.01"`;
    // preview: one <path> for all cuts, so 500k-segment patterns stay responsive
    const cutG = preview
      ? `<path d="${pathData(shapes.filter((s) => s.kind !== "engrave"))}" vector-effect="non-scaling-stroke"/>`
      : cut.join("\n");
    // engraved outlines: hairlines like the cuts, but blue
    const markG = !marks.length ? []
      : preview ? [`<path d="${pathData(marks)}" fill="none" stroke="#2f6fdb" stroke-width="1" vector-effect="non-scaling-stroke"/>`]
      : [`<g fill="none" stroke="#0000FF" stroke-width="0.01">`, ...marks.map((s) => `<polygon points="${points(s.pts)}"/>`), `</g>`];
    return [
      `<svg xmlns="http://www.w3.org/2000/svg" ${size} viewBox="${vb}" preserveAspectRatio="xMidYMid meet">`,
      `<g id="cut" fill="none" ${stroke}>`, cutG, `</g>`,
      `<g id="engrave" fill="${preview ? "#2f6fdb" : "#0000FF"}" stroke="none">`, ...markG, ...eng, `</g>`,
      `</svg>`,
    ].join("\n");
  }

  return {
    PATTERNS, defaults, designId, gradeX,
    rotatingSquares, rotatingTriangles, livingHinge, spiral, bridgedRings, reentrant,
    translate, WATERMARK, watermark, addWatermark,
    cutLength, toSVG, bounds, pathData,
  };
});
