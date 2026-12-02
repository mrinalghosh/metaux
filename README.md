# metaux

Parametric cut patterns for laser-cut kirigami and mechanical metamaterials.
Move the sliders, watch the pattern update, and download a cut-ready SVG.

## Patterns

| Pattern | What it does |
|---|---|
| Rotating squares | Alternating slits; opens in both directions (auxetic), up to ~1.41× |
| Rotating triangles | Triangular lattice; opens into hexagons, up to ~2×. Best for covering domes |
| Living hinge | Staggered parallel slits; bends around one axis |
| Spiral | Archimedean spiral; hangs into a cone or helix |
| Bridged rings | Concentric cuts with alternating bridges; pops into a dome |
| Re-entrant holes | Bow-tie perforation; widens when stretched |

The lattice patterns follow one rule: **cut every interior edge, leaving a
hinge at exactly one end, so that each hinge joins exactly two pieces.**
A junction that joins three or more pieces locks the sheet.

## Using the UI

Open `web/index.html` in a browser. Nothing to install, no build step.

- **Sliders / number boxes** set every parameter in millimetres.
- **Hinge (left) / Hinge (right)** grade the hinge size across the sheet;
  set them equal for a uniform pattern.
- **Lock w:h** (under Width) keeps width and height in their current ratio
  while you drag either one.
- Cells go down to **1 mm**. Very fine patterns on large sheets can reach
  hundreds of thousands of cuts; the preview then redraws when you release
  the slider. Remember your laser's kerf (~0.1–0.2 mm) when picking hinges.
- **Engrave ID label** adds a blue text label (e.g. `TR c12 h0.5-2`) above the
  pattern so each physical sample matches its notes.
- **Watermark** (optional, off by default) draws that label as vector paths
  instead: the letters' own outlines inside a rectangle, as blue 0.01 mm
  hairlines. Laser drivers that skip `<text>` (Epilog's does) still engrave it.
  Labels are capped at 64 characters.
- **Cut length / est. time** help you plan bed time at your cutter's speed.
- **Copy link** stores the exact design in the URL, handy for a lab log.
- **Download SVG** exports in real millimetres: red `#FF0000` 0.01 mm
  hairlines = cut, blue `#0000FF` = engrave (text, or watermark hairlines).

Or serve it locally: `npm start` → http://localhost:8000

## Command line (Python)

`python/kirigami.py` generates the same patterns without a browser, plus a
test sheet that sweeps hinge sizes:

```sh
python3 python/kirigami.py triangles --cell 10 --hinge 0.8 -o tri.svg
python3 python/kirigami.py testsheet --bed-width 300 --bed-height 200 \
    --hinges 0.5,0.8,1.2,1.6 -o testsheet.svg
```

`--watermark` engraves the design's ID (`SQ c8 h0.8`) above it as a vector
watermark; `--watermark "batch 7"` engraves your own text. On a test sheet it
gives every tile its own ID (`SQ-0.8`).

## Layout

```
web/patterns.js   pattern library (browser + Node), the single source of geometry
web/fonts/        watermark glyph outlines (generated) and their font licence
web/app.js        slider UI
web/index.html    page
web/style.css     styles (light + dark)
python/kirigami.py  CLI generator and test sheets
tools/build_font.py regenerates web/fonts/ from a font file
tests/            Node tests: `npm test`
CLAUDE.md         commit conventions and project notes
```

## Contributing

Commits in this repo are atomic: one logical change per commit, with tests
passing at every commit. See [CLAUDE.md](CLAUDE.md) for the conventions.

## Adding a pattern

1. Write a generator in `web/patterns.js` that returns shapes in mm.
2. Register it in `PATTERNS` with its slider ranges; the UI picks it up.
3. Add a test in `tests/patterns.test.js`.

## Watermark font

The watermark's letters are JetBrains Mono's own outlines (SIL OFL 1.1, see
`web/fonts/OFL.txt`), flattened into polygons once and committed, so neither
the UI nor the CLI needs a font library. To regenerate them (only needed to
change the font or the character set), use freetype-py:

```sh
pip install freetype-py
python3 tools/build_font.py path/to/JetBrainsMono-Regular.ttf
```

## References

- Konaković et al., *Beyond developable: computational design and fabrication
  with auxetic materials*, SIGGRAPH 2016.
- Konaković-Luković, Panetta, Crane & Pauly, *Rapid deployment of curved
  surfaces via programmable auxetics*, SIGGRAPH 2018.
- Choi, Dudte & Mahadevan, *Programming shape using kirigami tessellations*,
  Nature Materials 2019.
