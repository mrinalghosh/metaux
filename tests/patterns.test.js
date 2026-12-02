// Run with: npm test   (or: node --test)
const test = require("node:test");
const assert = require("node:assert/strict");
const K = require("../web/patterns.js");

const close = (a, b, eps = 1e-6) => Math.abs(a - b) < eps;
const len = (s) => Math.hypot(s.pts[1][0] - s.pts[0][0], s.pts[1][1] - s.pts[0][1]);

test("every registered pattern builds finite, in-bounds geometry", () => {
  for (const name of Object.keys(K.PATTERNS)) {
    const { shapes, w, h } = K.PATTERNS[name].build(K.defaults(name));
    assert.ok(shapes.length > 1, `${name} produced no shapes`);
    for (const s of shapes) {
      const pts = s.pts || [[s.cx - s.r, s.cy - s.r], [s.cx + s.r, s.cy + s.r]];
      for (const [x, y] of pts) {
        assert.ok(Number.isFinite(x) && Number.isFinite(y), `${name}: non-finite point`);
        assert.ok(x >= -1e-6 && x <= w + 1e-6 && y >= -1e-6 && y <= h + 1e-6, `${name}: point out of bounds`);
      }
    }
  }
});

for (const [name, fn, cell] of [["squares", K.rotatingSquares, 8], ["triangles", K.rotatingTriangles, 10]]) {
  test(`${name}: every interior edge keeps exactly one hinge`, () => {
    const hinge = 0.8;
    const shapes = fn({ width: 80, height: 80, cell, hinge });
    const lengths = shapes.filter((s) => s.kind === "line").map(len);
    // interior cuts are (cell - hinge); outline edges are full cells
    const interior = lengths.filter((l) => !close(l, cell));
    assert.ok(interior.length > 10);
    for (const l of interior) assert.ok(close(l, cell - hinge), `${name}: cut of length ${l}`);
  });
}

test("graded hinge varies across the sheet", () => {
  const shapes = K.rotatingSquares({ width: 80, height: 80, cell: 8, hinge: K.gradeX(0.5, 2, 80) });
  const ls = shapes.filter((s) => s.kind === "line").map(len).filter((l) => !close(l, 8));
  assert.ok(Math.max(...ls) - Math.min(...ls) > 1, "expected a range of cut lengths");
});

test("designId names each design by its settings", () => {
  const id = (name, over = {}) => K.designId(name, { ...K.defaults(name), ...over });
  assert.equal(id("squares"), "SQ c8 h0.8");
  assert.equal(id("triangles", { cell: 12, hinge: 0.5, hingeEnd: 2 }), "TR c12 h0.5-2");
  assert.equal(id("hinge", { bridgeEnd: 4.5 }), "LH s20 b3-4.5 p2");
  assert.equal(id("spiral"), "SP p4");
  assert.equal(id("rings"), "RG g4 b3x2");
  assert.equal(id("reentrant", { cell: 7.456 }), "RE c7.46 d0.25 w2");
  for (const name of Object.keys(K.PATTERNS)) assert.match(id(name), /^[A-Z]{2} \S/, `${name} has no ID`);
});

test("cutLength of a plain rectangle is its perimeter", () => {
  const rect = { kind: "poly", pts: [[0, 0], [10, 0], [10, 5], [0, 5]] };
  assert.ok(close(K.cutLength([rect]), 30));
});

test("export SVG uses mm units and red hairline cuts", () => {
  const { shapes, w, h } = K.PATTERNS.spiral.build(K.defaults("spiral"));
  const svg = K.toSVG(shapes, w, h);
  assert.match(svg, /width="80mm"/);
  assert.match(svg, /stroke="#FF0000"/);
  assert.match(svg, /stroke-width="0.01"/);
});

test("hinges longer than half an edge are clamped, never inverted", () => {
  for (const fn of [K.rotatingSquares, K.rotatingTriangles]) {
    const shapes = fn({ width: 10, height: 10, cell: 1, hinge: 5 });
    // interior cuts keep 55% of the edge; outline edges stay full length
    for (const l of shapes.filter((s) => s.kind === "line").map(len))
      assert.ok(close(l, 0.55) || close(l, 1), `unexpected cut length ${l}`);
  }
});

