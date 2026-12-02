const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const K = require("../web/patterns.js");

const close = (a, b, eps = 1e-9) => Math.abs(a - b) < eps;
const { pad, gap } = K.WATERMARK;

test("watermark draws the text as engraved outlines inside a rectangle", () => {
  const { shapes, w, h } = K.watermark("SQ c8 h0.8");
  assert.ok(shapes.length > 10 && shapes.every((s) => s.kind === "engrave"));
  assert.deepEqual(shapes[0].pts, [[0, 0], [w, 0], [w, h], [0, h]], "first shape is the frame");
  for (const s of shapes.slice(1))
    for (const [x, y] of s.pts) {
      assert.ok(x > 0 && x < w, `glyph point x=${x} outside the frame`);
      assert.ok(y >= pad - 1e-9 && y <= h - pad + 1e-9, `glyph point y=${y} inside the padding`);
    }
});

test("watermark size is the cap height; frame height ignores which letters", () => {
  const H = K.watermark("H", { size: 5, pad: 0 }).shapes[1].pts.map((p) => p[1]);
  assert.ok(close(Math.max(...H) - Math.min(...H), 5));
  assert.ok(close(K.watermark("ace").h, K.watermark("Qg|").h));
  // monospace: each character adds the same width
  const w = (t) => K.watermark(t).w;
  assert.ok(close(w("abcd") - w("ab"), w("ab") - 2 * pad));
});

test("watermark is placed at (x, y)", () => {
  const a = K.watermark("RG g4", { x: 0, y: 0 }), b = K.watermark("RG g4", { x: 3, y: 7 });
  b.shapes.forEach((s, i) => s.pts.forEach(([x, y], j) => {
    assert.ok(close(x, a.shapes[i].pts[j][0] + 3) && close(y, a.shapes[i].pts[j][1] + 7));
  }));
});

test("blank text draws no watermark; unknown characters leave a gap", () => {
  assert.deepEqual(K.watermark("  "), { shapes: [], w: 0, h: 0 });
  const design = K.PATTERNS.spiral.build(K.defaults("spiral"));
  assert.deepEqual(K.addWatermark(design, ""), { ...design, oy: 0 });
  const odd = K.watermark("a€b"), plain = K.watermark("a b");
  assert.ok(close(odd.w, plain.w));
  assert.equal(odd.shapes.length, plain.shapes.length);
});

test("addWatermark stacks the watermark above the design", () => {
  const design = K.PATTERNS.squares.build(K.defaults("squares"));
  const wm = K.watermark("SQ c8 h0.8");
  const out = K.addWatermark(design, "SQ c8 h0.8");
  assert.ok(close(out.oy, wm.h + gap));
  assert.ok(close(out.h, design.h + out.oy) && out.w === design.w);
  const moved = out.shapes.slice(0, design.shapes.length);
  moved.forEach((s, i) => assert.ok(close(s.pts[0][1], design.shapes[i].pts[0][1] + out.oy)));
  assert.deepEqual(out.shapes.slice(design.shapes.length), wm.shapes);
  // the watermark keeps clear of the design
  const top = Math.min(...moved.flatMap((s) => s.pts.map((p) => p[1])));
  assert.ok(top - wm.h >= gap - 1e-9);
});

test("a design narrower than its watermark widens the sheet", () => {
  const disc = K.PATTERNS.spiral.build({ ...K.defaults("spiral"), radius: 3, rStart: 0.5, pitch: 1 });
  const out = K.addWatermark(disc, "SP p1 spiral");
  assert.ok(out.w > disc.w && close(out.w, K.watermark("SP p1 spiral").w));
});

test("export engraves the watermark as blue hairlines, never as <text>", () => {
  const design = K.PATTERNS.rings.build(K.defaults("rings"));
  const plain = K.toSVG(design.shapes, design.w, design.h);
  assert.ok(!plain.includes('stroke="#0000FF"'), "no watermark, no engrave hairlines");

  const out = K.addWatermark(design, "RG g4 b3x2");
  const svg = K.toSVG(out.shapes, out.w, out.h);
  const engrave = svg.split('<g id="engrave"')[1];
  assert.match(engrave, /<g fill="none" stroke="#0000FF" stroke-width="0.01">/);
  assert.equal((engrave.match(/<polygon /g) || []).length, K.watermark("RG g4 b3x2").shapes.length);
  assert.ok(!svg.includes("<text"));
  const cutLayer = svg.split('<g id="cut"')[1].split("</g>")[0];
  assert.equal((cutLayer.match(/<(polyline|polygon|circle|path) /g) || []).length, design.shapes.length);
});

