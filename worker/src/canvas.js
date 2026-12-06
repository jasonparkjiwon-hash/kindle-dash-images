import { romanize } from "./roman.js";
// A tiny 8-bit grayscale canvas: rectangles, anti-aliased lines, pre-rasterised text and PNG output.
// Everything is plain typed-array work so a full 1236x1648 page renders in a few milliseconds.
import { deflateSync } from "node:zlib"; // Workers: needs the nodejs_compat flag; level 1 is ~3x faster than CompressionStream

// Pixels are kept on the 16 gray levels the e-ink screen can show, which also makes the PNG smaller.
const Q = new Uint8Array(512); for (let i = 0; i < 512; i++) Q[i] = Math.min(255, Math.round(i / 17) * 17);

export function loadFont(buf, hangulBuf) {
  const u8 = new Uint8Array(buf);
  const len = new DataView(u8.buffer, u8.byteOffset).getUint32(0, true);
  const meta = JSON.parse(new TextDecoder().decode(u8.subarray(4, 4 + len)));
  const font = { fonts: meta.fonts, data: u8.subarray(4 + len) };
  for (const k in font.fonts) font.fonts[k].bold = k[0] === "b";
  if (hangulBuf) {
    const h = new Uint8Array(hangulBuf), hl = new DataView(h.buffer, h.byteOffset).getUint32(0, true);
    font.hangul = { ...JSON.parse(new TextDecoder().decode(h.subarray(4, 4 + hl))), data: h.subarray(4 + hl) };
  }
  return font;
}

// A Hangul glyph scaled from hangul.bin to this font's size the first time it's needed, then kept.
// Bold sizes get a wider stroke. Returns [adv, x, y, w, h, off, pixels] or undefined.
function hangulGlyph(font, f, code) {
  const H = font.hangul, src = H && H.glyphs[code]; if (!src) return undefined;
  const s = f.size / H.size, bold = f.bold ? Math.max(1, Math.round(f.size / 30)) : 0; // extra stroke px
  const [adv, sx, sy, sw, sh, off] = src;
  const w = Math.max(1, Math.round(sw * s)) + bold, h = Math.max(1, Math.round(sh * s));
  const at = (x, y) => { // 0-255 alpha from the 4-bit source, 0 outside
    if (x < 0 || y < 0 || x >= sw || y >= sh) return 0;
    const i = y * sw + x, b = H.data[off + (i >> 1)];
    return ((i & 1) ? b & 15 : b >> 4) * 17;
  };
  const px = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    // Box filter over the source pixels this output pixel covers (bilinear when enlarging).
    const fx0 = x / s, fy0 = y / s, fx1 = (x + 1) / s, fy1 = (y + 1) / s;
    let sum = 0, n = 0;
    if (s >= 1) { const gx = fx0 + 0.5 / s - 0.5, gy = fy0 + 0.5 / s - 0.5, ix = Math.floor(gx), iy = Math.floor(gy), tx = gx - ix, ty = gy - iy;
      sum = (at(ix, iy) * (1 - tx) + at(ix + 1, iy) * tx) * (1 - ty) + (at(ix, iy + 1) * (1 - tx) + at(ix + 1, iy + 1) * tx) * ty; n = 1;
    } else for (let yy = Math.floor(fy0); yy < Math.ceil(fy1); yy++) for (let xx = Math.floor(fx0); xx < Math.ceil(fx1); xx++) { sum += at(xx, yy); n++; }
    px[y * w + x] = Math.min(255, Math.round(sum / n));
  }
  for (let k = 0; k < bold; k++) for (let y = 0; y < h; y++) for (let x = w - 1; x > 0; x--) { const i = y * w + x; if (px[i - 1] > px[i]) px[i] = px[i - 1]; }
  const g = [adv * s + bold, Math.round(sx * s), Math.round(sy * s), w, h, 0, px];
  f.glyphs[code] = g;
  return g;
}
const glyphOf = (font, f, code) => f.glyphs[code] || hangulGlyph(font, f, code) || f.glyphs[63];
// Just the width, without drawing the glyph (measure() runs many times while wrapping).
function advOf(font, f, code) {
  const g = f.glyphs[code]; if (g) return g[0];
  const H = font.hangul, src = H && H.glyphs[code];
  if (src) return src[0] * f.size / H.size + (f.bold ? Math.max(1, Math.round(f.size / 30)) : 0);
  return f.glyphs[63] ? f.glyphs[63][0] : 0;
}

