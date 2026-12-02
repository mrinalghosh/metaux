#!/usr/bin/env python3
"""
kirigami.py - parametric laser-cut kirigami pattern generator.

No dependencies beyond the Python standard library. Outputs SVG in millimetres:
  red   (#FF0000) hairlines = cut
  blue  (#0000FF) text      = engrave / label (optional)
  blue  (#0000FF) hairlines = engrave / watermark (optional)

Usage examples
--------------
  python kirigami.py squares   --width 80 --height 80 --cell 8 --hinge 0.8 -o squares.svg
  python kirigami.py triangles --width 80 --height 80 --cell 10 --hinge 0.8 -o tri.svg
  python kirigami.py hinge     --width 80 --height 60 --slit 20 --bridge 3 --pitch 2 -o hinge.svg
  python kirigami.py spiral    --radius 40 --pitch 4 -o spiral.svg
  python kirigami.py rings     --radius 40 --ring-gap 4 --bridge 3 -o rings.svg
  python kirigami.py reentrant --width 80 --height 80 --cell 10 -o reentrant.svg
  python kirigami.py testsheet --bed-width 300 --bed-height 200 -o testsheet.svg
  python kirigami.py squares   --cell 8 --watermark -o squares.svg   # engrave "SQ c8 h0.8"
  python kirigami.py spiral    --watermark "batch 7" -o spiral.svg

The core idea (squares and triangles)
-------------------------------------
Take a lattice (square or triangular). Cut along EVERY interior edge, but leave
a small bridge (the hinge) at exactly ONE end of each edge. Which end gets the
hinge is chosen so that, around every node, the edges that are cut right through
split the neighbourhood into sectors containing exactly two pieces. Each little
bridge then joins exactly two pieces, so they can rotate against each other.
(If a bridge joins 3+ pieces, as in a grid whose lines just stop short of every
crossing, the sheet locks.)

Graded patterns
---------------
Most size parameters (hinge, bridge, pitch...) can be a number OR a function
f(x, y) -> number, evaluated at each feature's location. That's the hook for
spatially varying patterns. Example in Python:

    import kirigami as k
    cuts = k.rotating_squares(100, 100, cell=8,
                              hinge=lambda x, y: 0.5 + 1.5 * x / 100)
    k.write_svg("graded.svg", 100, 100, cuts)
"""
import argparse
import decimal
import functools
import json
import math
import os

# ----------------------------------------------------------------------------
# Geometry primitives: every generator returns a list of "shapes":
#   ("line", [(x, y), (x, y), ...])   open polyline
#   ("poly", [(x, y), ...])           closed polygon
#   ("arc",  (cx, cy, r, a0, a1))     circular arc, angles in radians, a0 < a1
#   ("text", (x, y, size, string))    engrave label
#   ("engrave", [(x, y), ...])        closed outline, engraved (watermark)
# ----------------------------------------------------------------------------


def _val(p, x, y):
    """Parameter can be a constant or a function of position."""
    return p(x, y) if callable(p) else p


def _rect(x0, y0, w, h):
    return ("poly", [(x0, y0), (x0 + w, y0), (x0 + w, y0 + h), (x0, y0 + h)])


