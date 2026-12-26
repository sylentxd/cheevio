/* Cheevio: accounts.js — Cheevio accounts, signed into with passkeys, and what each one keeps in sync.

   A Cheevio account is Cheevio's own: no Steam login, no password, no email. Signing in is a passkey
   (the device's own sign-in: a fingerprint, the face, a PIN or a password manager), made for
   cheevio.sylent.eu only, so it can't be used on (or phished by) any other site. The browser signs a
   one-time challenge with it; the public key kept here checks that (SimpleWebAuthn does the checking).

   Kept per account (in the Accounts Durable Object, one for the whole site):
     accounts    id, name (shown) and name_key (lowercase: unique), hunter (its id for cheevo rarity, see
                 /feats), created, data (what the site syncs: a JSON object, at most DATA_MAX) and its
                 version, and recovery (the SHA-256 of its recovery code)
     passkeys    each passkey's id, public key, signature counter and transports, whose it is, when made and last used
     sessions    the SHA-256 of each sign-in's token (the page keeps the token, and sends it as X-Cheevio-Session),
                 when it began and was last used, and its device ("Chrome on Windows": from the browser's User-Agent)
     challenges  the one-time challenges handed out, for CHALLENGE_SECONDS

   POST /account/<action>, a JSON body, from Cheevio's own page only (ACCOUNT_SITES):
     register-options { name }               → { challengeId, options }        a new account: the passkey to make
     register-verify  { challengeId, response } → { session, account, recovery }  the account, signed in
     login-options    {}                     → { challengeId, options }        sign in: any passkey of this site
     login-verify     { challengeId, response } → { session, account }
     register-password { name, password }   → { session, account, recovery }  a new account with a password
     login-password   { name, password }     → { session, account }            (5 wrong in a row: that account waits, longer each time)
     recover          { name, code }         → { session, account, recovery }  signed in with the recovery code
                                                                                (used up: a new one comes back)
   The Cheevio Companion app (no passkey there): it asks for a code, shows it, and opens the site, where the
   signed-in player allows it. Its sign-in can only sync the app's own part of the data (APP_ACTIONS).
     app-start        {}                     → { code, secret, expires }   a code (APP_LINK_SECONDS) and the app's secret
     app-poll         { code, secret }       → { waiting: true } | { session, name }   once allowed: its sign-in (once)
   and, signed in (X-Cheevio-Session):
     me               {}                     → { account, data, version }
     save             { data, version }      → { version }, or 409 { data, version } when another device saved first
     passkey-options  {}                     → { challengeId, options }        another passkey (another device)
     passkey-verify   { challengeId, response } → { account }
     recovery-new     {}                     → { recovery }                    a new code (the old one stops working)
     password-set     { password, current }  → { account }   a new password (with the current one; a first one: within
                                                              FRESH_SECONDS of signing in). Other sign-ins end.
     rename           { name }               → { account }   a new name (what it signs in with, and what everyone sees):
                                                              once every RENAME_SECONDS (account.renameAfter: when again)
     devices          {}                     → { devices: [{ id, device, created, seen, current }] }   where it's signed in
     device-end       { id }                 → { devices }   that sign-in ends (another device's: this one's is logout)
     export           {}                     → { export }    everything kept about the account (no secrets: no password
                                                              or recovery hash, no tokens, no passkeys' keys)
     app-allow        { code }               → {}            the Cheevio Companion app on a PC may sign in (the code it shows)
     app-sync         { companion }          → { companion, name }   the app's own stars, goals, notes and cheevos: the newer of the
                                                              two (by its "at") is kept and comes back. Only the app writes them
                                                              (and companion-note, one note from the site).
     app-unlock       { appid, id, time }    → { kept }      an unlock the app just saw (Unix seconds): the home page's "Just
                                                              unlocked" for APP_UNLOCK_DAYS. Its name and picture come from Steam;
                                                              only fresh ones (APP_UNLOCK_FRESH) are kept. No points: Steam's own
                                                              answer still counts them, as ever.
     app-friends      { appid, have }        → { unlocks: [{ name, ach, achName, icon, at }], have: { <ach id>: [names] } }
                                                              what the people it follows and its friends unlocked in that game
                                                              lately, through the app; have (asked for): who has which, as
                                                              Cheevio last loaded their games. Only those whose Steam side it sees.
     companion-note   { appid, id, text }    → { companion } one of the app's notes, written on the site (empty: gone)
     logout           {}                     → {}
     delete           {}                     → { hunter }                      everything about the account, gone */

import { DurableObject } from "cloudflare:workers";
import {
  generateRegistrationOptions, verifyRegistrationResponse, generateAuthenticationOptions, verifyAuthenticationResponse,
} from "@simplewebauthn/server";
import { isoBase64URL } from "@simplewebauthn/server/helpers";
import { socialTables, socialMethods, dropSocial, isSocialAction, isPublicSocialAction, giveNumbers, mutedOf, banOf, frozenOf, frozenAnswer, HELP_WANTS, HUNT_WANTS, OWNER_STEAMID } from "./social.js";
import { hashPassword, passwordParams, attemptHash, storedHash, sameHash, weakPassword, normalPassword, PASSWORD_MAX } from "./passwords.js";
import { FEAT_IDS } from "./feat-ids.js";
import { trouble } from "./problems.js";

// The pages accounts are made and used on, and the passkeys' site (rp ID) for each. Only Cheevio's own:
// a passkey made here works on cheevio.sylent.eu and nowhere else. (localhost: testing on your computer.)
const ACCOUNT_SITES = { "https://cheevio.sylent.eu": "cheevio.sylent.eu", "http://localhost:8000": "localhost" };
const RP_NAME = "Cheevio";
const NAME = /^[A-Za-z0-9_-]{3,20}$/;
// Names only the owner can give (adminRename): 1 to 32 letters (any language), digits, _ . - and single spaces
// between. Sign-in, recovery and profile links take these too; sign-up and self-rename keep NAME.
export const KNOWN_NAME = /^(?=.{1,32}$)[\p{L}\p{N}_.-]+(?: [\p{L}\p{N}_.-]+)*$/u;
const CHALLENGE_SECONDS = 300;
const SESSION_SECONDS = 180 * 86400;   // a sign-in not used for this long ends
const DATA_MAX = 64 * 1024;            // what an account keeps in sync, at most (JSON text)
const BODY_MAX = 96 * 1024;
// Signing in and making accounts: the actions that get the stricter limit per minute (see cheevio.js).
export const ACCOUNT_STRICT = ["register-options", "register-verify", "login-options", "login-verify", "recover",
  "passkey-options", "passkey-verify", "passkey-remove", "recovery-new", "steam-code", "steam-verify", "register-password", "login-password", "password-set", "rename", "export", "app-start"];
const FRESH_SECONDS = 15 * 60;   // a first password, added to a passkey account: only this soon after signing in
const APP_LINK_SECONDS = 10 * 60;   // an app's sign-in code: allowed within this, or asked for again
const APP_LINKS_MAX = 1000;         // codes waiting at once, at most (each is a row till it runs out)
const APP_ACTIONS = ["app-sync", "app-unlock", "app-friends", "logout"];   // all the app's sign-in may do
const COMPANION_MAX = 48 * 1024;    // the app's stars, goals and notes, at most (JSON text)
const NOTE_MAX = 300;               // one of the app's notes on an achievement, at most (characters; the app's NOTE_MAX)
const APP_UNLOCK_FRESH = 60 * 60;   // an unlock older than this when the app tells it isn't news
const APP_UNLOCK_DAYS = 7;          // the app's unlocks are kept this long
const APP_UNLOCKS_AN_HOUR = 60;     // one account's, at most (a game that hands out dozens at once still fits)
const APP_FRIENDS = 40;             // people looked at for app-friends, at most
const LIVE_UNLOCKS = 5;             // the home page's "Just unlocked", at most
const HUNT_NEXT = 4;            // locked achievements shown under a pinned game when none are picked ("Hunting right now")
const PERFECT_WALL_SHOWN = 14;   // perfect games on an Overview's wall (cheevio.js: PERFECT_WALL; the last place: "+N more")
const OLD_NAME_SECONDS = 30 * 86400;   // a name given up (renamed, or the account deleted) stays held this long: old ?p= links don't open a stranger
const FEATS_SINCE = Date.UTC(2026, 11, 1) / 1000;   // no cheevo was unlocked before Cheevio had them
const CLOCK_AHEAD = 300;         // a device's clock may run this far ahead (a cheevo's time past that: not kept)
const OG_LAST = 1000;               // hunters #2 to this number are OG Hunters (js/app.js: OG_LAST)
const RENAME_SECONDS = 7 * 86400;   // a new name: once a week at most (no churning through names, or holding many)
const SEEN_EVERY = 3600;            // a sign-in's "last used": kept to the hour (one write an hour, at most, for each)
// Wrong passwords (or recovery codes) in a row, counted per account *and network* (the visitor's address, an IPv6 /64:
// cheevio.js), passwords and codes apart: so nobody can lock the real owner out from somewhere else.
const LOCK_AFTER = 5;            // wrong tries in a row before that network waits (30 s, doubling, at most LOCK_MAX)
const LOCK_MAX = 15 * 60;

/**
 * One /account/<action> request (past the limits in cheevio.js): its answer. `helpers`, from cheevio.js:
 *   dropHunter(hunter)       takes a deleted account's cheevos out of the rarity counts (the Scoreboard keeps those)
 *   resolve(input)           a Steam profile link or name → its SteamID64 (or null)
 *   steamFacts(ids, rank)    { <steamid>: { name, avatar, level, country, score, rank, perfects: [{ appid, at }] } }
 *   badge                    "owner" or "vip" when the request came with the owner's or a VIP's link (else "")
 *   ownerSteamid             the owner's Steam profile (its account shows the owner's badge)
 *   steamGames(id)           { totals: { owned, started, perfect, achievements, completion, playtime },
 *                              games: [{ appid, got, total, last, playtime }], hunting: { appid, got, total, last, week },
 *                              perfects: [{ appid, at }], perfectAll: [{ appid, at }], rarity: { got, rare }, unrated }
 *                              (or null; hunting may be null)
 *   steamProgress(id, appids) { <appid>: { got, total } }: their progress in those games, as kept
 *   minutes(id, appid)       their minutes played in that game, as Steam last listed them (0: none, or hidden)
 *   unlocks(id, appid)       { <achievement id>: when } they have in that game, as kept (null: not kept)
 *   rate(id)                 rates that player's kept games that aren't yet, after the answer (for rarity)
 *   honours(id)              { champion, championFor, medals: [gold, silver, bronze] }: whichever they have
 *   games(appids)            { <appid>: { name, header } }
 *   achievements(appid)      [{ id, name, description, icon, percent }]: a game's achievements (throws when Steam won't say)
 *   library(id)              [{ appid, name }]: every game on that Steam account (null: private, or Steam didn't answer)
 *   perfected(id, appids)    { <appid>: when (Unix seconds) } of these that the Steam profile has perfect, as Cheevio last saw it
 *   owns(id, appids)         { listed, owned: [appid] }: which of these are in that Steam library, as Cheevio last saw it
 */
