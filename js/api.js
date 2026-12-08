/* Cheevio: api.js
   Talks to the Steam helper (worker/cheevio.js) at window.CHEEVIO_API. Every call resolves to the
   helper's answer or throws an Error whose message can be shown as it is. */

(() => {
  "use strict";

  const BASE = String(window.CHEEVIO_API || "").replace(/\/+$/, "");
  const BATCH = 10;   // games per /progress request: the helper's limit

  async function request(path, params) {
    if (!BASE) throw new Error("Cheevio's Steam helper is not set up yet.");
    let response;
    try {
      response = await fetch(`${BASE}${path}?${new URLSearchParams(params)}`);
    } catch {
      throw new Error("Couldn't reach Cheevio's Steam helper. Check your connection and try again.");
    }
    const data = await response.json().catch(() => null);
    if (!response.ok) {
      const error = new Error(data?.error || "Steam did not answer. Try again in a minute.");
      error.status = response.status;
      // 429: too many requests; Retry-After says how many seconds to wait.
      if (response.status === 429) error.retryAfter = Number(response.headers.get("Retry-After")) || 60;
      throw error;
    }
    return data;
  }

  // { fresh: true }: skip the helper's kept answers. It only does so for the owner and VIPs (by IP).
  const freshly = (params, fresh) => (fresh ? { ...params, fresh: "1" } : params);

  /**
   * { steamid, name, avatar, url, public, level, games: [{ appid, name, icon, playtime, lastPlayed }],
   *   free }: free is true when this visitor (the owner or a VIP) has no Refresh cooldown.
   */
  const profile = (input, { fresh = false } = {}) => request("/profile", freshly({ profile: input }, fresh));

  /**
   * { games: [{ appid, achievements: [{ id, name, description, achieved, time, percent }] }], failed: [appid, …] }
   * for up to BATCH games: `failed` are the ones Steam wouldn't answer for this time.
   */
  const progress = async (steamid, appids, { fresh = false } = {}) => {
    const data = await request("/progress", freshly({ steamid, appids: appids.join(",") }, fresh));
    return { games: data.games ?? [], failed: data.failed ?? [] };
  };

  /** { name, achievements: [{ id, name, description, icon, iconGray, hidden, percent }] } for one game. */
  const game = async (appid) => {
    const data = await request("/game", { appid });
    return { name: data.name ?? null, achievements: data.achievements ?? [] };
  };

  /**
   * { players: [{ steamid, name, avatar, level, score, games, counted }] (highest score first),
   *   me: the same for `me` (a SteamID64) with its `rank`, or null when it has no score yet }.
   */
  const scoreboard = async (limit = 100, me = "") => {
    const data = await request("/scoreboard", me ? { limit, me } : { limit });
    return { players: data.players ?? [], me: data.me ?? null };
  };

  /**
   * Of `deals` (app ids, best first), the ones on the player's Steam wishlist:
   * [{ appid, achievements, median }] (median: the share of players who have a typical achievement).
   */
  const wishlist = async (steamid, deals) =>
    (await request("/wishlist", { steamid, deals: deals.join(",") })).games ?? [];

  window.cheevio.api = { enabled: Boolean(BASE), BATCH, profile, progress, game, scoreboard, wishlist };
})();