def _lattice_cuts(nodes, pos, dirs, through_at, cell, hinge, outline_pts=None):
    """
    Generic 'cut every interior edge, hinge at one end' engine.

    nodes      : set of integer lattice coords (i, j)
    pos(n)     : lattice coord -> (x, y) in mm
    dirs       : list of neighbour offsets in CCW order (4 for square, 6 for tri)
    through_at(node, d_index) -> True if the edge leaving `node` along dirs[d_index]
                                  is cut right through at this node
    """
    nd = len(dirs)
    half = nd // 2
    shapes = []
    seen = set()
    boundary = []
    for n in nodes:
        for k in range(half):  # each undirected edge once: only 'forward' dirs
            d = dirs[k]
            m = (n[0] + d[0], n[1] + d[1])
            if m not in nodes or (n, m) in seen:
                continue
            seen.add((n, m))
            # faces on either side of the edge
            if nd == 6:
                l = dirs[(k + 1) % nd]
                r = dirs[(k - 1) % nd]
                left_ok = (n[0] + l[0], n[1] + l[1]) in nodes
                right_ok = (n[0] + r[0], n[1] + r[1]) in nodes
            else:  # square: face = n, n+d, n+d+perp, n+perp
                perp_l = dirs[(k + 1) % nd]
                perp_r = dirs[(k - 1) % nd]
                left_ok = all(q in nodes for q in [
                    (n[0] + perp_l[0], n[1] + perp_l[1]),
                    (m[0] + perp_l[0], m[1] + perp_l[1])])
                right_ok = all(q in nodes for q in [
                    (n[0] + perp_r[0], n[1] + perp_r[1]),
                    (m[0] + perp_r[0], m[1] + perp_r[1])])
            if not (left_ok or right_ok):
                continue
            p, q = pos(n), pos(m)
            if not (left_ok and right_ok):
                boundary.append((p, q))  # sheet outline edge: cut full length
                continue
            ux, uy = (q[0] - p[0]) / cell, (q[1] - p[1]) / cell
            mx, my = (p[0] + q[0]) / 2, (p[1] + q[1]) / 2
            # a hinge can't be longer than ~half an edge, or the cut vanishes
            h = min(_val(hinge, mx, my), cell * 0.45)
            a = 0.0 if through_at(n, k) else h
            b = 0.0 if through_at(m, k + half) else h
            shapes.append(("line", [(p[0] + ux * a, p[1] + uy * a),
                                    (q[0] - ux * b, q[1] - uy * b)]))
    for p, q in boundary:
        shapes.append(("line", [p, q]))
    return shapes


def rotating_squares(width, height, cell=8.0, hinge=0.8):
    """Classic rotating-squares auxetic: alternating perpendicular slits."""
    eps = 1e-9  # 3.3 / 1.1 is 2.9999... in floating point
    nx, ny = int(width / cell + eps), int(height / cell + eps)
    nodes = {(i, j) for i in range(nx + 1) for j in range(ny + 1)}
    dirs = [(1, 0), (0, 1), (-1, 0), (0, -1)]

    def pos(n):
        return (n[0] * cell, n[1] * cell)

    def through_at(n, k):
        horizontal = k % 2 == 0
        # checkerboard: even nodes cut through horizontally, odd vertically
        return horizontal == ((n[0] + n[1]) % 2 == 0)

    return _lattice_cuts(nodes, pos, dirs, through_at, cell, hinge)


def rotating_triangles(width, height, cell=10.0, hinge=0.8):
    """Rotating-triangles auxetic on a triangular lattice (opens to hexagons)."""
    s = math.sqrt(3) / 2
    ny = int(height / (cell * s) + 1e-9)
    nodes = set()
    for j in range(ny + 1):
        # choose i so that x = (i + j/2) * cell lies in [0, width]
        i0 = math.ceil(-j / 2)
        i1 = math.floor(width / cell - j / 2 + 1e-9)
        for i in range(i0, i1 + 1):
            nodes.add((i, j))
    dirs = [(1, 0), (0, 1), (-1, 1), (-1, 0), (0, -1), (1, -1)]  # CCW, 60deg apart

    def pos(n):
        return ((n[0] + n[1] / 2) * cell, n[1] * cell * s)

    def through_at(n, k):
        # alternate around every node: 0,120,240 deg hinged; 60,180,300 through
        return k % 2 == 1

    return _lattice_cuts(nodes, pos, dirs, through_at, cell, hinge)


def living_hinge(width, height, slit=20.0, bridge=3.0, pitch=2.0):
    """Staggered parallel slits. Bends around the vertical axis.
    `bridge` and `pitch` may be functions of (x, y)."""
    shapes = [_rect(0, 0, width, height)]
    x, col = pitch if not callable(pitch) else _val(pitch, 0, 0), 0
    while x < width - 0.5:
        b = _val(bridge, x, height / 2)
        period = slit + b
        y = b / 2 if col % 2 == 0 else b / 2 - period / 2
        while y < height:
            y0, y1 = max(y, 0.0), min(y + slit, height)
            if y1 - y0 > 0.5:
                shapes.append(("line", [(x, y0), (x, y1)]))
            y += period
        x += _val(pitch, x, height / 2)
        col += 1
    return shapes