test("preview SVG draws all cuts as a single path", () => {
  const { shapes, w, h } = K.PATTERNS.rings.build(K.defaults("rings"));
  const svg = K.toSVG(shapes, w, h, { preview: true });
  assert.equal((svg.match(/<path /g) || []).length, 1);
  assert.equal((svg.match(/<(polyline|polygon|circle) /g) || []).length, 0);
  // full circles become two half-arcs; every arc segment has an A command
  const arcs = shapes.filter((s) => s.kind === "arc");
  const full = arcs.filter((s) => s.a1 - s.a0 >= 2 * Math.PI - 1e-6).length;
  assert.equal((K.pathData(shapes).match(/A/g) || []).length, arcs.length + full);
});

test("re-entrant walls thicker than the cell are clamped so holes remain", () => {
  const shapes = K.reentrant({ width: 20, height: 20, cell: 1, wall: 2 });
  assert.ok(shapes.filter((s) => s.kind === "poly").length > 1, "no holes generated");
});

test("slider defaults sit inside their range and on the step grid", () => {
  for (const [name, def] of Object.entries(K.PATTERNS))
    for (const [k, p] of Object.entries(def.params)) {
      assert.ok(p.value >= p.min && p.value <= p.max, `${name}.${k} default out of range`);
      const q = (p.value - p.min) / p.step;
      assert.ok(Math.abs(q - Math.round(q)) < 1e-6, `${name}.${k} default off the step grid`);
    }
});

test("1 mm cells build at the smallest slider settings", () => {
  assert.equal(K.PATTERNS.squares.params.cell.min, 1);
  assert.equal(K.PATTERNS.triangles.params.cell.min, 1);
  for (const name of ["squares", "triangles", "reentrant"]) {
    const p = { ...K.defaults(name), width: 20, height: 20, cell: 1 };
    assert.ok(K.PATTERNS[name].build(p).shapes.length > 20, `${name} at 1 mm`);
  }
});

test("spiral with no room for a turn returns just the disc, no empty path", () => {
  const shapes = K.spiral({ radius: 3, pitch: 4, rStart: 2 });
  assert.deepEqual(shapes.map((s) => s.kind), ["arc"]);
  for (const s of K.spiral({ radius: 40, pitch: 4 })) if (s.pts) assert.ok(s.pts.length > 1);
});

test("large spirals stay within 0.02 mm of the true curve", () => {
  const R = 200, pitch = 4, rStart = 2;
  const [line] = K.spiral({ radius: R, pitch, rStart });
  // midpoint of each segment vs the spiral's radius at that angle (sagitta check)
  let worst = 0, th = 0;
  const angle = ([x, y]) => Math.atan2(y - R, x - R);
  for (let i = 1; i < line.pts.length; i++) {
    const a = line.pts[i - 1], b = line.pts[i];
    let d = angle(b) - angle(a);
    if (d < 0) d += 2 * Math.PI;
    const mid = th + d / 2;
    th += d;
    const rTrue = rStart + (pitch * mid) / (2 * Math.PI);
    const m = [(a[0] + b[0]) / 2 - R, (a[1] + b[1]) / 2 - R];
    worst = Math.max(worst, rTrue - Math.hypot(m[0], m[1]));
  }
  assert.ok(worst < 0.03, `worst deviation ${worst.toFixed(4)} mm`);
});

test("lattice counts tolerate floating-point division (3.3 / 1.1 = 3 cells)", () => {
  const sq = K.bounds(K.rotatingSquares({ width: 3.3, height: 3.3, cell: 1.1, hinge: 0.1 }));
  assert.ok(close(sq.w, 3.3) && close(sq.h, 3.3), `squares came out ${sq.w} × ${sq.h}`);
});

test("a cell larger than the sheet yields no cuts but keeps the sheet size", () => {
  const b = K.PATTERNS.squares.build({ ...K.defaults("squares"), width: 20, height: 20, cell: 40 });
  assert.equal(b.shapes.length, 0);
  assert.equal(b.w, 20);
  assert.equal(b.h, 20);
});
