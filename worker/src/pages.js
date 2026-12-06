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
const TAB_Y = 178, TAB_H = 50, TILE_TOP = 254, GAP = 26, ROWS = 3;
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
    c.text(t.range, x + w / 2, t.y + 36, "b26", on ? 255 : 0, "center");
  }
  quotes.forEach((q, i) => { const t = tiles[i]; if (t) tile(c, q, t.x, t.y, t.w, t.h); });

  const anyDelayed = quotes.some((q) => !q.live);
  const dotted = range === "1D" ? "dotted line: previous close" : "dotted line: start of range";
  c.text(footer || `${anyDelayed ? "Yahoo Finance · some quotes delayed" : "Yahoo Finance"} · ${dotted} · tap a stock for its chart`, M, H - 34, "r22", GRAY);
  battery(c, bat);
  return c;
}

// Ticker as Yahoo spells it (^KS11, 000660.KS, KRW=X); Instinct's own picks keep the symbol they sent.
export const tickerOf = (q) => q.yahoo || q.symbol || q.name || "?";

function tile(c, q, x, y, w, h) {
  const p = 26;
  c.box(x, y, w, h, 3);
  // names, not tickers, white on black (Jason); a long name steps down a size before it is ever cut
  const full = q?.name || tickerOf(q), room = w - 2 * p - (q?.asof ? c.measure(q.asof, "r22") + 34 : 0);
  const nk = c.fit(full, ["b36", "b30", "b26"], room), nm = c.measure(full, nk) <= room ? full : c.wrap(full, nk, room, 1)[0] || "";
  c.rect(x + p - 10, y + 16, c.measure(nm, nk) + 20, 46, 0); c.text(nm, x + p, y + 51, nk, 255);
  if (!q || q.price == null) { c.text("no data", x + p, y + 130, "r30", GRAY); return; }
  c.text(q.asof || "", x + w - p, y + 46, "r22", 51, "right");
  const ch = q.price - q.prev, pct = (ch / q.prev) * 100;

  // price, then its currency in a small outlined label
  const priceStr = fmt(q.price, q.dp), cur = q.cur || "";
  const curW = cur ? c.measure(cur, "r22") : 0;
  const pk = c.fit(priceStr, ["b64", "b44"], w - 2 * p - curW - 14 - 190), pw = c.text(priceStr, x + p, y + 120, pk);
  if (cur) c.text(cur, x + p + pw + 12, y + 120, "r22", 51); // plain label, no box (Jason)
  const chStr = fixMinus(`${ch >= 0 ? "▲" : "▼"} ${sign(ch)}${fmt(Math.abs(ch), q.dp)}  ${sign(ch)}${Math.abs(pct).toFixed(2)}%`);
  c.text(chStr, x + p, y + 164, "r26"); // well below the price size; drops are not inverted (Jason)
  // today's open and previous close, then the range's high and low, stacked at the right
  if (q.dayOpen != null) c.text(`Open ${fmt(q.dayOpen, q.dp)}`, x + w - p, y + 90, "r22", 0, "right");
  if (q.prev != null) c.text(`Prev ${fmt(q.prev, q.dp)}`, x + w - p, y + 118, "r22", 0, "right");
  if (q.spark.length > 2) {
    const hi = Math.max(...q.spark), lo = Math.min(...q.spark);
    c.text(`H ${fmt(hi, q.dp)}`, x + w - p, y + 146, "r22", 0, "right"); c.text(`L ${fmt(lo, q.dp)}`, x + w - p, y + 174, "r22", 0, "right");
  }

  if (q.fromInstinct && q.spark.length < 2) { c.text(q.sparkLabel || "", x + p, y + h - 24, "r22", GRAY); return; } // no made-up line
  plot(c, q, x + p, y + 196, w - 2 * p, h - 196 - 50);
}

