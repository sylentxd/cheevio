/* Cheevio: api.js
   Talks to the Steam helper (worker/cheevio.js) at window.CHEEVIO_API. Every call resolves to the
   helper's answer or throws an Error whose message can be shown as it is. */

(() => {
  "use strict";

  const BASE = String(window.CHEEVIO_API || "").replace(/\/+$/, "");
  const BATCH = 25;   // games per /progress request: the helper's limit
  const { memory } = window.cheevio;

  // A personal VIP link (cheevio.sylent.eu/?vip=<code>, see "Anti-abuse" in worker/cheevio.js): the
  // code is remembered in this browser and sent with every request (the X-Cheevio-Vip header), and
  // taken out of the address at once, so it isn't shared by copying a link. Read here, before the
  // rest of the page reads the address. `vipLink`: the code that just came in a link, for app.js to
  // confirm (or "" when none did).
  const VIP_KEY = "cheevio.vip";
  let vipLink = "";
  {
    const url = new URL(location.href);
    const code = url.searchParams.get("vip");
    if (code !== null) {
      vipLink = code.trim().slice(0, 100);
      if (vipLink) memory.set(VIP_KEY, vipLink);
      url.searchParams.delete("vip");
      history.replaceState(history.state, "", `${url.pathname}${url.search}${url.hash}`);
    }
  }
  const vipCode = () => String(memory.get(VIP_KEY, "") || "");
  /** Forget this browser's VIP code (the helper didn't know it). */
  const forgetVip = () => memory.remove(VIP_KEY);

  // `signal`: an AbortSignal that cancels the request (a load that's no longer wanted). A cancelled
  // request throws an error with `aborted` set.
  //
  // The desktop app's offline mode (only there: window.cheevioApp exists): every answer is kept in
  // this browser, and when the helper can't be reached the last one is answered from the keep, so
  // the app still opens and shows your data without a network. Browsers never keep any of this.
  const OFFLINE_KEY = "cheevio.offlineCache";
  const offlineApp = typeof window.cheevioApp === "object" && window.cheevioApp !== null;
  const offlineRead = () => {
    try { return JSON.parse(localStorage.getItem(OFFLINE_KEY) || "{}"); } catch { return {}; }
  };
  const offlineKeep = (key, data) => {
    if (!offlineApp) return;
    try {
      if (JSON.stringify(data).length > 300000) return;   // (a huge library: too big to keep)
      const all = offlineRead();
      all[key] = { at: Date.now(), data };
      const newest = Object.keys(all).sort((a, b) => all[b].at - all[a].at);
      for (const old of newest.slice(30)) delete all[old];
      localStorage.setItem(OFFLINE_KEY, JSON.stringify(all));
    } catch { /* full or unavailable: no keep */ }
  };
  const offlineSaved = (key) => offlineApp ? offlineRead()[key]?.data ?? null : null;
  const offlineFlag = (on) => {
    window.cheevioApp?.setOffline?.(on);
    document.querySelector(".app-status-offline")?.toggleAttribute("hidden", !on);
  };

  // Signed in: who's loading goes along, for the owner's "Who used the calls" (worker/cheevio.js: noteWho).
  const asMe = () => (sessionToken() ? { "X-Cheevio-Session": sessionToken() } : {});

  async function request(path, params, signal, extra = {}) {
    if (!BASE) throw new Error("Cheevio's Steam helper is not set up yet.");
    const keepKey = `${path}?${new URLSearchParams(params)}`;
    let response;
    try {
      // The header only when there's a code: other visitors' requests stay plain (no preflight).
      const code = vipCode();
      const headers = { ...(code ? { "X-Cheevio-Vip": code } : {}), ...extra };
      response = await fetch(`${BASE}${path}?${new URLSearchParams(params)}`,
        { signal, headers: Object.keys(headers).length ? headers : undefined });
    } catch (cause) {
      if (cause?.name === "AbortError") throw Object.assign(new Error("Cancelled."), { aborted: true });
      const saved = offlineSaved(keepKey);
      if (saved != null) { offlineFlag(true); return saved; }   // (the app, offline: the last answer)
      throw new Error("Couldn't reach Cheevio's Steam helper. Check your connection and try again.");
    }
    const data = await response.json().catch(() => null);
    if (!response.ok) {
      const error = new Error(data?.error || "Steam did not answer. Try again in a minute.");
      error.status = response.status;
      if (data?.lookups) error.lookups = data.lookups;   // new profiles today, when the next one has to wait
      if (data?.big) error.big = true;                   // a big library's one full load a day is used up
      // The daily cap on requests (older helpers: big is false, and no daily).
      if (data?.daily || data?.big === false) error.daily = true;
      if (data?.blocked) error.blocked = true;           // blocked for spamming until midnight UTC
      if (data?.steamDown) error.steamDown = true;       // Steam isn't answering: the helper paused asking it
      if (data?.human) { error.human = true; error.sitekey = String(data.sitekey ?? ""); }   // the human check first (Turnstile)
      if (data?.puzzle) error.puzzle = true;             // the background puzzle first (see puzzle below)
      // 429: too many requests, 503: Steam paused; Retry-After says how many seconds to wait.
      if (response.status === 429 || response.status === 503) error.retryAfter = Number(response.headers.get("Retry-After")) || 60;
      throw error;
    }
    const out = window.cheevio.printable(data);
    offlineKeep(keepKey, out);
    if (offlineApp) offlineFlag(false);
    return out;
  }

  /**
   * { steamid, name, avatar, url, public, level, games: [{ appid, name, icon, playtime, lastPlayed }], lookups,
   *   free } (free: this visitor, the owner or a VIP, has no Refresh cooldown; a Refresh of a profile not opened today counts as a new one; see /profile's "lookups").
   */
  // (refresh: the Refresh button's: a big library's game list is asked anew once the kept one is 10 minutes old.)
  const profile = (input, { refresh = false } = {}) => request("/profile", { profile: input, ...(refresh ? { refresh: "1" } : {}) }, undefined, asMe());

  /**
   * { games: [{ appid, achievements: [{ id, name, description, achieved, time, percent }] }], failed: [appid, …] }
   * for up to BATCH games: `failed` are the ones Steam wouldn't answer for this time.
   */
  /**
   * played: when each game was last played (same order as appids). The helper keeps a player's
   * achievements for a game until that changes, so it only asks Steam about games played since.
   * playtime: each game's minutes played (same order): for profiles whose last-played times Steam
   * keeps hidden (all 0), the helper goes by these instead.
   * signal: cancels the request (see request()).
   */
  const progress = async (steamid, appids, { played = [], playtime = [], signal } = {}) => {
    const query = { steamid, appids: appids.join(",") };
    if (played.length === appids.length) query.played = played.map((at) => at || 0).join(",");
    if (playtime.length === appids.length) query.playtime = playtime.map((minutes) => minutes || 0).join(",");
    const data = await request("/progress", query, signal, asMe());
    // busy: some were held back for today, and why: "you" (this visitor's share), "expedition" (a 2,500+
    // library's stretch for today), "big" (a big library's), "site" (everyone's).
    // expedition: for a 2,500+ library, { day, used, limit } (which day of it, and today's stretch).
    return { games: data.games ?? [], failed: data.failed ?? [], busy: data.busy ? data.why || "site" : false,
      expedition: data.expedition ?? null };
  };

  // Steam's achievement lists still point their pictures at its old picture server, which no longer has
  // some of them (Valheim's, for one). Its newer server has them all, under the same path.
  const PICTURES = "https://shared.akamai.steamstatic.com/community_assets/images/apps/";
  const newerPicture = (url) =>
    typeof url === "string" ? url.replace(/^https?:\/\/[^/]+\/steamcommunity\/public\/images\/apps\//, PICTURES) : url;

  /** { name, achievements: [{ id, name, description, icon, iconGray, hidden, percent }] } for one game. */
  const game = async (appid) => {
    const data = await request("/game", { appid });
    const achievements = (data.achievements ?? []).map((item) =>
      ({ ...item, icon: newerPicture(item.icon), iconGray: newerPicture(item.iconGray) }));
    return { name: data.name ?? null, achievements };
  };

  /**
   * { players: [{ steamid, name, avatar, level, country, score, games, counted }] (highest score first),
   *   me: the same for `me` (a SteamID64) with its `rank`, or null when it has no score yet,
   *   countries: [{ code, players }] on the scoreboard, total: everyone on it (null from an older helper) }. With `country` ("DE"): only that country's
   *   players, ranked among themselves. With `among` "friends" (`me`'s Steam friends and `me`) or
   *   "group" (the members of Cheevio's Steam group): only those, ranked among themselves; `private`
   *   is true when `me`'s friends list isn't public. A player's `moved`: places up (or down, under 0) since `since`
   *   (a day, about a week ago; "" from an older helper), on this same board.
   */
  const scoreboard = async (limit = 100, me = "", country = "", among = "") => {
    const params = among ? { among, ...(among === "friends" ? { of: me } : {}) } : { limit };
    if (me && !among) params.me = me;
    if (country && !among) params.country = country;
    const data = await request("/scoreboard", params);
    return { players: data.players ?? [], me: data.me ?? null, countries: data.countries ?? [], total: data.total ?? null, private: Boolean(data.private), since: data.since ?? "",
      meHidden: Boolean(data.meHidden) };
  };

  /**
   * Of `deals` (app ids, best first), the ones on the player's Steam wishlist:
   * [{ appid, achievements, median }] (median: the share of players who have a typical achievement).
   */
  /** The deals on the player's wishlist, and how many games the whole wishlist has: { games: [...], count }. */
  const wishlist = async (steamid, deals) => {
    const body = await request("/wishlist", { steamid, deals: deals.join(",") });
    return { games: body.games ?? [], count: Number(body.count) || 0 };
  };

  /**
   * Games the player's friends on Cheevio hunted and the player doesn't own (Hunt next's wheel):
   * { games: [{ appid, name, header, total, friends: [{ steamid, name, avatar, got }] }], friends, private }.
   */
  const friendGames = async (steamid) => {
    const body = await request("/friend-games", { steamid });
    return { games: Array.isArray(body.games) ? body.games : [], friends: Number(body.friends) || 0, private: Boolean(body.private) };
  };

  /** Games with achievements from the Steam store, at random (Hunt next's wheel): [{ appid, name, image, price, discount }]. */
  const storeGames = async () => {
    const body = await request("/store-games", {});
    return Array.isArray(body.games) ? body.games : [];
  };

  /** The player's Steam friends in a game right now: [{ steamid, name, avatar, appid, game }] ([] too when their list is private). */
  const friendsNow = async (steamid) => {
    const body = await request("/friends-now", { steamid });
    return Array.isArray(body.friends) ? body.friends : [];
  };

  /** Steam's most played games and how many people are in each now (Higher or lower): [{ appid, name, players, picture }]. */
  const playersNow = async () => {
    const body = await request("/play", {});
    return Array.isArray(body.games) ? body.games : [];
  };

  /**
   * Games' pictures from the Steam store, for the newer ones whose aren't at the usual address: { appid: { header, hero } }
   * (hero: the wide library art; "" when none), for up to ART_BATCH games in one request.
   */
  const ART_BATCH = 200;
  const art = async (appids) => {
    // (appid: a helper from before it took many answers for the first.)
    const body = await request("/art", { appid: appids[0], appids: appids.join(",") });
    return body?.art ?? { [appids[0]]: { header: String(body?.header ?? ""), hero: "" } };
  };

  /**
   * { used, free, next, wait, after, fuel }: this visitor's new profiles today, or { unlimited: true, role, fuel }.
   * fuel: capacity left ("Server load" on the page), how much of today's Steam allowance (everyone's) is left, 0–100; null when unknown.
   */
  const quota = () => request("/quota", {});

  /** The Friends of Cheevio's Steam IDs (their flair): { ids: [steamid] }. */
  const vips = () => request("/vips", {});
  // The owner's page (?admin): only from the owner's address, or signed in to the owner's account (the session
  // goes along: see ownerSignedIn in the worker). X-Cheevio-Owner: the accounts' tools (see accountsAdmin there).
  const OWNER = () => ({ "X-Cheevio-Owner": "1", ...(sessionToken() ? { "X-Cheevio-Session": sessionToken() } : {}) });
  const owned = (path, params) => request(path, params, undefined, OWNER());
  /** Every Friend of Cheevio with their link's code. */
  const vipList = () => owned("/vips/list", {});
  /** Make the player behind a profile link, name or ID a Friend of Cheevio: { added, vips }. */
  const vipAdd = (profile) => owned("/vips/add", { profile });
  /** Take one back (their link stops working): { vips }. */
  const vipRemove = (steamid) => owned("/vips/remove", { steamid });
  /** The owner's friend loader: { player, friends: [{ steamid, name, avatar, public, status }], private, total }. */
  const vipFriends = (profile) => owned("/vips/friends", { profile });
  /** How many games each of up to 10 profiles has: { sizes: { steamid: games or null } }. */
  const vipSizes = (ids) => owned("/vips/sizes", { ids: ids.join(",") });
  const accountsList = (q = "") => owned("/vips/accounts", { q });
  /** Rename an account; with `tell`, a note in its bell says so (and `why`). */
  const accountRename = (name, to, why = "", tell = false) => owned("/vips/accounts/rename", { name, to, why, tell: tell ? "1" : "0" });
  /** Warn an account (in its bell, with the reason), or take a warning back: { warnings: [{ id, at, why, seen }] }. */
  const accountWarn = (name, why) => owned("/vips/accounts/warn", { name, why });
  const accountWarnRemove = (name, id) => owned("/vips/accounts/warn/remove", { name, id: String(id) });
  /** The owner's private notes on an account: { notes: [{ id, at, text }] }. */
  const accountNote = (name, text) => owned("/vips/accounts/note", { name, text });
  const accountNoteRemove = (name, id) => owned("/vips/accounts/note/remove", { name, id: String(id) });
  /** Give an account one of Cheevio's own cheevos, or take it away: { cheevos: { id: when } }. */
  const accountCheevo = (name, id, on) => owned("/vips/accounts/cheevo", { name, id, on: on ? "1" : "0" });
  /** What waits for the owner and how today goes (worker/social.js: adminToday). */
  const adminToday = () => owned("/vips/accounts/today", {});
  /** Comments the owner deleted in the last 7 days, one entry a delete: { bin: [{ id, at, until, what, who, count, comments }] }. */
  const adminBin = () => owned("/vips/accounts/bin", {});
  const adminBinBack = (id) => owned("/vips/accounts/bin/back", { id: String(id) });
  const adminBinEmpty = (id) => owned("/vips/accounts/bin/empty", { id: String(id) });
  const accountDelete = (name) => owned("/vips/accounts/delete", { name });
  const accountDetails = (name) => owned("/vips/accounts/details", { name });
  const accountSignOut = (name) => owned("/vips/accounts/signout", { name });
  const accountUnlink = (name) => owned("/vips/accounts/unlink", { name });
  /** Stop an account commenting for `days` (-1: for good, 0: let it again), with a reason it sees: { commentBan: { until, why } or null }. */
  const accountBan = (name, days, why = "") => owned("/vips/accounts/ban", { name, days: String(days), why });
  /** Freeze an account (it can only look around), or let it go: { frozen: { why } or null }. */
  const accountFreeze = (name, on, why = "") => owned("/vips/accounts/freeze", { name, on: on ? "1" : "0", why });
  /** The newest comments anywhere (`by`: only that account's). */
  const adminComments = (before = 0, flagged = false, by = "", has = "") => owned("/vips/accounts/comments", { before: String(before || 0), flagged: flagged ? "1" : "0", by, has });
  /** Delete every comment with `has` in it: { deleted: n }. */
  const adminCommentsClearText = (has) => owned("/vips/accounts/comments/clear-text", { has });
  /** The owner's own words for the word filter: { words: [{ word, stop }] }. `stop`: not posted at all (else only flagged). */
  const adminWords = () => owned("/vips/accounts/words", {});
  const adminWordSet = (word, stop) => owned("/vips/accounts/words/set", { word, stop: stop ? "1" : "0" });
  const adminWordRemove = (word) => owned("/vips/accounts/words/remove", { word });
  /** A note in one account's bell, from Cheevio: { sent }. */
  const accountMessage = (name, text) => owned("/vips/accounts/message", { name, text });
  /** What went wrong on the server lately: { problems: [{ id, what, text, first, last, count, bad }] }. */
  const adminProblems = () => owned("/vips/accounts/problems", {});
  /** Take one off the list (`id`), or all of them (0). */
  const adminProblemClear = (id = 0) => owned("/vips/accounts/problems/clear", { id: String(id) });
  /** The accounts' data, a part at a time: { part, next } (next: the next part's number, or null at the end). */
  const adminBackup = (from) => owned("/vips/accounts/backup", { from: String(from) });
  /** Delete every comment an account wrote: { deleted: n }. */
  const adminCommentsClear = (name) => owned("/vips/accounts/comments/clear", { name });
  /** The help requests with a note: { help: [{ name, appid, game, note, created, flag }], total }. */
  /** The profile photos: { waiting: [{ id, name, number, at, picture }], total, up: [{ id, name, number, at }] }. */
  const adminPhotos = () => owned("/vips/accounts/photos", {});
  const adminPhotoSet = (id, ok, why = "") => owned("/vips/accounts/photos/set", { id, ok: ok ? "1" : "0", why });
  const adminHelp = () => owned("/vips/accounts/help", {});
  const adminHelpOk = (name, appid) => owned("/vips/accounts/help/ok", { name, appid: String(appid) });
  const adminHelpDelete = (name, appid) => owned("/vips/accounts/help/delete", { name, appid: String(appid) });
  /** The help chats someone reported: { chats: [{ id, appid, game, at, people, by, messages: [{ who, text, at }] }] }. */
  const adminChats = () => owned("/vips/accounts/chats", {});
  const adminChatOk = (id) => owned("/vips/accounts/chats/ok", { id: String(id) });
  /** New accounts, active people and comments a day: { days: [{ day, joined, active, comments }], accounts, activeSince }. */
  const adminGrowth = () => owned("/vips/accounts/growth", {});
  /** What the owner did, newest first: { log: [{ id, at, what, who, note }] }. */
  const adminLog = (before = 0) => owned("/vips/accounts/log", { before: String(before || 0) });
  /** The emergency switches: { join, comments } (true: on, as usual); `set`: [which, on]. */
  const adminSwitches = (set = null) => owned("/vips/accounts/switches", set ? { which: set[0], on: set[1] ? "1" : "0" } : {});
  /** The players taken off the scoreboard: { hidden: [{ steamid, name, avatar, at, why }] }. */
  const adminHidden = () => owned("/vips/hidden", {});
  const adminHide = (profile, why) => owned("/vips/hidden/add", { profile, why });
  const adminUnhide = (steamid) => owned("/vips/hidden/remove", { steamid });
  const adminCommentOk = (id) => owned("/vips/accounts/comments/ok", { id: String(id) });
  const adminCommentDelete = (id) => owned("/vips/accounts/comments/delete", { id: String(id) });
  const adminGuard = () => owned("/vips/guard", {});
  const adminRecount = (profile) => owned("/vips/recount", { profile });
  const adminPreload = () => owned("/vips/preload", {});
  const adminPreloadAdd = (profile) => owned("/vips/preload/add", { profile });
  const adminPreloadRemove = (steamid) => owned("/vips/preload/remove", { steamid });
  const adminPreloadTonight = (on) => owned("/vips/preload/tonight", { on });
  const adminNotice = () => owned("/vips/notice", {});
  /** `from` (seconds): when it goes up; 0: now. Answers { notice, planned: [{ id, from, until, text, tone }] }. */
  const adminNoticeSet = (text, hours, tone, from = 0) => owned("/vips/notice/set", { text, hours: String(hours), tone, from: String(from) });
  const adminNoticeCancel = (id) => owned("/vips/notice/cancel", { id: String(id) });
  const adminBlocks = () => owned("/vips/blocks", {});
  const adminBlockLift = (visitor) => owned("/vips/blocks/lift", { visitor });
  /** The site's last deploy on GitHub: { id, status, conclusion, started } (worker: deployStatus). */
  const deploy = () => request("/deploy", {});

  /** { fuel, online }: today's server load (as quota's fuel) and how many visitors are on Cheevio right now (null: unknown). */
  const pulse = () => request("/pulse", {});

  /** { member }: whether this Steam profile is in Cheevio's Steam group (true, false, or null: unknown). */
  const member = (steamid) => request("/member", { steamid });

  /**
   * The player's Hunt Score history: { days: [[day, score, rank], …] (oldest first), now: { score, rank,
   * games } or null (not on the scoreboard), total: players on the scoreboard, champion (the weekly
   * challenge's reigning winner), medals ([gold, silver, bronze] or null) }.
   */
  const history = (steamid) => request("/history", { steamid });

  /**
   * The hunters who finished one game first: { players: [{ steamid, name, avatar, at }] } (at: when they
   *  finished, unix seconds), the earliest first (at most 10; only finishes Cheevio has seen count).
   */
  const fastest = (appid) => request("/fastest", { appid });

  /**
   * The weekly challenge, a different one each week (any game): { week: { start, end }, challenge: { id, name,
   * emblem, label, unit: [one, many], plus, rule }, players: [{ steamid, name, avatar, level, country, value,
   * points, unlocks, games, perfects, best, last }] (value: this week's measure, most first; champion and
   * medals for those who have them), last: { challenge, players: [last week's top 3] }, me: { value, points,
   * unlocks, games, perfects, best, member } for `me` (a SteamID64), or null }.
   */
  const challenge = (me = "") => request("/challenge", me ? { me } : {});

  /**
   * How big the libraries on the scoreboard are: { players, split: [under 300, 300–999, 1,000–2,499,
   * 2,500+] (players in each), median } (for the expedition card).
   */
  const libraries = () => request("/libraries", {});
  /** The home page's facts in one ask (/home in the worker): ids, the shelf's Steam IDs; me, the ♡ profile's. */
  const home = (ids = [], me = "") => request("/home", { ids: ids.join(","), me });

  /** Confirms a passed human check (a Cloudflare Turnstile token): { human: true }, or throws (error.human: try again). */
  const human = (token) => request("/human", { token });

  /**
   * The background puzzle (worker/cheevio.js: "Human checks"): puzzle() gives { salt, bits, expires,
   * signature }; puzzle(that, n) sends the answer: { solved: true }, or throws (error.puzzle).
   */
  const puzzle = (given, n) => request("/puzzle", given ? { salt: given.salt, bits: given.bits,
    expires: given.expires, signature: given.signature, n } : {});

  /**
   * What the Steam store says about each game, up to 200: { developers: { appid: [names] }, released: { appid: unix
   * seconds }, prices: { appid: euro cents }, tags: { appid: [tag ids] }, early: [appids still in Early Access],
   * free: [free to play appids], adult: [adults-only appids], pictures: { appid: { header, hero } } (as art's) }. Games the store didn't answer for are left out.
   */
  const store = async (appids) => {
    const body = await request("/store", { appids: appids.join(",") });
    return { developers: body.developers ?? {}, released: body.released ?? {}, prices: body.prices ?? {}, tags: body.tags ?? {},
      franchises: body.franchises ?? {}, pictures: body.pictures ?? {},
      early: new Set((body.early ?? []).map(Number)), free: new Set((body.free ?? []).map(Number)),
      adult: new Set((body.adult ?? []).map(Number)) };
  };

  /**
   * How rare each cheevo is: { hunters, counts: { id: browsers that have it } }. With `hunter` (this browser's
   * random id) and `have` (cheevo ids), notes those first. No Steam ID is sent.
   */
  // (`was`: this browser's id from before it signed in, so its cheevos count under the account's from now on.)
  const feats = async (hunter = "", have = [], was = "") => {
    // (Signed in: the account's token, so the helper counts what the account keeps.)
    const token = hunter ? sessionToken() : "";
    const body = await request("/feats", hunter ? { hunter, have: have.join(","), ...(was ? { was } : {}) } : {}, undefined,
      token ? { "X-Cheevio-Session": token } : {});
    return { hunters: Number(body.hunters) || 0, counts: body.counts ?? {} };
  };

  // --- Cheevio accounts (worker/accounts.js) ---------------------------------------------------------
  // Signed in: the token the helper gave, kept in this browser (SESSION_KEY) and sent as X-Cheevio-Session
  // with every account request. Not a cookie: the helper is on another domain, and browsers block those.
  const SESSION_KEY = "cheevio.session";
  const sessionToken = () => String(memory.get(SESSION_KEY, "") || "");
  const signedIn = () => Boolean(sessionToken());

  /** POST /account/<action>: the answer, or an Error (status; signedOut when the sign-in is gone; data: the body). */
  async function account(action, body = {}) {
    if (!BASE) throw new Error("Cheevio's helper is not set up yet.");
    let response;
    try {
      const token = sessionToken();
      response = await fetch(`${BASE}/account/${action}`, {
        method: "POST",
        // (A VIP's or the owner's code too: their account gets its badge, worker/accounts.js.)
        headers: { "Content-Type": "application/json", ...(token ? { "X-Cheevio-Session": token } : {}),
          ...(vipCode() ? { "X-Cheevio-Vip": vipCode() } : {}) },
        body: JSON.stringify(body),
      });
    } catch {
      throw new Error("Couldn't reach Cheevio. Check your connection and try again.");
    }
    const data = await response.json().catch(() => null);
    if (!response.ok) {
      const error = new Error(data?.error || "Something went wrong. Try again in a minute.");
      error.status = response.status;
      error.data = data;
      if (data?.signedOut) { memory.remove(SESSION_KEY); error.signedOut = true; }
      throw error;
    }
    if (data?.session) memory.set(SESSION_KEY, data.session);
    if (action === "logout" || action === "delete") memory.remove(SESSION_KEY);
    return data;
  }
  /** The address of a profile photo that's up, from its id (worker/social.js: card). */
  const photo = (id) => `${BASE}/photo/${id}`;
  /** Forget the sign-in here (when the helper can't be told, e.g. offline). */
  const forgetSession = () => memory.remove(SESSION_KEY);

  // Passkeys: the helper's options (JSON, binary parts in base64url) to the browser's, and the browser's
  // answer back to JSON, as SimpleWebAuthn expects it.
  const fromB64 = (text) => {
    const plain = String(text).replace(/-/g, "+").replace(/_/g, "/");
    return Uint8Array.from(atob(plain + "===".slice((plain.length + 3) % 4)), (char) => char.charCodeAt(0)).buffer;
  };
  const toB64 = (buffer) => btoa(String.fromCharCode(...new Uint8Array(buffer))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const passkeysSupported = () => Boolean(window.PublicKeyCredential && navigator.credentials?.create);
  /** The browser's own refusal for a passkey that wasn't made or used, in plain words. */
  const passkeyError = (error) => new Error(error?.name === "NotAllowedError" || error?.name === "AbortError"
    ? "Cancelled, or the passkey timed out. Try again when you're ready."
    : error?.name === "InvalidStateError" ? "This device already has a passkey for this account."
    : error?.message || "The passkey didn't work. Try again.");

  /** Make a passkey (navigator.credentials.create) from the helper's registration options. */
  async function makePasskey(options) {
    const publicKey = {
      ...options, challenge: fromB64(options.challenge), user: { ...options.user, id: fromB64(options.user.id) },
      excludeCredentials: (options.excludeCredentials ?? []).map((item) => ({ ...item, id: fromB64(item.id) })),
    };
    let made;
    try { made = await navigator.credentials.create({ publicKey }); } catch (error) { throw passkeyError(error); }
    return {
      id: made.id, rawId: toB64(made.rawId), type: made.type, authenticatorAttachment: made.authenticatorAttachment ?? undefined,
      clientExtensionResults: made.getClientExtensionResults?.() ?? {},
      response: {
        clientDataJSON: toB64(made.response.clientDataJSON), attestationObject: toB64(made.response.attestationObject),
        transports: made.response.getTransports?.() ?? [],
      },
    };
  }

  /** Use a passkey (navigator.credentials.get) for the helper's sign-in options. */
  async function usePasskey(options) {
    const publicKey = { ...options, challenge: fromB64(options.challenge),
      allowCredentials: (options.allowCredentials ?? []).map((item) => ({ ...item, id: fromB64(item.id) })) };
    let used;
    try { used = await navigator.credentials.get({ publicKey }); } catch (error) { throw passkeyError(error); }
    return {
      id: used.id, rawId: toB64(used.rawId), type: used.type, authenticatorAttachment: used.authenticatorAttachment ?? undefined,
      clientExtensionResults: used.getClientExtensionResults?.() ?? {},
      response: {
        clientDataJSON: toB64(used.response.clientDataJSON), authenticatorData: toB64(used.response.authenticatorData),
        signature: toB64(used.response.signature), userHandle: used.response.userHandle ? toB64(used.response.userHandle) : undefined,
      },
    };
  }

  window.cheevio.api = {
    enabled: Boolean(BASE), BATCH, profile, progress, game, scoreboard, wishlist, friendGames, storeGames, playersNow, friendsNow, ART_BATCH, art, store, quota, pulse, member, vips, vipList, vipAdd, vipRemove, vipFriends, vipSizes, accountsList, accountRename, accountDelete,
    adminPhotos, adminPhotoSet, accountDetails, accountSignOut, accountUnlink, accountBan, accountFreeze, adminComments, adminCommentsClear, adminCommentsClearText, adminWords, adminWordSet, adminWordRemove, accountMessage, accountWarn, accountWarnRemove, accountNote, accountNoteRemove, accountCheevo, adminToday, adminBin, adminBinBack, adminBinEmpty, adminNoticeCancel, adminProblems, adminProblemClear, adminBackup, adminHelp, adminHelpOk, adminHelpDelete, adminChats, adminChatOk, adminGrowth, adminLog, adminSwitches, adminHidden, adminHide, adminUnhide, adminCommentDelete, adminCommentOk, adminGuard, adminRecount, adminPreload,
    adminPreloadAdd, adminPreloadRemove, adminPreloadTonight, adminNotice, adminNoticeSet, adminBlocks, adminBlockLift, deploy, history, fastest, challenge, libraries, home, human, puzzle,
    vipLink, forgetVip, feats, account, photo, signedIn, forgetSession, passkeysSupported, makePasskey, usePasskey,
  };
})();
