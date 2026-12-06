// kindle-dash Worker: serves one live PNG for the Kindle and lets you switch what it shows.
//
//   GET /kindle.png            the page the Kindle shows (ETag + If-None-Match -> 304 when unchanged).
//                              The Kindle adds ?bat=<0-100>&chg=<0|1> so pages can show its battery.
//   GET /page/<name>.png       any page, without switching (for previews)
//   GET /show?page=<name>&key=<SHOW_KEY>   switch the Kindle's page; page=next / page=prev step through
//                              the four main pages (the Kindle's swipe uses this). &tz=Area/City sets the clock.
//                              &light=0-24 sets the Kindle's front light (sent back to it in the x-light header).
//   GET|POST /nowplaying?key=…&title=…&artist=…&album=…   set the track by hand (when Last.fm isn't set up)
//   GET /tap?key=…&x=…&y=…   a tap on the Kindle at screen pixel x,y: on Markets, a range tab
//                              (1D/1W/1M/6M/1Y) or a stock (opens its chart); on a chart, back to Markets
//   GET /spotify/login?key=…  sign in to Spotify once, for live Now playing (needs SPOTIFY_CLIENT_ID/SECRET)
//   POST /instinct?key=<INSTINCT_KEY>  body {"stocks":[…],"headlines":[…],"inbox":[…]}   Instinct sets the Markets
//                              tiles, the News headlines and the Inbox (see instinct.js). GET /instinct.json?key=… shows what it sent.
//   POST /art, GET /art.json, GET /art/<id>.png, DELETE /art/<id>   (all ?key=…) the Sleep page's
//                              pictures, sent from the phone page and kept private (see art.js)
//   GET /pages                 JSON: pages and what is showing now
//   GET /                      a small phone-friendly control page
//
// Every request goes to one Durable Object, which keeps the chosen page and caches rendered
// images in memory, so a page is drawn at most once a minute however often the Kindle asks.
import { DurableObject } from "cloudflare:workers";
import fontBin from "./font.bin";
import hangulBin from "./hangul.bin";
import { loadFont } from "./canvas.js";
import { homeHit, HOME_RANGES, lyricLine, lyricSection, renderHome, renderChart, renderMessage, renderNews, renderNowPlaying, renderInbox } from "./pages.js";
import { TICKERS, tickerById, quote, daily, timeIn } from "./data.js";
import { claudeInbox, headlines, nowPlaying, cover, lyrics, DEFAULT_FEEDS } from "./feeds.js";
import { controlPage } from "./control.js";
import { parseFeed, applyFeed, freshHeadlines, instinctForm, translateFeed } from "./instinct.js";
import { spotifyReady, loginUrl, finishLogin, spotifyNow } from "./spotify.js";
import { artProblem, artName, validArtId, newArtId, ART_MAX_ITEMS } from "./art.js";

