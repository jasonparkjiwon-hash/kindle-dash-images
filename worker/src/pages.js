// Page layouts, drawn at the Kindle's native 1236x1648.
import { Canvas } from "./canvas.js";
import { timeIn } from "./data.js";

export const W = 1236, H = 1648;
const GRAY = 102, LIGHT = 204, M = 60;

export const fmt = (n, dp = 2) => Number(n).toLocaleString("en-US", { minimumFractionDigits: dp, maximumFractionDigits: dp });
const sign = (n) => (n > 0 ? "+" : n < 0 ? "−" : "±");
const compact = (n) => (n >= 1e9 ? (n / 1e9).toFixed(1) + "B" : n >= 1e6 ? (n / 1e6).toFixed(1) + "M" : n >= 1e3 ? Math.round(n / 1e3) + "K" : String(n));
const cityOf = (tz) => tz.split("/").pop().replace(/_/g, " ");
function dateIn(now, tz) {
  const p = new Intl.DateTimeFormat("en-GB", { timeZone: tz, weekday: "short", day: "numeric", month: "numeric" }).formatToParts(now);
  const g = (t) => p.find((x) => x.type === t)?.value || "";
  return `${g("weekday")} ${+g("day")} ${MON[+g("month") - 1]}`;
}
const fixMinus = (s) => s.replace(/−/g, "-"); // the font has no U+2212 at every size

// Kindle battery, bottom-right: "84%" and a small battery outline (with a bolt-ish bar while charging).
export function battery(c, bat) {
  if (!bat || bat.level == null) return;
  const lvl = Math.max(0, Math.min(100, Math.round(bat.level))), x = W - M - 46, y = H - 54;
  c.box(x, y, 40, 22, 3); c.rect(x + 40, y + 6, 5, 10);
  c.rect(x + 5, y + 5, Math.max(1, Math.round(30 * lvl / 100)), 12, lvl <= 15 ? 0 : 85);
  const w = c.text(`${bat.charging ? "+" : ""}${lvl}%`, x - 10, H - 34, "r22", lvl <= 15 ? 0 : GRAY, "right");
  if (bat.ip) c.text(bat.ip, x - 10 - w - 18, H - 34, "r22", GRAY, "right"); // where to SSH in
}

// ---------- home: clock + four live quote tiles ----------
// Home layout, shared with the Worker's tap handling: header with a small clock, range tabs, then 2x3 tiles.
const TAB_Y = 182, TAB_H = 72, TILE_TOP = 282, GAP = 26, ROWS = 3;
export const HOME_RANGES = ["1D", "1W", "1M", "6M", "1Y"];
export function homeLayout() {
  const tabW = (W - 2 * M) / HOME_RANGES.length;
  const tabs = HOME_RANGES.map((r, i) => ({ range: r, x: M + i * tabW, y: TAB_Y, w: tabW, h: TAB_H }));
  const tw = (W - 2 * M - GAP) / 2, th = (H - TILE_TOP - 70 - (ROWS - 1) * GAP) / ROWS;
  const tiles = Array.from({ length: 2 * ROWS }, (_, i) => ({ tile: i, x: M + (i % 2) * (tw + GAP), y: TILE_TOP + Math.floor(i / 2) * (th + GAP), w: tw, h: th }));
  return { tabs, tiles };
}
export function homeHit(x, y) {
  const { tabs, tiles } = homeLayout(), pad = 10;
  return [...tabs, ...tiles].find((r) => x >= r.x - pad && x < r.x + r.w + pad && y >= r.y - pad && y < r.y + r.h + pad) || null;
}

export function renderHome(font, { quotes, tz, now, bat, footer, range = "1D" }) {
  const c = new Canvas(W, H, font);
  header(c, "Markets", now, tz);
  const { tabs, tiles } = homeLayout();
  for (const t of tabs) { // the chosen range is drawn inverted
    const on = t.range === range, x = Math.round(t.x) + 4, w = Math.round(t.w) - 8;
    if (on) c.rect(x, t.y, w, t.h, 0); else c.box(x, t.y, w, t.h, 2);
    c.text(t.range, x + w / 2, t.y + 49, "b30", on ? 255 : 0, "center");
  }
  quotes.forEach((q, i) => { const t = tiles[i]; if (t) tile(c, q, t.x, t.y, t.w, t.h); });

  const anyDelayed = quotes.some((q) => !q.live);
  c.text(footer || (anyDelayed ? "Yahoo Finance · some quotes delayed" : "Yahoo Finance · tap a range, or a stock for its chart"), M, H - 34, "r22", GRAY);
  battery(c, bat);
  return c;
}