def spiral(radius=40.0, pitch=4.0, r_start=2.0, step_deg=3.0, tol=0.02):
    """Archimedean spiral cut, r = r_start + pitch * theta / 2pi.
    Hang it from the centre and it drops into a cone/helix.
    Sampled so each straight segment strays at most `tol` mm from the curve."""
    pts = []
    th = 0.0
    r_end = radius - pitch
    max_step = math.radians(step_deg)
    while True:
        r = r_start + pitch * th / (2 * math.pi)
        if r > r_end:
            break
        pts.append((radius + r * math.cos(th), radius + r * math.sin(th)))
        th += min(max_step, 2 * math.acos(1 - tol / r)) if r > tol else max_step
    outline = ("arc", (radius, radius, radius, 0, 2 * math.pi))
    # inner radius past the last turn: no spiral fits, just the disc
    return [("line", pts), outline] if len(pts) > 1 else [outline]


def bridged_rings(radius=40.0, ring_gap=4.0, bridge=3.0, n_bridges=2, r_start=4.0):
    """Concentric ring cuts with bridges that alternate position ring to ring.
    Push the centre and it pops into a dome; ring spacing shapes the profile.
    `ring_gap` and `bridge` may be functions of (r, 0)."""
    shapes = [("arc", (radius, radius, radius, 0, 2 * math.pi))]
    r, ring = r_start, 0
    while r < radius - ring_gap * 0.75:
        b = _val(bridge, r, 0)
        half_gap = (b / r) / 2  # bridge arc length -> angle
        seg = 2 * math.pi / n_bridges
        offset = (seg / 2) * (ring % 2)
        for k in range(n_bridges):
            a0 = offset + k * seg + half_gap
            a1 = offset + (k + 1) * seg - half_gap
            if a1 > a0:
                shapes.append(("arc", (radius, radius, r, a0, a1)))
        r += _val(ring_gap, r, 0)
        ring += 1
    return shapes


