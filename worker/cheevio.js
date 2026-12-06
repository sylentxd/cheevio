/* Cheevio: the Steam helper (a Cloudflare Worker)

   Cheevio's page cannot ask Steam for a player's achievements itself: Steam's API does not answer
   other websites' pages, and it needs a Steam Web API key, which must stay secret. This small
   Worker asks Steam and hands the page the answers.

     GET /profile?profile=<profile link, custom name or 17-digit id>
       200 { "steamid", "name", "avatar", "url", "public": true|false,
             "games": [{ "appid", "name", "icon", "playtime", "lastPlayed" }, …] }
           Every owned game that has Steam stats (most have achievements). "public" is false when
           the profile is private; "games" is empty when the profile's game details are private.

     GET /progress?steamid=7656…&appids=440,570,…      (at most BATCH app ids per request)
       200 { "games": [{ "appid", "achievements": [
             { "id", "name", "description", "achieved", "time", "percent" }, … ] }, …] }
           The player's achievements in each game, with the share of all players who have each
           (percent, global). "time" is when it was unlocked (Unix seconds, 0 when unknown).
           A game without achievements comes back with an empty list.

     GET /game?appid=440
       200 { "appid", "achievements": [{ "id", "name", "description", "icon", "iconGray", "hidden" }, …] }
           Names and icons of a game's achievements. Kept for a day.

     400 { "error": "…" }  the request could not be read
     403 { "error": "…" }  the profile or its game details are private
     404 { "error": "…" }  no such profile
     502 { "error": "…" }  Steam did not answer

   Setup: see worker/README.md. The API key is the STEAM_API_KEY secret; ALLOWED_ORIGINS lists the
   sites that may use the Worker. */

const STEAM_API = "https://api.steampowered.com";
const BATCH = 10;                 // games per /progress request (Cloudflare allows 50 outside calls per request)
const PLAYER_SECONDS = 10 * 60;   // a player's answers are reused for 10 minutes
const DAY = 24 * 3600;            // a game's names, icons and global percentages for a day

export default {
  async fetch(request, env, ctx) {
    const cors = corsHeaders(request, env);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    if (request.method !== "GET") return reply({ error: "Only GET is supported." }, 405, cors);
    if (!env.STEAM_API_KEY) return reply({ error: "The helper has no Steam API key." }, 502, cors);

    const url = new URL(request.url);
    try {
      if (url.pathname === "/profile") return await profile(url, env, ctx, cors);
      if (url.pathname === "/progress") return await progress(url, env, ctx, cors);
      if (url.pathname === "/game") return await game(url, env, ctx, cors);
      return reply({ error: "Not found." }, 404, cors);
    } catch (error) {
      console.error(error);
      return reply({ error: "Steam did not answer. Try again in a minute." }, 502, cors);
    }
  },
};

// --- /profile -------------------------------------------------------------------------------------

async function profile(url, env, ctx, cors) {
  const input = (url.searchParams.get("profile") ?? "").trim().slice(0, 200);
  if (!input) return reply({ error: "Paste a Steam profile link." }, 400, cors);

  const steamid = await resolveSteamId(input, env);
  if (!steamid) return reply({ error: "No Steam profile with that link or name." }, 404, cors);

  const answer = await cached(ctx, `profile/${steamid}`, async () => {
    const [summary, games] = await Promise.all([playerSummary(steamid, env), ownedGames(steamid, env)]);
    return summary ? { steamid, ...summary, games } : null;
  }, PLAYER_SECONDS);
  if (!answer) return reply({ error: "No Steam profile with that link or name." }, 404, cors);
  return reply(answer, 200, { ...cors, "Cache-Control": "no-store" });
}