function tile(c, q, x, y, w, h) {
  const p = 32;
  c.box(x, y, w, h, 3);
  if (!q || q.price == null) { c.text(q?.name || "?", x + p, y + 60, "b36"); c.text("no data", x + p, y + 140, "r30", GRAY); return; }
  const ch = q.price - q.prev, pct = (ch / q.prev) * 100;
  c.text(c.wrap(q.name, "b36", w - 2 * p - 110, 1)[0] || "", x + p, y + 60, "b36");
  if (!q.fromInstinct) c.text(q.open ? "open" : "closed", x + w - p, y + 60, "r26", GRAY, "right");
  const priceStr = fmt(q.price, q.dp);
  c.text(priceStr, x + p, y + 138, c.fit(priceStr, ["b64", "b44"], w - 2 * p));
  const chStr = fixMinus(`${ch >= 0 ? "▲" : "▼"} ${sign(ch)}${fmt(Math.abs(ch), q.dp)}  ${sign(ch)}${Math.abs(pct).toFixed(2)}%`);
  if (ch < 0) { // down days get an inverted band so they read at a glance
    const tw = c.measure(chStr, "b30") + 20; c.rect(x + p - 10, y + 158, tw, 46, 0); c.text(chStr, x + p, y + 192, "b30", 255);
  } else c.text(chStr, x + p, y + 192, "b30");

  // sparkline with the previous close as a dotted baseline
  const sx = x + p, sw = w - 2 * p, sy = y + 228, sh = h - 228 - 62;
  if (q.fromInstinct && q.spark.length < 2) { c.text([q.asof, q.sparkLabel].filter(Boolean).join(" · "), x + p, y + h - 24, "r22", GRAY); return; } // no made-up line
  const vals = q.spark.length ? q.spark : [q.prev, q.price], base = q.base ?? q.prev; // dotted line: where the range started
  let lo = Math.min(...vals, base), hi = Math.max(...vals, base);
  if (hi - lo < 1e-9) { hi += 1; lo -= 1; }
  const Y = (v) => sy + sh - ((v - lo) / (hi - lo)) * sh;
  c.hdots(sx, sx + sw, Math.round(Y(base)), LIGHT - 60, 6, 6, 2);
  const n = Math.max(vals.length - 1, 1);
  // an intraday line only fills the part of the session that has happened (~78 five-minute bars a day)
  const span = q.sparkLabel === "today" ? Math.max(n, q.open ? 78 : n) : n;
  c.polyline(vals.map((v, i) => [sx + (i / span) * sw, Y(v)]), 4, 0);
  c.text([q.asof, q.sparkLabel].filter(Boolean).join(" · "), x + p, y + h - 24, "r22", GRAY);
}