// A tile's chart: framed plot, price grid labelled on the right, the range's starting level dotted,
// the last price tagged on the axis, high and low marked, and time labels along the bottom.
function plot(c, q, px, py, fullW, ph) {
  const vals = q.spark.length ? q.spark : [q.prev, q.price], base = q.base ?? q.prev, n = vals.length;
  let lo = Math.min(...vals, base), hi = Math.max(...vals, base);
  if (hi - lo < 1e-9) { hi += 1; lo -= 1; }
  const padV = (hi - lo) * 0.06; lo -= padV; hi += padV;
  const Y = (v) => py + ph - ((v - lo) / (hi - lo)) * ph;
  const times = q.times && q.times.length === n ? q.times : null;
  // the 1D line is placed by clock time across the session, so a morning line stops partway
  const ses = q.range === "1D" && q.session && times ? q.session : null;
  const X = ses ? (i) => px + Math.max(0, Math.min(1, (times[i] - ses[0]) / (ses[1] - ses[0]))) * pw : (i) => px + (i / Math.max(n - 1, 1)) * pw;

  const step = niceStep((hi - lo) / 4), ldp = step < 1 ? (step < 0.1 ? 2 : 1) : 0;
  // the plot runs as wide as the tile allows once its own axis labels are measured (Jason: no empty strip)
  let labW = c.measure(fmt(vals[n - 1], ldp), "r22") + 16;
  for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) labW = Math.max(labW, c.measure(fmt(v, ldp), "r22") + 10);
  const pw = fullW - labW - 2, ax = px + pw + 8;
  const ly = Math.round(Y(vals[n - 1]));
  for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) {
    const yy = Math.round(Y(v)); c.rect(px, yy, pw, 1, LIGHT); c.rect(px + pw, yy, 6, 1, 0);
    if (yy > py + 8 && yy < py + ph - 2 && Math.abs(yy - ly) > 28) c.text(fmt(v, ldp), ax, yy + 8, "r22", 51);
  }
  c.hdots(px, px + pw, Math.round(Y(base)), 0, 4, 5, 2);
  c.polyline(vals.map((v, i) => [X(i), Y(v)]), 3, 0);
  // last price tag on the axis
  const ts = fmt(vals[n - 1], ldp);
  const tw = c.measure(ts, "r22") + 14; // outlined, not black (Jason)
  c.rect(px + pw + 2, ly - 15, tw, 30, 255); c.box(px + pw + 2, ly - 15, tw, 30, 2, 0); c.text(ts, ax + 1, ly + 8, "r22", 0);
  c.box(px, py, pw, ph, 2, 0);

  // time axis
  let room = Infinity; // labels are placed right to left and skipped where they would touch the next one
  for (const { i, f, label, major } of timeTicks(q, times, n, ses).reverse()) {
    const tx = Math.round(f != null ? px + f * pw : X(i));
    c.rect(tx, py + ph, 2, major ? 10 : 6, 0);
    if (!label) continue;
    const lw = c.measure(label, "r22"), lx = Math.max(px - 4, Math.min(px + pw + 30 - lw, tx - lw / 2));
    if (lx + lw + 14 > room) continue;
    c.text(label, lx, py + ph + 32, "r22", 51); room = lx;
  }
}