const font = loadFont(fontBin, hangulBin);
// The four main pages, in swipe order. Charts and repo images still work by name, just not in the picker.
export const PAGES = [
  { name: "home", label: "Markets", sub: "Clock and live quotes" },
  { name: "news", label: "News", sub: "Live headlines" },
  { name: "nowplaying", label: "Now playing", sub: "Track and cover" },
  // Still named "agents" so the Kindle's SWIPE_PAGES and saved copies keep working; /page/inbox.png works too.
  { name: "agents", label: "Inbox", sub: "What needs you today" },
];
const EXTRA = TICKERS.map((t) => t.id).concat(["dashboard"]);
const STATIC = { dashboard: "samples/dashboard.png" };
const isRepoPng = (p) => /^(charts|samples)\/[\w.-]+\.png$/.test(p);
const LIGHT_MAX = 24; // the Kindle's front light scale (powerd flIntensity)
const ALIAS = { inbox: "agents" };
const pageName = (p) => ALIAS[p] || p;
const validPage = (p) => PAGES.some((x) => x.name === p) || EXTRA.includes(p) || isRepoPng(p);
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
      // The deploy's TZ applies until a time zone is picked on the phone page.
      if (!this.state.tzChosen) this.state.tz = env.TZ || "Africa/Juba";
    });
  }

  async fetch(request) {
    const url = new URL(request.url), path = url.pathname;
    try {
      if (path === "/kindle.png" || path === "/current.png") {
        const bat = url.searchParams.get("bat");
        if (bat != null && bat !== "" && !isNaN(+bat)) this.bat = { level: +bat, charging: url.searchParams.get("chg") === "1", t: Date.now() };
        const ip = url.searchParams.get("ip");
        if (ip && /^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) this.kindleIp = ip;
        const fl = url.searchParams.get("fl"); // the front light level the Kindle has now
        if (fl != null && /^\d{1,2}$/.test(fl)) this.kindleLight = +fl;
        this.lastSeen = Date.now();
        const res = await this.image(this.state.page, request);
        // The front light picked on the phone; the Kindle sets it when this number changes.
        if (this.state.light != null) res.headers.set("x-light", String(this.state.light));
        // The Sleep pictures' version; the Kindle fetches the list when this changes.
        if (this.state.artVer) res.headers.set("x-art", String(this.state.artVer));
        return res;
      }
      const m = path.match(/^\/page\/(.+)\.png$/);
      if (m) {
        const name = pageName(decodeURIComponent(m[1]));
        return validPage(name) ? await this.image(name, request) : text(`unknown page ${name}`, 404);
      }
      if (path === "/show") return await this.show(url, request);
      if (path === "/nowplaying") return await this.setTrack(url, request);
      if (path === "/instinct") return await this.setInstinct(url, request);
      if (path === "/instinct.json") { const denied = this.authError(url, request, this.env.INSTINCT_KEY); return denied || json({ ...(this.state.instinct || {}), cleared: this.state.cleared || {} }); } // holds inbox items: key needed
      if (path === "/tap") return await this.tap(url, request);
      if (path === "/art" || path === "/art.json" || path.startsWith("/art/")) return await this.art(url, request, path);
      if (path === "/spotify/login") return await this.spotifyLogin(url, request);
      if (path === "/spotify/callback") return await this.spotifyCallback(url);
      if (path === "/pages") {
        // Ages (ms) rather than times, so the phone's own clock doesn't matter.
        const now = Date.now();
        return json({ showing: this.state.page, tz: this.clockTz(), pages: PAGES,
          battery: this.bat ? { level: this.bat.level, charging: this.bat.charging, age: now - this.bat.t } : null,
          light: { want: this.state.light ?? null, now: this.kindleLight ?? null, max: LIGHT_MAX },
          ip: this.kindleIp || null, lastSeen: this.lastSeen || null, seenAge: this.lastSeen ? now - this.lastSeen : null });
      }
      if (path === "/") return new Response(controlPage(), { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
      return text("not found", 404);
    } catch (e) {
      console.error(e.stack || e);
      return text(`error: ${e.message}`, 502); // the Kindle keeps its last image on errors
    }
  }

  authError(url, request, extraKey, formKey) {
    const key = formKey || url.searchParams.get("key") || (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
    if (!this.env.SHOW_KEY && !extraKey) return text("SHOW_KEY isn't set on the Worker yet", 503);
    if (!(extraKey && safeEqual(key, extraKey)) && !(this.env.SHOW_KEY && safeEqual(key, this.env.SHOW_KEY))) return text("wrong key", 403);
    return null;
  }

  // Instinct's feed. Its own key (INSTINCT_KEY) can only do this; SHOW_KEY works too.
  async setInstinct(url, request) {
    const html = (msg, status = 200) => new Response(instinctForm(msg), { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
    let raw = null, formKey = null, isForm = false;
    if (request.method === "POST") {
      // JSON body (any content type, so a bare `curl -d '{…}'` works), or the form below (urlencoded or multipart)
      if (/multipart\/form-data/.test(request.headers.get("content-type") || "")) { const f = await request.formData(); raw = f.get("data"); formKey = f.get("key"); isForm = true; }
      else {
        raw = await request.text();
        if (!/^\s*[{[]/.test(raw)) { const f = new URLSearchParams(raw); raw = f.get("data"); formKey = f.get("key"); isForm = true; }
      }
    } else raw = url.searchParams.get("data");
    if (raw == null || raw === "") return request.method === "GET" ? html() : text("send JSON in the body", 400);
    const denied = this.authError(url, request, this.env.INSTINCT_KEY, formKey);
    if (denied) return isForm ? html("Wrong key.", 403) : denied;
    let upd;
    try { upd = parseFeed(JSON.parse(raw)); } catch (e) { return isForm ? html(`Not saved: ${e.message}`, 400) : text(`not saved: ${e.message}`, 400); }
    upd = await translateFeed(this.env, upd); // Korean outside the lyrics becomes English (Jason)
    this.state.instinct = applyFeed(this.state.instinct, upd);
    await this.ctx.storage.put("state", this.state);
    const i = this.state.instinct, summary = { ok: true, stocks: i.stocks?.map((s) => s.name) || null, headlines: i.headlines?.length || 0, inbox: i.inbox ? i.inbox.length : null };
    return isForm ? html(`Saved: ${summary.stocks ? summary.stocks.join(", ") : "built-in stocks"}; ${summary.headlines} headlines; ${summary.inbox ?? "no"} inbox items.`) : json(summary);
  }

  async show(url, request) {
    const denied = this.authError(url, request); if (denied) return denied;
    let page = url.searchParams.get("page"); if (page) page = pageName(page); const tz = url.searchParams.get("tz");
    const light = url.searchParams.get("light");
    if (light != null && !(/^\d{1,2}$/.test(light) && +light <= LIGHT_MAX)) return text(`light is 0-${LIGHT_MAX}`, 400);
    if (page === "next" || page === "prev") {
      const i = PAGES.findIndex((p) => p.name === this.state.page), n = PAGES.length;
      page = PAGES[i < 0 ? 0 : (i + (page === "next" ? 1 : n - 1)) % n].name;
    }
    if (page && !validPage(page)) return text(`unknown page ${page}`, 400);
    if (tz && !validTz(tz)) return text(`unknown time zone ${tz}`, 400);
    if (page) this.state.page = page;
    if (tz) { this.state.tz = tz; this.state.tzChosen = true; }
    if (light != null) this.state.light = +light;
    await this.ctx.storage.put("state", this.state);
    return json({ ok: true, showing: this.state.page, tz: this.state.tz, light: this.state.light ?? null });
  }

  // Sleep-page pictures (art.js). Bytes live under "art:<id>", the list in state.art.
  async art(url, request, path) {
    const denied = this.authError(url, request); if (denied) return denied;
    const list = (this.state.art ||= []);
    const view = () => json({ ver: this.state.artVer || 0, items: list });
    if (path === "/art.json" && request.method === "GET") return view();
    if (path === "/art" && request.method === "POST") {
      if (list.length >= ART_MAX_ITEMS) return text(`already ${ART_MAX_ITEMS} pictures; delete one first`, 400);
      const b = new Uint8Array(await request.arrayBuffer());
      const why = artProblem(b); if (why) return text(`not saved: ${why}`, 400);
      const id = newArtId();
      await this.ctx.storage.put(`art:${id}`, b);
      list.push({ id, name: artName(url.searchParams.get("name")), size: b.length, at: Date.now() });
      this.state.artVer = Date.now();
      await this.ctx.storage.put("state", this.state);
      return view();
    }
    const m = path.match(/^\/art\/([0-9a-f]+)(\.png)?$/), id = m && m[1];
    if (!validArtId(id) || !list.some((x) => x.id === id)) return text("no such picture", 404);
    if (request.method === "GET" && m[2]) {
      const b = await this.ctx.storage.get(`art:${id}`);
      return b ? new Response(b, { headers: { "content-type": "image/png", "cache-control": "private, max-age=86400" } }) : text("no such picture", 404);
    }
    if (request.method === "DELETE" || (request.method === "POST" && url.searchParams.get("delete") === "1")) {
      await this.ctx.storage.delete(`art:${id}`);
      this.state.art = list.filter((x) => x.id !== id);
      this.state.artVer = Date.now();
      await this.ctx.storage.put("state", this.state);
      return json({ ver: this.state.artVer, items: this.state.art });
    }
    return text("method not allowed", 405);
  }

  async setTrack(url, request) {
    const denied = this.authError(url, request); if (denied) return denied;
    const q = request.method === "POST" ? await request.json().catch(() => ({})) : Object.fromEntries(url.searchParams);
    if (q.clear) { delete this.state.track; }
    else {
      if (!q.title) return text("title is required (or clear=1)", 400);
      this.state.track = { title: String(q.title).slice(0, 120), artist: String(q.artist || "").slice(0, 120), album: String(q.album || "").slice(0, 120),
        art: /^https:\/\//.test(q.art || "") ? q.art : "", playing: q.playing !== "0" && q.playing !== false, at: Math.floor(Date.now() / 1000) };
    }
    await this.ctx.storage.put("state", this.state);
    return json({ ok: true, track: this.state.track || null });
  }

  async tap(url, request) {
    const denied = this.authError(url, request); if (denied) return denied;
    const x = +url.searchParams.get("x"), y = +url.searchParams.get("y"), page = this.state.page;
    let changed = false;
    if (page === "home") {
      const hit = homeHit(x, y), picks = this.state.instinct?.stocks?.length ? this.state.instinct.stocks : null;
      if (hit?.range && hit.range !== (this.state.range || "1D")) { this.state.range = hit.range; changed = true; }
      else if (hit?.tile != null) {
        const sym = picks ? picks[hit.tile]?.symbol : TICKERS[hit.tile]?.yahoo;
        const t = TICKERS.find((k) => k.yahoo === sym || k.id === sym); // charts exist for the four main tickers
        if (t) { this.state.page = t.id; changed = true; }
      }
    } else if (tickerById(page)) { this.state.page = "home"; changed = true; }
    else if (page === "agents") {
      // The X on a "Needs you" row: that item moves to Done (and leaves the page 24 h later).
      const r = this.renders.get("agents") || await this.live("agents");
      const box = (r.hits || []).find((b) => x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1);
      if (box) { (this.state.cleared ||= {})[box.id] = Date.now(); changed = true; }
    }
    if (changed) await this.ctx.storage.put("state", this.state);
    return json({ ok: true, changed, showing: this.state.page, range: this.state.range || "1D" });
  }

  // Inbox bookkeeping, by title: items cleared with the X count as done, and done items
  // (cleared, or sent as done) drop off 24 h after they were first seen done. Kept 30 days, so a resent item stays cleared.
  async inboxState(items) {
    const now = Date.now(), cleared = (this.state.cleared ||= {}), doneSeen = (this.state.doneSeen ||= {});
    let dirty = false;
    for (const m of [cleared, doneSeen]) for (const k in m) if (now - m[k] > 30 * 864e5) { delete m[k]; dirty = true; }
    const out = [];
    for (const it of items) {
      const id = inboxId(it.title);
      let x = { ...it, id };
      if (cleared[id] && x.status === "todo") x = { ...x, status: "done", note: "cleared on the Kindle" };
      if (x.status === "done") {
        if (!doneSeen[id]) { doneSeen[id] = cleared[id] || now; dirty = true; }
        if (now - doneSeen[id] > 24 * 3600e3) continue;
      }
      out.push(x);
    }
    if (dirty) await this.ctx.storage.put("state", this.state);
    return out;
  }

  // The deploy's time zone switches to TZ_AFTER at TZ_UNTIL (Juba until 18 Dec, then Seoul),
  // unless a time zone was picked on the phone page.
  clockTz() {
    const e = this.env;
    if (this.state.tzChosen || !e.TZ_UNTIL || !e.TZ_AFTER) return this.state.tz;
    return Date.now() >= Date.parse(e.TZ_UNTIL) ? e.TZ_AFTER : this.state.tz;
  }

  async spotifyLogin(url, request) {
    const denied = this.authError(url, request); if (denied) return denied;
    if (!spotifyReady(this.env)) return text("Add SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET as repo secrets and redeploy first.", 503);
    this.spotifyState = crypto.randomUUID();
    return Response.redirect(loginUrl(this.env, url, this.spotifyState), 302);
  }

  async spotifyCallback(url) {
    if (!this.spotifyState || url.searchParams.get("state") !== this.spotifyState) return text("This sign-in link expired. Open /spotify/login?key=… again.", 400);
    this.spotifyState = null;
    if (url.searchParams.get("error")) return text(`Spotify said: ${url.searchParams.get("error")}`, 400);
    await finishLogin(this.env, url, this.ctx.storage);
    return text("Spotify connected. Now playing will follow it within about 15 seconds.");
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
    const tz = this.clockTz(), now = new Date();
    const minute = Math.floor(now.getTime() / 60000);
    // Battery older than 30 minutes is probably from before a restart; leave it off rather than show a stale number.
    const bat = this.bat && Date.now() - this.bat.t < 30 * 60000 ? { ...this.bat, ip: this.kindleIp } : null;
    const batKey = bat ? [bat.level, bat.charging, bat.ip] : null;
    let key, draw;
    const inst = this.state.instinct || {};
    if (page === "home") {
      const picks = inst.stocks?.length ? inst.stocks : null;
      const range = HOME_RANGES.includes(this.state.range) ? this.state.range : "1D";
      const quotes = picks ? await Promise.all(picks.map((s) => instinctQuote(this.env, s, inst.stocksAt, tz, range))) : await Promise.all(TICKERS.map((t) => quote(this.env, t, range)));
      const footer = picks ? `Stocks picked by Instinct${quotes.some((q) => q.live) ? " · live quotes from Yahoo Finance" : ""}` : null;
      key = JSON.stringify([page, tz, minute, batKey, footer, range, quotes.map((q) => [q.name, q.price, q.prev, q.open, q.asof, q.sparkLabel, q.spark.length, q.spark.at(-1)])]);
      draw = () => renderHome(font, { quotes, tz, now, bat, footer, range });
    } else if (page === "news") {
      const radar = freshHeadlines(inst);
      // Newest first (Jason's choice); undated items keep their order after the dated ones.
      const items = [...(radar || await headlines(this.env))].map((it, i) => [it, i]).sort(([a, i], [b, j]) => (b.at || 0) - (a.at || 0) || i - j).map(([it]) => it);
      const footer = radar ? `Instinct news radar · updated ${timeIn(inst.headlinesAt / 1000, tz)}`
        : `${(this.env.NEWS_FEEDS || DEFAULT_FEEDS).split(",").map((f) => f.split("|")[0]).join(", ")} · refreshes every 10 min`;
      key = JSON.stringify([page, tz, minute, batKey, footer, items.map((i) => [i.topic, i.source, i.title])]);
      draw = () => renderNews(font, { items, tz, now, footer, bat });
    } else if (page === "nowplaying") {
      // A track set by hand in the last 30 minutes wins, then Spotify itself, then ListenBrainz / Last.fm.
      const hand = this.state.track?.title && Date.now() / 1000 - (this.state.track.at || 0) < 1800;
      const sp = hand ? null : await spotifyNow(this.env, this.ctx.storage).catch((e) => { console.error(e.message); return null; });
      const track = sp || await nowPlaying(this.env, this.state.track);
      const [art, lyr] = await Promise.all([cover(track), lyrics(track)]);
      // Where the song is now: Spotify's position plus the time since it was read.
      const pos = track.progress != null ? track.progress + (track.playing ? Date.now() - track.fetchedAt : 0) : null;
      const { fetchedAt, progress, ...shown } = track;
      key = JSON.stringify([page, tz, minute, batKey, shown, !!art, lyr ? [lyr.lines.length, lyricSection(font, lyr, lyricLine(lyr, pos, track.duration))] : null]);
      draw = () => renderNowPlaying(font, { track, art, tz, now, bat, lyr, pos });
    } else if (page === "agents") {
      // Instinct's items first, then Claude's (data/inbox-claude.json in the repo, source "Claude").
      const cl = await claudeInbox(this.env);
      let mine = [];
      try { mine = cl.inbox.length ? parseFeed({ inbox: cl.inbox }).inbox.map((x) => ({ ...x, source: x.source || "Claude" })) : []; } catch (e) { console.error(e.message); }
      const items = await this.inboxState([...(inst.inbox || []), ...mine]);
      const data = inst.inbox || mine.length ? { items, at: inst.inboxAt || 0, claudeAt: mine.length ? cl.updated : 0 } : null;
      key = JSON.stringify([page, tz, minute, batKey, data]);
      draw = () => renderInbox(font, { data, tz, now, bat });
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
    const r = { key, png, etag: `"${hash(key)}"`, hits: canvas.hits || null };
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

// One Markets tile for a stock Instinct picked: its own numbers when it sent a price, else live from Yahoo.
async function instinctQuote(env, s, at, tz, range) {
  if (s.price != null) {
    return { name: s.name, symbol: s.symbol, dp: s.dp, price: s.price, prev: s.prev, open: false, spark: s.spark.length > 1 ? s.spark : [],
      sparkLabel: s.note || "", asof: `Instinct ${timeIn((at || Date.now()) / 1000, tz)}`, live: false, fromInstinct: true };
  }
  const known = TICKERS.find((t) => t.yahoo === s.symbol || t.id === s.symbol);
  const t = { id: known?.id || "", yahoo: s.symbol, name: s.name, symbol: s.symbol, dp: known?.dp ?? 2 };
  try {
    const q = await quote(env, t, range);
    if (!known && q.price >= 10000) q.dp = 0;
    return q;
  } catch (e) { return { ...t, price: null, spark: [], err: e.message }; }
}

const inboxId = (t) => String(t || "").toLowerCase().replace(/\s+/g, " ").trim().slice(0, 120);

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
