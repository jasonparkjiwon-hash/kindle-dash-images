// Spotify's own "currently playing", for Now playing within seconds (ListenBrainz gets Spotify
// plays minutes to hours late). Needs a Spotify app (developer.spotify.com, Premium owner) with
// SPOTIFY_CLIENT_ID / SPOTIFY_CLIENT_SECRET, and one sign-in at /spotify/login?key=<SHOW_KEY>.
// The sign-in's refresh token lives only in the Durable Object's storage, never in the repo.
const SCOPES = "user-read-currently-playing user-read-recently-played";
const ACCOUNTS = "https://accounts.spotify.com";
export const spotifyReady = (env) => !!(env.SPOTIFY_CLIENT_ID && env.SPOTIFY_CLIENT_SECRET);
const redirectUri = (url) => `${url.origin}/spotify/callback`;

export function loginUrl(env, url, state) {
  const q = new URLSearchParams({ client_id: env.SPOTIFY_CLIENT_ID, response_type: "code", redirect_uri: redirectUri(url), scope: SCOPES, state });
  return `${ACCOUNTS}/authorize?${q}`;
}

async function token(env, body) {
  const r = await fetch(`${ACCOUNTS}/api/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", authorization: "Basic " + btoa(`${env.SPOTIFY_CLIENT_ID}:${env.SPOTIFY_CLIENT_SECRET}`) },
    body: new URLSearchParams(body),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Spotify sign-in: ${j.error_description || j.error || r.status}`);
  return j;
}

// Exchanges the sign-in code for tokens and keeps the refresh token.
export async function finishLogin(env, url, storage) {
  const j = await token(env, { grant_type: "authorization_code", code: url.searchParams.get("code") || "", redirect_uri: redirectUri(url) });
  await storage.put("spotify", { refresh: j.refresh_token });
  live.access = { token: j.access_token, until: Date.now() + (j.expires_in - 60) * 1000 };
}

const live = { access: null, now: null, recent: null };
async function access(env, storage) {
  if (live.access && Date.now() < live.access.until) return live.access.token;
  const saved = await storage.get("spotify");
  if (!saved?.refresh) return null;
  const j = await token(env, { grant_type: "refresh_token", refresh_token: saved.refresh });
  if (j.refresh_token && j.refresh_token !== saved.refresh) await storage.put("spotify", { refresh: j.refresh_token });
  live.access = { token: j.access_token, until: Date.now() + (j.expires_in - 60) * 1000 };
  return live.access.token;
}

const track = (t) => ({
  title: t.name, artist: (t.artists || []).map((a) => a.name).join(", "), album: t.album?.name || "",
  art: (t.album?.images || [])[0]?.url || "",
});

// Returns a track like feeds.js nowPlaying(), or null when Spotify isn't signed in.
// Playing state is checked at most every 10 s, recent plays every 60 s.
export async function spotifyNow(env, storage) {
  if (!spotifyReady(env)) return null;
  const tok = await access(env, storage); if (!tok) return null;
  const get = async (path) => {
    const r = await fetch(`https://api.spotify.com/v1${path}`, { headers: { authorization: `Bearer ${tok}`, "accept-language": "en" } });
    if (r.status === 204) return null;
    if (r.status === 401) { live.access = null; throw new Error("Spotify token expired"); }
    if (!r.ok) throw new Error(`Spotify HTTP ${r.status}`);
    return r.json();
  };
  const t = Date.now();
  if (!live.now || t - live.now.t > 10_000) live.now = { t, v: await get("/me/player/currently-playing") };
  if (!live.recent || t - live.recent.t > 60_000) {
    const j = await get("/me/player/recently-played?limit=5");
    live.recent = { t, v: (j?.items || []).map((i) => ({ ...track(i.track), at: Math.floor(Date.parse(i.played_at) / 1000) })) };
  }
  const cur = live.now.v, recent = live.recent.v;
  if (cur?.item && cur.currently_playing_type === "track") {
    const now = track(cur.item);
    return { ...now, playing: !!cur.is_playing, at: Math.floor((cur.timestamp || t) / 1000),
      progress: cur.progress_ms ?? null, duration: cur.item.duration_ms ?? null, fetchedAt: live.now.t,
      recent: recent.filter((r) => r.title !== now.title).slice(0, 3), source: "Spotify" };
  }
  if (!recent.length) return null;
  const [last, ...rest] = recent;
  return { ...last, playing: false, recent: rest.slice(0, 3), source: "Spotify" };
}