export class Canvas {
  constructor(w, h, font) {
    this.w = w; this.h = h; this.font = font;
    this.korean = false; // Korean is drawn only where a page turns this on (the lyrics); elsewhere it is romanized
    // Stored as PNG scanlines: each row starts with a filter byte (0 = none), so png() compresses this buffer as is.
    this.s = w + 1;
    this.px = new Uint8Array(this.s * h).fill(255);
    for (let y = 0; y < h; y++) this.px[y * this.s] = 0;
  }

  rect(x, y, w, h, v = 0) {
    x = Math.round(x); y = Math.round(y); w = Math.round(w); h = Math.round(h);
    const x0 = Math.max(0, x), y0 = Math.max(0, y), x1 = Math.min(this.w, x + w), y1 = Math.min(this.h, y + h);
    if (x1 <= x0) return;
    for (let yy = y0; yy < y1; yy++) this.px.fill(v, yy * this.s + 1 + x0, yy * this.s + 1 + x1);
  }

  box(x, y, w, h, t = 3, v = 0) { // outline drawn inside the given rectangle
    this.rect(x, y, w, t, v); this.rect(x, y + h - t, w, t, v);
    this.rect(x, y, t, h, v); this.rect(x + w - t, y, t, h, v);
  }

  hdots(x0, x1, y, v = 0, on = 4, off = 4, t = 2) {
    for (let x = x0; x < x1; x += on + off) this.rect(x, y, Math.min(on, x1 - x), t, v);
  }

  blend(i, v, a) { // a in 0..1
    const p = this.px[i]; this.px[i] = Q[Math.round(p + (v - p) * a)];
  }

  // Anti-aliased thick segment: coverage from the distance to the segment.
  line(x0, y0, x1, y1, width = 2, v = 0) {
    const r = width / 2, dx = x1 - x0, dy = y1 - y0, L2 = dx * dx + dy * dy || 1e-9;
    const bx0 = Math.max(0, Math.floor(Math.min(x0, x1) - r - 1)), bx1 = Math.min(this.w - 1, Math.ceil(Math.max(x0, x1) + r + 1));
    const by0 = Math.max(0, Math.floor(Math.min(y0, y1) - r - 1)), by1 = Math.min(this.h - 1, Math.ceil(Math.max(y0, y1) + r + 1));
    for (let y = by0; y <= by1; y++) {
      const py = y + 0.5 - y0;
      for (let x = bx0; x <= bx1; x++) {
        const px = x + 0.5 - x0;
        let t = (px * dx + py * dy) / L2; t = t < 0 ? 0 : t > 1 ? 1 : t;
        const ex = px - t * dx, ey = py - t * dy, d = Math.sqrt(ex * ex + ey * ey);
        const a = r + 0.5 - d;
        if (a > 0) this.blend(y * this.s + 1 + x, v, a >= 1 ? 1 : a);
      }
    }
  }

  // Polyline with an optional dash pattern [on, off] in pixels.
  polyline(pts, width = 3, v = 0, dash = null) {
    let phase = 0;
    for (let k = 1; k < pts.length; k++) {
      const [ax, ay] = pts[k - 1], [bx, by] = pts[k];
      if (!dash) { this.line(ax, ay, bx, by, width, v); continue; }
      const len = Math.hypot(bx - ax, by - ay); let s = 0;
      const period = dash[0] + dash[1];
      while (s < len) {
        const inOn = phase < dash[0];
        const step = Math.min(len - s, inOn ? dash[0] - phase : period - phase);
        if (inOn && step > 0) {
          const t0 = s / len, t1 = (s + step) / len;
          this.line(ax + (bx - ax) * t0, ay + (by - ay) * t0, ax + (bx - ax) * t1, ay + (by - ay) * t1, width, v);
        }
        s += step; phase = (phase + step) % period;
      }
    }
  }

