/* app.js — slider UI around patterns.js. No build step, no dependencies. */
(function () {
  "use strict";
  const K = window.Kirigami;
  const $ = (id) => document.getElementById(id);
  const LABEL_H = 5; // mm reserved above the pattern for the engraved ID
  const PREFIX = { squares: "SQ", triangles: "TR", hinge: "LH", spiral: "SP", rings: "RG", reentrant: "RE" };
  const ROUND = new Set(["spiral", "rings"]);

  const state = { pattern: "squares", params: K.defaults("squares"), labelOn: true, labelText: "", labelEdited: false };

  /* ---------- URL hash <-> state, so a design can be shared or logged ---------- */
  function readHash() {
    const h = new URLSearchParams(location.hash.slice(1));
    const p = h.get("p");
    if (!p || !K.PATTERNS[p]) return;
    state.pattern = p;
    state.params = K.defaults(p);
    // links are user-editable: clamp to slider limits (cell=0 would never finish)
    for (const [k, d] of Object.entries(K.PATTERNS[p].params)) {
      const v = parseFloat(h.get(k));
      if (Number.isFinite(v)) state.params[k] = Math.min(d.max, Math.max(d.min, v));
    }
    if (h.get("label")) { state.labelText = h.get("label"); state.labelEdited = true; } // empty = auto
    if (h.get("lbl") === "0") state.labelOn = false;
  }
  function writeHash() {
    const h = new URLSearchParams({ p: state.pattern, ...state.params });
    if (state.labelEdited) h.set("label", state.labelText);
    if (!state.labelOn) h.set("lbl", "0");
    history.replaceState(null, "", "#" + h.toString());
  }

  /* ---------- controls ---------- */
  function renderPatternButtons() {
    const nav = $("patterns");
    nav.innerHTML = "";
    for (const [name, def] of Object.entries(K.PATTERNS)) {
      const b = document.createElement("button");
      b.textContent = def.label.toLowerCase();
      b.setAttribute("aria-pressed", String(name === state.pattern));
      b.onclick = () => {
        if (name === state.pattern) return; // re-clicking the active chip must not reset sliders
        state.pattern = name;
        state.params = K.defaults(name);
        state.labelEdited = false;
        renderPatternButtons();
        renderParams();
        update();
      };
      nav.appendChild(b);
    }
    $("note").textContent = K.PATTERNS[state.pattern].note;
  }

  const decimals = (step) => (String(step).split(".")[1] || "").length;

  function renderParams() {
    const box = $("params");
    box.innerHTML = "";
    for (const [k, d] of Object.entries(K.PATTERNS[state.pattern].params)) {
      const wrap = document.createElement("div");
      wrap.className = "param";
      const id = "p-" + k;
      wrap.innerHTML =
        `<div class="row"><label for="${id}">${d.label}</label>` +
        `<span class="num"><input type="number" min="${d.min}" max="${d.max}" step="${d.step}" aria-label="${d.label} value"> ${d.unit}</span></div>` +
        `<input type="range" id="${id}" min="${d.min}" max="${d.max}" step="${d.step}">`;
      const range = wrap.querySelector('input[type="range"]');
      const num = wrap.querySelector('input[type="number"]');
      const set = (v, from, live = false) => {
        v = Math.min(d.max, Math.max(d.min, v));
        state.params[k] = v;
        if (from !== range) range.value = v;
        if (from !== num) num.value = v.toFixed(decimals(d.step));
        // heavy patterns: while dragging, only update the number; render on release
        if (live && lastCost > HEAVY_MS) { $("dims").textContent = "release to render…"; return; }
        update();
      };
      range.value = state.params[k];
      num.value = Number(state.params[k]).toFixed(decimals(d.step));
      range.addEventListener("input", () => set(parseFloat(range.value), range, true));
      range.addEventListener("change", () => set(parseFloat(range.value), range));
      num.addEventListener("change", () => {
        const v = parseFloat(num.value);
        if (Number.isFinite(v)) set(v, num); else num.value = state.params[k];
      });
      box.appendChild(wrap);
    }
  }

  /* ---------- build + preview ---------- */
  function autoLabel() {
    const p = state.params, pre = PREFIX[state.pattern];
    const r = (v) => +(+v).toFixed(2);
    switch (state.pattern) {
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

  function build() {
    const { shapes, w, h } = K.PATTERNS[state.pattern].build({ ...state.params });
    if (!state.labelOn) return { shapes, w, h, oy: 0 };
    const moved = shapes.map((s) => {
      if (s.pts) return { ...s, pts: s.pts.map(([x, y]) => [x, y + LABEL_H]) };
      if (s.kind === "arc") return { ...s, cy: s.cy + LABEL_H };
      return s;
    });
    moved.push({ kind: "text", x: 0, y: LABEL_H - 1.4, size: 3, text: state.labelText });
    return { shapes: moved, w, h: h + LABEL_H, oy: LABEL_H };
  }

  const HEAVY_MS = 120; // a render slower than this stops live slider updates
  let lastCost = 0;
  let current = null;
  let raf = 0;
  function update() {
    if (!state.labelEdited) state.labelText = autoLabel();
    $("label-text").value = state.labelText;
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(draw);
    writeHash();
  }

  function draw() {
    const t0 = performance.now();
    current = build();
    const { shapes, w, h, oy } = current;
    const pad = Math.max(w, h) * 0.01;
    let svg = K.toSVG(shapes, w, h, { preview: true, pad });
    const ph = h - oy;
    const sheet = ROUND.has(state.pattern)
      ? `<circle class="sheet" cx="${w / 2}" cy="${oy + ph / 2}" r="${w / 2}"/>`
      : `<rect class="sheet" x="0" y="${oy}" width="${w}" height="${ph}"/>`;
    svg = svg.replace(/(<svg[^>]*>)/, `$1${sheet}`);
    $("preview").innerHTML = svg;

    const L = K.cutLength(shapes);
    const raw = parseFloat($("speed").value);
    const speed = Number.isFinite(raw) && raw > 0 ? raw : 20; // ignore blank / zero / negative
    const secs = L / speed;
    $("stat-size").textContent = `${fmt(w)} × ${fmt(h)} mm`;
    $("stat-cut").textContent = L > 1000 ? `${(L / 1000).toFixed(2)} m` : `${Math.round(L)} mm`;
    $("stat-time").textContent = secs < 90 ? `${Math.round(secs)} s` : `${Math.floor(secs / 60)} min ${Math.round(secs % 60)} s`;
    const cuts = shapes.filter((s) => s.kind !== "text").length;
    $("dims").textContent = cuts
      ? `${fmt(w)} × ${fmt(h)} mm · ${cuts.toLocaleString()} paths`
      : "nothing to cut — cell is larger than the sheet";
    $("download").disabled = !cuts;
    lastCost = performance.now() - t0;
  }
  const fmt = (n) => +n.toFixed(1);

  /* ---------- actions ---------- */
  function toast(msg) {
    let t = document.querySelector(".toast");
    if (!t) { t = document.createElement("div"); t.className = "toast"; document.body.appendChild(t); }
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(t._h);
    t._h = setTimeout(() => t.classList.remove("show"), 1600);
  }

  $("download").onclick = () => {
    const { shapes, w, h } = current || build();
    const blob = new Blob([K.toSVG(shapes, w, h)], { type: "image/svg+xml" });
    const a = document.createElement("a");
    const name = (state.labelText || state.pattern).trim().replace(/[^\w.-]+/g, "_");
    a.href = URL.createObjectURL(blob);
    a.download = `${name}.svg`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    toast(`saved ${a.download}`);
  };
  $("copy-link").onclick = async () => {
    try { await navigator.clipboard.writeText(location.href); toast("link copied"); }
    catch { toast("copy failed — use the address bar"); }
  };
  $("reset").onclick = () => {
    state.params = K.defaults(state.pattern);
    state.labelEdited = false;
    renderParams();
    update();
  };
  $("label-on").onchange = (e) => { state.labelOn = e.target.checked; update(); };
  $("label-text").oninput = (e) => {
    state.labelText = e.target.value;
    state.labelEdited = e.target.value !== "";
    update();
  };
  $("speed").oninput = () => draw();

  readHash();
  $("label-on").checked = state.labelOn;
  renderPatternButtons();
  renderParams();
  update();
})();