/** The 17-digit account id from a profile link, a custom name or the id itself; null when there is none. */
async function resolveSteamId(input, env) {
  const text = input.trim().replace(/[?#].*$/, "").replace(/\/+$/, "");

  // A SteamID64, alone or as …/profiles/<id> (also "profiles/<id>" and with a page after it).
  const id = text.match(/(?:^|\/profiles\/|^profiles\/)(7656\d{13})(?:\/|$)/i);
  if (id) return id[1];

  // …/id/<name>, "id/<name>", or just the name.
  const custom = text.match(/(?:^|\/)id\/([^/]+)/i)?.[1] ?? (/^[\w-]{2,32}$/.test(text) ? text : null);
  if (!custom) return null;

  const data = await steam("ISteamUser/ResolveVanityURL/v1", { key: env.STEAM_API_KEY, vanityurl: custom });
  return data?.response?.success === 1 ? String(data.response.steamid) : null;
}

/** Name, avatar and whether the profile is public; null when there is no such account. */
async function playerSummary(steamid, env) {
  const data = await steam("ISteamUser/GetPlayerSummaries/v2", { key: env.STEAM_API_KEY, steamids: steamid });
  const player = data?.response?.players?.[0];
  if (!player) return null;
  return {
    name: String(player.personaname ?? ""),
    avatar: String(player.avatarfull ?? player.avatarmedium ?? ""),
    url: String(player.profileurl ?? `https://steamcommunity.com/profiles/${steamid}/`),
    public: player.communityvisibilitystate === 3,
  };
}

/** The games this account owns that have Steam stats; [] when its game details are private. */
async function ownedGames(steamid, env) {
  const data = await steam("IPlayerService/GetOwnedGames/v1", {
    key: env.STEAM_API_KEY, steamid, include_appinfo: 1, include_played_free_games: 1,
  });
  return (data?.response?.games ?? [])
    .filter((item) => item.has_community_visible_stats)
    .map((item) => ({
      appid: Number(item.appid),
      name: String(item.name ?? `App ${item.appid}`),
      icon: item.img_icon_url
        ? `https://media.steampowered.com/steamcommunity/public/images/apps/${item.appid}/${item.img_icon_url}.jpg`
        : "",
      playtime: Number(item.playtime_forever) || 0,       // minutes
      lastPlayed: Number(item.rtime_last_played) || 0,    // Unix seconds
    }));
}

// --- /progress ------------------------------------------------------------------------------------

async function progress(url, env, ctx, cors) {
  const steamid = url.searchParams.get("steamid") ?? "";
  if (!/^7656\d{13}$/.test(steamid)) return reply({ error: "No Steam account in the request." }, 400, cors);
  const appids = [...new Set((url.searchParams.get("appids") ?? "").split(",").map(Number))]
    .filter((appid) => Number.isInteger(appid) && appid > 0);
  if (!appids.length || appids.length > BATCH) {
    return reply({ error: `Ask for 1 to ${BATCH} games at a time.` }, 400, cors);
  }

  const games = await cached(ctx, `progress/${steamid}/${appids.join(",")}`, () =>
    Promise.all(appids.map(async (appid) => {
      const [mine, percents] = await Promise.all([
        playerAchievements(steamid, appid, env),
        globalPercents(appid, ctx),
      ]);
      return {
        appid,
        achievements: mine.map((item) => ({
          ...item,
          percent: Number.isFinite(percents[item.id]) ? percents[item.id] : null,
        })),
      };
    })), PLAYER_SECONDS);
  return reply({ games }, 200, { ...cors, "Cache-Control": "no-store" });
}

/** A player's achievements in one game (with English names); [] when the game has none. */
async function playerAchievements(steamid, appid, env) {
  const response = await fetch(`${STEAM_API}/ISteamUserStats/GetPlayerAchievements/v1/?` + new URLSearchParams({
    key: env.STEAM_API_KEY, steamid, appid: String(appid), l: "english",
  }));
  // Steam answers 400 for "this game has no stats" and 403 for a private profile: both mean "nothing to show".
  if (response.status === 400 || response.status === 403) return [];
  if (!response.ok) throw new Error(`GetPlayerAchievements ${appid}: HTTP ${response.status}`);
  const list = (await response.json())?.playerstats?.achievements ?? [];
  return list.map((item) => ({
    id: String(item.apiname),
    name: String(item.name ?? item.apiname),
    description: String(item.description ?? ""),
    achieved: item.achieved === 1,
    time: Number(item.unlocktime) || 0,
  }));
}

/** { apiname: percent } for a game: the share of all its players who have each achievement. */
function globalPercents(appid, ctx) {
  return cached(ctx, `percents/${appid}`, async () => {
    const response = await fetch(
      `${STEAM_API}/ISteamUserStats/GetGlobalAchievementPercentagesForApp/v2/?gameid=${appid}`);
    if (!response.ok) return {};   // a game without achievements answers 403
    const list = (await response.json())?.achievementpercentages?.achievements ?? [];
    return Object.fromEntries(list.map((item) => [item.name, Number(item.percent)]));
  }, DAY);
}

// --- /game ----------------------------------------------------------------------------------------

async function game(url, env, ctx, cors) {
  const appid = Number(url.searchParams.get("appid"));
  if (!Number.isInteger(appid) || appid <= 0) return reply({ error: "No game in the request." }, 400, cors);

  const achievements = await cached(ctx, `schema/${appid}`, async () => {
    const data = await steam("ISteamUserStats/GetSchemaForGame/v2", {
      key: env.STEAM_API_KEY, appid: String(appid), l: "english",
    });
    return (data?.game?.availableGameStats?.achievements ?? []).map((item) => ({
      id: String(item.name),
      name: String(item.displayName ?? item.name),
      description: String(item.description ?? ""),
      icon: String(item.icon ?? ""),
      iconGray: String(item.icongray ?? ""),
      hidden: item.hidden === 1,
    }));
  }, DAY);
  return reply({ appid, achievements }, 200, { ...cors, "Cache-Control": "public, max-age=3600" });
}

// --- Shared ---------------------------------------------------------------------------------------

/** GET a Steam Web API method and read its JSON. */
async function steam(method, params) {
  const response = await fetch(`${STEAM_API}/${method}/?${new URLSearchParams(params)}`);
  if (!response.ok) throw new Error(`${method}: HTTP ${response.status}`);
  return response.json();
}

/** A value from the Worker's cache, or made by `make` and kept for `seconds`. */
async function cached(ctx, key, make, seconds) {
  const cache = caches.default;
  const cacheKey = new Request(`https://cheevio.cache/${key}`);
  const hit = await cache.match(cacheKey);
  if (hit) return hit.json();
  const value = await make();
  if (value != null) {
    ctx.waitUntil(cache.put(cacheKey, new Response(JSON.stringify(value), {
      headers: { "Cache-Control": `max-age=${seconds}` },
    })));
  }
  return value;
}

/** Only Cheevio's own pages (ALLOWED_ORIGINS) may read the answers. */
function corsHeaders(request, env) {
  const origin = request.headers.get("Origin") ?? "";
  const allowed = (env.ALLOWED_ORIGINS ?? "").split(",").map((item) => item.trim()).filter(Boolean);
  const headers = { "Access-Control-Allow-Methods": "GET, OPTIONS", Vary: "Origin" };
  if (allowed.includes(origin)) headers["Access-Control-Allow-Origin"] = origin;
  return headers;
}

function reply(body, status, headers) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...headers, "Content-Type": "application/json; charset=utf-8" },
  });
}