  triangle(cx, cy, size, up = true, v = 0) { // small filled marker
    const h = Math.round(size * 0.87);
    for (let r = 0; r < h; r++) {
      const half = (up ? r : h - 1 - r) * (size / 2) / h;
      this.rect(Math.round(cx - half), Math.round(cy - h / 2 + r), Math.max(1, Math.round(half * 2)), 1, v);
    }
  }

  // Filled anti-aliased ellipse (a circle when ry is omitted). The solid middle of each row is a plain fill;
  // only pixels near the edge get the per-pixel distance test.
  ellipse(cx, cy, rx, ry = rx, v = 0) {
    const y0 = Math.max(0, Math.floor(cy - ry - 1)), y1 = Math.min(this.h - 1, Math.ceil(cy + ry + 1));
    const m = Math.min(rx, ry), S = this.s;
    const half = (d) => (d >= 1 ? 0 : rx * Math.sqrt(1 - d * d));
    for (let y = y0; y <= y1; y++) {
      const ady = Math.abs(y + 0.5 - cy);
      const outer = half(Math.max(0, ady - 1.5) / ry) + 1.5, inner = half((ady + 1.5) / ry) - 1.5;
      const xa = Math.max(0, Math.floor(cx - outer)), xb = Math.min(this.w - 1, Math.ceil(cx + outer));
      const ia = Math.ceil(cx - inner), ib = Math.floor(cx + inner);
      if (inner > 0 && ib >= ia) this.px.fill(v, y * S + 1 + Math.max(0, ia), y * S + 1 + Math.min(this.w, ib + 1));
      const dy = (y + 0.5 - cy) / ry;
      for (let x = xa; x <= xb; x++) {
        if (inner > 0 && x >= ia && x <= ib) { x = ib; continue; }
        const dx = (x + 0.5 - cx) / rx;
        const a = (1 - Math.sqrt(dx * dx + dy * dy)) * m + 0.5;
        if (a > 0) this.blend(y * S + 1 + x, v, a >= 1 ? 1 : a);
      }
    }
  }
  circle(cx, cy, r, v = 0) { this.ellipse(cx, cy, r, r, v); }
  ring(cx, cy, r, t = 4, fill = 255, v = 0) { this.circle(cx, cy, r, v); this.circle(cx, cy, r - t, fill); }

  roundRect(x, y, w, h, r, v = 0) {
    r = Math.min(r, w / 2, h / 2);
    this.rect(x + r, y, w - 2 * r, h, v); this.rect(x, y + r, w, h - 2 * r, v);
    for (const [cx, cy] of [[x + r, y + r], [x + w - r, y + r], [x + r, y + h - r], [x + w - r, y + h - r]]) this.circle(cx, cy, r, v);
  }

  // Grayscale pixels (Uint8Array, gw x gh) scaled into the box at (x, y, w, h), nearest neighbour.
  image(gray, gw, gh, x, y, w, h) {
    x = Math.round(x); y = Math.round(y);
    for (let r = 0; r < h; r++) {
      const yy = y + r; if (yy < 0 || yy >= this.h) continue;
      const sy = Math.min(gh - 1, (r * gh / h) | 0) * gw, row = yy * this.s + 1;
      for (let c = 0; c < w; c++) {
        const xx = x + c; if (xx < 0 || xx >= this.w) continue;
        this.px[row + xx] = Q[gray[sy + Math.min(gw - 1, (c * gw / w) | 0)]];
      }
    }
  }

