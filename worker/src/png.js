// Minimal PNG decoder to 8-bit grayscale (non-interlaced, 8-bit depth; gray, gray+alpha, RGB, RGBA, palette).
// Used once per album cover, then the pixels are cached.
import { inflateSync } from "node:zlib";

export function decodePng(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  if (dv.getUint32(0) !== 0x89504e47) throw new Error("not a PNG");
  let o = 8, w = 0, h = 0, depth = 0, type = 0, interlace = 0, plte = null; const idat = [];
  while (o < u8.length) {
    const len = dv.getUint32(o), t = String.fromCharCode(u8[o + 4], u8[o + 5], u8[o + 6], u8[o + 7]), d = u8.subarray(o + 8, o + 8 + len);
    if (t === "IHDR") { w = dv.getUint32(o + 8); h = dv.getUint32(o + 12); depth = d[8]; type = d[9]; interlace = d[12]; }
    else if (t === "PLTE") plte = d;
    else if (t === "IDAT") idat.push(d);
    else if (t === "IEND") break;
    o += 12 + len;
  }
  if (depth !== 8 || interlace) throw new Error(`unsupported PNG (depth ${depth}, interlace ${interlace})`);
  const ch = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[type]; if (!ch) throw new Error(`unsupported PNG color type ${type}`);
  const z = new Uint8Array(idat.reduce((n, c) => n + c.length, 0)); let p = 0; for (const c of idat) { z.set(c, p); p += c.length; }
  const raw = new Uint8Array(inflateSync(z));
  const stride = w * ch, out = new Uint8Array(w * h);
  let prev = new Uint8Array(stride), cur = new Uint8Array(stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], s = y * (stride + 1) + 1;
    for (let i = 0; i < stride; i++) {
      const x = raw[s + i], a = i >= ch ? cur[i - ch] : 0, b = prev[i], c = i >= ch ? prev[i - ch] : 0;
      let v;
      switch (f) {
        case 0: v = x; break;
        case 1: v = x + a; break;
        case 2: v = x + b; break;
        case 3: v = x + ((a + b) >> 1); break;
        default: { const pp = a + b - c, pa = Math.abs(pp - a), pb = Math.abs(pp - b), pc = Math.abs(pp - c); v = x + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c); }
      }
      cur[i] = v;
    }
    const row = y * w;
    for (let x = 0; x < w; x++) {
      let g, al = 255;
      if (type === 0) g = cur[x];
      else if (type === 4) { g = cur[x * 2]; al = cur[x * 2 + 1]; }
      else if (type === 3) { const k = cur[x] * 3; g = (plte[k] * 77 + plte[k + 1] * 150 + plte[k + 2] * 29) >> 8; }
      else { const k = x * ch; g = (cur[k] * 77 + cur[k + 1] * 150 + cur[k + 2] * 29) >> 8; if (ch === 4) al = cur[k + 3]; }
      out[row + x] = al === 255 ? g : 255 - (((255 - g) * al) / 255 | 0); // composite on white
    }
    const t = prev; prev = cur; cur = t;
  }
  return { w, h, gray: out };
}