export async function accountRequest(request, url, env, cors, helpers = {}) {
  const headers = { ...cors, "Cache-Control": "no-store" };
  const origin = request.headers.get("Origin") ?? "";
  const rpID = ACCOUNT_SITES[origin];
  if (!rpID || !env.ACCOUNTS) return json({ error: "Accounts aren't available here." }, 403, headers);
  if (request.method !== "POST") return json({ error: "Use POST." }, 405, headers);
  const text = await request.text();
  if (text.length > BODY_MAX) return json({ error: "That's too much to keep." }, 413, headers);
  let body;
  try { body = text ? JSON.parse(text) : {}; } catch { return json({ error: "Not JSON." }, 400, headers); }
  if (!body || typeof body !== "object" || Array.isArray(body)) return json({ error: "Not JSON." }, 400, headers);
  const action = url.pathname.slice("/account/".length);
  const token = (request.headers.get("X-Cheevio-Session") ?? "").slice(0, 100);
  try {
    const store = env.ACCOUNTS.get(env.ACCOUNTS.idFromName("accounts"));
    if (action === "steam-code") body.steamid = await helpers.resolve?.(String(body.profile ?? "").slice(0, 200)) ?? "";
    // A favorite, or a game to get help with: its name and picture, from Steam (never the page's word for it).
    if (action === "favorite-add" || action === "help-add" || action === "hunt-add") {
      const appid = Number(body.appid);
      let game = Number.isInteger(appid) && appid > 0 && appid < 1e10 ? (await helpers.games?.([appid]))?.[appid] : null;
      // (Not in the store any more: its name from their own Steam library.)
      if (!game?.name && appid > 0) {
        const { steamid } = (await store.act("my-games", {}, { origin, rpID, token, badge: "" })).body ?? {};
        const mine = steamid ? await Promise.resolve(helpers.library?.(steamid)).catch(() => null) : null;
        game = mine?.find((item) => item.appid === appid) ?? null;
      }
      if (!game?.name) return json({ error: "Couldn't find that game on Steam. Check the link, or try again in a minute." }, 400, headers);
      body.game = { appid, name: String(game.name).slice(0, 200), header: game.header || "" };
      // The achievements the help is for: picked by id, the rest from Steam too.
      const ids = action === "help-add" && Array.isArray(body.achievements) ? [...new Set(body.achievements.map(String))].slice(0, HELP_WANTS) : [];
      body.wants = [];
      if (ids.length) {
        const all = await Promise.resolve(helpers.achievements?.(appid)).catch(() => null);
        if (!all?.length) return json({ error: "Steam didn't give that game's achievements. Try again in a minute." }, 502, headers);
        body.wants = ids.map((id) => all.find((item) => item.id === id)).filter(Boolean).map((item) => ({ id: item.id, name: String(item.name).slice(0, 120),
          text: String(item.description ?? "").slice(0, 240), icon: /^https:\/\//.test(item.icon) ? item.icon : "", percent: item.percent ?? null }));
      }
    }
    // The profile's song: its address made plain, its title from YouTube or Spotify (never the page's word for it).
    if (action === "song") {
      body.song = null;
      if (String(body.url ?? "").trim()) {
        const { song, error } = await songOf(body.url);
        if (!song) return json({ error }, 400, headers);
        body.song = song;
      }
    }
    // A comment on an achievement: only on one the game really has.
    if (action === "ach-comment") {
      const appid = Number(body.appid);
      const all = Number.isInteger(appid) && appid > 0 && appid < 1e10 ? await Promise.resolve(helpers.achievements?.(appid)).catch(() => null) : [];
      if (!all) return json({ error: "Steam didn't give that game's achievements. Try again in a minute." }, 502, headers);
      if (!all.some((item) => item.id === String(body.ach_id ?? ""))) return json({ error: "That game doesn't have this achievement." }, 404, headers);
    }
    // The achievements picked under a pinned game ("Hunting right now"): by id, their names and pictures from Steam.
    if (action === "hunt-wants") {
      const appid = Number(body.appid) || 0;
      const ids = Array.isArray(body.achievements) ? [...new Set(body.achievements.map(String))].slice(0, HUNT_WANTS) : [];
      body.wants = [];
      if (ids.length) {
        const all = await Promise.resolve(helpers.achievements?.(appid)).catch(() => null);
        if (!all?.length) return json({ error: "Steam didn't give that game's achievements. Try again in a minute." }, 502, headers);
        body.wants = ids.map((id) => all.find((item) => item.id === id)).filter(Boolean).map((item) => ({ id: item.id, name: String(item.name).slice(0, 120),
          icon: /^https:\/\//.test(item.icon) ? item.icon : "", percent: item.percent ?? null }));
      }
    }
    // An unlock the app tells: its name, picture and game from Steam (never the app's word for them).
    delete body.found;
    if (action === "app-unlock") {
      const appid = Number(body.appid);
      const fits = Number.isInteger(appid) && appid > 0 && appid < 1e10;
      const [all, games] = fits ? await Promise.all([Promise.resolve(helpers.achievements?.(appid)).catch(() => null),
        Promise.resolve(helpers.games?.([appid])).catch(() => null)]) : [null, null];
      const item = all?.find((it) => it.id === String(body.id ?? ""));
      if (!item) return json({ error: "That game doesn't have this achievement." }, 404, headers);
      body.found = { name: String(item.name).slice(0, 120), icon: /^https:\/\//.test(item.icon) ? item.icon : "",
        percent: Number.isFinite(item.percent) ? item.percent : null, game: String(games?.[appid]?.name ?? "").slice(0, 200) };
    }
    // Passwords: hashed here, so the store only ever gets (and keeps) the hash. See passwords.js.
    if (["register-password", "login-password", "password-set"].includes(action)) {
      const ready = await withPasswordHashes(action, body, store, token, env);
      if (ready.error) return json({ error: ready.error }, ready.status ?? 400, headers);
      body = ready.body;
    }
    // Facts only the helper may give (never the page's word): the linked Steam profile's numbers for a save,
    // and whether a perfect game GG'd is really one of that profile's.
    delete body.checks;
    delete body.perfectOk;
    delete body.huntOk;
    delete body.unlockedAt;
    delete body.played;
    // A vote on how hard a game is, or "this can be missed": only by who has it perfect, or has that achievement, going by
    // Cheevio's own copy of their linked Steam profile's games. (Taking one back needs no check.) "Can't be unlocked
    // anymore" (gone): by anyone with an achievement in the game, as those stuck on this one don't have it.
    if ((action === "hunt-vote" && body.hard !== 0) || (action === "hunt-miss" && body.on)) {
      const appid = Number(body.appid);
      const { steamid } = (await store.act("my-games", {}, { origin, rpID, token, badge: "" })).body ?? {};
      if (steamid && Number.isInteger(appid) && appid > 0) {
        const gone = action === "hunt-miss" && body.kind === "gone";
        const found = await Promise.resolve(action === "hunt-vote" ? helpers.perfected?.(steamid, [appid])
          : gone ? Promise.resolve(helpers.unlocks?.(steamid, appid)).then((unlocks) => unlocks ?? {}) : helpers.steamProgress?.(steamid, [appid]))
          .catch((error) => { trouble("hunt votes:", error); return null; });
        if (!found) return json({ error: "Couldn't check your Steam games just now. Try again in a minute." }, 502, headers);
        body.huntOk = action === "hunt-vote" ? appid in found
          : gone ? Object.keys(found).length > 0 : Boolean(found[appid]?.have?.includes(String(body.ach_id ?? "")));
        if (action === "hunt-vote" && body.huntOk) {
          const minutes = await Promise.resolve(helpers.minutes?.(steamid, appid)).catch((error) => { trouble("hunt votes:", error); return null; });
          if (minutes === null) return json({ error: "Couldn't check your Steam games just now. Try again in a minute." }, 502, headers);
          body.played = minutes > 0;
        }
        if (gone) body.unlockedAt = found[String(body.ach_id ?? "")] ?? 0;
      }
    }
    if (action === "save" && body.data?.feats?.unlocked && Object.keys(body.data.feats.unlocked).some((id) => STEAM_CHECKS[id])) {
      body.checks = await steamChecks(store, token, helpers);
    }
    if (action === "react" && body.on && /^perfect:\d{1,10}$/.test(String(body.item ?? ""))) {
      const appid = Number(String(body.item).slice(8));
      const steamid = await store.steamOf(String(body.name ?? ""));
      const perfected = steamid && appid > 0 ? await Promise.resolve(helpers.perfected?.(steamid, [appid])).catch(() => null) : null;
      body.perfectOk = Boolean(perfected && appid in perfected);
    }
    // New accounts: only so many a day from one network (cheevio.js: ACCOUNTS_A_DAY). Taken before, given back when none was made.
    const making = action === "register-password" || action === "register-verify";
    if (making && (await helpers.accountSlot?.(true)) === false) {
      return json({ error: "That's enough new accounts from your connection for today. Try again tomorrow." }, 429, headers);
    }
    const answer = await store.act(action, body, { origin, rpID, token, badge: helpers.badge ?? "", device: deviceLabel(request.headers.get("User-Agent")),
      net: String(helpers.network ?? "") });
    if (making && !answer.body?.session) await helpers.accountSlot?.(false);
    if (action === "here" && answer.account) {
      // (And, for the owner's Details: what the network they're on has used of today's limits, as the limits count it.)
      const usage = await Promise.resolve(helpers.usageToday?.()).catch(() => null);
      await Promise.all([helpers.memberHere?.(answer.account), usage ? store.noteUsage(answer.account, usage).catch(() => null) : null]);
    }
    // The scoreboard (cheevio.js): a verified account hiding its Steam profile, or asking whether it is; one that
    // stops being verified (Steam unlinked or changed, the account deleted) back on it, if it hid itself.
    if (answer.unhide) await helpers.boardHide?.(answer.unhide, false);
    if (answer.boardHide) {
      const board = await helpers.boardHide?.(answer.boardHide.steamid, answer.boardHide.hide);
      if (!board) return json({ error: "The scoreboard didn't answer. Try again in a minute." }, 502, headers);
      answer.body = { hidden: board.hidden, by: board.who };
    }
    if (action === "delete" && answer.body?.hunter) await helpers.dropHunter?.(answer.body.hunter);
    if (action === "profile" && answer.body?.profile && (!answer.status || answer.status === 200)) await freshenProfile(store, answer.body.profile, helpers);
    // Someone looks at a game with achievements said to be gone: if they unlocked one since, that says it isn't (social.js: noteStillWorks).
    if (answer.goneCheck) {
      const { steamid, appid } = answer.goneCheck;
      const unlocks = await Promise.resolve(helpers.unlocks?.(steamid, appid)).catch(() => null);
      if (unlocks) answer.body.marks = await store.noteStillWorks(steamid, appid, unlocks).catch((error) => { trouble("still works:", error); return null; }) ?? answer.body.marks;
    }
    if (answer.unlocked) await markUnlocked(answer.body, answer.unlocked, helpers);
    // Who has which of the game's achievements, among the app's friends (as Cheevio last loaded their games).
    if (answer.friendSteam) {
      const appid = Number(body.appid);
      const have = {};
      await Promise.all(answer.friendSteam.map(async ({ name, steamid }) => {
        const kept = await Promise.resolve(helpers.steamProgress?.(steamid, [appid])).catch(() => null);
        for (const id of kept?.[appid]?.have ?? []) (have[id] ??= []).push(name);
      }));
      if (body.have) answer.body.have = have;
    }
    if (!answer.status || answer.status === 200) await withSteam(action, answer.body, helpers);
    return json(action === "delete" ? {} : answer.body, answer.status ?? 200, headers);
  } catch (error) {
    trouble("accounts:", error);
    return json({ error: "Something went wrong. Try again in a minute." }, 500, headers);
  }
}

/** A YouTube or Spotify link to one song: { song: { url, title, artist } }, or { error }. Only these sites are ever asked. */
export async function songOf(link) {
  let url;
  try { url = new URL(String(link).trim().slice(0, 500).replace(/^(?!https?:)/i, "https://")); } catch { url = null; }
  const host = url?.hostname.replace(/^(www|m|music)\./, "");
  const video = host === "youtube.com" ? url.searchParams.get("v") ?? /^\/shorts\/([^/]+)/.exec(url.pathname)?.[1] : host === "youtu.be" ? url.pathname.slice(1) : "";
  const track = host === "open.spotify.com" ? /^\/(?:intl-[a-z]+\/)?track\/([A-Za-z0-9]{22})/.exec(url.pathname)?.[1] : "";
  const plain = /^[\w-]{11}$/.test(video ?? "") ? `https://www.youtube.com/watch?v=${video}` : track ? `https://open.spotify.com/track/${track}` : "";
  if (!plain) return { error: "Paste a link to one song on YouTube or Spotify." };
  const site = track ? "https://open.spotify.com/oembed" : "https://www.youtube.com/oembed";
  const response = await fetch(`${site}?format=json&url=${encodeURIComponent(plain)}`, { signal: AbortSignal.timeout(8000) }).catch(() => null);
  const data = response?.ok ? await response.json().catch(() => null) : null;
  const clean = (text, max) => String(text ?? "").replace(/[\p{Cc}\p{Cf}]/gu, " ").replace(/\s+/g, " ").trim().slice(0, max);
  // ("(Official Video)", "[Lyrics]" and the like: left out.)
  const title = clean(clean(data?.title, 200).replace(/\s*[([][^)\]]*\b(official|video|audio|lyrics?|visuali[sz]er|remaster(ed)?|4k|hd)\b[^)\]]*[)\]]/gi, ""), 100) || clean(data?.title, 100);
  if (!title) return { error: response && response.status < 500 && response.status !== 429 ? "That song can't be found, or it's private." : "Couldn't look that song up right now. Try again in a minute." };
  // (Not read from Spotify: the title alone, and the next look at the profile asks again: freshenProfile.)
  const artist = clean(track ? await spotifyArtist(plain) : data.author_name, 60).replace(/ - Topic$/, "");
  return { song: { url: plain, title, artist: title.toLowerCase().includes(artist.toLowerCase()) ? "" : artist } };
}

/** Who a Spotify song (its plain address) is by, from its player page (oEmbed doesn't say): "A, B", or null when it can't be read. */
async function spotifyArtist(url) {
  try {
    const page = await fetch(url.replace("/track/", "/embed/track/"), { signal: AbortSignal.timeout(3000) });
    const data = page.ok ? /<script id="__NEXT_DATA__"[^>]*>(.*?)<\/script>/s.exec(await page.text())?.[1] : null;
    return JSON.parse(data).props.pageProps.state.data.entity.artists.map((artist) => artist.name).join(", ").replace(/[\p{Cc}\p{Cf}]/gu, " ").trim().slice(0, 60) || null;
  } catch { return null; }
}

const HAS_IT_WRITERS = 40;   // writers looked up for one achievement's comments
/**
 * "Has it" on an achievement's comments: `has` on those whose writer unlocked that achievement, as Cheevio last loaded
 * their games. `steamids`: { <comment id>: steamid }, only of writers whose Steam side the viewer may see (social.js).
 */
async function markUnlocked(body, { appid, id, steamids }, helpers) {
  const writers = [...new Set(Object.values(steamids))].slice(0, HAS_IT_WRITERS);
  if (!writers.length || !helpers.steamProgress) return;
  const have = new Set((await Promise.all(writers.map(async (steamid) => {
    const progress = await Promise.resolve(helpers.steamProgress(steamid, [appid])).catch(() => null);
    return progress?.[appid]?.have?.includes(id) ? steamid : null;
  }))).filter(Boolean));
  const mark = (entry) => { if (have.has(steamids[entry.id])) entry.has = true; };
  for (const entry of body.comments ?? [body.comment]) { mark(entry); entry.replies?.forEach(mark); }
}

/**
 * A profile looked at, by its linked Steam profile (even one hidden from the viewer, which shows nothing of it):
 * a Friend of Cheevio given in the owner's panel gets the badge however the account was made; and the Steam
 * name and photo kept with the account (shown on comments and lists) brought up to date with the scoreboard's.
 * And a Spotify song saved without its artist gets it (asked once it could be read: `asked`).
 */
async function freshenProfile(store, profile, helpers) {
  const song = profile.song;
  if (song && !song.artist && !song.asked && song.url.startsWith("https://open.spotify.com/")) {
    const artist = await spotifyArtist(song.url);
    if (artist) profile.song = await Promise.resolve(store.songArtist(profile.name, song.url, artist)).catch(() => null) ?? song;
  }
  const steamid = await Promise.resolve(store.steamOf(profile.name)).catch(() => "");
  if (!steamid) return;
  const [vips, facts] = await Promise.all([
    !profile.badge && helpers.vipIds ? Promise.resolve(helpers.vipIds()).catch(() => null) : null,
    helpers.steamFacts ? Promise.resolve(helpers.steamFacts([steamid], false)).catch(() => null) : null,
  ]);
  if (vips?.includes(steamid)) profile.badge = "vip";
  const seen = facts?.[steamid];
  if (seen?.avatar) await Promise.resolve(store.steamFace(steamid, seen.name ?? "", seen.avatar)).catch(() => null);
}

/** A password action's body, with the hashes in place of the passwords (or { error, status }). */
async function withPasswordHashes(action, body, store, token, env) {
  const pepper = env.PASSWORD_PEPPER;
  if (!pepper || pepper.length < 32) return { error: "Passwords aren't available yet. Use a passkey for now.", status: 503 };
  const tooLong = (text) => normalPassword(text).length > PASSWORD_MAX * 4;   // (no hashing of huge text)
  if (action === "register-password") {
    const name = String(body.name ?? "").trim();
    if (!NAME.test(name)) return { error: "A name of 3 to 20 letters, digits, _ or -." };
    if (tooLong(body.password)) return { error: `Use at most ${PASSWORD_MAX} characters.` };
    const weak = await weakPassword(body.password, name);
    if (weak) return { error: weak };
    return { body: { name, passwordHash: await hashPassword(body.password, pepper), ref: body.ref } };
  }
  if (action === "login-password") {
    const name = String(body.name ?? "").trim();
    if (!KNOWN_NAME.test(name) || !body.password || tooLong(body.password)) return { error: "Wrong name or password.", status: 401 };
    const params = await store.passwordParamsFor(name);
    return { body: { name, attempt: await attemptHash(body.password, params, name, pepper) } };
  }
  // password-set: the signed-in account's salt for the current password, then the new one's checks.
  const mine = await store.passwordParamsForToken(token);
  if (!mine) return { error: "Not signed in.", status: 401 };
  if (tooLong(body.password) || tooLong(body.current ?? "")) return { error: `Use at most ${PASSWORD_MAX} characters.` };
  const weak = await weakPassword(body.password, mine.name);
  if (weak) return { error: weak };
  return { body: {
    current: mine.params && body.current ? await attemptHash(body.current, mine.params, mine.name, pepper) : "",
    passwordHash: await hashPassword(body.password, pepper),
  } };
}

/** A profile's or feed's Steam side, added: Hunt Score and rank, and the games perfected lately (with names). */
async function withSteam(action, body, helpers) {
  // The Steam profile's proven Cheevio account (?u=): the level's Steam-side parts beside the account's own.
  if (action === "by-steam" && body.account?.xp && body.account.steamid && helpers.xpFacts) {
    const xp = await Promise.resolve(helpers.xpFacts(body.account.steamid)).catch(() => null);
    if (xp) Object.assign(body.account.xp, xp);
    return;
  }
  // Good Sport: a GG to someone with a higher Hunt Score (both with a Steam profile linked).
  if (action === "react") {
    const { steamids } = body;
    delete body.steamids;
    if (!steamids || !helpers.steamFacts) return;
    // (The GG is saved already: scores that can't be read don't make it fail.)
    const facts = await Promise.resolve(helpers.steamFacts(steamids, false)).catch(() => null);
    const [mine, theirs] = steamids.map((steamid) => facts?.[steamid]?.score);
    if (mine != null && theirs > mine) body.earned.push("good-sport");
    return;
  }
  // Better Together: a game one asked help with and the other offered, perfected by both: the one who asked after the offer.
  if (action === "profile" && body.helped) {
    const pairs = body.helped;
    const mine = body.profile.steam?.steamid;
    delete body.helped;
    if (pairs.length && mine && helpers.perfected) {
      const perfected = (steamid, list) => Promise.resolve(helpers.perfected(steamid, [...new Set(list.map((pair) => pair.appid))])).catch(() => ({}));
      const done = (pair, whose, steamid) => pair.appid in whose && (steamid !== pair.asked || whose[pair.appid] >= pair.at);
      const own = await perfected(mine, pairs);
      const left = pairs.filter((pair) => done(pair, own, mine));
      const others = [...new Set(left.map((pair) => (pair.asked === mine ? pair.offered : pair.asked)))].slice(0, 5);
      const found = await Promise.all(others.map(async (steamid) => {
        const shared = left.filter((pair) => pair.asked === steamid || pair.offered === steamid);
        const theirs = await perfected(steamid, shared);
        return shared.some((pair) => done(pair, theirs, steamid));
      }));
      if (found.includes(true)) body.earned.push("better-together");
    }
  }
  // Hunting buddies: only the games in your own library.
  if (action === "buddies") {
    const { steamid } = body;
    delete body.steamid;
    body.linked = Boolean(steamid);
    const mine = steamid && body.items.length
      ? await Promise.resolve(helpers.owns?.(steamid, [...new Set(body.items.map((item) => item.appid))])).catch(() => null) : null;
    body.listed = !body.items.length || Boolean(mine?.listed);
    const owned = new Set(mine?.owned ?? []);
    body.items = body.items.filter((item) => owned.has(item.appid));
    // (`loaded`: Cheevio has your achievements in it, so the page links to its page there, not to Steam's store.)
    const ids = [...new Set(body.items.map((item) => item.appid))];
    const parts = Array.from({ length: Math.ceil(ids.length / 30) }, (_, i) => ids.slice(i * 30, i * 30 + 30));
    const kept = Object.assign({}, ...await Promise.all(parts.map((part) => Promise.resolve(helpers.steamProgress?.(steamid, part)).catch(() => null))));
    for (const item of body.items) if (kept[item.appid]) item.loaded = true;
    return;
  }
  // The game pickers: every game on your own Steam account.
  if (action === "my-games") {
    const { steamid } = body;
    delete body.steamid;
    body.linked = Boolean(steamid);
    body.games = steamid ? await Promise.resolve(helpers.library?.(steamid)).catch(() => null) ?? null : null;
    return;
  }
  // Notifications: the names of the perfected games that got a GG.
  if (action === "alerts") {
    const appids = [...new Set(body.items.filter((item) => item.kind === "gg" && item.item.startsWith("perfect:")).map((item) => Number(item.item.slice(8))))].slice(0, 20);
    const info = appids.length ? await Promise.resolve(helpers.games?.(appids)).catch(() => null) ?? {} : {};
    for (const item of body.items) if (item.item.startsWith("perfect:")) item.text = info[item.item.slice(8)]?.name ?? "";
    return;
  }
  // The last new GG, for the flame to bring: the name of the perfected game.
  if (action === "here") {
    const appid = body.gg?.item.startsWith("perfect:") ? Number(body.gg.item.slice(8)) : 0;
    if (appid) body.gg.text = (await Promise.resolve(helpers.games?.([appid])).catch(() => null))?.[appid]?.name ?? "";
    return;
  }
  if (!helpers.steamFacts) return;
  // (The owner's own Steam profile linked: the owner's badge, however the account was made.)
  if (action === "profile" && helpers.ownerSteamid && body.profile?.steam?.steamid === helpers.ownerSteamid) body.profile.badge = "owner";
  if (action === "profile" && body.profile?.steam) {
    const steamid = body.profile.steam.steamid;
    // The Cheevio level's Steam-side parts (owned games, perfect games, finished sets: cheevio.js: xpFacts).
    if (body.profile.xp && helpers.xpFacts) {
      const xp = await Promise.resolve(helpers.xpFacts(steamid)).catch(() => null);
      if (xp) Object.assign(body.profile.xp, xp);
    }
    const facts = (await helpers.steamFacts([steamid], true))?.[steamid];
    if (facts) {
      // Their library, as Cheevio last loaded it (see steamGames), and their weekly challenge honours.
      const [found, honours] = await Promise.all([
        Promise.resolve(helpers.steamGames?.(steamid)).catch(() => null),
        Promise.resolve(helpers.honours?.(steamid)).catch(() => null),
      ]);
      const library = found?.totals?.started ? found : null;
      const perfects = facts.perfects.slice(0, 12);
      // The Overview's wall of perfect games, as they chose (social.js: perfects-show): the latest, the oldest, or the
      // ones they picked (only those still perfect; none left: the latest).
      const show = body.profile.perfectsShow ?? { mode: "recent", appids: [] };
      const every = library?.perfectAll ?? [];
      const picked = show.mode === "chosen" ? show.appids.map((appid) => every.find((game) => game.appid === appid)).filter(Boolean) : [];
      const wall = picked.length ? picked : show.mode === "oldest" ? every.slice(-PERFECT_WALL_SHOWN).reverse() : library?.perfects ?? [];
      // Every game named at once.
      const appids = [...new Set([...perfects, ...(library?.games ?? []), ...wall,
        ...(library?.hunting ? [library.hunting] : [])].map((item) => item.appid))];
      const info = appids.length ? await Promise.resolve(helpers.games?.(appids)).catch(() => null) : null;
      const named = (list) => list.map((item) => ({ ...item, name: info?.[item.appid]?.name ?? "", header: info?.[item.appid]?.header ?? "" }));
      body.profile.steam = { ...body.profile.steam, ...facts, ...(honours ?? {}), perfects: named(perfects),
        name: body.profile.steam.name || facts.name, avatar: facts.avatar || body.profile.steam.avatar };
      // Their library: totals, the games they hunted most recently, the latest perfect ones, the one they're
      // hunting now (named), and how many of their unlocks are rare.
      if (library) {
        body.profile.steam.library = {
          totals: library.totals, games: named(library.games), perfects: named(wall), perfectsMode: picked.length ? "chosen" : show.mode === "oldest" ? "oldest" : "recent",
          // (Their own: every perfect game's appid, for picking the wall's.)
          ...(body.viewer?.self ? { perfectIds: every.map((game) => game.appid) } : {}),
          hunting: library.hunting ? named([library.hunting])[0] : null, rarity: library.rarity ?? null,
        };
        // Their progress in the games shown by themselves on the profile. `known`: the ones Cheevio has, however long ago
        // they were hunted (`games` has only the latest): the page links those to Cheevio, the rest to Steam.
        const cards = [...new Set([body.profile.hunts, body.profile.favorites, body.profile.help].flatMap((list) => (list ?? []).map((game) => game.appid)))];
        const progress = cards.length ? await Promise.resolve(helpers.steamProgress?.(steamid, cards)).catch(() => null) : null;
        body.profile.steam.library.known = cards.filter((appid) => progress?.[appid]);
        // "Hunting right now": how far they are in each pinned game, as kept, and the achievements under it: the ones
        // they picked (each with whether they have it now), or else the next ones, the most common first (HUNT_NEXT;
        // `left`: all those still locked).
        if (body.profile.hunts?.length) {
          body.profile.hunts = await Promise.all(body.profile.hunts.map(async (game) => {
            const { have, ...mine } = progress?.[game.appid] ?? {};
            const got = new Set(have ?? []);
            const out = { ...game, ...mine };
            if (game.wants?.length) {
              out.cheevos = game.wants.map((want) => ({ ...want, achieved: got.has(want.id) }));
              out.picked = true;
            } else if (have) {
              const all = await Promise.resolve(helpers.achievements?.(game.appid)).catch(() => null) ?? [];
              const locked = all.filter((item) => !got.has(item.id)).sort((a, b) => (b.percent ?? -1) - (a.percent ?? -1));
              out.cheevos = locked.slice(0, HUNT_NEXT).map((item) => ({ id: item.id, name: String(item.name ?? ""),
                icon: /^https:\/\//.test(item.icon) ? item.icon : "", percent: item.percent ?? null, achieved: false }));
              out.left = locked.length;
            }
            return out;
          }));
        }
        // Games kept before rarity was (or whose percentages Steam didn't give): rated after this answer.
        if (library.unrated > 0) helpers.rate?.(steamid);
      }
    }
  }
  if (action === "feed" && body.people?.length) {
    const linked = body.people.filter((person) => person.steamid);
    const facts = linked.length ? await helpers.steamFacts(linked.map((person) => person.steamid), false) ?? {} : {};
    const since = Date.now() / 1000 - 30 * 86400;
    const perfects = linked.flatMap((person) => (facts[person.steamid]?.perfects ?? [])
      .filter((item) => item.at > since).map((item) => ({ who: person.name, item: `perfect:${item.appid}`, at: item.at, appid: item.appid, steamid: person.steamid })));
    perfects.sort((a, b) => b.at - a.at);
    const shown = perfects.slice(0, 30);
    // (Names that can't be had now: the feed still comes, without them.)
    const info = shown.length ? await Promise.resolve(helpers.games?.([...new Set(shown.map((item) => item.appid))].slice(0, 20))).catch(() => null) ?? {} : {};
    body.items = [...body.items, ...shown.map((item) => ({ ...item, game: info[item.appid] ?? null }))].sort((a, b) => b.at - a.at);
  }
}

function json(body, status, headers) {
  return new Response(JSON.stringify(body), { status, headers: { ...headers, "Content-Type": "application/json; charset=utf-8" } });
}

const randomBytes = (n) => crypto.getRandomValues(new Uint8Array(n));
const hex = (bytes) => [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
async function sha256(text) {
  return hex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))));
}
// Recovery codes: 20 characters of Crockford's base32 (no I, L, O or U to misread), 100 random bits, in fours.
const CODE_LETTERS = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
function newRecoveryCode() {
  const chars = [...randomBytes(20)].map((byte) => CODE_LETTERS[byte % 32]).join("");
  return chars.match(/.{4}/g).join("-");
}
/**
 * The app's stars, goals and notes as it sent them, each part checked (ids and lengths), or null when they're
 * not that. "at": when they last changed (ms), never later than now.
 */
const COMPANION_FEATS = ["sync-or-swim", "called-it", "silent-night", "do-not-disturb", "overtime"];
function cleanCompanion(value, now) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const map = (item) => (item && typeof item === "object" && !Array.isArray(item) ? Object.entries(item) : []);
  const game = (key) => /^\d{1,10}$/.test(key);
  const text = (item, max) => typeof item === "string" && item.length > 0 && item.length <= max;
  const out = {
    hunts: Object.fromEntries(map(value.hunts).filter(([key, ids]) => game(key) && Array.isArray(ids)).slice(0, 500)
      .map(([key, ids]) => [key, [...new Set(ids.filter((id) => text(id, 100)))].slice(0, 500)])),
    goals: Object.fromEntries(map(value.goals).filter(([key, id]) => game(key) && text(id, 100))),
    notes: Object.fromEntries(map(value.notes).filter(([key, note]) => /^\d{1,10}:.{1,100}$/.test(key) && text(note, 300))),
    at: Math.min(Number(value.at) || 0, now * 1000 + 60_000),
    // The app's own cheevos it saw (js/app.js: syncAccount unlocks them).
    feats: [...new Set((Array.isArray(value.feats) ? value.feats : []).filter((id) => COMPANION_FEATS.includes(id)))],
  };
  return JSON.stringify(out).length <= COMPANION_MAX ? out : null;
}
const plainCode = (code) => String(code ?? "").toUpperCase().replace(/[^0-9A-Z]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1");
/** A sign-in's device, from its browser's User-Agent: "Chrome on Windows". Only a label (the browser says it). */
// The cheevos earned from the ♡ profile's Steam stats or its place on the boards: kept in step with
// PROVEN_FEATS in js/app.js (the "Your Steam profile" group, and the board ones). See save().
const PROVEN_FEATS = new Set(("perfectionist perfectionist-2 full-stack perfectionist-3 needle addict fresh-unlock weekend-warrior on-fire grand-collector "
  + "saving-people over-9000 bay-harbor pure quality-time necromancer pile-of-shame bundle-victim window-shopper valve-time new-game-plus "
  + "pixel-perfect early-bird instant-classic birthday-gift free-spirit castaway butterfly-effect glass-half-full im-back-baby friday-hunter "
  + "day-one frank-castle fight-club float-down-here speed-freak one-more-run absolute-cinema coin carl long-haul so-close baby-steps "
  + "achievement-diet snowball speedrun zero-to-hero overkill balanced-diet night-shift insomniac jack-of-all-trades jack-of-all-trades-2 jack-of-all-trades-3 "
  + "commitment-issues tutorial-expert alpha-omega sequel-hunter mastered-remaster deja-vu all-year-round combo-breaker library-card "
  + "main-character two-weeks-notice free-trial trusted-dealer patient-gamer short-king simulation-theory big-spender biome-hopper "
  + "old-faithful second-chance for-the-plot franchise-fan moving-target "
  + "peaceful-life five-more-minutes half-a-day nice-run welcome-back one-more-turn "
  + "triple-digits honest-work year-of-my-life wrong-button no-thoughts "
  + "among-friends together one-who-knocks dethroned samcro fellowship friend-of-a-friend place-of-power one-of-us squad-goals "
  + "among-the-best very-best prime-asset champion podium group-effort aura-farming paul-allen").split(" "));

/**
 * How a name looks: lower case, capital I, small l, 1 and | as one letter, O and 0 as one, and - and _ left out.
 * Two names that look the same can't both be taken ("SyIent" for "Sylent").
 */
export const nameLook = (name) => String(name ?? "").toLowerCase().replace(/[il1|]/g, "l").replace(/0/g, "o").replace(/[-_]/g, "");

/**
 * Cheevos sent by a device, made fit to keep (in place): only Cheevio's own ids (FEAT_IDS), with times from
 * FEATS_SINCE to now (a clock a little ahead: now; far in the future: not kept, or the time kept before).
 * `had`: what the account kept. `checks`: what the helper knows of the linked Steam profile (accountRequest's
 * steamChecks), for the cheevos it can check (STEAM_CHECKS): a new one that the numbers don't back isn't kept.
 */
/**
 * What wrong passwords and recovery codes are counted under (sign_fails.account): the account's id, or for a name
 * with no account, the name itself, so both lock out alike and the lockout doesn't tell which names exist.
 */
const failKey = (account, nameKey) => account?.id ?? `name:${nameKey}`;

export function cleanFeats(unlocked, had, now, checks = null) {
  for (const [id, at] of Object.entries(unlocked)) {
    const time = Math.floor(Number(at));
    const before = Number(had?.[id]) || 0;
    if (!FEAT_IDS.has(id)) { delete unlocked[id]; continue; }
    // A broken time (null, 0, text): a cheevo the account kept keeps its own time; a new one isn't taken.
    if (!Number.isFinite(time) || time <= 0) { if (before) unlocked[id] = before; else delete unlocked[id]; continue; }
    if (time > now + CLOCK_AHEAD) {
      if (before) unlocked[id] = before; else delete unlocked[id];
      continue;
    }
    unlocked[id] = Math.max(FEATS_SINCE, Math.min(time, now));
    if (!before && STEAM_CHECKS[id] && !(checks && STEAM_CHECKS[id](checks))) delete unlocked[id];
  }
}

// The Steam cheevos the helper can check from what it knows (the scoreboard, the player's kept games): the
// same thresholds as js/app.js (checkOwnProfile, the boards). The others can only be taken on trust from a
// linked Steam profile (PROVEN_FEATS).
const STEAM_CHECKS = {
  perfectionist: (c) => c.perfect >= 1,
  "perfectionist-2": (c) => c.perfect >= 25,
  "full-stack": (c) => c.perfect >= 64,
  "perfectionist-3": (c) => c.perfect >= 100,
  "saving-people": (c) => c.achievements >= 1000,
  "over-9000": (c) => c.achievements > 9000,
  "grand-collector": (c) => c.owned >= 2500,
  "prime-asset": (c) => c.rank >= 1 && c.rank <= 50,
  "among-the-best": (c) => c.rank >= 1 && c.rank <= 10,
  "very-best": (c) => c.rank === 1,
  champion: (c) => Boolean(c.champion),
  podium: (c) => Boolean(c.champion) || c.medals > 0,
};

/** What the helper knows of the signed-in account's linked Steam profile, for cleanFeats (null: none linked). */
async function steamChecks(store, token, helpers) {
  const { steamid } = (await store.act("my-games", {}, { token, badge: "" })).body ?? {};
  if (!steamid) return null;
  const [games, facts, honours] = await Promise.all([
    Promise.resolve(helpers.steamGames?.(steamid)).catch(() => null),
    Promise.resolve(helpers.steamFacts?.([steamid], true)).catch(() => null),
    Promise.resolve(helpers.honours?.(steamid)).catch(() => null),
    // (Also has the kept games' main sets worked out, when some aren't yet: the perfect games count them.)
    Promise.resolve(helpers.xpFacts?.(steamid)).catch(() => null),
  ]);
  const totals = games?.totals ?? {};
  return { steamid, perfect: Number(totals.perfect) || 0, achievements: Number(totals.achievements) || 0, owned: Number(totals.owned) || 0,
    rank: Number(facts?.[steamid]?.rank) || 0, champion: Boolean(honours?.champion),
    medals: (Array.isArray(honours?.medals) ? honours.medals : []).reduce((sum, n) => sum + (Number(n) || 0), 0) };
}

export function deviceLabel(agent) {
  const ua = String(agent ?? "").slice(0, 500);
  const browser = /Edg(?:e|A|iOS)?\//.test(ua) ? "Edge" : /OPR\/|Opera/.test(ua) ? "Opera" : /SamsungBrowser\//.test(ua) ? "Samsung Internet"
    : /Firefox\/|FxiOS\//.test(ua) ? "Firefox" : /Chrome\/|CriOS\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "";
  const system = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? "Android" : /Windows/.test(ua) ? "Windows"
    : /CrOS/.test(ua) ? "ChromeOS" : /Mac OS X|Macintosh/.test(ua) ? "Mac" : /Linux/.test(ua) ? "Linux" : "";
  return browser && system ? `${browser} on ${system}` : browser || system || "Unknown device";
}

/** An account's noted usage (noteUsage), if it's today's; else null. */
function todaysUsage(text) {
  try {
    const usage = JSON.parse(text || "null");
    return usage?.day === new Date().toISOString().slice(0, 10) ? usage : null;
  } catch { return null; }
}

/** The owner's reason for a ban or a freeze, on one line. */
const cleanReason = (text) => String(text ?? "").replace(/[\u0000-\u001f\u007f\s]+/g, " ").trim().slice(0, 120);

export class Accounts extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS accounts (
      id TEXT PRIMARY KEY, name TEXT, name_key TEXT UNIQUE, hunter TEXT, created INTEGER,
      data TEXT, version INTEGER DEFAULT 0, synced INTEGER, recovery TEXT)`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS passkeys (
      id TEXT PRIMARY KEY, account TEXT, public_key TEXT, counter INTEGER, transports TEXT, created INTEGER, used INTEGER)`);
    this.sql.exec("CREATE INDEX IF NOT EXISTS passkeys_account ON passkeys (account)");
    if (!this.sql.exec("SELECT 1 FROM pragma_table_info('passkeys') WHERE name = 'device'").toArray().length) this.sql.exec("ALTER TABLE passkeys ADD COLUMN device TEXT");
    this.sql.exec("CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, account TEXT, created INTEGER, seen INTEGER)");
    this.sql.exec("CREATE INDEX IF NOT EXISTS sessions_account ON sessions (account)");
    if (!this.sql.exec("SELECT 1 FROM pragma_table_info('sessions') WHERE name = 'device'").toArray().length) this.sql.exec("ALTER TABLE sessions ADD COLUMN device TEXT");
    // "app": the Cheevio Companion app's sign-in (APP_ACTIONS only).
    if (!this.sql.exec("SELECT 1 FROM pragma_table_info('sessions') WHERE name = 'scope'").toArray().length) this.sql.exec("ALTER TABLE sessions ADD COLUMN scope TEXT");
    // An app's sign-in code: the SHA-256 of its secret, and the account once allowed.
    this.sql.exec("CREATE TABLE IF NOT EXISTS app_links (code TEXT PRIMARY KEY, secret TEXT, created INTEGER, account TEXT)");
    // Unlocks the app told (app-unlock), with their name, picture and game as Steam has them; at: when (Unix seconds).
    this.sql.exec(`CREATE TABLE IF NOT EXISTS app_unlocks (account TEXT, appid INTEGER, ach TEXT, name TEXT, icon TEXT, percent REAL,
      game TEXT, at INTEGER, PRIMARY KEY (account, appid, ach))`);
    this.sql.exec("CREATE INDEX IF NOT EXISTS app_unlocks_at ON app_unlocks (at)");
    this.sql.exec(`CREATE TABLE IF NOT EXISTS challenges (
      id TEXT PRIMARY KEY, challenge TEXT, kind TEXT, account TEXT, name TEXT, user_id TEXT, expires INTEGER)`);
    socialTables(this.sql);
    // Passwords (added later): the stored hash (passwords.js), and wrong tries in a row / when it may try again.
    // (And, later still, when it last took a new name: see rename.)
    for (const [column, type] of [["password", "TEXT"], ["failed", "INTEGER DEFAULT 0"], ["locked_until", "INTEGER DEFAULT 0"], ["renamed", "INTEGER DEFAULT 0"],
      ["name_look", "TEXT"], ["usage", "TEXT"], ["feats_set", "TEXT"], ["invited_by", "TEXT"]]) {   // (invited_by: whose profile link brought it, see createAccount)   // (feats_set: the cheevos the owner gave or took, see adminCheevo)
      if (!this.sql.exec("SELECT 1 FROM pragma_table_info('accounts') WHERE name = ?", column).toArray().length) {
        this.sql.exec(`ALTER TABLE accounts ADD COLUMN ${column} ${type}`);
      }
    }
    // How each name looks (nameLook), for names that look alike; filled in for accounts from before.
    for (const row of this.sql.exec("SELECT id, name FROM accounts WHERE name_look IS NULL").toArray()) {
      this.sql.exec("UPDATE accounts SET name_look = ? WHERE id = ?", nameLook(row.name), row.id);
    }
    this.sql.exec("CREATE INDEX IF NOT EXISTS accounts_look ON accounts (name_look)");
    // Names given up, held OLD_NAME_SECONDS (account: whose it was, still found by it; NULL: a deleted account's).
    this.sql.exec("CREATE TABLE IF NOT EXISTS old_names (name_key TEXT PRIMARY KEY, name_look TEXT, account TEXT, until INTEGER)");
    // Wrong tries, by account, network and kind ("password" or "code"): see LOCK_AFTER.
    this.sql.exec(`CREATE TABLE IF NOT EXISTS sign_fails (account TEXT, net TEXT, kind TEXT, failed INTEGER, locked_until INTEGER, at INTEGER,
      PRIMARY KEY (account, net, kind))`);
    this.sql.exec("CREATE TABLE IF NOT EXISTS cleanups (name TEXT PRIMARY KEY, at INTEGER)");
    // The one-time XP backfill's place (see xpBackfillBatch below): the last account rowid handed out, and
    // a done flag once every account with a Steam profile has been through.
    this.sql.exec("CREATE TABLE IF NOT EXISTS xpfill (id INTEGER PRIMARY KEY, cursor INTEGER, done INTEGER)");
    this.cleanFakes();
  }

  /**
   * Once (2026-12-16): what made-up saves left behind. Cheevos with ids Cheevio doesn't have or times in the
   * future, showcase picks the account doesn't have, and GGs on cheevos their profile doesn't have.
   * (GGs on perfect games can't be checked here: they're checked when given from now on.)
   */
  cleanFakes() {
    if (this.sql.exec("SELECT 1 FROM cleanups WHERE name = 'fakes-2026-12-16'").toArray().length) return;
    const now = Math.floor(Date.now() / 1000);
    for (const row of this.sql.exec("SELECT id, data, showcase FROM accounts").toArray()) {
      let data = null;
      try { data = row.data ? JSON.parse(row.data) : null; } catch { /* left as it is */ }
      const unlocked = data?.feats?.unlocked && typeof data.feats.unlocked === "object" ? data.feats.unlocked : null;
      if (unlocked) {
        for (const [id, at] of Object.entries(unlocked)) {
          if (!FEAT_IDS.has(id) || !(Number(at) > 0) || Number(at) > now + CLOCK_AHEAD) delete unlocked[id];
        }
        this.sql.exec("UPDATE accounts SET data = ? WHERE id = ?", JSON.stringify(data), row.id);
      }
      let showcase = [];
      try { showcase = JSON.parse(row.showcase || "[]"); } catch { /* none */ }
      const kept = showcase.filter((id) => unlocked && Object.hasOwn(unlocked, id));
      if (kept.length !== showcase.length) this.sql.exec("UPDATE accounts SET showcase = ? WHERE id = ?", JSON.stringify(kept), row.id);
      for (const reaction of this.sql.exec("SELECT DISTINCT item FROM reactions WHERE target = ? AND item LIKE 'feat:%'", row.id).toArray()) {
        if (!unlocked || !(reaction.item.slice(5) in unlocked)) this.sql.exec("DELETE FROM reactions WHERE target = ? AND item = ?", row.id, reaction.item);
      }
    }
    this.sql.exec("INSERT INTO cleanups (name, at) VALUES ('fakes-2026-12-16', ?)", now);
  }

  /**
   * For the home page's "Live on Cheevio" (cheevio.js: /home): the newest account { name, number, created } (or null),
   * and how many OG Hunter numbers (#2 to #OG_LAST) are still to be given.
   */
  homeFacts() {
    const newest = this.sql.exec("SELECT name, number, created FROM accounts WHERE number IS NOT NULL ORDER BY created DESC LIMIT 1")
      .toArray()[0] ?? null;
    const last = this.sql.exec("SELECT last FROM hunter_numbers").toArray()[0]?.last ?? 0;
    return { newest, ogLeft: Math.max(0, OG_LAST - last), ogTotal: OG_LAST };
  }

  /** Every Steam profile proven by an account (the home page's shared goal counts only these; frozen accounts left out). */
  verifiedSteam() {
    return this.sql.exec("SELECT steamid FROM accounts WHERE steamid IS NOT NULL AND steamid != '' AND COALESCE(frozen, 0) = 0").toArray().map((row) => row.steamid);
  }

  /** The Steam profile linked to the account of this name (for a GG on one of its perfect games), or "". */
  steamOf(name) {
    return this.findAccount(name)?.steamid ?? "";
  }

  /** The Steam name and photo kept with the account linked to this Steam profile, as the scoreboard last saw them. */
  steamFace(steamid, name, avatar) {
    if (!/^7656\d{13}$/.test(String(steamid)) || !/^https:\/\/[^\s"<>]+$/.test(String(avatar))) return;
    this.sql.exec(`UPDATE accounts SET steam_avatar = ?2, steam_name = COALESCE(NULLIF(?3, ''), steam_name)
      WHERE steamid = ?1 AND (steam_avatar IS NOT ?2 OR (?3 != '' AND steam_name IS NOT ?3))`, steamid, avatar, String(name).slice(0, 64));
  }

  /** The artist of a profile's song, found after it was saved (freshenProfile): the song as kept now, or null when it's another one by now. */
  songArtist(name, url, artist) {
    const account = this.findAccount(name);
    const song = JSON.parse(account?.song || "null");
    if (song?.url !== url) return null;
    const told = song.title.toLowerCase().includes(artist.toLowerCase()) || this.stoppedWord(artist);
    const kept = { ...song, artist: told ? "" : artist, asked: true };
    this.sql.exec("UPDATE accounts SET song = ? WHERE id = ?", JSON.stringify(kept), account.id);
    return kept;
  }

  // --- The one-time XP backfill (cheevio.js: xpBackfill, on the 15-minute cron) ---------------------------
  // The games kept before a game's XP was worked out as it is kept still miss theirs. This hands out the
  // accounts with a Steam profile a few at a time, by their rowid, and keeps the place reached, so a stopped
  // run starts where it left off. Once every account has been through, the done flag stops it for good.
  // (An account that links its Steam profile only later is filled by its own profile looks, see xpFacts.)

  /** The next accounts to fill: [{ rowid, steamid }], or { done: true } when there are none left. */
  xpBackfillBatch(limit) {
    const row = this.sql.exec("SELECT cursor, done FROM xpfill WHERE id = 1").toArray()[0];
    if (row?.done) return { done: true, accounts: [] };
    const accounts = this.sql.exec(`SELECT rowid, steamid FROM accounts WHERE steamid IS NOT NULL AND steamid <> ''
      AND rowid > ? ORDER BY rowid LIMIT ?`, row?.cursor ?? 0, Math.max(1, Math.min(50, Number(limit) || 1))).toArray()
      .map((item) => ({ rowid: item.rowid, steamid: item.steamid }));
    if (!accounts.length) {
      this.sql.exec("INSERT INTO xpfill (id, cursor, done) VALUES (1, ?, 1) ON CONFLICT (id) DO UPDATE SET done = 1",
        row?.cursor ?? 0);
      return { done: true, accounts: [] };
    }
    return { done: false, accounts };
  }

  /** The place reached: the last account rowid whose fill finished (the next batch starts after it). */
  xpBackfillCursor(rowid) {
    this.sql.exec(`INSERT INTO xpfill (id, cursor, done) VALUES (1, ?, 0)
      ON CONFLICT (id) DO UPDATE SET cursor = excluded.cursor`, Number(rowid) || 0);
  }

  /**
   * For the cheevos' rarity (cheevio.js: /feats): the signed-in account's hunter id and the cheevos it keeps
   * (counted as they are, not as the browser says), or null when the sign-in isn't one.
   */
  async featsFor(token) {
    const account = await this.signedIn(token, Math.floor(Date.now() / 1000));
    if (!account) return null;
    let unlocked = {};
    try { unlocked = JSON.parse(account.data || "{}")?.feats?.unlocked ?? {}; } catch { /* none */ }
    return { hunter: account.hunter, ids: Object.keys(unlocked).filter((id) => FEAT_IDS.has(id)) };
  }

  /** An action (see the top of this file): { status?, body }. */
  async act(action, body, { origin, rpID, token, badge = "", device = "", net = "" }) {
    const now = Math.floor(Date.now() / 1000);
    // (A new sign-in: which device it's on, for the account's list of them.)
    const labelled = async (answer) => {
      if (answer?.body?.session) this.sql.exec("UPDATE sessions SET device = ? WHERE token = ?", device || null, await sha256(answer.body.session));
      return answer;
    };
    if (["register-options", "register-verify", "register-password"].includes(action) && !this.switches().join) {   // (the owner's emergency switch)
      return { status: 403, body: { error: "New accounts are off for a little while. Try again later." } };
    }
    switch (action) {
      case "register-options": return this.registerOptions(body, rpID, now);
      case "register-verify": return labelled(this.badged(await this.registerVerify(body, origin, rpID, now, device), badge));
      case "login-options": return this.loginOptions(rpID, now);
      case "login-verify": return labelled(await this.loginVerify(body, origin, rpID, now));
      case "recover": return labelled(await this.recover(body, now, net));
      case "register-password": return labelled(this.badged(await this.registerPassword(body, now), badge));
      case "login-password": return labelled(await this.loginPassword(body, now, net));
      case "app-start": return this.appStart(now);
      case "app-poll": return this.appPoll(body, now);
    }
    // The app's sign-in: its sync only (not even what a visitor may see).
    if (/^[A-Za-z0-9_-]{30,100}$/.test(token) && !APP_ACTIONS.includes(action)
      && this.sql.exec("SELECT scope FROM sessions WHERE token = ?", await sha256(token)).toArray()[0]?.scope === "app") {
      return { status: 403, body: { error: "The app's sign-in can only sync the app." } };
    }
    // Profiles are public: a sign-in only adds how the viewer stands with one.
    if (isPublicSocialAction(action)) return this.social(action, body, await this.signedIn(token, now, device), now);
    // The rest: signed in only.
    let account = await this.signedIn(token, now, device);
    if (!account) return { status: 401, body: { error: "Not signed in.", signedOut: true } };
    const frozen = frozenAnswer(account, action);
    if (frozen) return frozen;
    if (isSocialAction(action)) return this.social(action, body, account, now);
    switch (action) {
      case "me":
        // (The owner's own Steam profile linked: the owner's badge, kept from now on.)
        if (this.giveBadge(account, account.steamid === OWNER_STEAMID ? "owner" : badge)) account = this.sql.exec("SELECT * FROM accounts WHERE id = ?", account.id).toArray()[0];
        return { body: { account: this.summary(account), data: account.data ? JSON.parse(account.data) : null, version: account.version } };
      case "save": return this.save(account, body, now);
      case "app-allow": return this.appAllow(account, body, now);
      case "app-sync": return this.appSync(account, body, now);
      case "app-unlock": return this.appUnlock(account, body, now);
      case "app-friends": return this.appFriends(account, body, now);
      case "companion-note": return this.companionNote(account, body, now);
      case "passkey-options": return this.passkeyOptions(account, rpID, now);
      case "passkey-verify": return this.passkeyVerify(account, body, origin, rpID, now, device);
      case "passkeys": return { body: { passkeys: await this.passkeysOf(account) } };
      case "passkey-remove": return this.passkeyRemove(account, body, token, now);
      case "password-set": return this.passwordSet(account, body, token, now, net);
      case "rename": return this.rename(account, body, now);
      case "devices": return { body: { devices: await this.devicesOf(account, token) } };
      case "device-end": {
        const id = String(body.id ?? "");
        if (!/^[0-9a-f]{12}$/.test(id)) return { status: 400, body: { error: "No such sign-in." } };
        if ((await sha256(token)).startsWith(id)) return { status: 400, body: { error: "That's this device: sign out instead." } };
        this.sql.exec("DELETE FROM sessions WHERE account = ? AND substr(token, 1, 12) = ?", account.id, id);
        return { body: { devices: await this.devicesOf(account, token) } };
      }
      case "export": return { body: { export: this.exportOf(account, now) } };
      case "recovery-new": {
        // Only soon after signing in (FRESH_SECONDS): a device left signed in, or a stolen one, can't take the account's way back.
        const session = this.sql.exec("SELECT created FROM sessions WHERE token = ?", await sha256(token)).toArray()[0];
        if (!session || now - session.created > FRESH_SECONDS) {
          return { status: 403, body: { error: "For safety, sign out and in again, then get a new recovery code within 15 minutes." } };
        }
        const recovery = newRecoveryCode();
        this.sql.exec("UPDATE accounts SET recovery = ? WHERE id = ?", await sha256(plainCode(recovery)), account.id);
        return { body: { recovery } };
      }
      case "logout":
        this.sql.exec("DELETE FROM sessions WHERE token = ?", await sha256(token));
        return { body: {} };
      case "delete":
        this.removeAccount(account);
        return { body: { hunter: account.hunter }, unhide: account.steamid || null };
      default:
        return { status: 404, body: { error: "No such thing." } };
    }
  }

  /** An account and everything about it, gone (its own Delete, or the owner's). */
  removeAccount(account) {
    this.sql.exec("DELETE FROM sessions WHERE account = ?", account.id);
    this.sql.exec("DELETE FROM passkeys WHERE account = ?", account.id);
    this.sql.exec("DELETE FROM challenges WHERE account = ?", account.id);
    dropSocial(this.sql, account.id);
    this.alertCounts?.clear();   // (its follows, entries and GGs were others' notifications: their counts are counted again)
    this.sql.exec("DELETE FROM sign_fails WHERE account = ?", account.id);
    this.sql.exec("UPDATE old_names SET account = NULL WHERE account = ?", account.id);
    this.holdName(account.name, null);
    this.sql.exec("DELETE FROM accounts WHERE id = ?", account.id);
  }

  /** A name given up: held OLD_NAME_SECONDS (`account`: whose it was, so old links still find it; null: nobody's). */
  holdName(name, account) {
    this.sql.exec(`INSERT INTO old_names (name_key, name_look, account, until) VALUES (?, ?, ?, ?)
      ON CONFLICT (name_key) DO UPDATE SET name_look = excluded.name_look, account = excluded.account, until = excluded.until`,
      String(name).toLowerCase(), nameLook(name), account, Math.floor(Date.now() / 1000) + OLD_NAME_SECONDS);
  }

  // --- The owner's page (?admin, see vipsAdmin in cheevio.js: the owner's address only) ----------------

  /** The accounts, newest first (or those whose name has `query` in it, or that hunter number), with a few numbers each. */
  adminList(query = "") {
    const q = String(query).trim().toLowerCase().replace(/[^\p{L}\p{N}_. -]/gu, "").slice(0, 32);
    const rows = this.sql.exec(`SELECT a.id, a.name, a.number, a.created, a.steamid, a.steam_name, a.steam_avatar, a.badge, a.comment_ban, a.comment_ban_why, a.frozen,
        (SELECT COUNT(*) FROM warnings WHERE account = a.id) AS warnings,
        (SELECT MAX(seen) FROM sessions WHERE account = a.id) AS seen,
        (SELECT COUNT(*) FROM follows WHERE followee = a.id) AS followers,
        (SELECT COUNT(*) FROM comments WHERE author = a.id) AS comments,
        (SELECT COUNT(*) FROM passkeys WHERE account = a.id) AS passkeys
      FROM accounts a WHERE ? = '' OR instr(a.name_key, ?) > 0 OR CAST(a.number AS TEXT) = ? ORDER BY a.created DESC LIMIT 100`, q, q, q).toArray();
    const total = this.sql.exec("SELECT COUNT(*) AS n FROM accounts").toArray()[0].n;
    return { total, accounts: rows.map(({ id, comment_ban, comment_ban_why, frozen, ...row }) => ({ ...row,
      commentBan: banOf({ comment_ban, comment_ban_why }), frozen: Boolean(frozen) })) };
  }

  /** The owner renames an account (an offensive or impersonating name). Its passkeys keep working. */
  adminRename(name, to, why = "", tell = false) {
    const account = this.sql.exec("SELECT * FROM accounts WHERE name_key = ?", String(name ?? "").toLowerCase()).toArray()[0];
    if (!account) return { status: 404, body: { error: "No account with that name." } };
    const wanted = String(to ?? "").trim();
    if (!KNOWN_NAME.test(wanted)) return { status: 400, body: { error: "A name of 1 to 32 letters, digits, _ . - or spaces between." } };
    if (this.nameTaken(wanted, account.id)) return { status: 409, body: { error: "That name is taken, or looks like one that is." } };
    this.sql.exec("UPDATE accounts SET name = ?, name_key = ?, name_look = ? WHERE id = ?", wanted, wanted.toLowerCase(), nameLook(wanted), account.id);
    const reason = cleanReason(why);
    if (tell) this.ringBell(account.id, `Your name is now ${wanted}.${reason ? ` Reason: ${reason}` : ""}`);
    this.adminNote("rename", account.name, `to ${wanted}${reason ? `. Reason: ${reason}` : ""}`, account.id);
    return { body: { renamed: { from: account.name, to: wanted } } };
  }

  /**
   * A new name, the account's own choice: the same rules as a new account's, not someone else's, and once every
   * RENAME_SECONDS (only the letters' case changed: no need to be free). Its sign-ins, passkeys, password, recovery
   * code, number and friends all stay: only the name it signs in with (and friends see) changes.
   */
  rename(account, body, now) {
    const wanted = String(body.name ?? "").trim();
    if (!NAME.test(wanted)) return { status: 400, body: { error: "A name is 3 to 20 letters, numbers, - or _." } };
    if (wanted === account.name) return { body: { account: this.summary(account) } };
    const after = (account.renamed ?? 0) + RENAME_SECONDS;
    if (after > now) return { status: 429, body: { error: `You can change your name again on ${new Date(after * 1000).toUTCString().slice(5, 16)}.` } };
    if (this.nameTaken(wanted, account.id)) return { status: 409, body: { error: "That name is taken, or looks too much like one that is. Try another." } };
    // The old name stays held for a while, still leading here (only the letters' case changed: nothing to hold).
    if (wanted.toLowerCase() !== account.name_key) this.holdName(account.name, account.id);
    this.sql.exec("DELETE FROM old_names WHERE name_key = ? AND account = ?", wanted.toLowerCase(), account.id);   // (its own old name, taken back)
    this.sql.exec("UPDATE accounts SET name = ?, name_key = ?, name_look = ?, renamed = ? WHERE id = ?", wanted, wanted.toLowerCase(), nameLook(wanted), now, account.id);
    return { body: { account: this.summary(this.sql.exec("SELECT * FROM accounts WHERE id = ?", account.id).toArray()[0]) } };
  }

  /** The owner's look at one account: its facts and where it's signed in (no secrets). */
  adminDetails(name) {
    const account = this.sql.exec("SELECT * FROM accounts WHERE name_key = ?", String(name ?? "").toLowerCase()).toArray()[0];
    if (!account) return { status: 404, body: { error: "No account with that name." } };
    const n = (query) => this.sql.exec(query, account.id).toArray()[0].n;
    const sessions = this.sql.exec("SELECT device, created, seen FROM sessions WHERE account = ? ORDER BY seen DESC", account.id).toArray()
      .map((row) => ({ device: row.device || "Unknown device", created: row.created, seen: row.seen }));
    return { body: { account: {
      name: account.name, number: account.number ?? null, created: account.created, renamed: account.renamed || null,
      badge: account.badge || "", password: Boolean(account.password), commentBan: banOf(account), frozen: frozenOf(account),
      steam: account.steamid ? { steamid: account.steamid, name: account.steam_name ?? "", avatar: account.steam_avatar ?? "" } : null,
      passkeys: n("SELECT COUNT(*) AS n FROM passkeys WHERE account = ?"), comments: n("SELECT COUNT(*) AS n FROM comments WHERE author = ?"),
      followers: n("SELECT COUNT(*) AS n FROM follows WHERE followee = ?"), sessions,
      usage: todaysUsage(account.usage), warnings: this.warningsOf(account.id), notes: this.notesOn(account.id), cheevos: this.unlockedOf(account),
    } } };
  }

  /** The cheevos an account keeps ({ id: when }), and the ones the owner gave it or took from it ({ given, taken }: ids). */
  unlockedOf(account) {
    try { return JSON.parse(account.data || "{}")?.feats?.unlocked ?? {}; } catch { return {}; }
  }
  featsSetOf(account) {
    try { const set = JSON.parse(account.feats_set || "{}"); return { given: set.given ?? [], taken: set.taken ?? [] }; } catch { return { given: [], taken: [] }; }
  }

  /**
   * The owner gives an account one of Cheevio's cheevos, or takes one away. A taken one stays away (save drops it, and the
   * page doesn't unlock it: summary) until it's given back. Its GGs and showcase place go with it. (dropFeat: the
   * hunter whose rarity count it leaves, for cheevio.js.)
   */
  adminCheevo(name, id, on) {
    const account = this.sql.exec("SELECT * FROM accounts WHERE name_key = ?", String(name ?? "").toLowerCase()).toArray()[0];
    if (!account) return { status: 404, body: { error: "No account with that name." } };
    if (!FEAT_IDS.has(id)) return { status: 400, body: { error: "No such cheevo." } };
    let data = {};
    try { data = JSON.parse(account.data || "{}") ?? {}; } catch { return { status: 409, body: { error: "This account's saved data can't be read." } }; }
    if (!data.feats || typeof data.feats !== "object") data.feats = {};
    if (!data.feats.unlocked || typeof data.feats.unlocked !== "object") data.feats.unlocked = {};
    const unlocked = data.feats.unlocked;
    const set = this.featsSetOf(account);
    const without = (list) => list.filter((other) => other !== id);
    if (on && !unlocked[id]) {
      unlocked[id] = Math.floor(Date.now() / 1000);
      set.given = [...without(set.given), id];
    } else if (!on) {
      delete unlocked[id];
      set.given = without(set.given);
      this.sql.exec("DELETE FROM reactions WHERE target = ? AND item = ?", account.id, `feat:${id}`);
      let showcase = [];
      try { showcase = JSON.parse(account.showcase || "[]"); } catch { /* none */ }
      this.sql.exec("UPDATE accounts SET showcase = ? WHERE id = ?", JSON.stringify(without(showcase)), account.id);
    }
    set.taken = on ? without(set.taken) : [...without(set.taken), id];
    // (A new version: a device that saves over an older one merges with this first.)
    this.sql.exec("UPDATE accounts SET data = ?, version = version + 1, feats_set = ? WHERE id = ?", JSON.stringify(data), JSON.stringify(set), account.id);
    this.alertCounts?.clear();
    this.adminNote(on ? "cheevo-give" : "cheevo-take", account.name, id, account.id);
    return { body: { cheevos: unlocked }, ...(on ? {} : { dropFeat: account.hunter }) };
  }

  /**
   * Today's use of the limits by the network an account is signed in from (its DailyCounter, see cheevio.js), noted with
   * each "here" (once a minute while Cheevio is open): { day, requests, keys, strikes, blocked }. Only today's is shown.
   */
  noteUsage(id, usage) {
    const clean = { day: String(usage?.day ?? ""), requests: Number(usage?.requests) || 0, keys: Number(usage?.keys) || 0,
      strikes: Number(usage?.strikes) || 0, blocked: Boolean(usage?.blocked) };
    this.sql.exec("UPDATE accounts SET usage = ? WHERE id = ?", JSON.stringify(clean), String(id));
  }

  /** The owner signs an account out everywhere (a stolen sign-in): every session goes; passkeys and password stay. */
  adminSignOut(name) {
    const account = this.sql.exec("SELECT id, name FROM accounts WHERE name_key = ?", String(name ?? "").toLowerCase()).toArray()[0];
    if (!account) return { status: 404, body: { error: "No account with that name." } };
    const n = this.sql.exec("SELECT COUNT(*) AS n FROM sessions WHERE account = ?", account.id).toArray()[0].n;
    this.sql.exec("DELETE FROM sessions WHERE account = ?", account.id);
    this.adminNote("signout", account.name, "", account.id);
    return { body: { signedOut: n } };
  }

  /** The owner unlinks an account's Steam profile (impersonation): its verified mark goes, and a hide of its own ends. */
  adminUnlink(name) {
    const account = this.sql.exec("SELECT id, name, steamid FROM accounts WHERE name_key = ?", String(name ?? "").toLowerCase()).toArray()[0];
    if (!account) return { status: 404, body: { error: "No account with that name." } };
    this.sql.exec("UPDATE accounts SET steamid = NULL, steam_name = NULL, steam_avatar = NULL, steam_pending = NULL, steam_code = NULL, xp_last = NULL WHERE id = ?", account.id);
    this.adminNote("unlink", account.name, "", account.id);
    return { body: { unlinked: account.steamid || null }, unhide: account.steamid || null };
  }

  /** The owner stops an account writing comments for `days` (-1: for good), with a reason it sees; 0: lets it again. */
  adminCommentBan(name, days, why = "") {
    const account = this.sql.exec("SELECT id, name, name_key FROM accounts WHERE name_key = ?", String(name ?? "").toLowerCase()).toArray()[0];
    if (!account) return { status: 404, body: { error: "No account with that name." } };
    const n = Math.floor(Number(days) || 0);
    if (n && this.isOwner(account)) return { status: 400, body: { error: "That's you." } };
    const reason = n ? cleanReason(why) : "";
    const until = n < 0 ? 1 : n ? Math.floor(Date.now() / 1000) + Math.min(n, 3650) * 86400 : 0;
    this.sql.exec("UPDATE accounts SET comment_ban = ?, comment_ban_why = ? WHERE id = ?", until, reason || null, account.id);
    const long = n < 0 ? "For good" : `${n} ${n === 1 ? "day" : "days"}`;
    this.adminNote(n ? "ban" : "unban", account.name, n ? `${long}.${reason ? ` Reason: ${reason}` : ""}` : "", account.id);
    return { body: { commentBan: banOf({ comment_ban: until, comment_ban_why: reason }) } };
  }

  /** The owner freezes an account (it can only look around: FROZEN_CAN in social.js), with a reason it sees, or lets it go. */
  adminFreeze(name, on, why = "") {
    const account = this.sql.exec("SELECT id, name, name_key FROM accounts WHERE name_key = ?", String(name ?? "").toLowerCase()).toArray()[0];
    if (!account) return { status: 404, body: { error: "No account with that name." } };
    if (on && this.isOwner(account)) return { status: 400, body: { error: "That's you." } };
    const reason = on ? cleanReason(why) : "";
    this.sql.exec("UPDATE accounts SET frozen = ?, frozen_why = ? WHERE id = ?", on ? 1 : 0, reason || null, account.id);
    this.adminNote(on ? "freeze" : "unfreeze", account.name, reason ? `Reason: ${reason}` : "", account.id);
    return { body: { frozen: frozenOf({ frozen: on, frozen_why: reason }) } };
  }

  /** The owner deletes an account: as its own Delete does (the hunter goes back, for the rarity counts). */
  adminDelete(name) {
    const account = this.sql.exec("SELECT * FROM accounts WHERE name_key = ?", String(name ?? "").toLowerCase()).toArray()[0];
    if (!account) return { status: 404, body: { error: "No account with that name." } };
    this.removeAccount(account);
    this.adminNote("delete", account.name);
    return { body: { deleted: account.name }, hunter: account.hunter, unhide: account.steamid || null };
  }

  /**
   * An account's badge (shown on its profile): "owner" or "vip", from the link (or address) it was made or
   * used with (cheevio.js). Kept once given; a VIP's becomes the owner's, never the other way. True when changed.
   */
  giveBadge(account, badge) {
    if (!account || !["owner", "vip"].includes(badge) || account.badge === badge || account.badge === "owner") return false;
    this.sql.exec("UPDATE accounts SET badge = ? WHERE id = ?", badge, account.id);
    return true;
  }

  /** A new account's answer, with its badge given (and in the answer). */
  badged(answer, badge) {
    const name = answer?.body?.account?.name;
    if (!name || !badge) return answer;
    const account = this.sql.exec("SELECT * FROM accounts WHERE name_key = ?", name.toLowerCase()).toArray()[0];
    if (this.giveBadge(account, badge)) answer.body.account.badge = badge === "vip" && account.badge === "owner" ? "owner" : badge;
    return answer;
  }

  summary(account) {
    const passkeys = this.sql.exec("SELECT COUNT(*) AS n FROM passkeys WHERE account = ?", account.id).toArray()[0]?.n ?? 0;
    return { name: account.name, number: account.number, created: account.created, hunter: account.hunter, passkeys, synced: account.synced ?? 0,
      password: Boolean(account.password), renameAfter: account.renamed ? account.renamed + RENAME_SECONDS : 0,
      steam: account.steamid ? { steamid: account.steamid, name: account.steam_name ?? "", avatar: account.steam_avatar ?? "" } : null,
      steamPending: account.steam_pending ? { steamid: account.steam_pending, code: account.steam_code } : null,
      showcase: JSON.parse(account.showcase || "[]"), badge: account.badge || "", featsSet: this.featsSetOf(account),
      muted: mutedOf(account) };
  }

  /** The account a sign-in token belongs to (and the sign-in kept fresh), or null. `device`: this request's (for one from before devices were kept). */
  async signedIn(token, now, device = "") {
    if (!/^[A-Za-z0-9_-]{30,100}$/.test(token)) return null;
    const hash = await sha256(token);
    const session = this.sql.exec("SELECT account, seen, device FROM sessions WHERE token = ?", hash).toArray()[0];
    if (!session) return null;
    if (now - session.seen > SESSION_SECONDS) {
      this.sql.exec("DELETE FROM sessions WHERE token = ?", hash);
      return null;
    }
    if (now - session.seen > SEEN_EVERY) this.sql.exec("UPDATE sessions SET seen = ? WHERE token = ?", now, hash);   // once an hour at most
    if (!session.device && device) this.sql.exec("UPDATE sessions SET device = ? WHERE token = ?", device, hash);
    const account = this.sql.exec("SELECT * FROM accounts WHERE id = ?", session.account).toArray()[0] ?? null;
    if (account) this.xpVisit(account, now);
    return account;
  }

  /**
   * A day visited, for the level's visit streak: day one gives nothing, each next day in a row gives
   * +10 XP more than the day before (day two +10, day three +20, …). A missed day, or a new month,
   * starts over at day one, so the streak can't be farmed forever. Written only when the UTC day
   * changed (signedIn runs on every signed-in request).
   */
  xpVisit(account, now) {
    const day = Math.floor(now / 86400);
    if (account.xp_visit_day === day) return;
    const month = (since) => { const date = new Date(since * 86400000); return date.getUTCFullYear() * 12 + date.getUTCMonth(); };
    const previous = account.xp_visit_day;
    const streak = previous != null && day - previous === 1 && month(previous) === month(day) ? (account.xp_streak ?? 0) + 1 : 1;
    const bonus = streak > 1 ? 10 * (streak - 1) : 0;
    this.sql.exec("UPDATE accounts SET xp_visit_day = ?, xp_streak = ?, xp_visit = COALESCE(xp_visit, 0) + ? WHERE id = ?",
      day, streak, bonus, account.id);
    // (The row this request goes on with, so its answer shows the new streak.)
    account.xp_visit_day = day;
    account.xp_streak = streak;
    account.xp_visit = (account.xp_visit ?? 0) + bonus;
  }

  /**
   * The playtime a fresh /profile look listed (cheevio.js: noteOwned), for the level: the minutes since
   * the last look, at 2.5 XP a minute, 5 for a Steam group member (halves are kept; the page rounds). The first look only sets the baseline:
   * no XP for minutes played before the level existed. Called by RPC, never over HTTP.
   */
  async xpPlaytime(steamid, total, member) {
    if (!/^7656\d{13}$/.test(String(steamid))) return;
    const row = this.sql.exec("SELECT id, xp_last, xp_all FROM accounts WHERE steamid = ?", String(steamid)).toArray()[0];
    if (!row) return;   // (no Cheevio account proven to this Steam profile)
    const minutes = Math.max(0, Math.round(Number(total) || 0));
    const first = row.xp_last == null;
    if (!minutes) return;   // (playtime hidden on Steam: no start to count from yet, and nothing to add)
    // (xp_all: whether xp_last has the games Steam limits in it, listed since 2026-12-24. The first look with them is a new start: their old minutes earn nothing.)
    const delta = first || !row.xp_all ? 0 : Math.max(0, minutes - Number(row.xp_last));
    // (xp_last only ever grows: a game leaving and re-entering the library isn't counted twice.)
    this.sql.exec("UPDATE accounts SET xp_all = 1, xp_last = MAX(COALESCE(xp_last, 0), ?), xp_play = COALESCE(xp_play, 0) + ? WHERE id = ?",
      minutes, delta * (member ? 5 : 2.5), row.id);
  }

  /** Where an account is signed in, the latest used first. `id`: the start of its token's hash (enough to name it, not to use it). */
  async devicesOf(account, token) {
    const mine = await sha256(token);
    return this.sql.exec("SELECT token, device, created, seen FROM sessions WHERE account = ? ORDER BY seen DESC", account.id).toArray()
      .map((row) => ({ id: row.token.slice(0, 12), device: row.device || "Unknown device", created: row.created, seen: row.seen, current: row.token === mine }));
  }

  /**
   * Everything kept about an account, for its owner to download: its account, what it syncs, its sign-ins and
   * passkeys (when made and used only), and its social side (who by name). No secrets: no password or recovery
   * hash, no tokens, no passkeys' keys.
   */
  exportOf(account, now) {
    const all = (query, ...args) => this.sql.exec(query, ...args).toArray();
    const id = account.id;
    const name = (other) => this.sql.exec("SELECT name FROM accounts WHERE id = ?", other).toArray()[0]?.name ?? null;
    const parse = (text, fallback) => { try { return text ? JSON.parse(text) : fallback; } catch { return fallback; } };
    return {
      exported: now,
      account: { name: account.name, number: account.number ?? null, created: account.created, password: Boolean(account.password),
        renamed: account.renamed || null, badge: account.badge || "", banner: account.banner || "", song: parse(account.song, null), xmasLightsOff: Boolean(account.lights_off), steamShow: account.steam_show || "friends",
        showOnline: !account.hide_online, notificationsOff: mutedOf(account), steam: account.steamid ? { steamid: account.steamid, name: account.steam_name ?? "" } : null,
        showcase: parse(account.showcase, []), favorites: parse(account.favorites, []), hunts: parse(account.hunts, []),
        perfectsShow: parse(account.perfects_show, null), layout: parse(account.layout, null) },
      synced: { data: parse(account.data, null), version: account.version ?? 0, at: account.synced ?? null },
      signIns: all("SELECT device, created, seen FROM sessions WHERE account = ? ORDER BY seen DESC", id),
      passkeys: all("SELECT created, used FROM passkeys WHERE account = ? ORDER BY created", id),
      following: all("SELECT followee AS who, created FROM follows WHERE follower = ? ORDER BY created", id).map((row) => ({ name: name(row.who), since: row.created })),
      followers: all("SELECT follower AS who, created FROM follows WHERE followee = ? ORDER BY created", id).map((row) => ({ name: name(row.who), since: row.created })),
      friends: all("SELECT CASE WHEN a = ?1 THEN b ELSE a END AS who, status, asker, created FROM friends WHERE a = ?1 OR b = ?1 ORDER BY created", id)
        .map((row) => ({ name: name(row.who), status: row.status === "friends" ? "friends" : row.asker === id ? "you asked" : "they asked", since: row.created })),
      blocked: all("SELECT blocked AS who, created FROM blocks WHERE owner = ? ORDER BY created", id).map((row) => ({ name: name(row.who), since: row.created })),
      guestbookWritten: all("SELECT profile, text, created FROM comments WHERE author = ? AND profile NOT LIKE 'ach:%' ORDER BY created", id).map((row) => ({ on: name(row.profile), text: row.text, at: row.created })),
      achievementComments: all("SELECT profile, text, created FROM comments WHERE author = ? AND profile LIKE 'ach:%' ORDER BY created", id).map((row) => {
        const [, appid, achievement] = /^ach:(\d+):([^]*)$/.exec(row.profile) ?? [];
        return { appid: Number(appid) || null, achievement: achievement ?? "", text: row.text, at: row.created };
      }),
      guestbookReceived: all("SELECT author, text, created FROM comments WHERE profile = ? AND author != ? ORDER BY created", id, id).map((row) => ({ from: name(row.author), text: row.text, at: row.created })),
      commentsReported: all("SELECT c.text, r.created FROM reports r JOIN comments c ON c.id = r.comment WHERE r.account = ? ORDER BY r.created", id).map((row) => ({ text: row.text, at: row.created })),
      ggsGiven: all("SELECT target, item, created FROM reactions WHERE author = ? ORDER BY created", id).map((row) => ({ on: name(row.target), item: row.item, at: row.created })),
      helpWanted: all("SELECT appid, name, note, created FROM help WHERE account = ? ORDER BY created", id),
      messagesFromCheevio: all("SELECT text, created AS at FROM owner_notes WHERE account = ? ORDER BY created", id),
      gameVotes: all("SELECT appid, hard, hours, created AS at FROM hunt_votes WHERE account = ? ORDER BY created", id),
      canBeMissed: all("SELECT appid, ach_id AS achievement, created AS at FROM hunt_missable WHERE account = ? ORDER BY created", id),
      otherMarks: all("SELECT appid, ach_id AS achievement, kind, created AS at FROM hunt_marks WHERE account = ? ORDER BY created", id),
      warningsFromCheevio: all("SELECT why, created AS at FROM warnings WHERE account = ? ORDER BY created", id),
      helpChats: all(`SELECT c.a, c.b, c.name AS game, m.author, m.text, m.created FROM chats c JOIN chat_messages m ON m.chat = c.id
        WHERE c.a = ?1 OR c.b = ?1 ORDER BY m.id`, id).map((row) => ({ with: name(row.a === id ? row.b : row.a), game: row.game, from: row.author === id ? "you" : "them", text: row.text, at: row.created })),
      thanked: all("SELECT author, name, created FROM thanks WHERE account = ? ORDER BY created", id).map((row) => ({ who: name(row.author), game: row.name, at: row.created })),
      thankedBy: all("SELECT account, name, created FROM thanks WHERE author = ? ORDER BY created", id).map((row) => ({ who: name(row.account), game: row.name, at: row.created })),
      helpOffered: all("SELECT account, appid, created FROM help_offers WHERE author = ? ORDER BY created", id).map((row) => ({ to: name(row.account), appid: row.appid, at: row.created })),
    };
  }

  // --- The Cheevio Companion app ---

  appStart(now) {
    this.sql.exec("DELETE FROM app_links WHERE created < ?", now - APP_LINK_SECONDS);
    if (this.sql.exec("SELECT COUNT(*) AS n FROM app_links").toArray()[0].n >= APP_LINKS_MAX) {
      return { status: 503, body: { error: "Too many sign-ins at once. Try again in a few minutes." } };
    }
    const secret = isoBase64URL.fromBuffer(randomBytes(32));
    const letters = [...randomBytes(6)].map((byte) => CODE_LETTERS[byte % 32]).join("");
    return sha256(secret).then((hash) => {
      this.sql.exec("INSERT OR IGNORE INTO app_links (code, secret, created) VALUES (?, ?, ?)", letters, hash, now);
      return { body: { code: `${letters.slice(0, 3)}-${letters.slice(3)}`, secret, expires: now + APP_LINK_SECONDS } };
    });
  }

  appAllow(account, body, now) {
    const code = plainCode(body.code);
    const row = this.sql.exec("SELECT account FROM app_links WHERE code = ? AND created >= ?", code, now - APP_LINK_SECONDS).toArray()[0];
    if (!row || (row.account && row.account !== account.id)) return { status: 404, body: { error: "That code has run out. Click Sign in in the app again." } };
    this.sql.exec("UPDATE app_links SET account = ? WHERE code = ?", account.id, code);
    return { body: {} };
  }

  async appPoll(body, now) {
    const code = plainCode(body.code);
    const row = this.sql.exec("SELECT secret, account FROM app_links WHERE code = ? AND created >= ?", code, now - APP_LINK_SECONDS).toArray()[0];
    // (A wrong secret looks the same as no code: nothing to learn from guessing.)
    if (!row || row.secret !== await sha256(String(body.secret ?? ""))) return { status: 404, body: { error: "That sign-in has run out.", gone: true } };
    if (!row.account) return { body: { waiting: true } };
    this.sql.exec("DELETE FROM app_links WHERE code = ?", code);
    const account = this.sql.exec("SELECT * FROM accounts WHERE id = ?", row.account).toArray()[0];
    if (!account) return { status: 404, body: { error: "That sign-in has run out.", gone: true } };
    const session = await this.newSession(account.id, now);
    this.sql.exec("UPDATE sessions SET device = 'Cheevio Companion', scope = 'app' WHERE token = ?", await sha256(session));
    return { body: { session, name: account.name } };
  }

  /** The app's part of the data: the newer of the two kept, and sent back. */
  appSync(account, body, now) {
    let data = {};
    try { data = JSON.parse(account.data || "{}") ?? {}; } catch { /* nothing kept yet */ }
    const mine = cleanCompanion(body.companion, now);
    if (body.companion != null && !mine) return { status: 400, body: { error: "That's too much to keep." } };
    if (mine && !(data.companion?.at >= mine.at)) {
      data.companion = mine;
      const text = JSON.stringify(data);
      if (text.length > DATA_MAX) return { status: 413, body: { error: "That's too much to keep." } };
      this.sql.exec("UPDATE accounts SET data = ?, version = version + 1, synced = ? WHERE id = ?", text, now, account.id);
    }
    return { body: { companion: data.companion ?? null, name: account.name } };
  }

  /** One unlock the app just saw (body.found: its name, picture and game, looked up by accountRequest). */
  appUnlock(account, body, now) {
    const { found } = body;
    const appid = Number(body.appid);
    const time = Number(body.time) || now;
    if (!found || !Number.isInteger(appid)) return { status: 400, body: { error: "No such achievement." } };
    if (time < now - APP_UNLOCK_FRESH || time > now + 60) return { body: { kept: false } };
    this.sql.exec("DELETE FROM app_unlocks WHERE at < ?", now - APP_UNLOCK_DAYS * 86400);
    if (this.sql.exec("SELECT COUNT(*) AS n FROM app_unlocks WHERE account = ? AND at > ?", account.id, now - 3600).toArray()[0].n >= APP_UNLOCKS_AN_HOUR) {
      return { status: 429, body: { error: "That's a lot of unlocks: wait a while." } };
    }
    this.sql.exec("INSERT OR IGNORE INTO app_unlocks (account, appid, ach, name, icon, percent, game, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      account.id, appid, String(body.id), found.name, found.icon, found.percent, found.game, Math.min(time, now));
    return { body: { kept: true } };
  }

  /**
   * What the people this account follows, and its friends, did in one game: their unlocks through the app in the last hour,
   * and (body.have) their Steam profiles, for accountRequest to look up who has which. Only those whose Steam side it sees.
   */
  appFriends(account, body, now) {
    const appid = Number(body.appid);
    if (!Number.isInteger(appid) || appid <= 0) return { status: 400, body: { error: "No such game." } };
    const people = this.sql.exec(`SELECT * FROM accounts WHERE id IN (SELECT followee FROM follows WHERE follower = ?1
      UNION SELECT CASE WHEN a = ?1 THEN b ELSE a END FROM friends WHERE (a = ?1 OR b = ?1) AND status = 'friends') LIMIT ?2`, account.id, APP_FRIENDS)
      .toArray().filter((row) => this.seesSteam(row, account));
    const names = new Map(people.map((row) => [row.id, row.name]));
    const unlocks = names.size ? this.sql.exec(`SELECT account, ach, name, icon, at FROM app_unlocks WHERE appid = ? AND at > ?
      AND account IN (SELECT value FROM json_each(?)) ORDER BY at DESC LIMIT 10`, appid, now - 3600, JSON.stringify([...names.keys()])).toArray()
      .map((row) => ({ name: names.get(row.account), ach: row.ach, achName: row.name, icon: row.icon, at: row.at * 1000 })) : [];
    const steam = body.have ? people.filter((row) => /^7656\d{13}$/.test(row.steamid ?? "")).map((row) => ({ name: row.name, steamid: row.steamid })) : [];
    return { body: { unlocks }, friendSteam: steam };
  }

  /** One of the app's notes, written on the site: the app takes it at its next sync (newer "at"). */
  companionNote(account, body, now) {
    const appid = Number(body.appid);
    const id = String(body.id ?? "");
    if (!Number.isInteger(appid) || appid <= 0 || !/^[\w.-]{1,100}$/.test(id)) return { status: 400, body: { error: "No such achievement." } };
    let data = {};
    try { data = JSON.parse(account.data || "{}") ?? {}; } catch { /* nothing kept yet */ }
    const companion = data.companion ?? { hunts: {}, goals: {}, notes: {}, at: 0 };
    const text = String(body.text ?? "").trim().slice(0, NOTE_MAX);
    companion.notes = { ...(companion.notes ?? {}) };
    if (text) companion.notes[`${appid}:${id}`] = text; else delete companion.notes[`${appid}:${id}`];
    companion.at = Math.max(now * 1000, (companion.at ?? 0) + 1);
    const clean = cleanCompanion(companion, now);
    if (!clean) return { status: 413, body: { error: "That's too much to keep." } };
    data.companion = clean;
    const textAll = JSON.stringify(data);
    if (textAll.length > DATA_MAX) return { status: 413, body: { error: "That's too much to keep." } };
    this.sql.exec("UPDATE accounts SET data = ?, version = version + 1 WHERE id = ?", textAll, account.id);
    return { body: { companion: clean } };
  }

  /** The home page's "Just unlocked": the latest unlocks the app told, of accounts that show their Steam side to everyone. */
  liveUnlocks() {
    return this.sql.exec(`SELECT a.name, u.appid, u.name AS achName, u.icon, u.percent, u.game, u.at FROM app_unlocks u JOIN accounts a ON a.id = u.account
      WHERE a.steam_show = 'everyone' ORDER BY u.at DESC LIMIT ?`, LIVE_UNLOCKS).toArray();
  }

  async newSession(accountId, now) {
    const token = isoBase64URL.fromBuffer(randomBytes(32));
    this.sql.exec("INSERT INTO sessions (token, account, created, seen) VALUES (?, ?, ?, ?)", await sha256(token), accountId, now, now);
    return token;
  }

  /** A challenge handed out (and old ones cleared): its id. */
  keepChallenge(challenge, kind, now, { account = null, name = null, userId = null } = {}) {
    this.sql.exec("DELETE FROM challenges WHERE expires < ?", now);
    const id = hex(randomBytes(16));
    this.sql.exec("INSERT INTO challenges (id, challenge, kind, account, name, user_id, expires) VALUES (?, ?, ?, ?, ?, ?, ?)",
      id, challenge, kind, account, name, userId, now + CHALLENGE_SECONDS);
    return id;
  }

  /** A challenge given back: used up at once (good or not), and only if it's of this kind and not too old. */
  takeChallenge(id, kind, now) {
    const row = this.sql.exec("SELECT * FROM challenges WHERE id = ?", String(id ?? "")).toArray()[0];
    if (!row) return null;
    this.sql.exec("DELETE FROM challenges WHERE id = ?", row.id);
    return row.kind === kind && row.expires >= now ? row : null;
  }

  /**
   * Whether a name can't be had: another account has it or one that looks the same (nameLook), or it was
   * given up lately and is still held (OLD_NAME_SECONDS). `self`: the account asking (its own names are fine).
   */
  nameTaken(name, self = "") {
    const key = String(name).toLowerCase(), look = nameLook(name), now = Math.floor(Date.now() / 1000);
    if (this.sql.exec("SELECT 1 FROM accounts WHERE (name_key = ? OR name_look = ?) AND id != ?", key, look, self).toArray().length) return true;
    return this.sql.exec("SELECT 1 FROM old_names WHERE (name_key = ? OR name_look = ?) AND until > ? AND (account IS NULL OR account != ?)",
      key, look, now, self).toArray().length > 0;
  }

  async registerOptions(body, rpID, now) {
    const name = String(body.name ?? "").trim();
    if (!NAME.test(name)) return { status: 400, body: { error: "A name of 3 to 20 letters, digits, _ or -." } };
    if (this.nameTaken(name)) return { status: 409, body: { error: "That name is taken, or looks too much like one that is. Try another." } };
    const userId = randomBytes(16);
    const options = await generateRegistrationOptions({
      rpName: RP_NAME, rpID, userName: name, userDisplayName: name, userID: userId, attestationType: "none",
      // Discoverable (kept on the device with the name), so signing in needs no name at all.
      authenticatorSelection: { residentKey: "required", userVerification: "preferred" },
    });
    const challengeId = this.keepChallenge(options.challenge, "register", now, { name, userId: isoBase64URL.fromBuffer(userId) });
    return { body: { challengeId, options } };
  }

  /** The passkey made checks out: the account, its first passkey, a recovery code and a sign-in. */
  async registerVerify(body, origin, rpID, now, device = "") {
    const pending = this.takeChallenge(body.challengeId, "register", now);
    if (!pending) return { status: 400, body: { error: "That took too long. Try again." } };
    const credential = await this.checkNewPasskey(body.response, pending.challenge, origin, rpID);
    if (!credential) return { status: 400, body: { error: "The passkey couldn't be checked. Try again." } };
    if (this.nameTaken(pending.name)) return { status: 409, body: { error: "That name was just taken. Try another." } };
    return this.createAccount(pending.name, now, { passkey: credential, device, ref: body.ref });
  }

  /** A new account (with its first passkey or its password), a recovery code and a sign-in. */
  async createAccount(name, now, { passkey = null, password = null, device = "", ref = null }) {
    const id = hex(randomBytes(16));
    const recovery = newRecoveryCode();
    const recoveryHash = await sha256(plainCode(recovery));
    // Checked again with nothing awaited before the INSERT: two sign-ups for one name (or look-alikes) at the same
    // moment could both pass the caller's check while the other waited on a hash.
    if (this.nameTaken(name)) return { status: 409, body: { error: "That name was just taken. Try another." } };
    this.sql.exec(`INSERT INTO accounts (id, name, name_key, name_look, hunter, created, data, version, synced, recovery, password)
      VALUES (?, ?, ?, ?, ?, ?, NULL, 0, 0, ?, ?)`,
      id, name, name.toLowerCase(), nameLook(name), hex(randomBytes(12)), now, recoveryHash, password);
    giveNumbers(this.sql);   // (the order they joined in: social.js)
    // Recruiter: the hunter whose profile this browser opened first (js/app.js: REF_KEY), if there is one.
    const inviter = typeof ref === "string" && KNOWN_NAME.test(ref)
      ? this.sql.exec("SELECT id FROM accounts WHERE name_key = ? AND id != ?", ref.toLowerCase(), id).toArray()[0] : null;
    if (inviter) this.sql.exec("UPDATE accounts SET invited_by = ? WHERE id = ?", inviter.id, id);
    if (passkey) this.keepPasskey(passkey, id, now, device);
    const session = await this.newSession(id, now);
    const account = this.sql.exec("SELECT * FROM accounts WHERE id = ?", id).toArray()[0];
    return { body: { session, account: this.summary(account), recovery } };
  }

  // --- Passwords (hashed in the Worker: see passwords.js and withPasswordHashes) ----------------------

  async registerPassword(body, now) {
    const name = String(body.name ?? "").trim();
    if (!NAME.test(name)) return { status: 400, body: { error: "A name of 3 to 20 letters, digits, _ or -." } };
    if (!passwordParams(body.passwordHash)) return { status: 400, body: { error: "Something went wrong. Try again." } };
    if (this.nameTaken(name)) return { status: 409, body: { error: "That name is taken, or looks too much like one that is. Try another." } };
    return this.createAccount(name, now, { password: body.passwordHash, ref: body.ref });
  }

  /** The salt to hash a sign-in attempt with (null: no such account, or no password: the Worker makes one up). */
  passwordParamsFor(name) {
    const row = this.sql.exec("SELECT password FROM accounts WHERE name_key = ?", String(name).toLowerCase()).toArray()[0];
    return passwordParams(row?.password);
  }

  /** The signed-in account's name and password salt (for password-set), or null when not signed in. */
  async passwordParamsForToken(token) {
    const account = await this.signedIn(token, Math.floor(Date.now() / 1000));
    return account ? { name: account.name, params: passwordParams(account.password) } : null;
  }

  /** This network waits after LOCK_AFTER wrong tries of `kind` in a row on the account: the seconds left (0: it may try). */
  lockedFor(who, now, net, kind) {
    const row = this.sql.exec("SELECT locked_until FROM sign_fails WHERE account = ? AND net = ? AND kind = ?", who, net, kind).toArray()[0];
    return row && row.locked_until > now ? row.locked_until - now : 0;
  }

  /** A wrong password or recovery code from `net`: counted there, and that network waits once there are too many. */
  noteFailure(who, now, net, kind) {
    this.sql.exec("DELETE FROM sign_fails WHERE at < ?", now - 86400);   // a day without a wrong try: forgotten
    const row = this.sql.exec("SELECT failed FROM sign_fails WHERE account = ? AND net = ? AND kind = ?", who, net, kind).toArray()[0];
    const failed = (row?.failed ?? 0) + 1;
    const wait = failed >= LOCK_AFTER ? Math.min(LOCK_MAX, 30 * 2 ** (failed - LOCK_AFTER)) : 0;
    this.sql.exec(`INSERT INTO sign_fails (account, net, kind, failed, locked_until, at) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT (account, net, kind) DO UPDATE SET failed = excluded.failed, locked_until = excluded.locked_until, at = excluded.at`,
      who, net, kind, failed, wait ? now + wait : 0, now);
  }

  /** A right one: that network's count starts over. */
  clearFailures(who, net, kind) {
    this.sql.exec("DELETE FROM sign_fails WHERE account = ? AND net = ? AND kind = ?", who, net, kind);
  }

  async loginPassword(body, now, net) {
    const name = String(body.name ?? "").toLowerCase();
    const account = this.sql.exec("SELECT * FROM accounts WHERE name_key = ?", name).toArray()[0];
    const who = failKey(account, name);
    const wait = this.lockedFor(who, now, net, "password");
    if (wait) return { status: 429, body: { error: `Too many wrong passwords for this account. Try again in ${Math.ceil(wait / 60)} minute${wait > 60 ? "s" : ""}.` } };
    // (No account, or no password on it: the same answer as a wrong password.)
    if (!account?.password || !sameHash(storedHash(account.password), body.attempt)) {
      this.noteFailure(who, now, net, "password");   // (a name with no account too: else the lockout would tell it exists)
      return { status: 401, body: { error: "Wrong name or password." } };
    }
    this.clearFailures(who, net, "password");
    return { body: { session: await this.newSession(account.id, now), account: this.summary(account) } };
  }

  /** A new password: with the current one, or (the first one) soon after signing in. The other sign-ins end. */
  async passwordSet(account, body, token, now, net) {
    if (!passwordParams(body.passwordHash)) return { status: 400, body: { error: "Something went wrong. Try again." } };
    if (account.password) {
      const wait = this.lockedFor(account.id, now, net, "password");
      if (wait) return { status: 429, body: { error: `Too many wrong passwords. Try again in ${Math.ceil(wait / 60)} minute${wait > 60 ? "s" : ""}.` } };
      if (!sameHash(storedHash(account.password), body.current)) {
        this.noteFailure(account.id, now, net, "password");
        return { status: 403, body: { error: "Your current password isn't right." } };
      }
    } else {
      const session = this.sql.exec("SELECT created FROM sessions WHERE token = ?", await sha256(token)).toArray()[0];
      if (!session || now - session.created > FRESH_SECONDS) {
        return { status: 403, body: { error: "For safety, sign out and in again (with your passkey or recovery code), then add the password within 15 minutes." } };
      }
    }
    const hash = await sha256(token);
    this.sql.exec("UPDATE accounts SET password = ? WHERE id = ?", body.passwordHash, account.id);
    this.sql.exec("DELETE FROM sign_fails WHERE account = ? AND kind = 'password'", account.id);
    this.sql.exec("DELETE FROM sessions WHERE account = ? AND token != ?", account.id, hash);   // other devices sign in again
    const fresh = this.sql.exec("SELECT * FROM accounts WHERE id = ?", account.id).toArray()[0];
    return { body: { account: this.summary(fresh) } };
  }

  /** A registration response checked: its credential, or null. (Shared by new accounts and added passkeys.) */
  async checkNewPasskey(response, challenge, origin, rpID) {
    if (!response || typeof response !== "object") return null;
    try {
      const result = await verifyRegistrationResponse({
        response, expectedChallenge: challenge, expectedOrigin: origin, expectedRPID: rpID, requireUserVerification: false,
      });
      if (!result.verified) return null;
      const { credential } = result.registrationInfo;
      // A passkey already kept (it can't belong to two accounts).
      if (this.sql.exec("SELECT 1 FROM passkeys WHERE id = ?", credential.id).toArray().length) return null;
      return credential;
    } catch (error) {
      console.error("passkey check:", error?.message ?? error);
      return null;
    }
  }

  /** An account's passkeys, the latest used first. `id`: the start of its hash; `device`: where it was made ("" from before that was kept). */
  async passkeysOf(account) {
    const rows = this.sql.exec("SELECT id, device, created, used FROM passkeys WHERE account = ? ORDER BY used DESC", account.id).toArray();
    return Promise.all(rows.map(async (row) => ({ id: (await sha256(row.id)).slice(0, 12), device: row.device || "", created: row.created, used: row.used })));
  }

  /** A passkey off the account (a lost or stolen device's): soon after signing in, and never the only way in. */
  async passkeyRemove(account, body, token, now) {
    const session = this.sql.exec("SELECT created FROM sessions WHERE token = ?", await sha256(token)).toArray()[0];
    if (!session || now - session.created > FRESH_SECONDS) {
      return { status: 403, body: { error: "For safety, sign out and in again, then remove the passkey within 15 minutes." } };
    }
    const kept = this.sql.exec("SELECT id FROM passkeys WHERE account = ?", account.id).toArray();
    const ids = await Promise.all(kept.map(async (row) => (await sha256(row.id)).slice(0, 12)));
    const at = ids.indexOf(String(body.id ?? ""));
    if (at < 0) return { status: 404, body: { error: "No such passkey." } };
    // (Counted in the same step as the delete: two removals at once can't take the last two.)
    const left = this.sql.exec("SELECT COUNT(*) AS n FROM passkeys WHERE account = ?", account.id).toArray()[0].n;
    if (left <= 1 && !this.sql.exec("SELECT password FROM accounts WHERE id = ?", account.id).toArray()[0]?.password) {
      return { status: 400, body: { error: "That's your only way to sign in. Add a password or another passkey first." } };
    }
    this.sql.exec("DELETE FROM passkeys WHERE id = ? AND account = ?", kept[at].id, account.id);
    return { body: { passkeys: await this.passkeysOf(account), account: this.summary(account) } };
  }

  keepPasskey(credential, accountId, now, device = "") {
    this.sql.exec("INSERT INTO passkeys (id, account, public_key, counter, transports, created, used) VALUES (?, ?, ?, ?, ?, ?, ?)",
      credential.id, accountId, isoBase64URL.fromBuffer(credential.publicKey), credential.counter ?? 0,
      JSON.stringify(credential.transports ?? []), now, now);
    this.sql.exec("UPDATE passkeys SET device = ? WHERE id = ?", device || null, credential.id);
  }

  async loginOptions(rpID, now) {
    // No list of passkeys: the device offers the ones it has for this site.
    const options = await generateAuthenticationOptions({ rpID, userVerification: "preferred" });
    return { body: { challengeId: this.keepChallenge(options.challenge, "login", now), options } };
  }

  async loginVerify(body, origin, rpID, now) {
    const pending = this.takeChallenge(body.challengeId, "login", now);
    if (!pending) return { status: 400, body: { error: "That took too long. Try again." } };
    const response = body.response;
    const passkey = response && typeof response.id === "string"
      ? this.sql.exec("SELECT * FROM passkeys WHERE id = ?", response.id).toArray()[0] : null;
    if (!passkey) return { status: 401, body: { error: "That passkey isn't on any Cheevio account (maybe the account was deleted)." } };
    let result;
    try {
      result = await verifyAuthenticationResponse({
        response, expectedChallenge: pending.challenge, expectedOrigin: origin, expectedRPID: rpID, requireUserVerification: false,
        credential: { id: passkey.id, publicKey: isoBase64URL.toBuffer(passkey.public_key), counter: passkey.counter,
          transports: JSON.parse(passkey.transports || "[]") },
      });
    } catch (error) {
      console.error("sign-in check:", error?.message ?? error);
      return { status: 401, body: { error: "That passkey couldn't be checked. Try again." } };
    }
    if (!result.verified) return { status: 401, body: { error: "That passkey couldn't be checked. Try again." } };
    this.sql.exec("UPDATE passkeys SET counter = ?, used = ? WHERE id = ?", result.authenticationInfo.newCounter, now, passkey.id);
    const account = this.sql.exec("SELECT * FROM accounts WHERE id = ?", passkey.account).toArray()[0];
    if (!account) return { status: 401, body: { error: "That account is gone." } };
    return { body: { session: await this.newSession(account.id, now), account: this.summary(account) } };
  }

  /** Signed in with the name and the recovery code (lost every device): the code is used up, a new one given. */
  async recover(body, now, net) {
    const name = String(body.name ?? "").trim().toLowerCase();
    const code = plainCode(body.code);
    const account = KNOWN_NAME.test(name) ? this.sql.exec("SELECT * FROM accounts WHERE name_key = ?", name).toArray()[0] : null;
    const who = failKey(account, name);
    const wait = this.lockedFor(who, now, net, "code");
    if (wait) return { status: 429, body: { error: `Too many wrong tries for this account. Try again in ${Math.ceil(wait / 60)} minute${wait > 60 ? "s" : ""}.` } };
    if (!account || code.length !== 20 || !sameHash(account.recovery, await sha256(code))) {
      this.noteFailure(who, now, net, "code");   // (a name with no account too, as for passwords)
      return { status: 401, body: { error: "That name and code don't match." } };
    }
    this.clearFailures(who, net, "code");
    const recovery = newRecoveryCode();
    this.sql.exec("UPDATE accounts SET recovery = ? WHERE id = ?", await sha256(plainCode(recovery)), account.id);
    // Whoever needs the recovery code may have lost a device, to a thief too: every other device signs in again.
    const session = await this.newSession(account.id, now);
    this.sql.exec("DELETE FROM sessions WHERE account = ? AND token != ?", account.id, await sha256(session));
    return { body: { session, account: this.summary(account), recovery } };
  }

  /** What the site syncs: saved only over the version the device last had (else 409, with what's kept now). */
  save(account, body, now) {
    const data = body.data;
    if (!data || typeof data !== "object" || Array.isArray(data)) return { status: 400, body: { error: "Nothing to keep." } };
    // Cheevos from the ♡ profile's Steam stats or board place (PROVEN_FEATS): new ones are kept only when
    // that ♡ is the Steam profile linked to this account. Anyone can ♡ anyone; nobody earns another's stats.
    // (Ones the account already had stay.) And every cheevo checked (cleanFeats): Cheevio's own ids only, no times in the future, and the Steam ones the
    // helper can check backed by the linked profile's numbers (body.checks: set by accountRequest, never the page).
    const unlocked = data.feats?.unlocked;
    if (unlocked && typeof unlocked === "object" && !Array.isArray(unlocked)) {
      let had = {};
      try { had = JSON.parse(account.data || "{}")?.feats?.unlocked ?? {}; } catch { /* nothing kept yet */ }
      const proven = account.steamid && data.mine?.steamid === account.steamid;
      if (!proven) for (const id of Object.keys(unlocked)) if (PROVEN_FEATS.has(id) && !(id in had)) delete unlocked[id];
      const checks = body.checks && body.checks.steamid === account.steamid ? body.checks : null;
      cleanFeats(unlocked, had, now, checks);
      for (const id of this.featsSetOf(account).taken) delete unlocked[id];   // (the owner took it: adminCheevo)
    } else if (data.feats) {
      // No list of cheevos (an old or broken device): the account keeps the ones it had, never loses them.
      if (typeof data.feats !== "object" || Array.isArray(data.feats)) return { status: 400, body: { error: "Nothing to keep." } };
      let had = {};
      try { had = JSON.parse(account.data || "{}")?.feats?.unlocked ?? {}; } catch { /* nothing kept yet */ }
      data.feats.unlocked = had;
    }
    // The app's own part (appSync): only the app writes it, so the page's copy never takes its place.
    let kept;
    try { kept = JSON.parse(account.data || "{}")?.companion; } catch { /* none */ }
    if (kept) data.companion = kept; else delete data.companion;
    const text = JSON.stringify(data);
    if (text.length > DATA_MAX) return { status: 413, body: { error: "That's too much to keep." } };
    if (Number(body.version) !== account.version) {
      return { status: 409, body: { error: "Changed on another device.", data: account.data ? JSON.parse(account.data) : null, version: account.version } };
    }
    this.sql.exec("UPDATE accounts SET data = ?, version = version + 1, synced = ? WHERE id = ?", text, now, account.id);
    return { body: { version: account.version + 1 } };
  }

  async passkeyOptions(account, rpID, now) {
    const kept = this.sql.exec("SELECT id, transports FROM passkeys WHERE account = ?", account.id).toArray();
    const options = await generateRegistrationOptions({
      rpName: RP_NAME, rpID, userName: account.name, userDisplayName: account.name, attestationType: "none",
      excludeCredentials: kept.map((row) => ({ id: row.id, transports: JSON.parse(row.transports || "[]") })),
      authenticatorSelection: { residentKey: "required", userVerification: "preferred" },
    });
    return { body: { challengeId: this.keepChallenge(options.challenge, "add", now, { account: account.id }), options } };
  }

  async passkeyVerify(account, body, origin, rpID, now, device = "") {
    const pending = this.takeChallenge(body.challengeId, "add", now);
    if (!pending || pending.account !== account.id) return { status: 400, body: { error: "That took too long. Try again." } };
    const credential = await this.checkNewPasskey(body.response, pending.challenge, origin, rpID);
    if (!credential) return { status: 400, body: { error: "The passkey couldn't be checked, or it's on the account already." } };
    this.keepPasskey(credential, account.id, now, device);
    return { body: { account: this.summary(account) } };
  }
}

Object.assign(Accounts.prototype, socialMethods);
