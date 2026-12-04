// Renders every live page from the repo's data/*.json into test/out/ and prints render times.
// Run from worker/: node test/render-local.mjs
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { loadFont } from "../src/canvas.js";
import { renderHome, renderChart } from "../src/pages.js";
import { TICKERS } from "../src/data.js";

const font = loadFont(readFileSync(new URL("../src/font.bin", import.meta.url)));
const data = Object.fromEntries(TICKERS.map((t) => [t.id, JSON.parse(readFileSync(new URL(`../../data/${t.id}.json`, import.meta.url)))]));
mkdirSync(new URL("./out/", import.meta.url), { recursive: true });
const now = new Date(), tz = process.env.TZ_NAME || "Asia/Seoul";

async function out(name, fn) {
  let best = Infinity, png;
  for (let i = 0; i < 5; i++) { const t0 = performance.now(); const c = fn(); const t1 = performance.now(); png = await c.png(); const t2 = performance.now(); best = Math.min(best, t2 - t0); if (i === 4) console.log(`${name}: draw ${(t1 - t0).toFixed(1)} ms, png ${(t2 - t1).toFixed(1)} ms, ${(png.length / 1024).toFixed(0)} KB`); }
  writeFileSync(new URL(`./out/${name}.png`, import.meta.url), png);
}
const quotes = TICKERS.map((t) => { const b = data[t.id].bars; return { ...t, price: b.at(-1)[4], prev: b.at(-2)[4], open: t.id === "IXIC", spark: b.slice(-30).map((x) => x[4]), sparkLabel: "30 days", asof: data[t.id].asof, live: true }; });
await out("home", () => renderHome(font, { quotes, tz, now }));
for (const t of TICKERS) await out(t.id, () => renderChart(font, { d: { ...t, bars: data[t.id].bars, asof: data[t.id].asof, live: true }, tz, now }));
