// News headlines (RSS) and what's playing (Last.fm or set by hand), plus album covers.
import { decodePng } from "./png.js";

const UA = "kindle-dash/1.0 (+https://github.com/jasonparkjiwon-hash/kindle-dash-images)";
const memo = new Map();
async function cached(key, ttlSec, fn) {
  const hit = memo.get(key), now = Date.now();
  if (hit && now - hit.t < ttlSec * 1000) return hit.v;
  try {
    const v = await fn(); memo.delete(key); memo.set(key, { t: now, v });
    if (memo.size > 30) memo.delete(memo.keys().next().value); // covers are ~230 KB each; keep the newest
    return v;
  }
  catch (e) { if (hit) return hit.v; throw e; }
}

// ---------- news ----------
export const DEFAULT_FEEDS = "BBC|https://feeds.bbci.co.uk/news/world/rss.xml,NPR|https://feeds.npr.org/1001/rss.xml";

const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", mdash: "—", ndash: "–", hellip: "…" };
function unescape(s) {
  return s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d))
    .replace(/&([a-z]+);/gi, (m, n) => ENT[n.toLowerCase()] ?? m)
    .replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
}
const tag = (xml, t) => { const m = xml.match(new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`, "i")); return m ? unescape(m[1]) : ""; };

export async function headlines(env, n = 15) {
  const feeds = (env.NEWS_FEEDS || DEFAULT_FEEDS).split(",").map((f) => f.split("|")).filter((f) => f[1]);
  const lists = await Promise.all(feeds.map(([source, url]) => cached(url, 600, async () => {
    const r = await fetch(url, { headers: { "User-Agent": UA } });
    if (!r.ok) throw new Error(`${source}: HTTP ${r.status}`);
    const xml = await r.text();
    return [...xml.matchAll(/<item[\s>][\s\S]*?<\/item>/gi)].slice(0, 15).map((m, i) => ({
      source, rank: i, title: tag(m[0], "title"), at: Date.parse(tag(m[0], "pubDate")) || 0,
    })).filter((x) => x.title);
  }).catch(() => [])));
  // Alternate between feeds in each feed's own order (their front-page ranking), skipping near-duplicates.
  const out = [], seen = new Set();
  for (let i = 0; out.length < n && i < 15; i++) for (const l of lists) {
    const it = l[i]; if (!it || out.length >= n) continue;
    const k = it.title.toLowerCase().replace(/[^a-z]/g, "").slice(0, 40);
    if (!seen.has(k)) { seen.add(k); out.push(it); }
  }
  return out;
}

// ---------- Claude's inbox items: data/inbox-claude.json in the repo, same shape as Instinct's ----------
// {"updated": "2026-12-04T20:40:00Z", "inbox": [{"title", "status": "todo|done|fyi", "note", "urgent", …}]}
export async function claudeInbox(env) {
  return cached("inbox-claude", 120, async () => {
    const r = await fetch(`https://raw.githubusercontent.com/${env.REPO}/main/data/inbox-claude.json`, { headers: { "User-Agent": UA } });
    if (r.status === 404) return { inbox: [], updated: 0 };
    if (!r.ok) throw new Error(`inbox-claude HTTP ${r.status}`);
    const j = await r.json();
    return { inbox: Array.isArray(j.inbox) ? j.inbox : [], updated: Date.parse(j.updated || "") || 0 };
  }).catch(() => ({ inbox: [], updated: 0 }));
}

// ---------- now playing ----------
export const SAMPLE_TRACK = { title: "LVL", artist: "A$AP Rocky", album: "LONG.LIVE.A$AP", playing: true, source: "sample" };

// ListenBrainz: free, no API key, and it can import Spotify listens (Settings > Connect services).
async function listenBrainz(user) {
  return cached("listenbrainz", 30, async () => {
    const base = `https://api.listenbrainz.org/1/user/${encodeURIComponent(user)}`;
    const get = async (p) => { const r = await fetch(base + p, { headers: { "User-Agent": UA } }); if (!r.ok) throw new Error(`ListenBrainz HTTP ${r.status}`); return r.json(); };
    const [now, recent] = await Promise.all([get("/playing-now"), get("/listens?count=4")]);
    const t = (l) => { const m = l.track_metadata || {}; return { title: m.track_name, artist: m.artist_name || "", album: m.release_name || "", at: l.listened_at || 0 }; };
    const playing = now?.payload?.listens?.[0], past = (recent?.payload?.listens || []).map(t);
    if (playing) return { ...t(playing), playing: true, recent: past.slice(0, 3), source: "ListenBrainz" };
    if (!past.length) throw new Error("no listens");
    const [last, ...rest] = past;
    return { ...last, playing: false, recent: rest.slice(0, 3), source: "ListenBrainz" };
  });
}