// Bottom ticks for a tile: {i: point index, or f: 0..1 across the session, label ("" = tick only), major}.
const tzParts = new Map();
function partsIn(sec, tz) {
  let f = tzParts.get(tz);
  if (!f) { f = new Intl.DateTimeFormat("en-GB", { timeZone: tz, year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", weekday: "short", hourCycle: "h23" }); tzParts.set(tz, f); }
  const o = {}; for (const p of f.formatToParts(new Date(sec * 1000))) o[p.type] = p.value;
  return { y: +o.year, m: +o.month, d: +o.day, h: +o.hour, min: +o.minute, wd: o.weekday };
}
function timeTicks(q, times, n, ses) {
  const tz = q.tz || "UTC", out = [];
  if (ses) { // whole hours across the session, every second one labelled
    const span = ses[1] - ses[0], first = Math.ceil(ses[0] / 3600) * 3600;
    let k = 0;
    for (let t = first; t <= ses[1]; t += 3600, k++) {
      const h = partsIn(t, tz).h;
      out.push({ f: (t - ses[0]) / span, label: k % 2 === 0 ? `${String(h).padStart(2, "0")}:00` : "", major: k % 2 === 0 });
    }
    return out;
  }
  if (!times) return out;
  const P = times.map((t) => partsIn(t, tz)), r = q.range;
  const key = r === "1W" ? (p) => p.d : r === "1M" ? (p) => (p.wd === "Mon" ? p.d : null) : (p) => p.m;
  const label = r === "1W" ? (p) => p.wd : r === "1M" ? (p) => `${p.d} ${MON[p.m - 1]}` : (p) => (p.m === 1 ? `Jan ${String(p.y).slice(2)}` : MON[p.m - 1]);
  const marks = [];
  P.forEach((p, i) => { if (i > 0 && key(p) != null && key(p) !== key(P[i - 1])) marks.push(i); });
  const every = r === "1Y" ? 2 : 1; // a year has twelve month starts; label every other one
  marks.forEach((i, k) => out.push({ i, label: k % every === (marks.length - 1) % every ? label(P[i]) : "", major: true }));
  return out;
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
  const nw = c.text(d.name || tickerOf(d), M, 112, "b64");
  let hx = M + nw + 18;
  if (d.cur) { const cw0 = c.measure(d.cur, "r26") + 18; c.box(hx, 112 - 34, cw0, 38, 2); c.text(d.cur, hx + 9, 112 - 8, "r26"); hx += cw0 + 16; }
  if (d.name && d.name !== tickerOf(d)) c.text(tickerOf(d), hx, 112, "r30", GRAY);
  c.text(d.asof, W - M - 50, 92, "r26", 51, "right");
  c.text(`daily, last ${bars.length} sessions`, W - M - 50, 132, "r26", 51, "right");
  c.rect(8, 165, W - 16, 7);

  // price block
  const priceStr = fmt(last[4], d.dp);
  c.text(priceStr, 55, 290, c.fit(priceStr, ["b110", "b64"], 480));
  const chStr = fixMinus(`${ch >= 0 ? "▲" : "▼"}  ${sign(ch)}${fmt(Math.abs(ch), d.dp)}  ${sign(ch)}${Math.abs(pct).toFixed(2)}%`);
  const cw = c.measure(chStr, "b36") + 44;
  c.box(55, 318, cw, 62, 4); c.text(chStr, 77, 362, "b36"); // drops are not inverted (Jason)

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
  const step = niceStep((hi - lo) / 8);
  for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) {
    const y = Math.round(Y(v)); c.rect(px0, y, px1 - px0, 1, LIGHT); c.text(fmt(v, step < 1 ? 2 : 0), px1 + 12, y + 9, "r26");
  }
  c.text(d.cur ? `price, ${d.cur}` : "price", px1 + 12, py0 - 12, "r22", 51);
  // weekly ticks along the bottom of the price panel, then the month grid + labels
  bars.forEach((b, i) => { if (i > 0 && new Date(b[0]).getUTCDay() < new Date(bars[i - 1][0]).getUTCDay()) c.rect(Math.round(X(i) - slot / 2), py1 - 10, 2, 10, 0); });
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
  c.rect(px1 + 4, ly - 22, W - px1 - 16, 44, 255); c.box(px1 + 4, ly - 22, W - px1 - 16, 44, 3); c.text(fmt(last[4], 0), px1 + 12, ly + 10, "b26");
  c.box(px0, py0, px1 - px0, py1 - py0, 3);

  // volume panel
  const vy0 = 1348, vy1 = 1518, vmax = Math.max(...bars.map((b) => b[5])) || 1;
  c.text("Volume", px0, 1336, "r26");
  bars.forEach((b, i) => {
    const hgt = (b[5] / vmax) * (vy1 - vy0 - 10);
    c.rect(Math.round(X(i) - bw / 2), vy1 - hgt, bw, hgt, b[4] >= b[1] ? 153 : 0);
  });
  c.box(px0, vy0, px1 - px0, vy1 - vy0, 3);
  c.text(compact(vmax), px1 + 12, vy0 + 30, "r26"); c.text(compact(vmax / 2), px1 + 12, (vy0 + vy1) / 2 + 9, "r26"); c.text("0", px1 + 12, vy1, "r26");
  c.rect(px0, Math.round((vy0 + vy1) / 2), px1 - px0, 1, LIGHT);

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
  // One small line over each story: TOPIC · Source · age. Headlines run the full width so ten fit.
  const meta = (it, y, key) => {
    let x = M;
    if (it.topic) x += c.text(it.topic.toUpperCase(), x, y, key === "r30" ? "b30" : key === "r26" ? "b26" : "b26", 0);
    const rest = [it.source, it.at ? ago(nowSec - it.at / 1000) : ""].filter(Boolean).join(" · ");
    c.text((it.topic ? " · " : "") + rest, x, y, key, GRAY);
  };
  // Ten stories on the page (Jason): the lead plus nine rows, in the largest type where all ten fit,
  // with the spare height spread between the rows.
  const want = rest.slice(0, 9), bottom = H - 84;
  const STYLES = [ // lead key, lead line height, row key, row line height, row meta key, meta height
    ["b64", 74, "b36", 46, "r26", 40], ["b44", 54, "b36", 46, "r26", 40], ["b44", 54, "b30", 38, "r22", 34]];
  let pick;
  for (const st of STYLES) {
    const lead = c.wrap(top.title, st[0], W - 2 * M, 2), rows = want.map((it) => ({ it, lines: c.wrap(it.title, st[2], W - 2 * M, 2) }));
    const leadH = (st[0] === "b64" ? 108 : 92) + lead.length * st[1] + 4;
    const need = rows.reduce((s2, r) => s2 + st[5] + r.lines.length * st[3] + 18, 0);
    pick = { st, lead, rows, leadH, need };
    if (205 + leadH + need <= bottom) break;
  }
  const { st, lead, leadH } = pick;
  let y = 205;
  meta(top, y + 26, "r30"); y += st[0] === "b64" ? 108 : 92;
  for (const line of lead) { c.text(line, M, y, st[0]); y += st[1]; }
  c.rect(M, y - 22, W - 2 * M, 4); y += 4;
  const rows = []; let need = 0;
  for (const r of pick.rows) { const h = st[5] + r.lines.length * st[3] + 18; if (y + need + h > bottom) break; rows.push(r); need += h; }
  const pad = rows.length ? Math.max(0, Math.floor((bottom - y - need) / rows.length)) : 0;
  for (const { it, lines } of rows) {
    const hgt = st[5] + lines.length * st[3] + 18 + pad;
    meta(it, y + st[5] - 10 + pad / 2, st[4]);
    lines.forEach((l, i) => c.text(l, M, y + st[5] + st[3] - 8 + pad / 2 + i * st[3], st[2]));
    y += hgt; c.rect(M, y - 6, W - 2 * M, 2, LIGHT);
  }
  c.text(footer || `${feeds} · refreshes every 10 min`, M, H - 34, "r22", GRAY);
  battery(c, bat);
  return c;
}

// ---------- now playing ----------
// Lyrics sit under the song details in two columns, read down the left column then the right.
// They are split into sections that fill both columns; the page shows the section holding the line
// being sung and only changes when the song reaches the next section (no per-line highlight).
// Lyrics run from just under the cover to just above the footer (Jason: no space above or below):
// as many rows as fit at 56 px or more, then spread so the last row sits on the bottom line.
const NP_S = 672, LYR_TOP = 190 + NP_S + 22, LYR_Y0 = LYR_TOP + 46, LYR_BOTTOM = H - 66, LYR_GAP = 40, LYR_KEY = "r36";
const LYR_ROWS = Math.floor((LYR_BOTTOM - LYR_Y0) / 56) + 1, LYR_LH = (LYR_BOTTOM - LYR_Y0) / (LYR_ROWS - 1);
const lyrPages = new WeakMap();
export function lyricSections(font, lyr) {
  if (lyrPages.has(lyr)) return lyrPages.get(lyr);
  // Sections that fill both columns (left column first, Jason: no empty space); the page changes when
  // the song reaches the next section.
  const c = new Canvas(1, 1, font), rows = LYR_ROWS; c.korean = true;
  const colW = (W - 2 * M - LYR_GAP) / 2, secs = [];
  let sec = null;
  (lyr.lines || []).forEach((l, i) => {
    if (!l.s) { if (sec && sec.items.length) sec.items.push(null); return; }
    const parts = c.wrap(l.s, LYR_KEY, colW, 2), more = parts.length > 1 ? c.wrap(parts.slice(1).join(" "), LYR_KEY, colW - 30, 1) : [];
    if (more.length) parts.splice(1, parts.length - 1, ...more);
    const used = sec ? sec.items.reduce((n, it) => n + (it ? it.length : 0.5), 0) : 0;
    if (!sec || used + parts.length > 2 * rows) { sec = { first: i, t0: l.t || 0, items: [] }; secs.push(sec); }
    sec.items.push(parts.map((t, j) => ({ t, x: j ? 30 : 0 })));
  });
  const pages = secs.map((sc) => {
    while (sc.items.length && sc.items.at(-1) === null) sc.items.pop();
    const cols = [[], []];
    let col = 0, row = 0;
    for (const it of sc.items) {
      if (it === null) { if (row > 0) { cols[col].push(null); row += 0.5; } continue; }
      if (col === 0 && row > 0 && row + it.length > rows) { col = 1; row = 0; } // fill the left column, then the right
      for (const p of it) { cols[col].push(p); row++; }
    }
    for (const cl of cols) while (cl.length && cl[0] === null) cl.shift();
    return { first: sc.first, cols };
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
  c.korean = true; try { drawLyricsIn(c, lyr, idx, y0); } finally { c.korean = false; }
}
function drawLyricsIn(c, lyr, idx, y0) {
  c.rect(M, y0, W - 2 * M, 3); y0 = LYR_Y0;
  if (lyr.instrumental) { c.text("Instrumental", M, y0 + 10, "r30", GRAY); return; }
  const pages = lyricSections(c.font, lyr), page = pages[lyricSection(c.font, lyr, idx)];
  if (!page) return;
  const colW = (W - 2 * M - LYR_GAP) / 2;
  page.cols.forEach((lines, k) => {
    let y = y0;
    for (const t of lines) { if (t === null) { y += LYR_LH / 2; continue; } if (y > LYR_BOTTOM + 1) break; c.text(t.t, M + k * (colW + LYR_GAP) + t.x, Math.round(y), LYR_KEY); y += LYR_LH; }
  });
}
// A static, decorative soundwave filling the space under the song details: a dense recorded-audio
// look, one thin spike per pixel column around a centre line, with two loud swells that taper to a
// point at both ends. The shape is seeded from the title, so it never changes between refreshes.
function soundwave(c, x, y, w, h, seed) {
  if (h < 60) return;
  let r = 2166136261;
  for (const ch of seed) r = Math.imul(r ^ ch.codePointAt(0), 16777619);
  const rnd = () => ((r = Math.imul(r ^ (r >>> 15), 2246822507) ^ Math.imul(r ^ (r >>> 13), 3266489909)) >>> 0) / 4294967296;
  const mid = y + h / 2, half = h / 2;
  // Two swells at seeded spots, plus a quieter bed between them.
  const p1 = 0.27 + 0.08 * rnd(), p2 = 0.66 + 0.08 * rnd(), s1 = 0.12 + 0.04 * rnd(), s2 = 0.11 + 0.04 * rnd();
  const g = (t, p, sd) => Math.exp(-((t - p) ** 2) / (2 * sd * sd));
  let slowA = 0.5, slowB = 0.5;
  for (let i = 0; i < w; i++) {
    const t = (i + 0.5) / w;
    const taper = Math.min(1, Math.sin(Math.PI * t) * 1.6);
    const env = taper * (0.18 + 0.82 * Math.max(g(t, p1, s1), 0.95 * g(t, p2, s2), 0.35 * g(t, 0.5, 0.25)));
    slowA += (rnd() - 0.5) * 0.25; slowA = Math.min(1, Math.max(0.35, slowA));
    slowB += (rnd() - 0.5) * 0.25; slowB = Math.min(1, Math.max(0.35, slowB));
    const spike = (s) => { const q = rnd(); return s * (q > 0.92 ? 1 : 0.5 + 0.45 * q * q); };
    const up = Math.max(1, Math.round(half * env * spike(slowA))), dn = Math.max(1, Math.round(half * env * spike(slowB)));
    c.rect(x + i, Math.round(mid - up), 1, up + dn, 0);
  }
}
// Index of the lyric line being sung (synced lyrics), or a rough guess from how far into the song it is.
export function lyricLine(lyr, pos, duration) {
  if (!lyr?.lines?.length || pos == null) return -1;
  if (lyr.synced) { let i = -1; for (let k = 0; k < lyr.lines.length; k++) if (lyr.lines[k].t <= pos) i = k; return i; }
  return duration ? Math.floor((pos / duration) * lyr.lines.length) : -1;
}

// Spotify's mark: a filled circle with three arcs that shorten and thin towards the bottom.
function spotifyLogo(c, cx, cy, R) {
  c.circle(cx, cy, R, 0);
  [[-0.30, 0.62, 0.17], [0.02, 0.54, 0.14], [0.31, 0.45, 0.11]].forEach(([dy, half, th], k) => {
    const a = half * R, b = 0.16 * R, w = th * R, y0 = cy + dy * R, pts = [];
    for (let i = 0; i <= 16; i++) { const u = -1 + (2 * i) / 16; pts.push([cx + u * a + (k === 0 ? -0.02 * R : 0), y0 - b * (1 - u * u) + 0.04 * R * u]); }
    c.polyline(pts, w, 255);
    for (const [px, py] of [pts[0], pts[16]]) c.circle(px, py, w / 2, 255);
  });
}

export function renderNowPlaying(font, { track, art, tz, now, bat, lyr, pos }) {
  const c = new Canvas(W, H, font);
  if (track.source === "Spotify") { // the Spotify mark stands in for the page title (Jason)
    spotifyLogo(c, M + 40, 92, 40);
    c.text(`${dateIn(now, tz)} · ${timeIn(now.getTime() / 1000, tz)}`, W - M, 104, "r30", 51, "right");
    c.rect(M, 150, W - 2 * M, 7);
  } else header(c, "Now playing", now, tz, "b44");
  const nowSec = now.getTime() / 1000;
  const status = track.source === "set by hand" && track.at ? `Set ${ago(nowSec - track.at)}`
    : track.playing === false && track.at ? `Last played ${ago(nowSec - track.at)}` : track.playing === false ? "Paused" : "";
  const footer = () => { c.text(track.source === "sample" ? "Sample track. Connect ListenBrainz or set it from your phone." : `From ${track.source}`, M, H - 34, "r22", GRAY); battery(c, bat); return c; };
  if (lyr?.lines?.some((l) => l.s) || lyr?.instrumental) {
    // With lyrics: a large cover on the left, the song beside it, and two columns of lyrics below.
    const S = NP_S, ax = M, ay = 190, rx = M + S + 40, rw = W - M - rx;
    if (art) { c.image(art.gray, art.w, art.h, ax, ay, S, S); c.box(ax - 3, ay - 3, S + 6, S + 6, 3); }
    else { c.rect(ax, ay, S, S, 238); c.box(ax, ay, S, S, 3); c.circle(ax + S / 2, ay + S / 2, 130, 0); c.circle(ax + S / 2, ay + S / 2, 34, 238); }
    // bigger title, artist and album (Jason): the largest set of sizes that still leaves room for the soundwave
    const LH = { b110: 112, b64: 70, b44: 52, r36: 48, r30: 42, r26: 38 }, ASC = { b110: 86, b64: 52, b44: 40 };
    const fits = (k, n) => { const ls = c.wrap(track.title, k, rw, 9); return ls.length <= n && ls.every((l) => c.measure(l, k) <= rw); };
    const sets = [["b110", 2, "b64", "r36"], ["b64", 3, "b64", "r36"], ["b64", 4, "b44", "r30"], ["b44", 4, "b44", "r26"]];
    const layout = ([tk, tn, ak, bk]) => {
      let y = ay + ASC[tk] + (Math.min(c.wrap(track.title, tk, rw, tn).length, tn) - 1) * LH[tk] + LH[ak] + 6;
      y += c.wrap(track.artist, ak, rw, 2).length * (LH[ak] + 4) + 6;
      if (track.album) y += c.wrap(track.album, bk, rw, 2).length * LH[bk];
      return y;
    };
    const set = sets.find((st) => fits(st[0], st[1]) && ay + S - 50 - (layout(st) + 10) >= 150) || sets[sets.length - 1];
    const [tKey, tMax, aKey, bKey] = set, tl = c.wrap(track.title, tKey, rw, tMax);
    let y = ay + ASC[tKey];
    tl.forEach((l, i) => c.text(l, rx, y + i * LH[tKey], tKey)); y += (tl.length - 1) * LH[tKey] + LH[aKey] + 6;
    for (const l of c.wrap(track.artist, aKey, rw, 2)) { c.text(l, rx, y, aKey); y += LH[aKey] + 4; }
    y += 6;
    for (const l of track.album ? c.wrap(track.album, bKey, rw, 2) : []) { c.text(l, rx, y, bKey, GRAY); y += LH[bKey]; }
    const room = ay + S - 50 - (y + 10), waveH = Math.max(0, Math.round(Math.min(room, 400) * 2 / 3)); // two thirds as tall as before (Jason)
    soundwave(c, rx, ay + S - 50 - waveH, rw, waveH, track.title || "");
    if (status) c.text(status, rx, Math.max(y + 10, ay + S - 6), "b26");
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
  c.text(c.wrap(track.artist, "b44", W - 2 * M, 1)[0] || "", M, y + 6, "b44"); y += 62;
  const album = track.album && c.wrap(track.album, "r30", W - 2 * M, 1)[0];
  if (album) { c.text(album, M, y, "r30", GRAY); y += 44; }
  if (status) { y += 14; c.text(status, M, y, "b30"); }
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

// ---------- inbox: what needs Jason today, as Instinct sees it ----------
const dayKey = (ms, tz) => new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms));
function whenLabel(it, now, tz) {
  if (!it.at) return "";
  const d = dayKey(it.at, tz), today = dayKey(now.getTime(), tz), tomorrow = dayKey(now.getTime() + 864e5, tz);
  if (d === today) return it.allDay ? "Today" : timeIn(it.at / 1000, tz);
  if (d === tomorrow) return "Tomorrow";
  if (d < today) return "Overdue";
  return dateIn(new Date(it.at), tz);
}

export function renderInbox(font, { data, tz, now, bat }) {
  const c = new Canvas(W, H, font);
  header(c, "Inbox", now, tz);
  const nowMs = now.getTime(), items = data?.items;
  if (!items) {
    c.text("Waiting for Instinct.", M, 300, "b44");
    c.text("Instinct fills this page with what needs you today.", M, 360, "r30", GRAY);
    battery(c, bat); return c;
  }
  // Top half: what needs you. Bottom half: what got done and FYI (Jason, 2026-12-04).
  const todo = items.filter((x) => x.status !== "done" && x.status !== "fyi");
  const later = items.filter((x) => x.status === "done" || x.status === "fyi");
  const MID = 900, colX = M + 250, colW = W - M - colX;
  c.hits = []; // X boxes the Kindle can tap to clear an item

  const urgent = todo.filter((x) => x.urgent).length;
  c.text(todo.length ? `Needs you · ${todo.length}` : "Needs you", M, 222, "b36");
  if (urgent) { const t = `${urgent} urgent`, w = c.measure(t, "b26") + 24; c.rect(W - M - w, 192, w, 40); c.text(t, W - M - 12, 222, "b26", 255, "right"); }
  let y = 250, shown = 0;
  if (!todo.length) c.text("Nothing needs you right now.", M, 300, "r36", GRAY);
  for (const it of todo) {
    const lines = c.wrap(it.title, "b36", colW, 2);
    const meta = [it.from, it.note].filter(Boolean).join(" · ");
    const metaLine = meta ? c.wrap(meta, "r26", colW, 1)[0] : "";
    const wl = whenLabel(it, now, tz), x0 = M + (it.urgent ? 24 : 0);
    const hgt = Math.max(24 + lines.length * 46 + (metaLine ? 38 : 0), wl && it.source ? 92 : 0) + 22;
    if (y + hgt > MID - 50) break;
    if (it.urgent) c.rect(M, y + 10, 8, hgt - 30, 0);
    const lw = colX - x0 - 92; // left column, leaving room for the X
    if (wl) c.text(wl, x0, y + 42, c.fit(wl, wl === "Overdue" ? ["b30", "b26"] : ["b36", "b30", "b26"], lw));
    if (it.source) c.text(c.wrap(it.source, "r22", lw, 1)[0], x0, y + (wl ? 76 : 42), "r22", GRAY);
    // a small X between the source and the item: tap it on the Kindle to move the item to Done
    const bx = colX - 70, by = y + 12, bs = 38;
    c.line(bx + 10, by + 10, bx + bs - 10, by + bs - 10, 3, GRAY); c.line(bx + bs - 10, by + 10, bx + 10, by + bs - 10, 3, GRAY); // same gray as the source
    if (it.id) c.hits.push({ id: it.id, x0: bx - 30, x1: colX - 4, y0: y, y1: y + hgt - 12 });
    lines.forEach((l, i) => c.text(l, colX, y + 42 + i * 46, "b36"));
    if (metaLine) c.text(metaLine, colX, y + 42 + lines.length * 46 - 4, "r26", 51);
    y += hgt; shown++;
    c.rect(M, y - 12, W - 2 * M, 2, LIGHT);
  }
  if (shown < todo.length) c.text(`+ ${todo.length - shown} more`, M, y + 30, "b30", GRAY);

  // bottom half: done (struck through, gray) and FYI, one line each
  const nDone = later.filter((x) => x.status === "done").length, nFyi = later.length - nDone;
  c.rect(M, MID, W - 2 * M, 5);
  c.text([nDone && `Done · ${nDone}`, nFyi && `FYI · ${nFyi}`].filter(Boolean).join("   ") || "Done and FYI", M, MID + 62, "b36");
  y = MID + 90; shown = 0;
  if (!later.length) c.text("Nothing yet.", M, MID + 140, "r36", GRAY);
  const ordered = [...later.filter((x) => x.status === "fyi"), ...later.filter((x) => x.status === "done")];
  for (const it of ordered) {
    const done = it.status === "done", hgt = 64;
    if (y + hgt > H - 76) break;
    const tag = done ? "Done" : "FYI";
    c.text(tag, M, y + 34, "b26", done ? GRAY : 0);
    if (it.source) c.text(c.wrap(it.source, "r22", colX - M - 90, 1)[0], M + 80, y + 34, "r22", GRAY);
    const txt = c.wrap([it.title, it.note || it.from].filter(Boolean).join(" · "), "r30", colW, 1)[0];
    c.text(txt, colX, y + 36, "r30", done ? GRAY : 0);
    if (done) c.rect(colX, y + 24, Math.min(c.measure(c.wrap(it.title, "r30", colW, 1)[0], "r30"), colW), 2, GRAY);
    y += hgt; shown++;
    c.rect(M, y - 8, W - 2 * M, 2, LIGHT);
  }
  if (shown < ordered.length) c.text(`+ ${ordered.length - shown} more`, M, y + 30, "b26", GRAY);

  const stamp = (t) => (nowMs - t > 24 * 3600e3 ? `not updated since ${dateIn(new Date(t), tz)} ${timeIn(t / 1000, tz)}` : `updated ${timeIn(t / 1000, tz)}`);
  const stale = data.at && nowMs - data.at > 24 * 3600e3;
  const foot = [data.at ? `Instinct ${stamp(data.at)}` : "Instinct: nothing yet", data.claudeAt ? `Claude ${stamp(data.claudeAt)}` : ""].filter(Boolean).join(" · ");
  c.text(foot, M, H - 34, "r22", stale ? 0 : GRAY);
  battery(c, bat);
  return c;
}