test("cut length and the preview's cut path leave the watermark out", () => {
  const design = K.PATTERNS.hinge.build(K.defaults("hinge"));
  const out = K.addWatermark(design, "LH s20 b3 p2");
  assert.ok(close(K.cutLength(out.shapes), K.cutLength(design.shapes), 1e-6));
  const svg = K.toSVG(out.shapes, out.w, out.h, { preview: true });
  const paths = svg.match(/<path d="[^"]*"/g);
  assert.equal(paths.length, 2, "one cut path, one engrave path");
  assert.equal((paths[0].match(/M/g) || []).length, design.shapes.length);
  assert.equal((paths[1].match(/M/g) || []).length, K.watermark("LH s20 b3 p2").shapes.length);
});

/* ---------- kirigami.py must draw the same watermark ---------- */
const PY_DIR = path.join(__dirname, "..", "python");
const hasPython = !spawnSync("python3", ["--version"]).error;
const python = (code, ...args) => {
  const r = spawnSync("python3", ["-B", "-c", code, ...args], { cwd: PY_DIR, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
};
const sameShapes = (py, js) => {
  assert.equal(py.length, js.length);
  py.forEach(([kind, pts], i) => {
    assert.equal(kind, js[i].kind);
    assert.equal(pts.length, js[i].pts.length);
    pts.forEach(([x, y], j) => assert.ok(close(x, js[i].pts[j][0]) && close(y, js[i].pts[j][1]), `shape ${i} point ${j}`));
  });
};

test("kirigami.py watermark matches patterns.js", { skip: !hasPython && "python3 not found" }, () => {
  const text = "SQ c8 h0.5-1.2 (#42)";
  const [shapes, w, h] = JSON.parse(python(
    "import json, sys, kirigami as k; print(json.dumps(k.watermark(sys.argv[1], x=3, y=4, size=3)))", text));
  const js = K.watermark(text, { x: 3, y: 4, size: 3 });
  assert.ok(close(w, js.w) && close(h, js.h));
  sameShapes(shapes, js.shapes);
});

test("kirigami.py stacks and exports the watermark like patterns.js", { skip: !hasPython && "python3 not found" }, (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "metaux-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const tmp = path.join(dir, "wm.svg");
  const rect = [[0, 0], [10, 0], [10, 5], [0, 5]];
  const [shapes, w, h] = JSON.parse(python(
    "import json, sys, kirigami as k\n" +
    "s, w, h = k.add_watermark([('poly', [(0, 0), (10, 0), (10, 5), (0, 5)])], 10, 5, 'RE c10')\n" +
    "k.write_svg(sys.argv[1], w, h, s)\n" +
    "print(json.dumps([s, w, h]))", tmp));
  const js = K.addWatermark({ shapes: [{ kind: "poly", pts: rect }], w: 10, h: 5 }, "RE c10");
  assert.ok(close(w, js.w) && close(h, js.h));
  sameShapes(shapes, js.shapes);
  const svg = fs.readFileSync(tmp, "utf8");
  assert.match(svg, /<g fill="none" stroke="#0000FF" stroke-width="0.01">/);
  assert.equal((svg.split('<g id="engrave"')[1].match(/<polygon /g) || []).length, K.watermark("RE c10").shapes.length);
});

test("kirigami.py design_id matches designId", { skip: !hasPython && "python3 not found" }, () => {
  const snake = { hingeEnd: "hinge_end", bridgeEnd: "bridge_end", ringGap: "ring_gap", rStart: "r_start" };
  const cases = [
    ...Object.keys(K.PATTERNS).map((name) => [name, {}]),
    ["squares", { cell: 7.456, hinge: 0.125, hingeEnd: 1.005 }], // toFixed ties and near-ties
    ["triangles", { cell: 12, hinge: 0.5, hingeEnd: 2 }],
    ["hinge", { bridgeEnd: 4.5, pitch: 0.2 }],
    ["rings", { ringGap: 30, bridge: 0.1, bridges: 8 }],
    ["reentrant", { depth: 0.45, wall: 0.1 }],
  ].map(([name, over]) => [name, { ...K.defaults(name), ...over }]);
  const py = cases.map(([name, p]) => [name, Object.fromEntries(Object.entries(p).map(([k, v]) => [snake[k] || k, v]))]);
  const ids = JSON.parse(python(
    "import json, sys, kirigami as k\n" +
    "print(json.dumps([k.design_id(n, p) for n, p in json.loads(sys.argv[1])]))", JSON.stringify(py)));
  assert.deepEqual(ids, cases.map(([name, p]) => K.designId(name, p)));
});

test("kirigami.py --watermark engraves the design ID or the given text", { skip: !hasPython && "python3 not found" }, (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "metaux-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const cli = (...args) => spawnSync("python3", ["-B", "kirigami.py", ...args], { cwd: PY_DIR, encoding: "utf8" });
  const engraved = (file) => {
    const svg = fs.readFileSync(path.join(dir, file), "utf8");
    assert.ok(!svg.includes("<text"), `${file} has a <text> label`);
    return { svg, n: (svg.split('<g id="engrave"')[1].match(/<polygon /g) || []).length };
  };

  assert.equal(cli("squares", "--cell", "8", "--watermark", "-o", path.join(dir, "a.svg")).status, 0);
  const a = engraved("a.svg");
  assert.equal(a.n, K.watermark("SQ c8 h0.8").shapes.length);
  const h = 80 + K.addWatermark({ shapes: [], w: 80, h: 80 }, "SQ c8 h0.8").oy;
  assert.match(a.svg, new RegExp(`height="${+h.toFixed(3)}mm"`));

  assert.equal(cli("spiral", "--watermark", "batch 7", "-o", path.join(dir, "b.svg")).status, 0);
  assert.equal(engraved("b.svg").n, K.watermark("batch 7").shapes.length);

  // blank TEXT falls back to the ID, as no TEXT does, rather than silently engraving nothing
  assert.equal(cli("squares", "--cell", "8", "--watermark", "  ", "-o", path.join(dir, "blank.svg")).status, 0);
  assert.equal(engraved("blank.svg").n, a.n);

  assert.equal(cli("testsheet", "--hinges", "0.8", "--watermark", "-o", path.join(dir, "t.svg")).status, 0);
  const ids = ["SQ", "TR", "LH", "RG", "SP", "RE"].map((p) => `${p}-0.8`);
  assert.equal(engraved("t.svg").n, ids.reduce((n, id) => n + K.watermark(id).shapes.length, 0));
  assert.equal(cli("testsheet", "--watermark", "x", "-o", path.join(dir, "x.svg")).status, 2);
  assert.equal(cli("testsheet", "--watermark", " ", "-o", path.join(dir, "y.svg")).status, 0);
});

test("kirigami.py finds the font through a symlink and says so when it can't", { skip: !hasPython && "python3 not found" }, (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "metaux-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const run = (script, ...args) => spawnSync("python3", ["-B", script, ...args, "-o", path.join(dir, "out.svg")], { cwd: dir, encoding: "utf8" });

  const link = path.join(dir, "kirigami");
  fs.symlinkSync(path.join(PY_DIR, "kirigami.py"), link);
  const linked = run(link, "squares", "--watermark");
  assert.equal(linked.status, 0, linked.stderr);

  // a lone copy has no web/fonts/: a clear error, not a traceback, and only when watermarking
  const copy = path.join(dir, "copy.py");
  fs.copyFileSync(path.join(PY_DIR, "kirigami.py"), copy);
  const lone = run(copy, "squares", "--watermark");
  assert.equal(lone.status, 1);
  assert.match(lone.stderr, /^error: watermark font not found/);
  assert.equal(run(copy, "squares").status, 0);
});