def reentrant(width, height, cell=10.0, depth=0.25, wall=2.0):
    """Grid of bow-tie (re-entrant) holes: an auxetic perforation.
    depth = how far the sides pinch in, as a fraction of hole width."""
    shapes = [_rect(0, 0, width, height)]
    wall = min(wall, cell * 0.6)  # a wall thicker than the cell would leave no holes
    cw, ch = cell, cell * 0.8
    hw, hh = cw - wall, ch - wall
    pinch = hw * depth
    nx, ny = int((width - wall) // cw), int((height - wall) // ch)
    ox = (width - nx * cw + wall) / 2   # centre the grid, keep `wall` at edges
    oy = (height - ny * ch + wall) / 2
    for j in range(ny):
        for i in range(nx):
            x, y = ox + i * cw, oy + j * ch
            shapes.append(("poly", [(x, y), (x + hw, y), (x + hw - pinch, y + hh / 2),
                                    (x + hw, y + hh), (x, y + hh), (x + pinch, y + hh / 2)]))
    return shapes


# ----------------------------------------------------------------------------
# SVG output
# ----------------------------------------------------------------------------

def _translate(shapes, dx, dy):
    out = []
    for kind, data in shapes:
        if kind in ("line", "poly", "engrave"):
            out.append((kind, [(x + dx, y + dy) for x, y in data]))
        elif kind == "arc":
            cx, cy, r, a0, a1 = data
            out.append((kind, (cx + dx, cy + dy, r, a0, a1)))
        elif kind == "text":
            x, y, s, t = data
            out.append((kind, (x + dx, y + dy, s, t)))
    return out


# ----------------------------------------------------------------------------
# Watermark: text as engraved vector outlines (mirrors web/patterns.js)
# ----------------------------------------------------------------------------

# realpath: a kirigami.py symlinked elsewhere (e.g. into ~/bin) still finds it
_FONT_JS = os.path.normpath(os.path.join(os.path.dirname(os.path.realpath(__file__)),
                                         os.pardir, "web", "fonts", "jetbrains-mono.js"))
# size = cap height, pad = frame-to-text margin, gap = frame-to-design spacing (mm)
WATERMARK_SIZE, WATERMARK_PAD, WATERMARK_GAP = 2.5, 0.8, 1.5


@functools.lru_cache(maxsize=1)
def _font():
    """Glyph outlines shared with the web UI (generated by tools/build_font.py)."""
    try:
        with open(_FONT_JS, encoding="utf-8") as f:
            src = f.read()
    except FileNotFoundError:
        raise FileNotFoundError(
            f"watermark font not found at {_FONT_JS}: kirigami.py reads it from "
            "the repo's web/fonts/, so run it from a checkout") from None
    return json.loads(src.split("/*FONT*/", 1)[1].split("/*END*/", 1)[0])


def watermark(text, x=0.0, y=0.0, size=WATERMARK_SIZE, pad=WATERMARK_PAD):
    """`text` drawn with the font's own glyph outlines inside a rectangular
    frame whose top-left corner is at (x, y), all as "engrave" shapes. The
    frame's height depends only on `size` (the cap height, mm), so every ID gets
    the same tag. Characters the font lacks leave a blank.
    Returns (shapes, w, h); blank text gives ([], 0, 0)."""
    chars = str(text).strip()
    if not chars:
        return [], 0.0, 0.0
    font = _font()
    k = size / font["cap"]  # mm per font unit
    top = font["top"]
    glyphs, pen = [], 0
    for ch in chars:
        adv, *contours = font["glyphs"].get(ch) or font["glyphs"][" "]
        for c in contours:
            glyphs.append(("engrave", [(x + pad + (pen + c[i]) * k, y + pad + (top - c[i + 1]) * k)
                                       for i in range(0, len(c), 2)]))
        pen += adv
    w = pen * k + 2 * pad
    h = (top - font["bottom"]) * k + 2 * pad
    frame = ("engrave", [(x, y), (x + w, y), (x + w, y + h), (x, y + h)])
    return [frame] + glyphs, w, h


_PREFIX = {"squares": "SQ", "triangles": "TR", "hinge": "LH", "spiral": "SP",
           "rings": "RG", "reentrant": "RE"}


def _id_num(v):
    """v to 2 decimals without trailing zeros, rounding like JS toFixed(2)."""
    d = decimal.Decimal(v).quantize(decimal.Decimal("0.01"), rounding=decimal.ROUND_HALF_UP)
    return format(d.normalize(), "f")


def design_id(pattern, p):
    """Short ID for a design, e.g. "TR c12 h0.5-2" (mirrors designId in
    patterns.js). `p` holds the parameters by their CLI names; a missing
    hinge_end / bridge_end means the design isn't graded."""
    n, pre = _id_num, _PREFIX[pattern]
    if pattern in ("squares", "triangles"):
        h0, h1 = p["hinge"], p.get("hinge_end", p["hinge"])
        return f"{pre} c{n(p['cell'])} h{n(h0) if h0 == h1 else f'{n(h0)}-{n(h1)}'}"
    if pattern == "hinge":
        b0, b1 = p["bridge"], p.get("bridge_end", p["bridge"])
        return (f"{pre} s{n(p['slit'])} b{n(b0) if b0 == b1 else f'{n(b0)}-{n(b1)}'}"
                f" p{n(p['pitch'])}")
    if pattern == "spiral":
        return f"{pre} p{n(p['pitch'])}"
    if pattern == "rings":
        return f"{pre} g{n(p['ring_gap'])} b{n(p['bridge'])}x{n(p['bridges'])}"
    if pattern == "reentrant":
        return f"{pre} c{n(p['cell'])} d{n(p['depth'])} w{n(p['wall'])}"
    return pre


def add_watermark(shapes, width, height, text, size=WATERMARK_SIZE,
                  pad=WATERMARK_PAD, gap=WATERMARK_GAP):
    """Put a watermark above a design; the design moves down to make room.
    Returns (shapes, width, height) of the stamped sheet."""
    marks, w, h = watermark(text, size=size, pad=pad)
    if not marks:
        return shapes, width, height
    oy = h + gap
    return _translate(shapes, 0, oy) + marks, max(width, w), height + oy


def _arc_path(cx, cy, r, a0, a1):
    if a1 - a0 >= 2 * math.pi - 1e-6:
        return (f'<circle cx="{cx:.3f}" cy="{cy:.3f}" r="{r:.3f}"/>')
    x0, y0 = cx + r * math.cos(a0), cy + r * math.sin(a0)
    x1, y1 = cx + r * math.cos(a1), cy + r * math.sin(a1)
    large = 1 if (a1 - a0) > math.pi else 0
    return (f'<path d="M{x0:.3f},{y0:.3f} A{r:.3f},{r:.3f} 0 {large} 1 '
            f'{x1:.3f},{y1:.3f}"/>')


def _mm(v):
    """A length for the SVG header: 0.001 mm, no trailing zeros."""
    return f"{v:.3f}".rstrip("0").rstrip(".")


def write_svg(path, width, height, shapes, stroke_mm=0.01):
    cut, eng, marks = [], [], []
    for kind, data in shapes:
        if kind == "line":
            d = " ".join(f"{x:.3f},{y:.3f}" for x, y in data)
            cut.append(f'<polyline points="{d}"/>')
        elif kind == "poly":
            d = " ".join(f"{x:.3f},{y:.3f}" for x, y in data)
            cut.append(f'<polygon points="{d}"/>')
        elif kind == "arc":
            cut.append(_arc_path(*data))
        elif kind == "engrave":
            d = " ".join(f"{x:.3f},{y:.3f}" for x, y in data)
            marks.append(f'<polygon points="{d}"/>')
        elif kind == "text":
            x, y, s, t = data
            eng.append(f'<text x="{x:.2f}" y="{y:.2f}" font-size="{s}" '
                       f'font-family="sans-serif">{t}</text>')
    svg = [
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{_mm(width)}mm" height="{_mm(height)}mm" '
        f'viewBox="0 0 {_mm(width)} {_mm(height)}">',
        f'<g id="cut" fill="none" stroke="#FF0000" stroke-width="{stroke_mm}">',
        *cut, '</g>',
        '<g id="engrave" fill="#0000FF" stroke="none">',
        # engraved outlines: hairlines like the cuts, but blue
        *([f'<g fill="none" stroke="#0000FF" stroke-width="{stroke_mm}">', *marks, '</g>']
          if marks else []),
        *eng, '</g>',
        '</svg>']
    with open(path, "w") as f:
        f.write("\n".join(svg))


# ----------------------------------------------------------------------------
# Test sheet: every pattern, swept across hinge / bridge sizes
# ----------------------------------------------------------------------------

def test_sheet(bed_w=300, bed_h=200, tile=40.0, margin=6.0, label=3.0,
               hinges=(0.5, 0.8, 1.2, 1.6), watermarks=False):
    """Rows = patterns, columns = hinge/bridge sizes. Each tile engraved
    with an ID like SQ-0.8 so the physical sample matches your notes; with
    `watermarks` the ID is a small vector watermark instead of text."""
    tag = {"size": 2.0, "pad": 0.5}  # smaller than the default, to suit 40 mm tiles
    if watermarks:
        label = watermark("0", **tag)[2] + 0.8  # frame height (same for any ID) + gap
    rows = [
        ("SQ", lambda h: rotating_squares(tile, tile, cell=tile / 5, hinge=h)),
        ("TR", lambda h: rotating_triangles(tile, tile, cell=tile / 4, hinge=h)),
        ("LH", lambda h: living_hinge(tile, tile, slit=tile / 3, bridge=h * 2.5, pitch=2.0)),
        ("RG", lambda h: bridged_rings(tile / 2, ring_gap=2.5, bridge=h * 2.5)),
        ("SP", lambda h: spiral(tile / 2, pitch=1.5 + h * 1.5)),
        ("RE", lambda h: reentrant(tile, tile, cell=tile / 4, depth=0.15 + h * 0.1)),
    ]
    step_x, step_y = tile + margin, tile + margin + label
    cols = len(hinges)
    max_rows = int((bed_h - margin) // step_y)
    max_cols = int((bed_w - margin) // step_x)
    shapes = []
    placed = 0
    slots = [(r, c) for r in range(len(rows)) for c in range(cols)]
    for idx, (ri, ci) in enumerate(slots):
        # wrap extra rows into further column blocks if the bed is short
        block = ri // max_rows
        gx = block * cols + ci
        gy = ri % max_rows
        if gx >= max_cols:
            break
        x0 = margin + gx * step_x
        y0 = margin + gy * step_y + label
        name, gen = rows[ri]
        h = hinges[ci]
        shapes += _translate(gen(h), x0, y0)
        if watermarks:
            shapes += watermark(f"{name}-{h}", x=x0, y=y0 - label, **tag)[0]
        else:
            shapes.append(("text", (x0, y0 - 0.8, 2.5, f"{name}-{h}")))
        placed += 1
    return shapes, placed, len(slots)


# ----------------------------------------------------------------------------
# CLI
# ----------------------------------------------------------------------------

def main():
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("pattern", choices=["squares", "triangles", "hinge", "spiral",
                                        "rings", "reentrant", "testsheet"])
    ap.add_argument("-o", "--out", default="pattern.svg")
    ap.add_argument("--width", type=float, default=80)
    ap.add_argument("--height", type=float, default=80)
    ap.add_argument("--cell", type=float, default=8, help="lattice/cell size, mm")
    ap.add_argument("--hinge", type=float, default=0.8, help="hinge length, mm")
    ap.add_argument("--slit", type=float, default=20, help="living hinge slit length")
    ap.add_argument("--bridge", type=float, default=3, help="bridge length, mm")
    ap.add_argument("--pitch", type=float, default=2, help="slit spacing / spiral pitch")
    ap.add_argument("--radius", type=float, default=40)
    ap.add_argument("--ring-gap", type=float, default=4)
    ap.add_argument("--bridges", type=int, default=2, help="bridges per ring")
    ap.add_argument("--depth", type=float, default=0.25, help="re-entrant pinch 0-0.5")
    ap.add_argument("--bed-width", type=float, default=300)
    ap.add_argument("--bed-height", type=float, default=200)
    ap.add_argument("--hinges", type=str, default="0.5,0.8,1.2,1.6",
                    help="test sheet: comma-separated hinge sizes")
    ap.add_argument("--watermark", nargs="?", const="", metavar="TEXT",
                    help="engrave an ID above the design as vector outlines in a "
                         "rectangle: TEXT, or the design's ID (e.g. SQ c8 h0.8) if "
                         "omitted or blank. testsheet: each tile gets its own ID")
    a = ap.parse_args()
    if a.watermark is not None:
        a.watermark = a.watermark.strip()  # blank TEXT, like no TEXT, means the design's ID
    if a.pattern == "testsheet" and a.watermark:
        ap.error("testsheet watermarks each tile with its own ID; use --watermark without TEXT")
    if a.watermark is not None:
        try:
            _font()
        except FileNotFoundError as e:
            ap.exit(1, f"error: {e}\n")

    if a.pattern == "squares":
        s, w, h = rotating_squares(a.width, a.height, a.cell, a.hinge), a.width, a.height
    elif a.pattern == "triangles":
        s, w, h = rotating_triangles(a.width, a.height, a.cell, a.hinge), a.width, a.height
    elif a.pattern == "hinge":
        s, w, h = living_hinge(a.width, a.height, a.slit, a.bridge, a.pitch), a.width, a.height
    elif a.pattern == "spiral":
        s, w, h = spiral(a.radius, a.pitch), 2 * a.radius, 2 * a.radius
    elif a.pattern == "rings":
        s, w, h = (bridged_rings(a.radius, a.ring_gap, a.bridge, a.bridges),
                   2 * a.radius, 2 * a.radius)
    elif a.pattern == "reentrant":
        s, w, h = reentrant(a.width, a.height, a.cell, a.depth), a.width, a.height
    else:
        hs = tuple(float(v) for v in a.hinges.split(","))
        s, placed, total = test_sheet(a.bed_width, a.bed_height, hinges=hs,
                                      watermarks=a.watermark is not None)
        w, h = a.bed_width, a.bed_height
        if placed < total:
            print(f"warning: only {placed}/{total} tiles fit on the bed")
    if not any(kind not in ("text", "engrave") for kind, _ in s):
        ap.exit(1, "error: nothing to cut (is the cell larger than the sheet?)\n")
    if a.watermark is not None and a.pattern != "testsheet":
        # the CLI has no --wall, so a re-entrant design has reentrant()'s default
        text = a.watermark or design_id(a.pattern, {**vars(a), "wall": 2.0})
        s, w, h = add_watermark(s, w, h, text)
    write_svg(a.out, w, h, s)
    print(f"wrote {a.out} ({_mm(w)} x {_mm(h)} mm)")


if __name__ == "__main__":
    main()
