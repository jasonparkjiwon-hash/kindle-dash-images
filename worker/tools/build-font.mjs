// Builds src/font.bin: pre-rasterised Atkinson Hyperlegible glyphs (SIL Open Font License), so the
// Worker draws text with plain array copies, which keeps it inside the Workers free plan's CPU limit.
// Run from worker/:  npm run build-font   (needs Playwright and its Chromium)
// Format: u32 LE JSON length, JSON {fonts:{key:{size,ascent,descent,glyphs:{code:[adv,x,y,w,h,off]}}}}, glyph alpha bytes.
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
import { execSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "font-"));
execSync("npm pack @fontsource/atkinson-hyperlegible@5.3.0 --silent && tar xzf *.tgz", { cwd: dir });
const f = (w) => readFileSync(join(dir, "package/files", `atkinson-hyperlegible-latin-${w}-normal.woff2`)).toString("base64");

// ASCII, Latin-1 letters and punctuation that headlines and song titles use.
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => String.fromCharCode(a + i)).join("");
const ASCII = range(32, 126) + range(161, 255) + "·–—‘’“”…•▲▼€₩";
const DIGITS = "0123456789:.,+-% ";
const SETS = [ // [key, weight, px, chars]
  ["r22", 400, 22, ASCII], ["r26", 400, 26, ASCII], ["r30", 400, 30, ASCII], ["r36", 400, 36, ASCII],
  ["b26", 700, 26, ASCII], ["b30", 700, 30, ASCII], ["b36", 700, 36, ASCII], ["b44", 700, 44, ASCII],
  ["b64", 700, 64, ASCII], ["b110", 700, 110, ASCII], ["b300", 700, 300, DIGITS],
];

const browser = await chromium.launch();
const page = await browser.newPage();
const out = await page.evaluate(async ({ r, b, SETS }) => {
  const load = async (w, data) => {
    const ff = new FontFace("AH", `url(data:font/woff2;base64,${data})`, { weight: String(w) });
    document.fonts.add(await ff.load());
  };
  await load(400, r); await load(700, b);
  const fonts = {}; const chunks = []; let off = 0;
  for (const [key, weight, px, chars] of SETS) {
    const pad = Math.ceil(px * 0.6), S = px * 2 + pad * 2;
    const c = new OffscreenCanvas(S, S), g = c.getContext("2d", { willReadFrequently: true });
    g.font = `${weight} ${px}px AH`; const m = g.measureText("Hg");
    const ascent = Math.round(m.fontBoundingBoxAscent), descent = Math.round(m.fontBoundingBoxDescent);
    const glyphs = {};
    for (const ch of chars) {
      g.clearRect(0, 0, S, S); g.fillStyle = "#000"; g.font = `${weight} ${px}px AH`; g.textBaseline = "alphabetic";
      const adv = g.measureText(ch).width; g.fillText(ch, pad, pad + ascent);
      const a = g.getImageData(0, 0, S, S).data;
      let x0 = S, y0 = S, x1 = -1, y1 = -1;
      for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) if (a[(y * S + x) * 4 + 3] > 8) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      if (x1 < 0) { glyphs[ch.codePointAt(0)] = [+adv.toFixed(2), 0, 0, 0, 0, 0]; continue; }
      const w = x1 - x0 + 1, h = y1 - y0 + 1, bytes = new Array(w * h);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) bytes[y * w + x] = a[((y0 + y) * S + x0 + x) * 4 + 3];
      glyphs[ch.codePointAt(0)] = [+adv.toFixed(2), x0 - pad, y0 - pad - ascent, w, h, off];
      chunks.push(bytes); off += w * h;
    }
    fonts[key] = { size: px, ascent, descent, glyphs };
  }
  return { fonts, data: chunks.flat() };
}, { r: f(400), b: f(700), SETS });
await browser.close();
const json = Buffer.from(JSON.stringify({ fonts: out.fonts }));
const head = Buffer.alloc(4); head.writeUInt32LE(json.length);
const bin = Buffer.concat([head, json, Buffer.from(out.data)]);
writeFileSync(new URL("../src/font.bin", import.meta.url), bin);
console.log(`font.bin: ${(bin.length / 1024).toFixed(0)} KB, ${Object.keys(out.fonts).length} sizes`);
