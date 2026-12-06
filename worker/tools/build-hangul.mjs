// Builds src/hangul.bin: the 2,350 common Hangul syllables (KS X 1001) and the Hangul letters,
// pre-rasterised once from Noto Serif KR (SIL Open Font License; Jason picked it 6 Dec) at SIZE px, 16 gray levels.
// The Worker scales them to each text size when first used, so Korean song titles and
// headlines draw without a font engine (keeps it inside the free plan's CPU limit).
// Run from worker/:  npm run build-hangul   (needs Playwright and its Chromium)
// Format: u32 LE JSON length, JSON {size,ascent,glyphs:{code:[adv,x,y,w,h,off]}}, then 4-bit
// alpha, two pixels per byte (high nibble first), each glyph starting on a byte.
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
import { execSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const SIZE = 48;
const dir = mkdtempSync(join(tmpdir(), "hangul-"));
execSync("npm pack @fontsource/noto-serif-kr@5.3.1 --silent && tar xzf *.tgz", { cwd: dir });
writeFileSync(join(dir, "package", "page.html"), `<!doctype html><link rel="stylesheet" href="400.css"><body style="font-family:'Noto Serif KR'">가</body>`);

// KS X 1001 Hangul syllables: EUC-KR rows 0xB0-0xC8, columns 0xA1-0xFE.
const dec = new TextDecoder("euc-kr");
let chars = "";
for (let hi = 0xb0; hi <= 0xc8; hi++) for (let lo = 0xa1; lo <= 0xfe; lo++) chars += dec.decode(new Uint8Array([hi, lo]));
for (let c = 0x3131; c <= 0x318e; c++) chars += String.fromCharCode(c); // ㄱ..ㆎ letters
chars = [...new Set(chars)].filter((c) => c !== "�").join("");

const browser = await chromium.launch();
const page = await browser.newPage();
await page.goto("file://" + join(dir, "package", "page.html"));
const out = await page.evaluate(async ({ chars, px }) => {
  // Load every subset file the characters need (the CSS splits the font by unicode-range).
  await Promise.all([...new Set(chars)].map((ch) => document.fonts.load(`400 ${px}px "Noto Serif KR"`, ch)));
  const pad = Math.ceil(px * 0.4), S = px * 2 + pad * 2;
  const c = new OffscreenCanvas(S, S), g = c.getContext("2d", { willReadFrequently: true });
  g.font = `400 ${px}px "Noto Serif KR"`; g.textBaseline = "alphabetic";
  const ascent = Math.round(g.measureText("가").fontBoundingBoxAscent);
  const glyphs = {}, bytes = [];
  for (const ch of chars) {
    g.clearRect(0, 0, S, S); g.fillStyle = "#000";
    const adv = g.measureText(ch).width; g.fillText(ch, pad, pad + ascent);
    const a = g.getImageData(0, 0, S, S).data;
    let x0 = S, y0 = S, x1 = -1, y1 = -1;
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) if (a[(y * S + x) * 4 + 3] > 8) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    if (x1 < 0) { glyphs[ch.codePointAt(0)] = [+adv.toFixed(2), 0, 0, 0, 0, 0]; continue; }
    const w = x1 - x0 + 1, h = y1 - y0 + 1, off = bytes.length;
    let hiNib = -1;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const n = Math.round(a[((y0 + y) * S + x0 + x) * 4 + 3] / 17);
      if (hiNib < 0) hiNib = n; else { bytes.push((hiNib << 4) | n); hiNib = -1; }
    }
    if (hiNib >= 0) bytes.push(hiNib << 4);
    glyphs[ch.codePointAt(0)] = [+adv.toFixed(2), x0 - pad, y0 - pad - ascent, w, h, off];
  }
  return { size: px, ascent, glyphs, bytes };
}, { chars, px: SIZE });
await browser.close();
const json = Buffer.from(JSON.stringify({ size: out.size, ascent: out.ascent, glyphs: out.glyphs }));
const head = Buffer.alloc(4); head.writeUInt32LE(json.length);
const bin = Buffer.concat([head, json, Buffer.from(out.bytes)]);
writeFileSync(new URL("../src/hangul.bin", import.meta.url), bin);
console.log(`hangul.bin: ${(bin.length / 1024).toFixed(0)} KB, ${Object.keys(out.glyphs).length} glyphs at ${SIZE}px`);