// ---------- chart: one ticker, 120 daily candles, MA20/MA60, volume ----------
export function renderChart(font, { d, tz, now }) {
  const c = new Canvas(W, H, font);
  const all = d.bars, N = 120;
  const ma = (k) => all.map((_, i) => (i + 1 >= k ? all.slice(i + 1 - k, i + 1).reduce((s, b) => s + b[4], 0) / k : null));
  const ma20 = ma(20).slice(-N), ma60 = ma(60).slice(-N);
  const bars = all.slice(-N), last = bars[bars.length - 1], prevBar = bars[bars.length - 2];
  const ch = last[4] - prevBar[4], pct = (ch / prevBar[4]) * 100;

  // header
  const nw = c.text(d.name, M, 112, "b64");
  c.text(d.symbol, M + nw + 16, 112, "r30", GRAY);
  c.text(d.asof, W - M - 50, 92, "r26", 51, "right");
  c.text(`daily, last ${bars.length} sessions`, W - M - 50, 132, "r26", 51, "right");
  c.rect(8, 165, W - 16, 7);

  // price block
  const priceStr = fmt(last[4], d.dp);
  c.text(priceStr, 55, 290, c.fit(priceStr, ["b110", "b64"], 480));
  const chStr = fixMinus(`${ch >= 0 ? "▲" : "▼"}  ${sign(ch)}${fmt(Math.abs(ch), d.dp)}  ${sign(ch)}${Math.abs(pct).toFixed(2)}%`);
  const cw = c.measure(chStr, "b36") + 44;
  if (ch < 0) { c.rect(55, 318, cw, 62); c.text(chStr, 77, 362, "b36", 255); }
  else { c.box(55, 318, cw, 62, 4); c.text(chStr, 77, 362, "b36"); }

  // stats grid
  const six = all.slice(-126), hi6 = Math.max(...six.map((b) => b[2])), lo6 = Math.min(...six.map((b) => b[3]));
  const vsMa = ma20[ma20.length - 1] == null ? "-" : last[4] >= ma20[ma20.length - 1] ? "above" : "below";
  const stats = [["Open", fmt(last[1], d.dp)], ["Prev", fmt(prevBar[4], d.dp)], ["High", fmt(last[2], d.dp)], ["Low", fmt(last[3], d.dp)],
    ["6M high", fmt(hi6, d.dp)], ["6M low", fmt(lo6, d.dp)], ["Vol", compact(last[5])], ["vs MA20", vsMa]];
  stats.forEach(([k, v], i) => {
    const col = i % 2, row = Math.floor(i / 2), x0 = 568 + col * 320, x1 = x0 + 294, yb = 222 + row * 52;
    c.text(k, x0, yb, "r30", 0); c.text(v, x1, yb, "b30", 0, "right"); c.rect(x0, yb + 14, x1 - x0, 2, LIGHT);
  });

  // price panel
  const px0 = 55, px1 = 1066, py0 = 425, py1 = 1290, plotTop = py0 + 60, plotBot = py1 - 60;
  let lo = Math.min(...bars.map((b) => b[3])), hi = Math.max(...bars.map((b) => b[2]));
  for (const v of [...ma20, ...ma60]) if (v != null) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
  const Y = (v) => plotBot - ((v - lo) / (hi - lo || 1)) * (plotBot - plotTop);
  const slot = (px1 - px0 - 8) / bars.length, X = (i) => px0 + 4 + slot * (i + 0.5);
  // horizontal grid on "nice" steps
  const step = niceStep((hi - lo) / 5);
  for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) {
    const y = Math.round(Y(v)); c.rect(px0, y, px1 - px0, 1, LIGHT); c.text(fmt(v, step < 1 ? 2 : 0), px1 + 12, y + 9, "r26");
  }
  // month grid + labels
  const months = [];
  bars.forEach((b, i) => { if (i > 0 && b[0].slice(5, 7) !== bars[i - 1][0].slice(5, 7)) months.push([i, b[0]]); });
  months.forEach(([i, day], k) => {
    const x = Math.round(X(i) - slot / 2); c.rect(x, py0, 1, py1 - py0, LIGHT); c.rect(x, 1348, 1, 170, LIGHT);
    const end = k + 1 < months.length ? X(months[k + 1][0]) - slot / 2 : px1;
    c.text(MON[+day.slice(5, 7) - 1], Math.min((x + end) / 2, px1 - 30), 1556, "b30", 0, "center");
  });
  // candles
  const bw = Math.max(3, Math.round(slot * 0.62));
  bars.forEach((b, i) => {
    const x = X(i), [, o, h, l, cl] = b, up = cl >= o;
    c.rect(Math.round(x) - 1, Y(h), 2, Math.max(1, Y(l) - Y(h)));
    const top = Math.round(Y(Math.max(o, cl))), bot = Math.round(Y(Math.min(o, cl))), bx = Math.round(x - bw / 2);
    if (up) { c.rect(bx, top, bw, Math.max(2, bot - top + 1), 255); c.box(bx, top, bw, Math.max(2, bot - top + 1), 1); c.rect(Math.round(x) - 1, top, 2, 0); }
    else c.rect(bx, top, bw, Math.max(2, bot - top + 1));
  });
  const pts = (arr) => arr.map((v, i) => (v == null ? null : [X(i), Y(v)])).filter(Boolean);
  c.polyline(pts(ma60), 3, 0, [12, 8]);
  c.polyline(pts(ma20), 4, 0);
  // 6M high / low within view
  const iHi = bars.findIndex((b) => b[2] === hi6), iLo = bars.findIndex((b) => b[3] === lo6);
  if (iHi >= 0) { c.triangle(X(iHi), Y(hi6) - 14, 16, false); c.text(`${fmt(hi6, d.dp)} · ${shortDay(bars[iHi][0])}`, clampX(c, X(iHi), `${fmt(hi6, d.dp)} · ${shortDay(bars[iHi][0])}`, "b26", px0, px1), Y(hi6) - 30, "b26"); }
  if (iLo >= 0) { c.triangle(X(iLo), Y(lo6) + 14, 16, true); c.text(`${fmt(lo6, d.dp)} · ${shortDay(bars[iLo][0])}`, clampX(c, X(iLo), `${fmt(lo6, d.dp)} · ${shortDay(bars[iLo][0])}`, "b26", px0, px1), Y(lo6) + 52, "b26"); }
  // last price line + tag
  const ly = Math.round(Y(last[4])); c.hdots(px0, px1, ly, 0, 3, 4, 2);
  c.rect(px1 + 4, ly - 22, W - px1 - 16, 44); c.text(fmt(last[4], 0), px1 + 12, ly + 10, "b26", 255);
  c.box(px0, py0, px1 - px0, py1 - py0, 3);

  // volume panel
  const vy0 = 1348, vy1 = 1518, vmax = Math.max(...bars.map((b) => b[5])) || 1;
  c.text("Volume", px0, 1336, "r26");
  bars.forEach((b, i) => {
    const hgt = (b[5] / vmax) * (vy1 - vy0 - 10);
    c.rect(Math.round(X(i) - bw / 2), vy1 - hgt, bw, hgt, b[4] >= b[1] ? 153 : 0);
  });
  c.box(px0, vy0, px1 - px0, vy1 - vy0, 3);
  c.text(compact(vmax), px1 + 12, vy0 + 30, "r26");

  // legend + footer
  const fy = 1612;
  c.rect(55, fy - 8, 46, 4); c.text("20-day avg", 112, fy, "r26");
  c.polyline([[262, fy - 6], [312, fy - 6]], 3, 0, [8, 6]); c.text("60-day avg", 322, fy, "r26");
  c.box(484, fy - 24, 12, 24, 2); c.text("up", 506, fy, "r26");
  c.rect(560, fy - 24, 12, 24); c.text("down", 582, fy, "r26");
  c.text(`tap to go back · ${d.live ? "Yahoo" : "repo snapshot"} ${timeIn(now.getTime() / 1000, tz)}`, W - M, fy, "r26", GRAY, "right");
  return c;
}