export async function nowPlaying(env, stored) {
  // A track set by hand in the last 30 minutes wins; after that the live source takes over again.
  if (stored?.title && Date.now() / 1000 - (stored.at || 0) < 1800) return { ...stored, source: "set by hand" };
  if (env.LISTENBRAINZ_USER) {
    try { return await listenBrainz(env.LISTENBRAINZ_USER); } catch (e) { /* fall through */ }
  }
  if (env.LASTFM_USER && env.LASTFM_KEY) {
    try {
      return await cached("lastfm", 30, async () => {
        const u = `https://ws.audioscrobbler.com/2.0/?method=user.getrecenttracks&user=${encodeURIComponent(env.LASTFM_USER)}&api_key=${env.LASTFM_KEY}&format=json&limit=4`;
        const j = await (await fetch(u, { headers: { "User-Agent": UA } })).json();
        const tr = [].concat(j?.recenttracks?.track || []);
        if (!tr.length) throw new Error("no tracks");
        const t = (x) => ({ title: x.name, artist: x.artist?.["#text"] || x.artist?.name || "", album: x.album?.["#text"] || "",
          art: (x.image || []).at(-1)?.["#text"] || "", playing: x["@attr"]?.nowplaying === "true", at: +(x.date?.uts || 0) });
        const [now, ...rest] = tr.map(t);
        return { ...now, recent: rest.slice(0, 3), source: "Last.fm" };
      });
    } catch (e) { /* fall through to the stored track */ }
  }
  return stored?.title ? { ...stored, source: stored.source || "set by hand" } : SAMPLE_TRACK;
}

// Album cover as grayscale pixels. Finds art on iTunes when none is given; wsrv.nl turns any image into a small PNG.
export async function cover(track) {
  let art = track.art;
  if (!art) {
    const term = `${track.artist} ${track.album || track.title}`.trim();
    art = await cached(`itunes:${term}`, 86400, async () => {
      const j = await (await fetch(`https://itunes.apple.com/search?media=music&entity=album&limit=1&term=${encodeURIComponent(term)}`)).json();
      return (j.results?.[0]?.artworkUrl100 || "").replace(/100x100bb/, "600x600bb");
    }).catch(() => "");
  }
  if (!art) return null;
  return cached(`cover:${art}`, 86400, async () => {
    const r = await fetch(`https://wsrv.nl/?url=${encodeURIComponent(art)}&w=480&h=480&fit=cover&output=png&filt=greyscale`);
    if (!r.ok) throw new Error(`cover HTTP ${r.status}`);
    return decodePng(new Uint8Array(await r.arrayBuffer()));
  }).catch(() => null);
}

// ---------- lyrics ----------
// LRCLIB (lrclib.net): free, no key, many Korean songs, often with timestamps per line.
// Returns {synced, lines:[{t (ms or null), s}]} or {instrumental:true}, or null when none found.
export async function lyrics(track) {
  if (!track?.title || track.source === "sample") return null;
  const title = track.title.replace(/\s*[([](feat|ft|with|prod)\.?[^)\]]*[)\]]/gi, "").trim();
  const artist = (track.artist || "").split(/,|&| x | feat\.? /i)[0].trim();
  return cached(`lyrics:${artist}|${title}`, 86400, async () => {
    const q = new URLSearchParams({ track_name: title, artist_name: artist });
    const r = await fetch(`https://lrclib.net/api/search?${q}`, { headers: { "User-Agent": UA, "Lrclib-Client": UA } });
    if (!r.ok) throw new Error(`lrclib HTTP ${r.status}`);
    const list = await r.json();
    const hit = list.find((x) => x.syncedLyrics) || list.find((x) => x.plainLyrics) || list.find((x) => x.instrumental);
    if (!hit) return null;
    if (hit.instrumental && !hit.plainLyrics) return { instrumental: true, lines: [] };
    if (hit.syncedLyrics) {
      const lines = [];
      for (const l of hit.syncedLyrics.split("\n")) {
        const m = l.match(/^\[(\d+):(\d+(?:\.\d+)?)\]\s*(.*)$/); if (!m) continue;
        lines.push({ t: Math.round((+m[1] * 60 + +m[2]) * 1000), s: m[3].trim() });
      }
      if (lines.length) return { synced: true, lines };
    }
    return { synced: false, lines: hit.plainLyrics.split("\n").map((s) => ({ t: null, s: s.trim() })) };
  }).catch(() => null);
}
