const test = require("node:test");
const assert = require("node:assert/strict");
const FONT = require("../web/fonts/jetbrains-mono.js");

test("font covers the alphabet, digits and ID punctuation", () => {
  const need = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789 .-_";
  for (const ch of need) assert.ok(FONT.glyphs[ch], `no glyph for ${JSON.stringify(ch)}`);
  assert.ok(FONT.cap > 0 && FONT.top >= FONT.cap && FONT.bottom < 0);
});

test("every glyph is an advance plus closed integer polygons within top/bottom", () => {
  for (const [ch, [adv, ...contours]] of Object.entries(FONT.glyphs)) {
    assert.ok(adv > 0, `${ch}: advance ${adv}`);
    for (const c of contours) {
      assert.ok(c.length >= 6 && c.length % 2 === 0, `${ch}: contour of ${c.length} numbers`);
      assert.ok(c[0] !== c.at(-2) || c[1] !== c.at(-1), `${ch}: closing point repeated`);
      for (let i = 0; i < c.length; i += 2) {
        assert.ok(Number.isInteger(c[i]) && Number.isInteger(c[i + 1]), `${ch}: non-integer point`);
        assert.ok(c[i + 1] >= FONT.bottom && c[i + 1] <= FONT.top, `${ch}: y ${c[i + 1]} out of range`);
      }
    }
  }
  assert.deepEqual(FONT.glyphs[" "], [600], "a space has an advance and no outline");
});
