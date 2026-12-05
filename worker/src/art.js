// Sleep-page pictures sent from the phone page. They are private: kept in the Durable Object's own
// storage (never in the repo, never on an open /page URL), and every route needs SHOW_KEY.
// The phone turns each picture into a 1236x1648 8-bit gray PNG before sending it, so the Worker only
// checks the header and stores the bytes (no image work, well inside the free plan's CPU limit).
//
//   POST   /art?key=…&name=…     body: the PNG. Answers the new list.
//   GET    /art.json?key=…       {ver, items:[{id, name, size, at}]}: the Kindle syncs from this
//   GET    /art/<id>.png?key=…   one picture
//   DELETE /art/<id>?key=…       remove one
// /kindle.png carries x-art: <ver>; the Kindle syncs its sleep folder when that number changes.

export const ART_W = 1236, ART_H = 1648;
export const ART_MAX_BYTES = 1900000; // SQLite-backed Durable Object values can be up to 2 MB
export const ART_MAX_ITEMS = 40;

// Width, height, bit depth and colour type from a PNG's IHDR, or null if it isn't a PNG.
export function pngInfo(b) {
  const sig = [137, 80, 78, 71, 13, 10, 26, 10];
  if (!b || b.length < 33 || sig.some((v, i) => b[i] !== v)) return null;
  if (String.fromCharCode(b[12], b[13], b[14], b[15]) !== "IHDR") return null;
  const u32 = (o) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
  return { w: u32(16), h: u32(20), depth: b[24], ctype: b[25] };
}

// Why a body can't be a Sleep picture, or "" when it can.
export function artProblem(b) {
  if (!b || !b.length) return "empty upload";
  if (b.length > ART_MAX_BYTES) return `too big (${Math.round(b.length / 1024)} KB, the limit is ${Math.round(ART_MAX_BYTES / 1024)} KB)`;
  const p = pngInfo(b);
  if (!p) return "not a PNG";
  if (p.w !== ART_W || p.h !== ART_H) return `must be ${ART_W}x${ART_H} (got ${p.w}x${p.h})`;
  if (p.depth !== 8 || p.ctype !== 0) return "must be 8-bit gray";
  return "";
}

export const artName = (s) => String(s || "picture").replace(/[^\w .()-]+/g, "").trim().slice(0, 60) || "picture";
export const validArtId = (id) => /^[0-9a-f]{12}$/.test(id || "");
export const newArtId = () => [...crypto.getRandomValues(new Uint8Array(6))].map((x) => x.toString(16).padStart(2, "0")).join("");