  // Splits text into lines that fit maxW; the last allowed line ends with "…" if text is left over.
  wrap(str, key, maxW, maxLines = 99) {
    const words = clean(this.korean ? str : romanize(str)).split(/\s+/).filter(Boolean), lines = [];
    let line = "";
    for (let i = 0; i < words.length; i++) {
      const t = line ? line + " " + words[i] : words[i];
      if (this.measure(t, key) <= maxW || !line) { line = t; continue; }
      lines.push(line); line = words[i];
      if (lines.length === maxLines) { line = ""; lines[maxLines - 1] = ellipsize(this, lines[maxLines - 1] + " " + words.slice(i).join(" "), key, maxW); break; }
    }
    if (line) lines.push(this.measure(line, key) > maxW ? ellipsize(this, line, key, maxW) : line);
    return lines;
  }

  measure(str, key) {
    const f = this.font.fonts[key]; let w = 0;
    for (const ch of this.korean ? String(str) : romanize(str)) w += advOf(this.font, f, ch.codePointAt(0));
    return w;
  }

  // Draws text with its baseline at y. align: left | right | center. Returns the width.
  text(str, x, y, key, v = 0, align = "left") {
    const f = this.font.fonts[key]; if (!f) throw new Error(`no font ${key}`);
    str = this.korean ? String(str) : romanize(str);
    const w = this.measure(str, key);
    let pen = align === "right" ? x - w : align === "center" ? x - w / 2 : x;
    const data = this.font.data, W = this.w, H = this.h, S = this.s, px = this.px;
    for (const ch of str) {
      const g = glyphOf(this.font, f, ch.codePointAt(0)); if (!g) continue;
      const [adv, gx, gy, gw, gh, off, own] = g, gd = own || data;
      const ox = Math.round(pen) + gx, oy = Math.round(y) + gy;
      for (let r = 0; r < gh; r++) {
        const yy = oy + r; if (yy < 0 || yy >= H) continue;
        const row = yy * S + 1, src = off + r * gw;
        for (let c = 0; c < gw; c++) {
          const a = gd[src + c]; if (!a) continue;
          const xx = ox + c; if (xx < 0 || xx >= W) continue;
          const i = row + xx, p = px[i];
          px[i] = Q[p + (((v - p) * a + 127) / 255 | 0)];
        }
      }
      pen += adv;
    }
    return w;
  }

  // Shrinks a font step by step until the text fits maxW.
  fit(str, keys, maxW) {
    for (const k of keys) if (this.measure(str, k) <= maxW) return k;
    return keys[keys.length - 1];
  }

  // 8-bit grayscale PNG. The pixel buffer already has PNG's row layout, so this is one deflate call.
  async png() {
    const { w, h, px } = this;
    const z = new Uint8Array(deflateSync(px, { level: 1 }));
    const ihdr = new Uint8Array(13); const dv = new DataView(ihdr.buffer);
    dv.setUint32(0, w); dv.setUint32(4, h); ihdr[8] = 8; ihdr[9] = 0; // 8-bit grayscale
    return concat([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", z), chunk("IEND", new Uint8Array(0))]);
  }
}

// Replaces characters the glyph set doesn't have with close ASCII ones.
export function clean(str) {
  return String(str ?? "").replace(/[\u2018\u2019\u201a\u2032]/g, "’").replace(/[\u201c\u201d\u201e\u2033]/g, (c) => (c === "\u201c" ? "“" : "”"))
    .replace(/[\u2010-\u2012]/g, "-").replace(/\u2212/g, "-").replace(/[\u00a0\u2000-\u200b\u202f]/g, " ")
    .normalize("NFC").replace(/[^\x20-\x7e\u00a1-\u00ff·–—‘’“”…•▲▼€₩\u3131-\u318e\uac00-\ud7a3]/g, "");
}
function ellipsize(c, str, key, maxW) {
  let s = str;
  while (s.length > 1 && c.measure(s + "…", key) > maxW) s = s.slice(0, -1);
  return s.replace(/[\s,.;:–—-]+$/, "") + "…";
}

const CRC = new Uint32Array(256);
for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; CRC[n] = c >>> 0; }
function crc32(bytes) { let c = 0xffffffff; for (let i = 0; i < bytes.length; i++) c = CRC[(c ^ bytes[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
function chunk(type, data) {
  const out = new Uint8Array(12 + data.length), dv = new DataView(out.buffer);
  dv.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  dv.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}
function concat(parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
