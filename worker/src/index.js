// kindle-dash Worker: serves one live PNG for the Kindle and lets you switch what it shows.
//
//   GET /kindle.png            the page the Kindle shows (ETag + If-None-Match -> 304 when unchanged)
//   GET /page/<name>.png       any page, without switching (for previews)
//   GET /show?page=<name>&key=<SHOW_KEY>   switch the Kindle's page   (&tz=Area/City sets the clock's time zone)
//   GET /pages                 JSON: pages and what is showing now
//   GET /                      a small phone-friendly control page
//
// Every request goes to one Durable Object, which keeps the chosen page and caches rendered
// images in memory, so a page is drawn at most once a minute however often the Kindle asks.
import { DurableObject } from "cloudflare:workers";
import fontBin from "./font.bin";
import { loadFont } from "./canvas.js";
import { renderHome, renderChart, renderMessage } from "./pages.js";
import { TICKERS, tickerById, quote, daily } from "./data.js";
import { controlPage } from "./control.js";

const font = loadFont(fontBin);
const STATIC = { news: "samples/news.png", nowplaying: "samples/nowplaying.png", agents: "samples/agents.png", dashboard: "samples/dashboard.png" };
export const PAGES = [
  { name: "home", label: "Clock + quotes", live: true },
  ...TICKERS.map((t) => ({ name: t.id, label: `${t.name} chart`, live: true })),
  ...Object.keys(STATIC).map((n) => ({ name: n, label: n[0].toUpperCase() + n.slice(1), live: false })),
];
const isRepoPng = (p) => /^(charts|samples)\/[\w.-]+\.png$/.test(p);
const validPage = (p) => PAGES.some((x) => x.name === p) || isRepoPng(p);
const validTz = (tz) => { try { new Intl.DateTimeFormat("en", { timeZone: tz }); return true; } catch { return false; } };

export default {
  async fetch(request, env) {
    const stub = env.DASH.get(env.DASH.idFromName("main"));
    return stub.fetch(request);
  },
};

export class Dash extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.env = env;
    this.renders = new Map(); // page -> {key, etag, png}
    this.raw = new Map();     // repo path -> {t, etag, png}
    ctx.blockConcurrencyWhile(async () => {
      this.state = (await ctx.storage.get("state")) || {};
      this.state.page ||= env.DEFAULT_PAGE || "home";
      this.state.tz ||= env.TZ || "Asia/Seoul";
    });
  }

  async fetch(request) {
    const url = new URL(request.url), path = url.pathname;
    try {
      if (path === "/kindle.png" || path === "/current.png") return await this.image(this.state.page, request);
      const m = path.match(/^\/page\/(.+)\.png$/);
      if (m) {
        const name = decodeURIComponent(m[1]);
        return validPage(name) ? await this.image(name, request) : text(`unknown page ${name}`, 404);
      }
      if (path === "/show") return await this.show(url, request);
      if (path === "/pages") return json({ showing: this.state.page, tz: this.state.tz, pages: PAGES });
      if (path === "/") return new Response(controlPage(), { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
      return text("not found", 404);
    } catch (e) {
      console.error(e.stack || e);
      return text(`error: ${e.message}`, 502); // the Kindle keeps its last image on errors
    }
  }

  async show(url, request) {
    const key = url.searchParams.get("key") || (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
    if (!this.env.SHOW_KEY) return text("SHOW_KEY isn't set on the Worker yet", 503);
    if (!safeEqual(key, this.env.SHOW_KEY)) return text("wrong key", 403);
    const page = url.searchParams.get("page"), tz = url.searchParams.get("tz");
    if (page && !validPage(page)) return text(`unknown page ${page}`, 400);
    if (tz && !validTz(tz)) return text(`unknown time zone ${tz}`, 400);
    if (page) this.state.page = page;
    if (tz) this.state.tz = tz;
    await this.ctx.storage.put("state", this.state);
    return json({ ok: true, showing: this.state.page, tz: this.state.tz });
  }

  async image(page, request) {
    const r = isRepoPng(page) || STATIC[page] ? await this.repoPng(STATIC[page] || page) : await this.live(page);
    const headers = { "content-type": "image/png", etag: r.etag, "cache-control": "no-store", "x-page": page };
    const inm = request.headers.get("if-none-match");
    if (inm && inm.split(/\s*,\s*/).includes(r.etag)) return new Response(null, { status: 304, headers });
    return new Response(r.png, { headers });
  }

  // Live pages: fetch data (cached a minute or two), build a key from what would be drawn,
  // and only draw when that key changes.
  async live(page) {
    const tz = this.state.tz, now = new Date();
    const minute = Math.floor(now.getTime() / 60000);
    let key, draw;
    if (page === "home") {
      const quotes = await Promise.all(TICKERS.map((t) => quote(this.env, t)));
      key = JSON.stringify([page, tz, minute, quotes.map((q) => [q.price, q.prev, q.open, q.asof, q.spark.length, q.spark.at(-1)])]);
      draw = () => renderHome(font, { quotes, tz, now });
    } else {
      const t = tickerById(page);
      const d = await daily(this.env, t);
      const last = d.bars.at(-1);
      key = JSON.stringify([page, tz, minute, d.asof, d.bars.length, last]);
      draw = () => renderChart(font, { d, tz, now });
    }
    const hit = this.renders.get(page);
    if (hit && hit.key === key) return hit;
    let canvas;
    try { canvas = draw(); } catch (e) { console.error(e.stack || e); canvas = renderMessage(font, "Couldn't draw this page", [String(e.message).slice(0, 70)]); }
    const png = await canvas.png();
    const r = { key, png, etag: `"${hash(key)}"` };
    this.renders.set(page, r);
    return r;
  }

  // Images already in the repo (charts/, samples/), re-checked at most once a minute.
  async repoPng(path) {
    const hit = this.raw.get(path);
    if (hit && Date.now() - hit.t < 60_000) return hit;
    const res = await fetch(`https://raw.githubusercontent.com/${this.env.REPO}/main/${path}`);
    if (!res.ok) { if (hit) return hit; throw new Error(`${path}: HTTP ${res.status}`); }
    const png = new Uint8Array(await res.arrayBuffer());
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-1", png));
    const r = { t: Date.now(), png, etag: `"${[...digest.slice(0, 10)].map((b) => b.toString(16).padStart(2, "0")).join("")}"` };
    this.raw.set(path, r);
    return r;
  }
}

function hash(s) { // FNV-1a, 2 rounds -> 16 hex chars
  let a = 0x811c9dc5, b = 0x01000193 ^ s.length;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 0x01000193); b = Math.imul(b ^ c, 0x5bd1e995); }
  return (a >>> 0).toString(16).padStart(8, "0") + (b >>> 0).toString(16).padStart(8, "0");
}
function safeEqual(a, b) {
  a = String(a || ""); b = String(b);
  let d = a.length ^ b.length;
  for (let i = 0; i < b.length; i++) d |= (a.charCodeAt(i) || 0) ^ b.charCodeAt(i);
  return d === 0;
}
const text = (s, status = 200) => new Response(s + "\n", { status, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
const json = (o, status = 200) => new Response(JSON.stringify(o, null, 2), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