function niceStep(raw) {
  const p = Math.pow(10, Math.floor(Math.log10(raw))), f = raw / p;
  return (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) * p;
}
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function shortDay(iso) { return `${+iso.slice(8, 10)} ${MON[+iso.slice(5, 7) - 1]}`; }
function clampX(c, cx, str, key, x0, x1) { const w = c.measure(str, key); return Math.max(x0 + 10, Math.min(x1 - 10 - w, cx - w / 2)); }

// ---------- a plain message page (errors, setup) ----------
export function renderMessage(font, title, lines = []) {
  const c = new Canvas(W, H, font);
  c.text(title, M, 200, "b64");
  lines.forEach((l, i) => c.text(l, M, 300 + i * 50, "r30", GRAY));
  return c;
}

// ---------- shared header: title left, date · time right, heavy rule ----------
function header(c, title, now, tz, key = "b64") {
  c.text(title, M, 112, key);
  c.text(`${dateIn(now, tz)} · ${timeIn(now.getTime() / 1000, tz)}`, W - M, 104, "r30", 51, "right");
  c.rect(M, 150, W - 2 * M, 7);
}
function ago(sec) {
  const m = Math.round(sec / 60);
  return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 48 * 60 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`;
}

// ---------- news ----------
export function renderNews(font, { items, tz, now, feeds, footer, bat }) {
  const c = new Canvas(W, H, font);
  header(c, "Headlines", now, tz);
  if (!items.length) { c.text("No headlines right now.", M, 300, "b44"); c.text("The news feeds didn't answer; trying again soon.", M, 360, "r30", GRAY); battery(c, bat); return c; }
  const nowSec = now.getTime() / 1000, [top, ...rest] = items;
  // lead story
  let y = 205;
  const tagW = c.measure(top.source, "b26") + 24;
  c.rect(M, y, tagW, 40); c.text(top.source, M + 12, y + 30, "b26", 255);
  if (top.at) c.text(ago(nowSec - top.at / 1000), M + tagW + 16, y + 30, "r26", GRAY);
  y += 110;
  for (const line of c.wrap(top.title, "b64", W - 2 * M, 3)) { c.text(line, M, y, "b64"); y += 74; }
  y += 6; c.rect(M, y - 30, W - 2 * M, 4);
  // the rest, as rows: source + age on the left, headline on the right
  const colX = M + 200, colW = W - M - colX;
  for (const it of rest) {
    const lines = c.wrap(it.title, "b36", colW, 2), hgt = 30 + Math.max(lines.length * 46, it.at && it.source.length > 12 ? 76 : 0) + 26;
    if (y + hgt > H - 80) break;
    const src = c.wrap(it.source, "b26", colX - M - 20, 2); // long outlet names ("Foreign Affairs") take two lines
    src.forEach((l, i) => c.text(l, M, y + 36 + i * 30, "b26", 51));
    if (it.at) c.text(ago(nowSec - it.at / 1000), M, y + 68 + (src.length - 1) * 30, "r22", GRAY);
    lines.forEach((l, i) => c.text(l, colX, y + 38 + i * 46, "b36"));
    y += hgt; c.rect(M, y - 14, W - 2 * M, 2, LIGHT);
  }
  c.text(footer || `${feeds} · refreshes every 10 min`, M, H - 34, "r22", GRAY);
  battery(c, bat);
  return c;
}

// ---------- now playing ----------
// Lyrics sit under the song details in two columns, read down the left column then the right.
// They are split into sections that fill both columns; the page shows the section holding the line
// being sung and only changes when the song reaches the next section (no per-line highlight).
const LYR_TOP = 190 + 560 + 34, LYR_LH = 52, LYR_GAP = 40, LYR_KEY = "r30";
const lyrPages = new WeakMap();
export function lyricSections(font, lyr) {
  if (lyrPages.has(lyr)) return lyrPages.get(lyr);
  const c = new Canvas(1, 1, font), top = LYR_TOP + 50, rows = Math.floor((H - 80 - top) / LYR_LH) + 1;
  const colW = (W - 2 * M - LYR_GAP) / 2, pages = [];
  let page = null, col = 0, row = 0;
  const fresh = () => { page = { first: 0, cols: [[], []] }; pages.push(page); col = 0; row = 0; };
  (lyr.lines || []).forEach((l, i) => {
    if (!l.s) { if (page && row > 0) row += 0.5; if (page && row > 0 && row < rows) page.cols[col].push(null); return; }
    const parts = c.wrap(l.s, LYR_KEY, colW, 2), more = parts.length > 1 ? c.wrap(parts.slice(1).join(" "), LYR_KEY, colW - 30, 1) : [];
    if (more.length) parts.splice(1, parts.length - 1, ...more);
    if (!page) { fresh(); page.first = i; }
    if (row + parts.length > rows) { if (col === 0) { col = 1; row = 0; } else { fresh(); page.first = i; } }
    parts.forEach((p, j) => { page.cols[col].push({ t: p, x: j ? 30 : 0 }); row++; }); // indent a wrapped line's second half
  });
  pages.forEach((p, k) => (p.last = k + 1 < pages.length ? pages[k + 1].first - 1 : Infinity));
  lyrPages.set(lyr, pages);
  return pages;
}
export function lyricSection(font, lyr, idx) {
  const pages = lyricSections(font, lyr);
  const k = pages.findIndex((p) => idx <= p.last);
  return k < 0 ? Math.max(0, pages.length - 1) : k;
}
function drawLyrics(c, lyr, idx) {
  let y0 = LYR_TOP;
  c.rect(M, y0, W - 2 * M, 3); y0 += 50;
  if (lyr.instrumental) { c.text("Instrumental", M, y0 + 10, "r30", GRAY); return; }
  const pages = lyricSections(c.font, lyr), page = pages[lyricSection(c.font, lyr, idx)];
  if (!page) return;
  const colW = (W - 2 * M - LYR_GAP) / 2;
  page.cols.forEach((lines, k) => {
    let y = y0;
    for (const t of lines) { if (t === null) { y += LYR_LH / 2; continue; } c.text(t.t, M + k * (colW + LYR_GAP) + t.x, y, LYR_KEY); y += LYR_LH; }
  });
}
// Index of the lyric line being sung (synced lyrics), or a rough guess from how far into the song it is.
export function lyricLine(lyr, pos, duration) {
  if (!lyr?.lines?.length || pos == null) return -1;
  if (lyr.synced) { let i = -1; for (let k = 0; k < lyr.lines.length; k++) if (lyr.lines[k].t <= pos) i = k; return i; }
  return duration ? Math.floor((pos / duration) * lyr.lines.length) : -1;
}

export function renderNowPlaying(font, { track, art, tz, now, bat, lyr, pos }) {
  const c = new Canvas(W, H, font);
  header(c, "Now playing", now, tz, "b44");
  const nowSec = now.getTime() / 1000;
  const status = track.source === "set by hand" && track.at ? `Set ${ago(nowSec - track.at)}`
    : track.playing === false && track.at ? `Last played ${ago(nowSec - track.at)}` : track.playing === false ? "Paused" : "Playing now";
  const footer = () => { c.text(track.source === "sample" ? "Sample track. Connect ListenBrainz or set it from your phone." : `From ${track.source}`, M, H - 34, "r22", GRAY); battery(c, bat); return c; };
  if (lyr?.lines?.some((l) => l.s) || lyr?.instrumental) {
    // With lyrics: a large cover on the left, the song beside it, and two columns of lyrics below.
    const S = 560, ax = M, ay = 190, rx = M + S + 40, rw = W - M - rx;
    if (art) { c.image(art.gray, art.w, art.h, ax, ay, S, S); c.box(ax - 3, ay - 3, S + 6, S + 6, 3); }
    else { c.rect(ax, ay, S, S, 238); c.box(ax, ay, S, S, 3); c.circle(ax + S / 2, ay + S / 2, 130, 0); c.circle(ax + S / 2, ay + S / 2, 34, 238); }
    const tKey = c.fit(track.title, ["b64", "b44"], rw * 3);
    const lh = tKey === "b64" ? 70 : 52, tl = c.wrap(track.title, tKey, rw, 4);
    let y = ay + (tKey === "b64" ? 52 : 40);
    tl.forEach((l, i) => c.text(l, rx, y + i * lh, tKey)); y += (tl.length - 1) * lh + 56;
    for (const l of c.wrap(track.artist, "r30", rw, 2)) { c.text(l, rx, y, "r30"); y += 42; }
    y += 4;
    for (const l of track.album ? c.wrap(track.album, "r26", rw, 2) : []) { c.text(l, rx, y, "r26", GRAY); y += 38; }
    c.text(status, rx, Math.max(y + 10, ay + S - 6), "b26");
    drawLyrics(c, lyr, lyricLine(lyr, pos, track.duration));
    return footer();
  }
  const S = 640, cx = (W - S) / 2, cy = 200;
  if (art) { c.image(art.gray, art.w, art.h, cx, cy, S, S); c.box(cx - 3, cy - 3, S + 6, S + 6, 3); }
  else { c.rect(cx, cy, S, S, 238); c.box(cx, cy, S, S, 3); c.circle(W / 2, cy + S / 2, 150, 0); c.circle(W / 2, cy + S / 2, 40, 238); c.circle(W / 2, cy + S / 2, 12, 0); }
  let y = cy + S + 120;
  const tKey = c.fit(track.title, ["b110", "b64"], W - 2 * M);
  const tl = c.wrap(track.title, tKey, W - 2 * M, 2);
  tl.forEach((l, i) => c.text(l, M, y + i * (tKey === "b110" ? 112 : 70), tKey));
  y += (tl.length - 1) * (tKey === "b110" ? 112 : 70) + 70;
  c.text(c.wrap(track.artist, "r36", W - 2 * M, 1)[0] || "", M, y, "r36"); y += 50;
  const album = track.album && c.wrap(track.album, "r30", W - 2 * M, 1)[0];
  if (album) { c.text(album, M, y, "r30", GRAY); y += 44; }
  y += 14; c.text(status, M, y, "b30");
  if (track.recent?.length) {
    y += 36; c.rect(M, y, W - 2 * M, 3); y += 50; c.text("Before this", M, y, "b26");
    for (const r of track.recent) {
      y += 54; if (y > H - 70) break;
      c.text(c.wrap([r.title, r.artist].filter(Boolean).join(" · "), "r30", W - 2 * M - 200, 1)[0] || "", M, y, "r30");
      if (r.at) c.text(ago(nowSec - r.at), W - M, y, "r26", GRAY, "right");
      c.rect(M, y + 18, W - 2 * M, 2, LIGHT);
    }
  }
  return footer();
}

// ---------- agents: blob bots with thought bubbles ----------
export const SAMPLE_AGENTS = {
  usage: 62,
  agents: [
    { name: "Scout", status: "working", thought: "Source 9 of 14. Two disagree…" },
    { name: "Ledger", status: "working", thought: "KOSPI +3.2%. Redrawing charts." },
    { name: "Patch", status: "needs you", thought: "Tests pass. Can I merge?" },
    { name: "Newsie", status: "working", thought: "6 of 8 headlines. Next: AP." },
    { name: "Pulse", status: "done", thought: "7,412 steps, 6 h 50 m sleep." },
    { name: "Dozer", status: "idle", thought: "Napping till new mail…" },
  ],
};
// [bot x, bot y, radius, cloud x, cloud y, cloud w, direction the bot looks]
const SLOTS = [[230, 590, 80, 50, 280, 450, 1], [900, 620, 64, 640, 300, 520, -1], [240, 1010, 74, 420, 760, 470, 1],
  [1040, 1205, 62, 700, 938, 490, -1], [230, 1445, 66, 50, 1185, 440, 1], [740, 1462, 64, 545, 1205, 390, 1]];

function cloud(c, x, y, w, h, tx, ty) {
  const r = h * 0.27, n = Math.max(2, Math.round(w / (r * 1.3))), circles = [];
  for (let i = 0; i <= n; i++) { const cx = x + r * 0.6 + (i * (w - r * 1.2)) / n; circles.push([cx, y + r * 0.55, r], [cx, y + h - r * 0.55, r * 0.95]); }
  circles.push([x + r * 0.5, y + h / 2, r * 1.05], [x + w - r * 0.5, y + h / 2, r * 1.05]);
  for (const [a, b, rr] of circles) c.circle(a, b, rr + 5, 0);
  c.rect(x + r * 0.4 - 5, y + r * 0.4 - 5, w - r * 0.8 + 10, h - r * 0.8 + 10, 0);
  for (const [a, b, rr] of circles) c.circle(a, b, rr, 255);
  c.rect(x + r * 0.4, y + r * 0.4, w - r * 0.8, h - r * 0.8, 255);
  // trailing bubbles toward the bot
  const bx = x + w / 2, by = y + h, dx = tx - bx, dy = ty - by;
  c.ring(bx + dx * 0.3, by + 18 + dy * 0.2, 15, 4); c.ring(bx + dx * 0.55, by + 26 + dy * 0.42, 9, 4);
}

function bot(c, cx, cy, r, status, dir) {
  const idle = status === "idle", sx = idle ? 1.3 : 1, sy = idle ? 0.62 : status === "needs you" ? 1.12 : 1;
  if (idle) c.roundRect(cx - r * 1.8, cy + r * sy - 6, r * 3.6, 36, 18, 204);
  c.ellipse(cx, cy + (r * (sy * 1) - r) * 0, r * sx, r * sy, 0);
  c.ellipse(cx, cy + r * sy + (idle ? 38 : 16), r * 0.8, r * 0.12, 204); // shadow
  const ex = cx + dir * r * 0.18, ey = cy - r * sy * 0.4, gap = r * 0.32, lw = r * 0.15;
  if (status === "idle") {
    for (const k of [-1, 1]) c.line(ex + k * gap - r * 0.11, ey + r * 0.15, ex + k * gap + r * 0.11, ey + r * 0.15, lw, 255);
    c.text("z", cx + r * 1.35, cy - r * 0.5, "b36"); c.text("z", cx + r * 1.7, cy - r * 0.95, "b26");
  } else if (status === "done") {
    for (const k of [-1, 1]) { const x0 = ex + k * gap; c.polyline([[x0 - r * 0.12, ey + r * 0.06], [x0, ey - r * 0.08], [x0 + r * 0.12, ey + r * 0.06]], lw, 255); }
    c.ring(cx + dir * r * 1.75, cy + r * 0.45, r * 0.55, 6); c.polyline([[cx + dir * r * 1.75 - r * 0.45, cy + r * 0.3], [cx + dir * r * 1.75 + r * 0.45, cy + r * 0.3]], 5, 0);
  } else {
    const L = status === "needs you" ? r * 0.2 : r * 0.14;
    for (const k of [-1, 1]) { const x0 = ex + k * gap, y0 = ey + (k * dir > 0 ? -r * 0.06 : 0); c.line(x0 - dir * L * 0.42, y0 - L, x0 + dir * L * 0.42, y0 + L, lw, 255); }
    if (status === "needs you") c.text("!", cx - dir * r * 1.45, cy - r * 0.4, "b110");
    else { // little motion marks
      c.line(cx - dir * r * 1.25, cy + r * 0.1, cx - dir * r * 1.6, cy + r * 0.1, 5, 153);
      c.line(cx - dir * r * 1.2, cy + r * 0.4, cx - dir * r * 1.5, cy + r * 0.4, 5, 153);
    }
  }
}

export function renderAgents(font, { data, tz, now, bat }) {
  const c = new Canvas(W, H, font);
  header(c, "Agent desk", now, tz);
  // usage bar
  const usage = data.usage, bx = M + 110, bw = W - 2 * M - 110 - 300;
  if (usage != null) {
    c.text("Usage", M, 212, "b30");
    c.roundRect(bx, 188, bw, 30, 15, 0); c.roundRect(bx + 4, 192, bw - 8, 22, 11, 255);
    const f = Math.max(0, Math.min(100, usage)) / 100; if (f > 0.03) c.roundRect(bx + 4, 192, (bw - 8) * f, 22, 11, 85);
    c.text(`${Math.round(usage)}% left`, W - M, 212, "b30", 0, "right");
  }
  c.rect(0, H - 110, W, 3); c.rect(0, H - 107, W, 107, 238);
  const agents = (data.agents || []).slice(0, SLOTS.length);
  agents.forEach((a, i) => {
    const [x, y, r, kx, ky, kw, dir] = SLOTS[i], kh = 128;
    cloud(c, kx, ky, kw, kh, x, y - r);
    const head = `${a.name} · ${a.status}`;
    c.text(c.wrap(head, "b30", kw - 70, 1)[0], kx + kw / 2, ky + 54, "b30", 0, "center");
    c.text(c.wrap(a.thought || "", "r26", kw - 70, 1)[0] || "", kx + kw / 2, ky + 94, "r26", 51, "center");
    bot(c, x, y, r, a.status, dir);
  });
  const counts = ["working", "needs you", "done", "idle"].map((s) => [s, agents.filter((a) => a.status === s).length]).filter(([, n]) => n);
  const note = data.sample ? "sample agents" : data.updated ? `updated ${timeIn(data.updated, tz)}` : "";
  c.text([counts.map(([s, n]) => `${n} ${s}`).join(" · ") || "No agents", note].filter(Boolean).join("  ·  "), M, H - 34, "r22", 51);
  battery(c, bat);
  return c;
}
