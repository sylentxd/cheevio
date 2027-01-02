/* Cheevio: the Steam helper (a Cloudflare Worker)

   Cheevio's page cannot ask Steam for a player's achievements itself: Steam's API does not answer
   other websites' pages, and it needs a Steam Web API key, which must stay secret. This small
   Worker asks Steam and hands the page the answers.

     GET /profile?profile=<profile link, custom name or 17-digit id>
       200 { "steamid", "name", "avatar", "url", "public": true|false, "level", "country",
             "games": [{ "appid", "name", "icon", "playtime", "recent", "lastPlayed" }, …], "free": true|false,
             "lookups": { "used", "free", "next", "wait", "after" } | null }
           Every owned game that has Steam stats (most have achievements). "public" is false when
           the profile is private; "games" is empty when the profile's game details are private.
           "free": this visitor has no Refresh cooldown on Cheevio's page (the owner and VIPs).
           "country": the country on the Steam profile ("DE"), "" when none is shown.
           "created": when the Steam account was made (unix seconds), 0 when Steam doesn't say (private).
           "lookups": this visitor's new profiles today (null for the owner and VIPs): "used" so far,
           the first "free" of them have no wait; "next": when the next new one may be opened (Unix
           seconds, 0: now); "wait": the seconds until then (the page counts down from this, so a
           wrong clock on the visitor's computer doesn't matter); "after": the wait (minutes) the next
           new one will start. A profile not
           opened today is a new one (a Refresh of it too); opening or refreshing one already opened
           today is free. Too soon: 429 with the same "lookups" (Retry-After: the seconds left).
           See LOOKUP_FREE and LOOKUP_WAITS. The human checks (see "Human checks" below): a new profile
           from a visitor who hasn't solved today's puzzle is 403 { "error", "puzzle": true }; from one
           who looks suspicious and hasn't passed Turnstile today, 403 { "error", "human": true, "sitekey" }.

     GET /puzzle
       200 { "salt", "bits", "expires", "signature" }
           A puzzle for the page to solve in the background: a number n such that SHA-256(salt + n)
           starts with `bits` zero bits. Signed by the helper and tied to this visitor; good for
           PUZZLE_SECONDS.
     GET /puzzle?salt=…&bits=…&expires=…&signature=…&n=…
       200 { "solved": true } | 403 { "error", "puzzle": true } (wrong, expired, or someone else's)
           The answer. The visitor's day record notes it: new profiles open for the rest of the UTC day.

     GET /human?token=<Cloudflare Turnstile token>
       200 { "human": true } | 403 { "error", "human": true, "sitekey" } (the check didn't pass)
           The page's "Quick check", for suspicious visitors only: Cloudflare confirms the token
           (TURNSTILE_VERIFY), and the visitor's day record notes it for the rest of the UTC day.
           Nothing of either check is kept in the browser: the visitor can't skip them by editing anything.

     GET /s?u=<steamid> | ?p=<Cheevio name>   (and the site's app, ach, wrapped, vs, invite)
       200 a small HTML page (share.js): that person's preview for a chat, and on to the same address on the site
           for people. The one answer that isn't only for Cheevio's own pages. Never asks Steam.

     GET /vips
       200 { "ids": [steamid] }   the Friends of Cheevio (VIPs given in the owner's panel), for their flair.
     GET /vips/list | /vips/add?profile= | /vips/remove?steamid=   the owner's page (?admin): only from the
           owner's address; anyone else gets 404. See VIP_CODE_LENGTH.

     GET /pulse
       200 { "fuel", "online", "members", "guests" }   today's server load (as /quota's "fuel"), how many
           visitors had a Cheevio page open in the last few minutes (null when unknown), and of those how many
           accounts (signed in) and how many guests. Asked every minute by each open page: not counted towards the daily requests, only the limit per minute.

     GET /quota
       200 { "used", "free", "next", "wait", "after", "fuel" } | { "unlimited": true, "role": "owner" | "vip", "fuel" }   this
           visitor's new profiles today, as in /profile (not counted). "role": who has no wait (the
           page confirms a link with it). "fuel": how much of today's Steam allowance is left for
           loading achievements, 0–100 (%; see STEAM_GUARD), for the page's meter; null when unknown.

     GET /progress?steamid=7656…&appids=440,570,…[&played=1733500000,0,…]      (at most BATCH app ids per request)
       200 { "games": [{ "appid", "achievements": [
             { "id", "name", "description", "achieved", "time", "percent"[, "set"][, "archived"] }, … ] }, …] }
           The player's achievements in each game, with the share of all players who have each
           (percent, global). "time" is when it was unlocked (Unix seconds, 0 when unknown).
           "set": the achievement set it belongs to, when not the base game's (Steam splits some
           games' achievements into sets: DLC, or the developer's extra ones). "archived": true for one
           Steam has retired. Steam counts a game as completed once its base set is (see gameSets).
           A game without achievements comes back with an empty list.
           &played: each game's last-played time (from /profile's "lastPlayed", in the same order).
           The player's achievements in a game are kept for KEPT_ACHIEVEMENTS_DAYS under that time,
           so Steam is asked again only for games played since (achievements only change by playing).
           &playtime: each game's minutes played (from /profile's "playtime", in the same order).
           Some profiles' last-played times are hidden (Steam says 0 for every game): those games
           are kept under their playtime instead, which grows whenever the game is played. Without
           it, such a game would show the achievements from its first load for a whole month.
           With the player's store (ACHIEVEMENTS), &played and &playtime are ignored: the Worker uses
           the figures Steam gave at the player's last /profile (made-up ones could otherwise make
           every game look played, at a key call each). A game that /profile didn't list comes back
           in "failed", unasked.
           A game never played (playtime 0, no last-played time) isn't asked of Steam with the key:
           its list comes from the store's public one (gameAchievements), all still locked. The rare ones with
           unlocks all the same (offline play, Family Sharing) are found later, see UNPLAYED_AGAIN_DAYS.
           Kept achievements live in the player's AchievementStore (binding ACHIEVEMENTS): lasting and
           the same in every Cloudflare data centre, unlike the cache. See "Kept achievements" below.

     GET /game?appid=440
       200 { "appid", "name", "achievements": [{ "id", "name", "description", "icon", "iconGray", "hidden",
                                                 "percent" }, …] }
           The game's name (from the Steam store; null if unknown), and the names, icons and global
           percentages of its achievements: for any game, owned or not. Kept for a day.

     GET /wishlist?steamid=76561197960435530&deals=990080,641990,…
       200 { "games": [{ "appid", "achievements", "median" }, …], "count": 57 }
           The games from "deals" (Dealium's current deals, in the page's order of preference) that are
           on the player's Steam wishlist: at most WISHLIST_PICKS, each with its number of achievements
           and the median share of players who have one (high = easy). Games without achievements are
           left out. "count": how many games the whole wishlist has. The wishlist is kept for an hour; it
           needs the profile's game details to be public.

     GET /art?appid=4115450   (or appids=1,2,3: many at once)
       200 { "appid", "header" }   the game's header picture from the Steam store ("" when none), for
           the games whose picture isn't at the usual address (newer ones). Kept for a day.

     GET /store?appids=292030,1174180   (up to STORE_BATCH games)
       200 { "developers": { "<appid>": ["CD PROJEKT RED"], … }, "released": { "<appid>": 1431937260, … },
             "prices": { "<appid>": 4999, … }, "tags": { "<appid>": [122, 1684, …], … },
             "franchises": { "<appid>": ["The Witcher"], … }, "early": [2868840, …], "free": [570, …], "adult": [339800, …] }
           what the Steam store says about each game, from its own service in one call, without the API key:
           who made it ([] when the store doesn't say), when it first came out (unix seconds, 0 when unknown)
           and its full price in euro cents (its cheapest edition sold on its own, before any sale; 0 when
           free or no longer sold), its top 10 store tags (ids, the most voted first), and the games still
           in Early Access ("early"), free to play ("free") and for adults ("adult": Steam's "Adult Only Sexual
           Content" or "Frequent Nudity or Sexual Content", or the Hentai tag). A game it didn't
           answer for is left out (ask again later). Kept for a week: for Trusted Dealer, Patient Gamer,
           Big Spender, Biome Hopper and a profile's library value.

     GET /scoreboard?limit=100[&country=DE][&me=7656…]
       200 { "players": [{ "steamid", "name", "avatar", "level", "country", "score", "games", "counted", "moved" }, …],
             "since": the day "moved" counts from ("2026-12-10"; "" when there's none yet),
             "me": that player's place (with "rank", "above", "below") or null,
             "countries": [{ "code", "players" }, …], "total": players on the board, "latest": when the last was counted (sylent.eu shows both) }
           The Hunt Scores counted so far, highest first (at most 500; kept for a minute). Every
           public profile looked up on Cheevio is listed once all its games are counted, unless the
           owner hid it. With &country, only that country's players, ranked among themselves;
           "countries" lists every country on the scoreboard, most players first. See "Hunt Score" below.
           "moved": how many places up (or down, under 0) on this same list since "since", from the daily
           Hunt Score history; left out for a player who wasn't on the scoreboard then.

     GET /scoreboard?among=friends&of=7656…   /   GET /scoreboard?among=group
       200 { "players": [...as above, highest first], "me": null, "countries": [], "total": how many,
             "private": true when the player's friends list isn't public }
           Only some players, ranked among themselves: `of`'s Steam friends (and `of`), or the members
           of Cheevio's Steam group (GROUP). The friends list is kept for 5 minutes (one call with the
           key); the group's member list is public (no key), kept for an hour.

     GET /fastest?appid=440
       200 { "players": [{ "steamid", "name", "avatar", "at" }, …] }   (at: when they finished, unix seconds)
           The hunters who finished that game first, the earliest first (at most 10), from the weekly gains:
           only finishes Cheevio has seen count. Kept for a minute; not counted towards the daily requests.

     GET /history?steamid=7656…
       200 { "days": [["2026-12-11", score, rank], …] oldest first, "now": { score, rank, games } or null,
             "total": players on the scoreboard }
           The player's Hunt Score and place, as the scoreboard stood at the start of each UTC day (the
           scheduled run takes a snapshot of everyone once a day; HISTORY_DAYS kept). No Steam calls.

     GET /challenge[?me=7656…]
       200 { "week": { "start", "end" } (Unix seconds),
             "challenge": { id, name, emblem, label, unit: [one, many], plus, rule } (this week's),
             "players": [{ steamid, name, avatar, level, country, value, points, unlocks, games, perfects, best,
                           last, champion, championFor, medals }],
             "last": { "challenge": {…}, "players": [the top 3] },
             "me": { value, points, unlocks, games, perfects, best, member } or null (with ?me: that player's
                    week, member or not) }
           The weekly challenge: any game counts, and what's measured changes every week (CHALLENGES, picked
           at random by challengeOf: the same for everyone, never the same twice in a row). The members of
           Cheevio's Steam group ranked by `value`, this week's measure of their week (Monday 00:00 UTC on):
           Hunt Score gained ("Biggest gains": the points of every achievement unlocked this week, by its
           unlock time, plus the perfect bonus of a game completed this week), unlocks, games, perfect
           games, the rarest unlock, the best single game, the most unlocks in one game or on one day, old games finished,
           the lead over a rival ("Duel week": the rows then carry "rival": { steamid, name, avatar, points }), or hours
           played ("Most hours": a Steam call a member when that week begins and ends), two teams' points ("Team week": "teams":
           [{ points, hunters } of Flame, of Frost], and "team" 0 or 1 in the rows), percent of their own usual week ("Beat
           yourself": "usual" in the rows), or points in three drawn games ("Lucky three": "hits" in the rows, and me's
           "lucky": [{ appid, name, points, unlocks }], drawn when a member's profile is opened). By unlock time, not by comparing scores, so
           counting more of a library, or rarity drifting, isn't "gain". From the /progress answers the page
           asks anyway: no Steam calls of its own.
           Honours: HONOURS_GRACE after each week ends, its top 3 (group members only) are kept for good
           (Scoreboard `honours`). Last closed week's winner is the Champion until the next one closes;
           every top-3 finish is a medal. Board rows (/scoreboard, /challenge) and /history carry
           `champion` (true), `championFor` (the name of the challenge won) and `medals` ([gold, silver,
           bronze]) for the players who have them; /history gives `medals: null` to a group member without any.

     GET /deploy
       200 { "id", "status", "conclusion", "started" } | { "run": null }
           The site's latest "Deploy" run on GitHub (DEPLOY_REPO, DEPLOY_WORKFLOW), for js/updating.js
           ("New version of Cheevio on its way"). Asked of GitHub at most every DEPLOY_SECONDS per data
           centre, for everyone: a page asking GitHub itself would use up the 60 questions an hour GitHub
           allows each connection (shared by all its tabs and sites). With the GITHUB_TOKEN secret (a
           token with no permissions is enough: the repository is public) GitHub allows 5,000 an hour.
           Served before the limits (no Steam calls, nothing to abuse).

     GET /home?ids=<steamid,…>&me=<steamid>
       200 { "players", "games", "latest": { steamid, name, avatar, appid, at } | null, "challenge": { name, emblem, end },
             "scores": { steamid: score }, "me": { score, rank } | null,
             "together": { unlocks, hunters, goal, most } (the shared goal this week, of the hunters with a proven Steam profile),
             "live": { account, og, group, newest, rarest, hunted, climber, winner, feat } (each null when none) }
           The home page in one ask (see home; "live": its "Live on Cheevio", see liveExtras and Scoreboard.liveFacts).
     GET /libraries
       200 { "players", "split": [under 300, 300–999, 1,000–2,499, 2,500+] (players in each), "median" }
           How big the libraries on the scoreboard are (its own count of each player's games): for the
           expedition card (EXPEDITION_LIBRARY), which shows why a huge library is charted a stretch a
           day. No Steam calls; kept for LIBRARIES_SECONDS.

     GET /scoreboard/hide?steamid=7656…[&undo=1]       (only for EXEMPT_IPS, typed in the address bar: the owner)
       200 { "hidden": "7656…" } / { "shown": "7656…" }
           Take a player off the scoreboard for good (they asked to be), or put them back.

     GET /guard                                        (only for EXEMPT_IPS, typed in the address bar: the owner)
       200 { "steam", "preload", "cycleStart", "usage", "included", "share", "over", "off", "reachable" }
           "steam": the Steam key's calls today (UTC day) { day, calls, guard, limit, resetsIn }: the
           site-wide guard stops new achievement loads at "guard" (see STEAM_GUARD). "preload": the
           end-of-day preload's last days (on or off, and why) and its list (see PRELOAD_HOUR). The rest: the
           spending guard's reading of this billing cycle (see "Spending guard" below), when its
           secrets are set. Changes nothing.

     400 { "error": "…" }  the request could not be read
     429 { "error": "…" }  too many requests from this visitor: try again after Retry-After seconds
                           (60 for the limit per minute; until midnight UTC for the daily cap)
     403 { "error": "…" }  the profile or its game details are private
     404 { "error": "…" }  no such profile
     502 { "error": "…" }  Steam did not answer

   Anti-abuse: only Cheevio's own pages (ALLOWED_ORIGINS) are answered, and each visitor (by IP
   address; on IPv6, by /64 network) gets at most LIMITS.all requests a minute, of which LIMITS.profile may be profile lookups.
   The counting uses Cloudflare's rate limiting bindings RATE_LIMIT and PROFILE_LIMIT when they are
   set up (see wrangler.toml), and a simpler count kept in the Worker's memory when they are not.
   On top of that, a daily cap per visitor (DAILY_LIMITS, counted from midnight UTC), and the growing
   wait between new profiles (LOOKUP_WAITS), are kept by the DailyCounter Durable Object (binding DAILY_LIMIT),
   which forgets everything at midnight. Without that binding there is no daily cap.
   Addresses in the EXEMPT_IPS secret (separated by commas) skip both limits: for the owner. TEST_IPS
   (also a secret) works the same, for the owner's test machines: remove it with wrangler secret delete TEST_IPS.
   VIPs (the owner's friends) have no Refresh cooldown on the page, no wait between new profiles and
   no big-library allowance (BIG_LIBRARY). Like everyone (the owner too), they get the answers kept
   for PLAYER_SECONDS (there is no way to skip those). They keep
   the limits per minute and the daily cap on requests, which protect the Steam key. A VIP is
   recognised by a personal link: cheevio.sylent.eu/?vip=<code>, with the code in the VIP_CODES
   secret (codes separated by commas, e.g. "zillu-7fk2q9,anna-m3x8p1"; one per VIP, so one can be
   taken back by removing it). Or a secret of their own: any secret named VIP_CODE_<anything> (e.g.
   VIP_CODE_ZILLU) holds one VIP's code, so one can be added or taken back (wrangler secret delete)
   without touching the others: secrets can't be read back, so VIP_CODES can only be rewritten whole.
   The page remembers the code and sends it in the X-Cheevio-Vip header.
   Addresses in the VIP_IPS secret are VIPs too (the older way).
   The owner's own link works the same way, from any connection: a code in the OWNER_CODES secret
   (the page's 404.html turns cheevio.sylent.eu/<code> into ?vip=<code>) counts as EXEMPT_IPS for
   the page's requests: no limits. Never for /scoreboard/hide and /guard: those only
   answer EXEMPT_IPS (and TEST_IPS), so a leaked link can't hide players or read the guard.

   Hunt Score: the Worker counts each player's score itself, so a page can't send a made-up one.
   When /profile answers for a public profile, the Scoreboard Durable Object (binding SCOREBOARD)
   notes the games to count; as /progress answers, it scores each one (the same rules as the page's
   js/score.js: SCORE below) and keeps each game's latest points; once every game has points, their
   sum is the player's score, and later answers (a quick refresh: the games played since) update it.
   No extra calls to Steam. A count left unfinished (the page closed, the daily cap) is dropped after
   two days; the points it got stay, so the next lookup only waits for the rest.

   Kept achievements: a player's achievements in a game only change when they play it, so once
   asked of Steam they're kept under the game's last-played time (or playtime, see &playtime) in the
   player's own AchievementStore (a Durable Object, binding ACHIEVEMENTS: one small SQLite table per
   player, a row per game). Unlike the cache, it's the same in every Cloudflare data centre and
   Cloudflare doesn't throw it away early, so a profile opened again from anywhere, weeks later,
   only costs Steam calls for the games played since. A player's store deletes itself STORE_DAYS
   after it was last used. Without the binding, the cache does this job (per data centre, for
   KEPT_ACHIEVEMENTS_DAYS at most).

   Spending guard: Workers Paid bills usage past its included amounts (INCLUDED) with no cap of its
   own. Every 15 minutes (the cron trigger in wrangler.toml) the Worker reads the whole account's
   usage this billing cycle from Cloudflare's analytics; just before it would cost more than EXTRA_MAX
   past the plan, it switches off its own workers.dev address, so no request reaches it (and none is billed) until
   the next cycle, when it switches it back on. It needs two secrets: CF_ACCOUNT_ID, and CF_API_TOKEN
   (a token with Account Analytics: Read and Workers Scripts: Edit). BILLING_DAY (wrangler.toml) is
   the day of the month the plan was bought, when Cloudflare's billing cycle starts. Without the
   secrets the guard does nothing. A wrangler deploy switches the address back on (still
   too dear: until the next check).

   Setup: npx wrangler deploy in this folder. The API key is the STEAM_API_KEY secret; ALLOWED_ORIGINS lists the
   sites that may use the Worker. */

import { DurableObject } from "cloudflare:workers";
// Cheevio accounts (passkeys, and what each account syncs): accounts.js.
import { accountRequest, ACCOUNT_STRICT } from "./accounts.js";
import { OWNER_STEAMID, OWNER_ACCOUNT } from "./social.js";
import { FEAT_IDS } from "./feat-ids.js";
import { trouble, flushTroubles } from "./problems.js";
import { sharePage, sharePreview, shareTarget } from "./share.js";
export { Accounts } from "./accounts.js";

const STEAM_API = "https://api.steampowered.com";
const BATCH = 25;                 // games per /progress request (each costs up to ~8 outside calls and some CPU time: fine on Workers Paid)
const PLAYER_SECONDS = 2 * 60;    // a player's answers are reused for 2 minutes (the page's shortest Refresh cooldown)
// A big library's profile (BIG_LIBRARY games or more) is kept for a day: opening it again (anyone, any
// tab) reuses it. A Refresh (&refresh=1: the page's Refresh button, which then loads only the games
// played since) takes it only up to BIG_REFRESH_SECONDS old, and asks Steam for the owned games anew
// past that: one key call, kept for everyone, so at most one every BIG_REFRESH_SECONDS a player, however
// many refresh (the page waits as long: REFRESH_COOLDOWNS). Not for the owner: their requests take a
// kept answer only up to PLAYER_SECONDS old.
const BIG_PLAYER_SECONDS = 24 * 3600;
const BIG_REFRESH_SECONDS = 10 * 60;
const DAY = 24 * 3600;            // a game's names, icons and global percentages for a day

// Requests per visitor per minute. A library of 1,000 games takes about 40 /progress requests,
// so even a big one loads in a minute or two; the page waits and carries on when it hits the limit.
const LIMITS = { all: 300, profile: 10 };

// Requests per visitor per day (from midnight UTC). Each /progress request can make up to BATCH calls
// to Steam with the key (the global percentages need none), and the key allows about 100,000 a day:
// 1,000 requests is about 25,000 games, a quarter of that at most.
const ACCOUNTS_A_DAY = 3;   // new Cheevio accounts per network a day (they use up the OG Hunter numbers)
const DAILY_LIMITS = { all: 1000 };
// Key calls per visitor per day (from midnight UTC): the calls for players' achievements and owned
// games, the ones that grow with use (profile lookups have their own waits). Past it, that visitor's
// new games are held back ("busy") until midnight; what's kept still answers. Not for the owner.
// Loading a big library (BIG_LIBRARY+: most likely their own) may go on up to VISITOR_BIG_DAILY_KEY_CALLS,
// counted together with the rest (so never more than that in all).
// The profile a visitor was loading when they reached VISITOR_DAILY_KEY_CALLS may finish loading, up to
// VISITOR_GRACE_KEY_CALLS in all (kept by the DailyCounter: the last profile loaded while under the share,
// so it can't be switched once past it). Every other profile stops at VISITOR_DAILY_KEY_CALLS.
const VISITOR_DAILY_KEY_CALLS = 1000;
const VISITOR_GRACE_KEY_CALLS = 1500;
const VISITOR_BIG_DAILY_KEY_CALLS = 2000;

// New profiles per visitor per day (from midnight UTC): the first LOOKUP_FREE have no wait; after
// that, each new one may only be opened LOOKUP_WAITS minutes after the one before, longer each time
// (the last wait for every one after). A normal visit never waits; looking up hundreds (a scraper,
// filling the scoreboard) gets slow. Reopening or refreshing a profile already opened today is free.
// The page's help text (js/app.js: LOOKUP_WAITS_TEXT) says the same: keep the two in step.
const LOOKUP_FREE = 3;
const LOOKUP_WAITS = [2, 5, 7, 10, 15, 20, 25, 30, 45, 60];
/** The wait (minutes) after a visitor's `used`-th new profile of the day, before the next: 0 for the free ones. */
const lookupWait = (used) => (used < LOOKUP_FREE ? 0 : LOOKUP_WAITS[Math.min(used - LOOKUP_FREE, LOOKUP_WAITS.length - 1)]);

// A big library (BIG_LIBRARY games with achievements or more) can be loaded in full once a day per
// visitor: its /progress requests are capped at one full load plus a margin for quick refreshes,
// game pages and retries. Smaller libraries only have DAILY_LIMITS, so they can be loaded freely.
const BIG_LIBRARY = 1000;
// The expedition: a library of EXPEDITION_LIBRARY games or more is charted a stretch a day, at most
// EXPEDITION_DAILY_CALLS key calls a UTC day for that player, whoever loads it (counted in their
// AchievementStore with the rest; under BIG_PLAYER_DAILY_CALLS). The page shows it as a journey
// ("Day 3 of about 5"), with a way to say hi: Friends of Cheevio (VIPs) aren't held to the stretch,
// only to the big-library limits. The store remembers the days that had a stretch (`stretches`).
const EXPEDITION_LIBRARY = 2500;   // lowered from 5,000 on 2026-12-12
const EXPEDITION_DAILY_CALLS = 1000;
// Overnight: the scheduled run charts each active expedition's stretch by itself, so nobody has to open
// the profile to go on. Guards: only expeditions opened in the last NIGHT_ACTIVE_DAYS (one left alone
// pauses, and goes on the moment it's opened again); only in the quiet hours (midnight UTC to
// NIGHT_HOURS); the same limits as a visit (EXPEDITION_DAILY_CALLS a player, nothing past BIG_GUARD);
// and small portions (NIGHT_GAMES a player, NIGHT_PLAYERS players a run), as one run may only make so
// many requests.
// The loading queue (since 2026-12-13), on top of the overnight run: every profile under
// EXPEDITION_LIBRARY opened but not fully loaded (a closed tab, a daily cap), at any hour, smallest
// library first. It gets the run's player slots the expeditions left (NIGHT_PLAYERS in all, so a run is
// no bigger than before). By day it spends only budget the day hasn't needed: it stops once the site's
// calls reach BIG_GUARD × the share of the UTC day gone by (queueCap), so visitors later in the day
// still find theirs. In the quiet hours it may go up to BIG_GUARD, as the night run can.
const NIGHT_ACTIVE_DAYS = 3;
const NIGHT_HOURS = 6;
const NIGHT_GAMES = 100;
const NIGHT_PLAYERS = 3;
// The slower check: a game with no play time usually has no unlocks, so /progress doesn't ask Steam about it.
// The exceptions (offline play, Family Sharing, older games) are found here: once nothing played is left to
// load, the same two runs ask Steam about up to NIGHT_GAMES never-played games a player a day, each again only
// after this many days. Only games with an unlock are kept (an empty one stays as it was).
const UNPLAYED_AGAIN_DAYS = 30;
/** How far the loading queue may take the site's calls today, now (see above). */
function queueCap(now = new Date()) {
  const hours = now.getUTCHours() + now.getUTCMinutes() / 60;
  return hours < NIGHT_HOURS ? BIG_GUARD : Math.floor(BIG_GUARD * hours / 24);
}

const bigAllowance = (games) => Math.ceil(Math.ceil(games / BATCH) * 1.2) + 30;

// Keeping big libraries (BIG_LIBRARY+, by the player's own list, kept at /profile) from hurting everyone
// else: a big library's first load can need thousands of key calls, all from the one daily allowance.
// - They may use the key only while the day's calls (site-wide) are under BIG_GUARD: the rest of the
//   day's allowance is kept for smaller libraries.
// - Each such player gets at most BIG_PLAYER_DAILY_CALLS key calls a UTC day, whoever loads them
//   (counted in their AchievementStore): a huge first load spreads over a few days.
// - Each /progress request for one asks Steam at most BIG_PARALLEL at a time (not all BATCH at once),
//   so their bursts don't trip Steam's rate limit, which would pause Steam for everyone (KEY_ERRORS).
// Games held back come back as "busy" (the page: "Cheevio's busy today"), and load on a later day.
const BIG_GUARD = 70000;
const BIG_PLAYER_DAILY_CALLS = 3000;
const BIG_PARALLEL = 8;   // (5 until 2026-12-16: raised for faster big first loads; lower it again if Steam starts refusing, KEY_ERRORS)

// Spam: strikes per visitor per day, for requests Cheevio's own page doesn't make: asking on past the
// per-minute limit, malformed requests, an address the helper doesn't have. (Not a request from
// another site: any site could send those from its visitors' browsers and get them blocked.) (Past the day's limit or lookups is no strike: those are refused anyway, at no
// cost.) The page collects at most a few a day; at SPAM_STRIKES the visitor is blocked until
// midnight UTC. `blocked` (visitor → when the block ends, ms) is this copy's memory of it.
const SPAM_STRIKES = 40;
const blocked = new Map();

/** The answer to a blocked visitor: try again after midnight UTC. */
function blockedReply(cors) {
  return reply({
    error: "Cheevio got far too many requests from your connection, so it's paused for you until midnight UTC.",
    blocked: true,
  }, 429, { ...cors, "Retry-After": String(secondsUntilMidnight()), "Access-Control-Expose-Headers": "Retry-After" });
}

/** Block `visitor` for the rest of the day (in memory too) and answer so. */
function block(visitor, cors, env = null, ctx = null) {
  if (blocked.size > 10000) blocked.clear();   // keep the memory small
  // (Remembered here for BLOCK_RECHECK_MS at most, then the visitor's DailyCounter is asked again: so a block the
  // owner lifted ends in every copy. Kept in the owner's list of today's blocks too: see Scoreboard.noteBlock.)
  blocked.set(visitor, Date.now() + Math.min(secondsUntilMidnight() * 1000, BLOCK_RECHECK_MS));
  if (env?.SCOREBOARD && ctx) ctx.waitUntil(board(env, (it) => it.noteBlock(visitor, utcToday())));
  return blockedReply(cors);
}
const BLOCK_RECHECK_MS = 10 * 60 * 1000;

// Without the AchievementStore: a player's achievements in one game are kept this long (per Cloudflare data centre), filed under when
// the game was last played: achievements only change by playing, so until the game is played again
// (its last-played time changes) a new load of that player asks Steam nothing for it.
const KEPT_ACHIEVEMENTS_DAYS = 30;

export default {
  /** The spending guard, every 15 minutes (see "Spending guard" above). */
  async scheduled(controller, env, ctx) {
    gameStores = env.GAMES ?? null;
    const work = [];
    const wait = (promise) => { work.push(promise); ctx.waitUntil(promise); };
    // (What goes wrong in it, for the owner's page, once it's all done.)
    const after = () => ctx.waitUntil(Promise.allSettled(work).then(() => flushTroubles(env, true)));
    // The end-of-day preload's own trigger (every minute of PRELOAD_HOUR): nothing else.
    if (controller.cron === PRELOAD_CRON) {
      wait(preloadHour(env, ctx).catch((error) => trouble("preload:", error)));
      after();
      return;
    }
    // Once an hour: what the accounts keep only so long (deleted comments, the owner's log), let go.
    if (new Date(controller.scheduledTime ?? Date.now()).getUTCMinutes() < 15 && env.ACCOUNTS) {
      wait(env.ACCOUNTS.get(env.ACCOUNTS.idFromName("accounts")).tidy().catch((error) => trouble("tidy:", error)));
    }
    wait(guardSpending(env).catch((error) => trouble("spending guard:", error)));
    // The Hunt Score history: everyone's score and place, once a UTC day (the first run of the day).
    wait(board(env, (it) => it.snapshot(utcToday())));
    wait(board(env, (it) => it.forgetWho(utcToday())));
    // Active expeditions go on overnight (see NIGHT_ACTIVE_DAYS); then the loading queue, in the slots
    // they left (see queueCap).
    wait((async () => {
      const ran = await nightExpeditions(env, ctx).catch((error) => (trouble("night expeditions:", error), NIGHT_PLAYERS));
      await loadingQueue(env, ctx, NIGHT_PLAYERS - ran).catch((error) => trouble("loading queue:", error));
    })());
    // The weekly challenge's honours: last week's top 3, once it's closed (see HONOURS_GRACE).
    wait(closeLastWeek(env, ctx).catch((error) => trouble("honours:", error)));
    wait(catchUpGains(env, ctx).catch((error) => trouble("gains catch-up:", error)));
    wait(challengeChores(env, ctx).catch((error) => trouble("weekly challenge:", error)));
    // The one-time XP backfill: every account's kept games get their level XP (see xpBackfill below).
    wait(xpBackfill(env, ctx).catch((error) => trouble("xp backfill:", error)));
    after();
  },

  async fetch(request, env, ctx) {
    gameStores = env.GAMES ?? null;
    const cors = corsHeaders(request, env);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    const url = new URL(request.url);
    // A shared link (share.js): opened by chats and by people, from anywhere, so before the check on who's asking.
    if (url.pathname === "/s" && ["GET", "HEAD"].includes(request.method)) return shared(request, url, env, ctx);
    // A profile photo that's up (social.js: photo): asked by plain pictures, which don't say from where. Its own count per minute,
    // without strikes: a long list of people is many pictures at once.
    if (url.pathname.startsWith("/photo/") && ["GET", "HEAD"].includes(request.method)) {
      const id = url.pathname.slice("/photo/".length);
      if (!(await allowed(env.RATE_LIMIT, `photo:${network(request.headers.get("CF-Connecting-IP") ?? "unknown")}`, LIMITS.all))) return new Response(null, { status: 429 });
      const bytes = /^[0-9a-f-]{36}$/.test(id) && env.ACCOUNTS ? await env.ACCOUNTS.get(env.ACCOUNTS.idFromName("accounts")).photo(id) : null;
      // (Every new photo has a new address, so a copy never gets old. An hour: one taken down is gone from browsers soon.)
      return new Response(bytes, { status: bytes ? 200 : 404, headers: { ...(bytes ? { "Content-Type": "image/jpeg", "Cache-Control": "public, max-age=3600" } : { "Cache-Control": "no-store" }),
        "X-Content-Type-Options": "nosniff", "Cross-Origin-Resource-Policy": "cross-origin", "Content-Security-Policy": "default-src 'none'" } });
    }
    // GET only, but for the accounts' POSTs (accounts.js).
    if (request.method !== "GET" && !(request.method === "POST" && url.pathname.startsWith("/account/"))) {
      return reply({ error: "Only GET is supported." }, 405, cors);
    }
    // The site's deploy status (js/updating.js): kept at the edge, so before the limits.
    if (url.pathname === "/deploy") return deployStatus(env, ctx, cors);
    // One of the end-of-day preload's runs (see PRELOAD_HOUR): only from the Worker itself (SELF), which
    // alone knows the header; anything else gets the same 404 as an unknown address.
    if (url.pathname === "/internal/preload") {
      const token = request.headers.get("X-Cheevio-Internal") ?? "";
      if (env.STEAM_API_KEY && token && token === await internalToken(env)) return preloadRun(url.searchParams, env, ctx);
      return reply({ error: "Not found." }, 404, cors);
    }
    const address = request.headers.get("CF-Connecting-IP") ?? "unknown";
    // Limits count per visitor: an IPv4 address, or an IPv6 /64 (one connection gets a whole /64, so
    // counting single IPv6 addresses would let it hop past every limit).
    const visitor = network(address);
    steamHealth.colo ||= String(request.cf?.colo ?? "");   // (which data centre this copy runs in: for /guard's pauses)
    // The code a VIP's or the owner's link left in the page (see "Anti-abuse" above), if any.
    const code = (request.headers.get("X-Cheevio-Vip") ?? "").trim().slice(0, 100);
    // No limits for these addresses: the owner's (EXEMPT_IPS), and the owner's test machines (TEST_IPS);
    // nor for the owner's own link (OWNER_CODES).
    const ownerIp = [...list(env.EXEMPT_IPS), ...list(env.TEST_IPS)].includes(address);
    const exempt = ownerIp || (code !== "" && list(env.OWNER_CODES).includes(code));
    // VIPs (Friends of Cheevio): by their personal link's code, given in the owner's panel (the Scoreboard's
    // `vips`, see VIP_CODE_LENGTH) or, the older way, in VIP_CODES or a VIP_CODE_<name> secret; or by address (VIP_IPS).
    const free = exempt;   // no Refresh cooldown: the owner only (VIPs wait like everyone, since 2026-12-12)
    // A VIP known without a database call (VIP_CODES, VIP_IPS, or a code this copy found good lately): never
    // blocked for spamming nor given strikes. (A VIP's big lookups and loads can run into the limit per minute,
    // as the page's own requests; that blocked a VIP for the day on 2026-12-18.) The full check is below.
    const knownVip = !exempt && ((code !== "" && (vipCodes(env).includes(code) || knownVipCode(code)))
      || list(env.VIP_IPS).includes(address));
    // Blocked for spamming (see SPAM_STRIKES): known in this copy's memory, so no database call per request.
    if (!exempt && !knownVip && (blocked.get(visitor) ?? 0) > Date.now()) return blockedReply(cors);
    // A strike towards a spam block, counted after answering (a refusal Cheevio's own page doesn't cause,
    // or stops after); the visitor's next request finds the block.
    const strike = () => {
      if (exempt || knownVip) return;
      ctx.waitUntil(strikeToday(env.DAILY_LIMIT, visitor, true).then((now) => { if (now) block(visitor, cors, env, ctx); }));
    };
    // The owner may open /scoreboard and /scoreboard/hide straight in the browser (no Cheevio page around it).
    // (By address only: the owner's link code doesn't count here, so a leaked link can't hide players.)
    const ownerReading = ownerIp && (url.pathname.startsWith("/scoreboard") || url.pathname === "/guard");
    if (!cors["Access-Control-Allow-Origin"] && !ownerReading) {
      // Refused, but no strike: any other website can make its visitors' browsers ask this, and a
      // strike would let it get them blocked from Cheevio.
      return reply({ error: "This helper only answers Cheevio's own pages." }, 403, cors);
    }
    if (!env.STEAM_API_KEY) return reply({ error: "The helper has no Steam API key." }, 502, cors);
    const limited = !exempt && (!(await allowed(env.RATE_LIMIT, `all:${visitor}`, LIMITS.all))
      || ((["/profile", "/human", "/puzzle"].includes(url.pathname) || ACCOUNT_STRICT.includes(url.pathname.slice("/account/".length)))
        && !(await allowed(env.PROFILE_LIMIT, `profile:${visitor}`, LIMITS.profile))));
    if (limited) {
      // Cheevio's page waits when told to; carrying on regardless is spam, and enough of it blocks the day (not a VIP's).
      if (!knownVip && await strikeToday(env.DAILY_LIMIT, visitor)) return block(visitor, cors, env, ctx);
      return reply({ error: "Too many requests. Wait a minute and try again." }, 429,
        { ...cors, "Retry-After": "60", "Access-Control-Expose-Headers": "Retry-After" });
    }
    // VIPs (Friends of Cheevio), only now, past the limit per minute: a code that isn't kept here costs a
    // database call (isVipCode), and made-up codes mustn't get one each without being limited.
    const vip = !exempt && ((code !== "" && (vipCodes(env).includes(code) || await isVipCode(env, code)))
      || list(env.VIP_IPS).includes(address));
    // The live pulse (server load, who's online): asked once a minute by every open page, so not counted
    // towards the visitor's daily requests (a tab left open all day would use them up). The limit per
    // minute above still holds.
    if (url.pathname === "/pulse") return pulse(env, ctx, cors, visitor);
    // Whether a Steam profile is in Cheevio's Steam group (the page then doesn't ask them to join): the group's
    // public list, kept an hour (groupIds), so not counted either. { member: true | false | null (unknown) }.
    if (url.pathname === "/member") {
      const steamid = url.searchParams.get("steamid") ?? "";
      if (!/^7656\d{13}$/.test(steamid)) return reply({ error: "Not a Steam profile." }, 400, cors);
      const members = await groupIds(env, ctx).catch(() => null);
      return reply({ member: members ? members.ids.includes(steamid) : null }, 200, cors);
    }
    // The cheevos' rarity: asked once a visit and by the cheevos page, so not counted either.
    if (url.pathname === "/feats") return feats(request, url, env, ctx, cors, visitor);
    // The scoreboard itself (not a friends or group board, which may ask Steam): no Steam calls, kept a
    // minute, and asked every 2 minutes by sylent.eu's status card, so not counted either.
    if (url.pathname === "/scoreboard" && !url.searchParams.get("among")) return scoreboard(url, env, ctx, cors);
    // The hunters who finished one game first (/fastest?appid=…): no Steam calls, kept a minute, not counted either.
    if (url.pathname === "/fastest") return fastest(url, env, ctx, cors);
    // Cheevio accounts (accounts.js): not counted towards the daily requests; signing in has the stricter limit above.
    // A deleted account's cheevos come out of the rarity counts too.
    if (url.pathname.startsWith("/account/")) {
      return accountRequest(request, url, env, cors, {
        // Made (or signed in) from the owner's link or address, or a VIP's link: the profile's badge.
        badge: list(env.EXEMPT_IPS).includes(address) || (code !== "" && list(env.OWNER_CODES).includes(code)) ? "owner" : vip ? "vip" : "",
        ownerSteamid: OWNER_STEAMID,
        // Where the request comes from (an address, an IPv6 /64): wrong passwords are counted per network.
        network: visitor,
        memberHere: (account) => board(env, (it) => it.presence(visitor, Date.now(), account)),
        // This network's use of today's limits (its DailyCounter), for the owner's look at an account.
        // A new account from this network: a place taken (true; false: none left today), or given back (false).
        accountSlot: (take) => (env.DAILY_LIMIT && !exempt
          ? dailyCounter(env.DAILY_LIMIT, visitor).accountSlot(take, ACCOUNTS_A_DAY).catch(() => true) : true),
        usageToday: () => (env.DAILY_LIMIT ? dailyCounter(env.DAILY_LIMIT, visitor).usage() : null),
        // A verified account hides its Steam profile from the scoreboard, or shows it again (true, false; null: asks).
        boardHide: (steamid, hide) => board(env, (it) => it.selfHide(steamid, hide)),
        dropHunter: (hunter) => board(env, (it) => it.dropHunter(hunter)),
        resolve: (input) => (input ? resolveSteamId(input, env, ctx) : null),
        steamFacts: (steamids, withRank) => board(env, (it) => it.socialFacts(steamids, withRank)),
        // The Friends of Cheevio's Steam IDs (a profile linked to one shows the badge).
        vipIds: () => board(env, (it) => it.vipSteamIds()),
        // (Their games as Cheevio last loaded them: only once their profile was opened on Cheevio.)
        steamGames: (steamid) => (env.ACHIEVEMENTS ? achievementStore(env, steamid).summary(40) : null),
        // The Cheevio level's Steam-side XP (owned games, perfect games, finished sets: see xpFacts).
        xpFacts: (steamid) => xpFacts(steamid, env, ctx),
        // Their progress in some games ("Hunting right now"): { <appid>: { got, total } }.
        steamProgress: (steamid, appids) => (env.ACHIEVEMENTS ? achievementStore(env, steamid).progressOf(appids) : null),
        // Their minutes in one game (for a vote on how hard it is).
        minutes: (steamid, appid) => (env.ACHIEVEMENTS ? achievementStore(env, steamid).minutesIn(appid) : 0),
        // What they have in one game, and since when (for "can't be unlocked anymore").
        unlocks: (steamid, appid) => (env.ACHIEVEMENTS ? achievementStore(env, steamid).unlocksOf(appid) : null),
        // Rate their kept games that aren't yet (see rateKept), after the answer.
        rate: (steamid) => ctx.waitUntil(rateKept(steamid, env, ctx).catch((error) => trouble("rating:", error))),
        // Their weekly challenge honours: { champion, championFor, medals } (whichever they have).
        honours: async (steamid) => {
          const { champion, championFor, medals } = withHonours({ steamid }, await honoursMap(env, ctx));
          return { ...(champion ? { champion, championFor } : {}), ...(medals ? { medals } : {}) };
        },
        owns: (steamid, appids) => (env.ACHIEVEMENTS ? achievementStore(env, steamid).owns(appids) : null),
        library: (steamid) => wholeLibrary(steamid, env, ctx),
        perfected: (steamid, appids) => (env.ACHIEVEMENTS ? achievementStore(env, steamid).perfected(appids) : {}),
        achievements: async (appid) => {
          const [items, percents] = await Promise.all([listedAchievements(appid, env, ctx), gameRates(appid, ctx).catch(() => ({}))]);
          return items.map((item) => ({ ...item, percent: Number.isFinite(percents[item.id]) ? percents[item.id] : null }));
        },
        games: async (appids) => Object.fromEntries(await Promise.all(appids.map(async (appid) => [appid, await storeInfo(appid, ctx)]))),
      });
    }
    // A /progress request also counts towards its player's big-library allowance (when that applies;
    // never for VIPs).
    const loading = url.pathname === "/progress" && /^7656\d{13}$/.test(url.searchParams.get("steamid") ?? "")
      ? url.searchParams.get("steamid") : "";
    const player = vip ? "" : loading;
    const today = exempt ? true : await allowedToday(env.DAILY_LIMIT, visitor, player, loading, vip);
    if (today === "blocked") return block(visitor, cors, env, ctx);
    if (today === false || today === "big") {
      const big = today === "big";
      return reply({
        error: big
          ? "What a library! Libraries of 1,000+ games load fully once a day, since every game is its own question to Steam. "
            + "Come back tomorrow for the rest."
          : "You've reached today's limit. Come back tomorrow.",
        big,
        daily: !big,   // the daily cap on requests (DAILY_LIMITS): the page says when it resets
      }, 429, { ...cors, "Retry-After": String(secondsUntilMidnight()), "Access-Control-Expose-Headers": "Retry-After" });
    }
    // This visitor's key calls today (see VISITOR_DAILY_KEY_CALLS: none counted for the owner), and the
    // ones this request makes.
    const keysUsed = exempt ? null : today?.keys ?? 0;
    const grace = today?.grace ?? "";   // the profile that may finish loading past the share (VISITOR_GRACE_KEY_CALLS)
    const usage = { keys: 0 };
    let response;
    try {
      response = await answer(request, url, env, ctx, cors, { free, visitor, exempt, vip, ownerIp, keysUsed, grace, usage });
    } catch (error) {
      // Steam paused on purpose (an outage, or it refuses the key): say how long, without alarm.
      const paused = error.outage || error.keyDown ? error : steamPaused();
      if (paused) return steamPausedReply(paused, cors);
      trouble(error);
      return reply({ error: "Steam did not answer. Try again in a minute." }, 502, cors);
    } finally {
      flushSteamCalls(env, ctx);   // the site-wide count of Steam calls, now and then
      ctx.waitUntil(flushTroubles(env));   // what went wrong, for the owner's page
      if (!exempt && usage.keys > 0 && env.DAILY_LIMIT) {
        ctx.waitUntil(dailyCounter(env.DAILY_LIMIT, visitor).addKeys(usage.keys).catch((error) => trouble("daily keys:", error)));
      }
      if (usage.keys > 0 && usage.steamid) ctx.waitUntil(noteWho(request, env, visitor, exempt, usage).catch((error) => trouble("who used calls:", error)));
    }
    // Strikes: a request Cheevio's page never makes (400: malformed; an address the helper doesn't have).
    const unknown = response.status === 404 && response.headers.get("X-Cheevio-Unknown") === "1";
    if (response.status === 400 || unknown) strike();
    return response;
  },
};

// --- /s: shared links -------------------------------------------------------------------------------

const SHARE_SECONDS = 600;   // how long a preview's facts are kept (someone who hides is gone from new ones after this)

/**
 * A shared link's page (share.js): who it's about for the chat, and on to the site for people. Whatever goes wrong,
 * or past the limit per minute, it still sends people on, with the general preview.
 */
async function shared(request, url, env, ctx) {
  let who = null;
  try {
    const visitor = network(request.headers.get("CF-Connecting-IP") ?? "unknown");
    if ((blocked.get(visitor) ?? 0) <= Date.now() && await allowed(env.RATE_LIMIT, `all:${visitor}`, LIMITS.all)) {
      who = await sharedWho(url, env, ctx);
    }
  } catch (error) {
    trouble("shared link:", error);
  }
  return sharePage(shareTarget(url.searchParams), url.href, sharePreview(who, url.searchParams.has("p") && url.searchParams.has("invite")));
}

/** Who a shared link is about: { name, avatar, totals } or { name }; null: nobody we may show. Never asks Steam. */
async function sharedWho({ host, searchParams: params }, env, ctx) {
  const steamid = params.get("u") ?? "";
  if (/^7656\d{13}$/.test(steamid)) return sharedSteam(steamid, env, ctx);
  const name = (params.get("p") ?? "").trim().slice(0, 40);
  if (!name || !env.ACCOUNTS) return null;
  const account = (await cached(ctx, `share/p/${encodeURIComponent(name.toLowerCase())}`, async () =>
    ({ who: await env.ACCOUNTS.get(env.ACCOUNTS.idFromName("accounts")).shareCard(name) }), SHARE_SECONDS)).who;
  if (!account) return null;
  // (Their Steam side only when they show it to everyone: a chat is no friend of theirs.)
  const steam = account.steamid ? await sharedSteam(account.steamid, env, ctx) : null;
  return { ...steam, name: account.name, ...(account.photo ? { avatar: `https://${host}/photo/${account.photo}` } : {}) };
}

/** A Steam profile's name, photo and totals, as kept; null when it's hidden, private as far as we know, or not counted yet. */
async function sharedSteam(steamid, env, ctx) {
  if ((await cacheGet(`summary/${steamid}`))?.public === false) return null;
  return (await cached(ctx, `share/u/${steamid}`, async () => {
    const card = await board(env, (it) => it.shareCard(steamid));
    if (!card || !env.ACHIEVEMENTS) return { who: null };
    return { who: { ...card, totals: (await achievementStore(env, steamid).summary(0)).totals } };
  }, SHARE_SECONDS)).who;
}

/** The answer for one request that passed the limits. */
async function answer(request, url, env, ctx, cors, { free, visitor, exempt, vip, ownerIp, keysUsed, grace, usage }) {
  // The owner and VIPs: no limit on profile lookups.
  const unlimited = exempt || vip;
  if (url.pathname === "/profile") return profile(url, env, ctx, cors, { free, visitor, unlimited, owner: exempt, usage });
  if (url.pathname === "/human") return humanCheck(url, env, cors, visitor, request.headers.get("CF-Connecting-IP") ?? "");
  if (url.pathname === "/puzzle") return puzzle(url, env, cors, visitor);
  if (url.pathname === "/quota") return quota(env, ctx, cors, visitor, unlimited && (exempt ? "owner" : "vip"));
  if (url.pathname === "/progress") return progress(url, env, ctx, cors, { keysUsed, grace, vip, usage });
  if (url.pathname === "/game") return game(url, env, ctx, cors);
  if (url.pathname === "/art") return art(url, ctx, cors);
  if (url.pathname === "/store") return storeFacts(url, ctx, cors);
  if (url.pathname === "/wishlist") return wishlist(url, env, ctx, cors);
  if (url.pathname === "/friend-games") return friendGames(url, env, ctx, cors);
  if (url.pathname === "/store-games") return storeGames(ctx, cors);
  if (url.pathname === "/play") return playersNow(ctx, cors);
  if (url.pathname === "/friends-now") return friendsNow(url, env, ctx, cors, usage);
  if (url.pathname === "/scoreboard") return scoreboard(url, env, ctx, cors);
  if (url.pathname === "/history") return history(url, env, ctx, cors);
  if (url.pathname === "/libraries") return libraries(env, ctx, cors);
  if (url.pathname === "/home") return home(url, env, ctx, cors);
  if (url.pathname === "/vips") return vipIds(env, ctx, cors);
  if (url.pathname.startsWith("/vips/")) return vipsAdmin(url, env, ctx, cors, ownerIp || await ownerSignedIn(request, env), request);
  if (url.pathname === "/challenge") return challenge(url, env, ctx, cors);
  if (url.pathname === "/scoreboard/hide") return hidePlayer(url, env, cors, ownerIp && typedIn(request));
  if (url.pathname === "/guard") return guardReport(env, cors, ownerIp && typedIn(request));
  return reply({ error: "Not found." }, 404, { ...cors, "X-Cheevio-Unknown": "1" });
}

// --- /profile -------------------------------------------------------------------------------------

async function profile(url, env, ctx, cors, { free, visitor, unlimited, owner, usage }) {
  const input = (url.searchParams.get("profile") ?? "").trim().slice(0, 200);
  if (!input) return reply({ error: "Paste a Steam profile link." }, 400, cors);

  const steamid = await resolveSteamId(input, env, ctx);
  if (!steamid) return reply({ error: "No Steam profile with that link or name." }, 404, cors);
  usage.steamid = steamid;

  // A new profile today waits its turn (LOOKUP_WAITS; the owner and VIPs: never). Reopening or
  // refreshing one already opened today is free.
  const lookups = unlimited ? null
    : await lookupToday(env.DAILY_LIMIT, visitor, steamid, { puzzle: puzzleOn(env), turnstile: humanCheckOn(env) });
  if (lookups?.puzzle) {
    // Not counted: the profile opens once the page has solved today's puzzle (GET /puzzle).
    return reply({ error: "A quick check first: your browser solves a tiny puzzle.", puzzle: true }, 403, cors);
  }
  if (lookups?.human) {
    // Not counted: the profile opens once the visitor has passed the check (GET /human).
    return reply({ error: "Quick check first: show Cheevio you're a person.", human: true, sitekey: env.TURNSTILE_SITE_KEY }, 403, cors);
  }
  if (lookups && !lookups.allowed) {
    const seconds = Math.max(1, lookups.next - Math.floor(Date.now() / 1000));
    return reply({
      error: `You can open a new profile in ${Math.ceil(seconds / 60)} min. Profiles you've already opened today still work.`,
      lookups: lookupFields(lookups),
    }, 429, { ...cors, "Retry-After": String(seconds), "Access-Control-Expose-Headers": "Retry-After" });
  }

  // Kept as text (with its number of games beside it, the note) and sent back unread: a big library's
  // answer is hundreds of KB of JSON, and reading and writing it again on every reload costs more CPU
  // time than Cloudflare's free plan allows.
  let fromSteam = null;   // the answer, when it was just asked of Steam (not kept from earlier)
  const answer = await cachedText(ctx, `profile2/${steamid}`, async () => {
    // The summary first: a private profile shows no games or level, so those two aren't asked.
    const summary = await playerSummary(steamid, env, ctx);
    if (!summary) return null;
    const [games, level] = summary.public
      ? await Promise.all([ownedGames(steamid, env, ctx, usage), steamLevel(steamid, env, ctx)])
      : [[], null];
    if (summary.public) usage.keys++;   // the owned games (see VISITOR_DAILY_KEY_CALLS)
    fromSteam = { steamid, ...summary, level, games };
    // What /progress files each game's achievements under, from Steam's own answer (never the page's,
    // which could be made up to make every game look played and cost a key call each). Before the
    // answer goes out: the page asks /progress right after.
    if (env.ACHIEVEMENTS) {
      await noteOwned(env, ctx, steamid, games)
        .catch((error) => trouble("achievement store (owned):", error));
    }
    return {
      text: JSON.stringify(fromSteam), note: String(games.length),
      seconds: games.length >= BIG_LIBRARY ? BIG_PLAYER_SECONDS : PLAYER_SECONDS,
    };
  }, PLAYER_SECONDS, false, owner ? PLAYER_SECONDS : url.searchParams.get("refresh") === "1" ? BIG_REFRESH_SECONDS : Infinity);
  if (!answer) return reply({ error: "No Steam profile with that link or name." }, 404, cors);
  let mineLookups = lookups;
  // A private profile (or one whose games are hidden) shows nothing: the new profile it counted is given back.
  if (lookups?.counted && env.DAILY_LIMIT && (answer.note === "0" || /^\{[^]*?"public":false/.test(answer.text.slice(0, 2000)))) {
    try {
      mineLookups = { ...lookups, ...(await dailyCounter(env.DAILY_LIMIT, visitor).giveBack(steamid, lookups.before, lookups.at)) };
    } catch (error) {
      trouble("daily give back:", error);
    }
  }
  const gameCount = Number(answer.note) || 0;
  // A big library: tell this visitor's counter its size, so its loads count towards bigAllowance()
  // (the owner and VIPs have none).
  if (!unlimited && env.DAILY_LIMIT && gameCount >= BIG_LIBRARY) {
    try {
      await dailyCounter(env.DAILY_LIMIT, visitor).noteSize(steamid, gameCount);
    } catch (error) {
      trouble("daily big library:", error);
    }
  }
  if (fromSteam?.public && fromSteam.games.length) {
    // The Hunt Score: start counting this player's games (the /progress answers fill it in). Only for
    // an answer new from Steam: a kept one was counted when it was new, PLAYER_SECONDS ago at most.
    ctx.waitUntil(board(env, (it) => it.expect(steamid, {
      name: fromSteam.name, avatar: fromSteam.avatar, level: fromSteam.level, country: fromSteam.country ?? "", created: fromSteam.created ?? 0,
      appids: fromSteam.games.map((item) => item.appid), unplayed: neverPlayedIn(fromSteam.games),
    })));
    const week = challengeWeek();
    if (week.challenge.id === "hours") ctx.waitUntil(board(env, (it) => it.noteHours(week.key, steamid, minutesIn(fromSteam.games))));
    if (week.challenge.id === "lucky") ctx.waitUntil(drawLucky(env, ctx, week.key, steamid, fromSteam.games).catch((error) => trouble("lucky three:", error)));
  }
  // Its games are for friends only (see ownedGames): off the scoreboard, until they're public.
  if (fromSteam?.games.hidden) ctx.waitUntil(board(env, (it) => it.unrank(steamid)));
  // This visitor's fields, put in front of the kept answer's: {"free":…,"lookups":…, + "steamid":…}
  const mine = JSON.stringify({ free, lookups: mineLookups && lookupFields(mineLookups) });
  return replyText(`${mine.slice(0, -1)},${answer.text.slice(1)}`, 200, { ...cors, "Cache-Control": "no-store" });
}

/** The page's fields of a visitor's new profiles today: { used, free, next, wait, after } (see /profile). */
const lookupFields = ({ used, next, after }) => ({
  used, free: LOOKUP_FREE, next, wait: next ? Math.max(0, next - Math.floor(Date.now() / 1000)) : 0, after,
});

/**
 * This visitor's new profiles today: { used, free, next, wait, after }, or for the owner and VIPs (`role`:
 * "owner" or "vip") { unlimited: true, role }.
 */
// --- The live pulse (/pulse) ---------------------------------------------------------------------------
// Each open page asks every PULSE_SECONDS while it's visible: today's server load (fuel, as /quota) and
// how many visitors (networks, as the limits count them) had a page open in the last ONLINE_WINDOW_MS.
// A household or office on one address counts once. Signed-in accounts are counted one by one, as they say
// they're here (/account/here); a visitor with none is a guest. Kept in the Scoreboard's memory only (presence).
const ONLINE_WINDOW_MS = 130 * 1000;     // the page asks every minute: two missed asks and it's gone (social.js: ONLINE_SECONDS)
const PULSE_MEMBERS_SECONDS = 15;      // the members online, counted again at most this often per data centre
const ONLINE_MAX = 20000;                 // at most this many remembered (a flood can't fill the memory)

async function pulse(env, ctx, cors, visitor) {
  // The members: counted as the who's-online list counts them (social.js: membersHere), so the pill and the list
  // agree; kept PULSE_MEMBERS_SECONDS in each data centre. (The Scoreboard's own count: only if that one fails.)
  const [fuel, online, members] = await Promise.all([
    steamFuel(env, ctx).catch(() => null),
    board(env, (it) => it.presence(visitor, Date.now())),
    env.ACCOUNTS ? cached(ctx, "members-here", async () => ({
      n: await env.ACCOUNTS.get(env.ACCOUNTS.idFromName("accounts")).membersHere(Math.floor(Date.now() / 1000)),
    }), PULSE_MEMBERS_SECONDS).catch(() => null) : null,
  ]);
  return reply({ fuel, online: online?.online ?? null, members: members?.n ?? online?.members ?? null, guests: online?.guests ?? null,
    notice: online?.notice ?? null }, 200, { ...cors, "Cache-Control": "no-store" });
}

// --- /feats: how rare each of Cheevio's own cheevos is ----------------------------------------------
//
// GET /feats                                    200 { "hunters": 812, "counts": { "first-hunt": 790, … } }
// GET /feats?hunter=<random id>&have=a,b,c      notes that this browser has these, then the same answer
//
// A browser is known only by a random id it made itself (js/app.js, reportFeats): no Steam ID, no address
// is kept with it. "hunters": the browsers that said what they have within FEAT_HUNTER_DAYS. The counts
// are kept for FEATS_SECONDS.
// Signed in (X-Cheevio-Session), the account's own hunter id and the cheevos it keeps count, not what the
// page says. A guest's browser: only Cheevio's own ids, and at most FEAT_NEW_HUNTERS new ids a day from one
// network (DailyCounter.newHunter), so made-up ids can't push the counts.
const FEATS_SECONDS = 600;
const FEATS_PER_REPORT = 400;
const FEAT_NEW_HUNTERS = 3;
const FEAT_HUNTER_DAYS = 120;

async function feats(request, url, env, ctx, cors, visitor) {
  let news = null;   // what this report added: { first, ids } (see noteFeats)
  let hunter = url.searchParams.get("hunter") ?? "";
  if (hunter) {
    if (!/^[a-z0-9]{16,40}$/.test(hunter)) return reply({ error: "Not a hunter id." }, 400, cors);
    let have = [...new Set(String(url.searchParams.get("have") ?? "").split(","))].filter((id) => FEAT_IDS.has(id)).slice(0, FEATS_PER_REPORT);
    const token = (request.headers.get("X-Cheevio-Session") ?? "").slice(0, 100);
    const mine = token && env.ACCOUNTS
      ? await env.ACCOUNTS.get(env.ACCOUNTS.idFromName("accounts")).featsFor(token).catch(() => null) : null;
    if (mine) {
      hunter = mine.hunter;
      have = mine.ids.slice(0, FEATS_PER_REPORT);
      // &was=: the browser's own id from before it signed in: its cheevos count under the account now.
      const was = url.searchParams.get("was") ?? "";
      if (was && was !== hunter && /^[a-z0-9]{16,40}$/.test(was)) ctx.waitUntil(board(env, (it) => it.dropHunter(was)));
    } else if (have.length && env.DAILY_LIMIT) {
      const known = await board(env, (it) => it.knownHunter(hunter)).catch(() => false);
      if (!known && !(await dailyCounter(env.DAILY_LIMIT, visitor).newHunter(hunter, FEAT_NEW_HUNTERS).catch(() => false))) have = [];
    }
    if (have.length) news = await board(env, (it) => it.noteFeats(hunter, have));
  }
  // The counts are kept for FEATS_SECONDS; what this hunter just added is counted into the kept ones, so
  // nobody sees "0%" for a cheevo they have, and nothing is counted all over again for it.
  let kept = await cacheGet("feats/counts");
  if (!kept) {
    const counts = await board(env, (it) => it.featCounts());
    if (counts) {
      kept = { ...counts, at: Date.now() };
      ctx.waitUntil(cachePut("feats/counts", kept, FEATS_SECONDS));
    }
  } else if (news?.first || news?.ids.length) {
    if (news.first) kept.hunters++;
    for (const id of news.ids) kept.counts[id] = (kept.counts[id] ?? 0) + 1;
    const left = Math.round(FEATS_SECONDS - (Date.now() - (kept.at ?? 0)) / 1000);   // (still counted anew when it was due)
    if (left > 0) ctx.waitUntil(cachePut("feats/counts", kept, left));
  }
  return reply({ hunters: kept?.hunters ?? 0, counts: kept?.counts ?? {} }, 200, { ...cors, "Cache-Control": "no-store" });
}

async function quota(env, ctx, cors, visitor, role) {
  const fuel = await steamFuel(env, ctx);
  let answer = { unlimited: true, ...(role ? { role } : {}) };
  if (!role && env.DAILY_LIMIT) {
    try {
      answer = lookupFields(await dailyCounter(env.DAILY_LIMIT, visitor).quota());
    } catch (error) {
      trouble("quota:", error);
      answer = lookupFields({ used: 0, next: 0, after: lookupWait(0) });
    }
  }
  return reply({ ...answer, fuel }, 200, { ...cors, "Cache-Control": "no-store" });
}

// How long the parts of a profile that rarely change are kept: a custom name's account, and the
// name, avatar and country (a public profile's: a private one is asked again, in case it opened up),
// and the Steam level. The owned games are always asked anew (PLAYER_SECONDS). Long, to spare the
// key: a new name or avatar shows within the hour, a new level within six.
const NAME_SECONDS = DAY;
const SUMMARY_SECONDS = 3600;
const PRIVATE_SECONDS = 10 * 60;   // a private profile's summary (and a custom name that's no one's: NO_NAME_SECONDS)
const NO_NAME_SECONDS = 3600;
const LEVEL_SECONDS = 6 * 3600;

/** The 17-digit account id from a profile link, a custom name or the id itself; null when there is none. */
async function resolveSteamId(input, env, ctx) {
  const text = input.trim().replace(/[?#].*$/, "").replace(/\/+$/, "");

  // A SteamID64, alone or as …/profiles/<id> (also "profiles/<id>" and with a page after it).
  const id = text.match(/(?:^|\/profiles\/|^profiles\/)(7656\d{13})(?:\/|$)/i);
  if (id) return id[1];

  // …/id/<name>, "id/<name>", or just the name.
  const custom = text.match(/(?:^|\/)id\/([^/]+)/i)?.[1] ?? (/^[\w-]{2,32}$/.test(text) ? text : null);
  if (!custom) return null;

  // Kept for NAME_SECONDS; a name that isn't anyone's for NO_NAME_SECONDS (someone may take it; a
  // mistyped one would otherwise cost a call on every try).
  const key = `vanity/${custom.toLowerCase()}`;
  const kept = await cacheGet(key);
  if (kept) return kept.steamid ?? null;
  const data = await steam("ISteamUser/ResolveVanityURL/v1", { key: env.STEAM_API_KEY, vanityurl: custom });
  const success = data?.response?.success;
  if (success === 1) {
    const steamid = String(data.response.steamid);
    ctx.waitUntil(cachePut(key, { steamid }, NAME_SECONDS));
    return steamid;
  }
  if (success === 42) ctx.waitUntil(cachePut(key, { steamid: null }, NO_NAME_SECONDS));   // 42: no match
  return null;
}

/** Name, avatar and whether the profile is public; null when there is no such account. */
async function playerSummary(steamid, env, ctx, fresh = false) {
  const key = `summary/${steamid}`;
  const kept = fresh ? null : await cacheGet(key);
  if (kept) return kept;
  const data = await steam("ISteamUser/GetPlayerSummaries/v2", { key: env.STEAM_API_KEY, steamids: steamid });
  const player = data?.response?.players?.[0];
  if (!player) return null;
  const summary = {
    name: String(player.personaname ?? ""),
    avatar: String(player.avatarfull ?? player.avatarmedium ?? ""),
    url: String(player.profileurl ?? `https://steamcommunity.com/profiles/${steamid}/`),
    public: player.communityvisibilitystate === 3,
    // The country set on the Steam profile ("DE"); "" when none is set (or it's private).
    country: /^[A-Z]{2}$/i.test(player.loccountrycode ?? "") ? String(player.loccountrycode).toUpperCase() : "",
    created: Number(player.timecreated) || 0,   // when the account was made (Birthday Gift, Generation Gap)
  };
  // A private one is kept shorter: it may open up any moment (then it shows within PRIVATE_SECONDS).
  ctx.waitUntil(cachePut(key, summary, summary.public ? SUMMARY_SECONDS : PRIVATE_SECONDS));
  return summary;
}

/** The account's Steam level; null when Steam won't say (e.g. a private profile). Kept for LEVEL_SECONDS. */
async function steamLevel(steamid, env, ctx, fresh = false) {
  try {
    const kept = await cached(ctx, `level/${steamid}`, async () => {
      const data = await steam("IPlayerService/GetSteamLevel/v1", { key: env.STEAM_API_KEY, steamid });
      const level = data?.response?.player_level;
      return Number.isInteger(level) ? { level } : null;   // unknown: not kept, asked again next time
    }, LEVEL_SECONDS, fresh);
    return kept?.level ?? null;
  } catch {
    return null;
  }
}

/**
 * The games this account owns that have Steam stats; [] when its game details are private. Steam also lists a
 * friends-only library to the key owner's friends: that's not for everyone to see, so it's [] too, marked `hidden`.
 */
async function ownedGames(steamid, env, ctx, usage = null) {
  const games = await listedGames(steamid, env);
  const hidden = games.length ? await friendsOnly(steamid, games, env, ctx, usage) : false;
  // Can't tell now (Steam busy or stumbling): neither shown (it may be friends-only) nor hidden (it may be public,
  // and would lose its place). Thrown, so nothing is kept and the page is told to try again in a minute.
  if (hidden === null) throw steamPaused() ?? new Error("Steam couldn't say whether these games are public");
  return hidden ? Object.assign([], { hidden: true }) : games;
}

const HIDDEN_PROBES = 2;   // games asked at most: two refusals settle it (a 400, "no stats", isn't one)

/**
 * Whether Steam lists these games only to friends: it then refuses their achievements, even to the key owner.
 * Asks for one or two of the most played games that have achievements (the store's list, no key, says which).
 * null: can't tell now (Steam is paused, or stumbled). No played game with achievements: no, there's nothing to refuse.
 */
async function friendsOnly(steamid, games, env, ctx, usage = null) {
  let refused = 0;
  const played = games.filter((item) => item.playtime > 0).sort((a, b) => b.playtime - a.playtime).slice(0, 10);
  for (const { appid } of played) {
    if (refused >= HIDDEN_PROBES) break;
    const list = await gameAchievements(appid, ctx).catch(() => null);
    if (!list?.length) continue;
    try {
      if (steamBusy()) return null;
      const response = await steamFetch(`${STEAM_API}/ISteamUserStats/GetPlayerAchievements/v1/?` + new URLSearchParams({
        key: env.STEAM_API_KEY, steamid, appid: String(appid),
      }));
      if (usage) usage.keys++;   // each probe is a key call too (see VISITOR_DAILY_KEY_CALLS)
      if (response.ok) return false;
      // 400: this game has no stats for them (gone, or never had any): it tells nothing of privacy, so the next game.
      if (response.status === 400) continue;
      if (response.status !== 403) return null;   // Steam stumbled: no telling
      refused++;   // 403: refused, as Steam does for games shown only to friends
    } catch {
      return null;
    }
  }
  // Any 403 and no game answered: friends-only. (Privacy first: a friends-only library is never shown to everyone,
  // and the preload gets a yes or no, not a "can't tell" it would ask again every night.)
  return refused > 0;
}

/** The app ids of the games in a library (listedGames) that were never played. */
const neverPlayedIn = (games) => games.filter((item) => !item.playtime && !item.lastPlayed).map((item) => item.appid);

async function listedGames(steamid, env) {
  // skip_unvetted_apps 0: the games Steam calls "Profile Features Limited" too. On Cheevio they count like any other.
  const data = await steam("IPlayerService/GetOwnedGames/v1", {
    key: env.STEAM_API_KEY, steamid, include_appinfo: 1, include_played_free_games: 1, skip_unvetted_apps: 0,
  });
  return (data?.response?.games ?? [])
    .filter((item) => item.has_community_visible_stats)
    .map((item) => ({
      appid: Number(item.appid),
      name: String(item.name ?? `App ${item.appid}`),
      icon: item.img_icon_url
        // (Steam's current address for game icons: the old media.steampowered.com one misses newer games' icons.)
        ? `https://shared.akamai.steamstatic.com/community_assets/images/apps/${item.appid}/${item.img_icon_url}.jpg`
        : "",
      playtime: Number(item.playtime_forever) || 0,       // minutes
      recent: Number(item.playtime_2weeks) || 0,          // minutes, in the last two weeks (Most played right now)
      lastPlayed: Number(item.rtime_last_played) || 0,    // Unix seconds
    }));
}

/** Every game on this account, with Steam stats or without, by name: [{ appid, name }], kept for an hour. null: private, or none. */
function wholeLibrary(steamid, env, ctx) {
  return cached(ctx, `library/${steamid}`, async () => {
    const data = await steam("IPlayerService/GetOwnedGames/v1", {
      key: env.STEAM_API_KEY, steamid, include_appinfo: 1, include_played_free_games: 1, skip_unvetted_apps: 0,
    });
    const games = (data?.response?.games ?? []).filter((item) => item.name)
      .map((item) => ({ appid: Number(item.appid), name: String(item.name) }))
      .sort((a, b) => a.name.localeCompare(b.name));
    return games.length ? games : null;
  }, 3600);
}

// --- /progress ------------------------------------------------------------------------------------

// night: the overnight run's or the loading queue's own run (not a visit). cap: how far it may take the site's calls today
// (see queueCap). bigGuard: BIG_GUARD, raised for the end-of-day preload (see PRELOAD_HOUR). quiet: a
// preload for someone who never opened Cheevio: kept in their store and counted on the scoreboard, but
// not the weekly challenge (a backlog loaded overnight isn't this week's gains). unplayed: the slower check of
// games never played (see UNPLAYED_AGAIN_DAYS): Steam is asked about them too.
async function progress(url, env, ctx, cors, { keysUsed = null, grace = "", vip = false, night = false, cap = null,
  bigGuard = BIG_GUARD, quiet = false, unplayed: checkUnplayed = false, usage = { keys: 0 } } = {}) {
  const steamid = url.searchParams.get("steamid") ?? "";
  if (!/^7656\d{13}$/.test(steamid)) return reply({ error: "No Steam account in the request." }, 400, cors);
  const asked = (url.searchParams.get("appids") ?? "").split(",").map(Number);
  const appids = [...new Set(asked)].filter((appid) => Number.isInteger(appid) && appid > 0);
  if (!appids.length || appids.length > BATCH) {
    return reply({ error: `Ask for 1 to ${BATCH} games at a time.` }, 400, cors);
  }
  usage.steamid = steamid;
  // When each game was last played, and its minutes played: Steam's own figures, as the player's
  // store noted them at /profile (see setOwned). Steam is asked again only for a game played since
  // its achievements were kept. The page's &played and &playtime count only without the store (or
  // when it fails): else a made-up time would make every game look played, at a key call each.
  let played = new Map();
  let playtimes = new Map();
  const fromPage = () => {
    const playedList = (url.searchParams.get("played") ?? "").split(",");
    played = new Map(asked.map((appid, i) => [appid, Number(playedList[i])])
      .filter(([, time]) => Number.isInteger(time) && time >= 0));
    const playtimeList = (url.searchParams.get("playtime") ?? "").split(",");
    playtimes = new Map(asked.map((appid, i) => [appid, Number(playtimeList[i])])
      .filter(([, minutes]) => Number.isInteger(minutes) && minutes >= 0));
  };
  const stamp = (appid) => stampOf(played.get(appid), playtimes.get(appid));

  // One game Steam won't answer for (some always error) mustn't sink the others: answer the
  // games that worked and name the rest in `failed`. Only a complete answer is kept for reuse.
  // It's kept as text, with each game's Hunt Score points beside it (the note), and sent back
  // unread: reading and writing it again would cost CPU time for nothing.
  // (A quiet answer is kept apart: one kept from a visit must count its weekly gains.)
  const key = `progress2${quiet ? "q" : ""}${checkUnplayed ? "u" : ""}/${steamid}/${appids.join(",")}`;
  const answer = await cachedText(ctx, key, async () => {
    // The player's kept achievements for these games (each under its stamp), from their store; the
    // new answers from Steam go back into it at the end (one call each way per request). A game's stamp
    // changes when it's played, so an unchanged one can't have new unlocks.
    // (One never played, yet with unlocks found by the slower check, is kept, and treated, like the others.)
    const neverPlayed = (appid) => !checkUnplayed && !stored[appid]?.data && playtimes.get(appid) === 0 && !played.get(appid);
    let store = env.ACHIEVEMENTS ? achievementStore(env, steamid) : null;
    let stored = {};
    let notOwned = new Set();   // games the player's last /profile didn't list: not asked of Steam
    let big = false;            // a big library (see BIG_GUARD)
    let callsBefore = 0;        // the player's key calls today, before this request
    let expedition = false;     // a library of EXPEDITION_LIBRARY+ games: charted a stretch a day
    let stretches = { days: 0, today: false };   // the days that had a stretch (from the store)
    let charted = 0;            // games charted overnight today (see nightExpeditions)
    let size = 0;               // games in the player's library (for the loading queue's order)
    let rated = {};             // the games' kept rarity (see rarityOf): written again only when it changed
    if (store) {
      try {
        let kept = await store.get(appids);
        if (!kept.listed) {
          // No list yet (a load carried on without /profile, e.g. from before the list was kept):
          // the Worker asks Steam for it itself, once.
          const games = await ownedGames(steamid, env, ctx, usage);
          usage.keys++;
          await noteOwned(env, ctx, steamid, games);
          kept = await store.get(appids);
        }
        played = new Map(Object.entries(kept.owned).map(([appid, [time]]) => [Number(appid), time]));
        playtimes = new Map(Object.entries(kept.owned).map(([appid, [, minutes]]) => [Number(appid), minutes]));
        stored = kept.found;
        notOwned = new Set(appids.filter((appid) => !played.has(appid)));
        size = kept.size;
        big = kept.size >= BIG_LIBRARY;
        expedition = kept.size >= EXPEDITION_LIBRARY;
        callsBefore = kept.callsToday;
        stretches = kept.stretches ?? stretches;
        charted = kept.night ?? 0;
        rated = kept.rated ?? {};
      } catch (error) {
        if (error.outage || error.keyDown || error.busy) throw error;   // Steam paused: the page is told to wait
        trouble("achievement store:", error);
        store = null;
        fromPage();
      }
    } else {
      fromPage();
    }
    const toStore = [];
    const failedNow = [];   // [appid, stamp]: games Steam failed for just now (see FAILED_SECONDS)
    const toRate = [];      // [appid, rarity]: games whose rarity changed (see rarityOf)
    // Each key call for this player's achievements goes through here (counted; for a big library, limited).
    let callsNow = 0;
    const slots = limiter(big ? BIG_PARALLEL : BATCH);
    // A Friend of Cheevio (VIP) isn't held to the expedition's stretch, only to the big-library limits.
    const stretch = expedition && !vip;
    const playerCap = stretch ? EXPEDITION_DAILY_CALLS : BIG_PLAYER_DAILY_CALLS;
    const askSteam = (appid) => {
      // The loading queue: only the day's spare budget (see queueCap).
      if (cap !== null && steamCallsKnown() >= cap) {
        return Promise.reject(Object.assign(new Error("Loading queue: no spare budget now"), { busy: true, why: "queue" }));
      }
      if (big && steamCallsKnown() >= bigGuard) {
        return Promise.reject(Object.assign(new Error("Big library: today's share is used up"), { busy: true, why: "big" }));
      }
      if (big && callsBefore + callsNow >= playerCap) {
        return Promise.reject(Object.assign(new Error("Big library: today's share is used up"),
          { busy: true, why: stretch ? "expedition" : "big" }));
      }
      // This visitor's own share for today is used up: VISITOR_DAILY_KEY_CALLS (VISITOR_GRACE_KEY_CALLS for
      // the profile they were loading when they reached it; VISITOR_BIG_DAILY_KEY_CALLS for a big library).
      const share = big ? VISITOR_BIG_DAILY_KEY_CALLS : grace === steamid ? VISITOR_GRACE_KEY_CALLS : VISITOR_DAILY_KEY_CALLS;
      if (keysUsed !== null && keysUsed + usage.keys >= share) {
        return Promise.reject(Object.assign(new Error("This visitor's key calls for today are used up"), { busy: true, why: "you" }));
      }
      usage.keys++;
      callsNow++;
      return slots(() => playerAchievements(steamid, appid, env)).catch((error) => {
        // Stopped before Steam was asked (the site's guard, or Steam paused): no call made, so none counted.
        // (`asked`: a retry was stopped, after a first try that did reach Steam.)
        if ((error.busy || error.outage || error.keyDown) && !error.asked) {
          usage.keys--;
          callsNow--;
        }
        throw error;
      });
    };
    const settled = await Promise.allSettled(appids.map(async (appid) => {
      if (notOwned.has(appid)) throw Object.assign(new Error(`${appid}: not in the library`), { held: true, notOwned: true });
      const kept = `mine/${steamid}/${appid}/${stamp(appid)}`;
      // Never played: most likely nothing unlocked, so no call with the key. The store's public list
      // (no key) says what there is to unlock; Steam is asked only when that list can't be had.
      const unplayed = neverPlayed(appid);
      const keepable = played.has(appid) && !unplayed;
      let asked = false;   // asked of Steam (with the key) in this request
      let moved = false;   // found in the cache, kept before the store existed: moves into the store
      const fetchMine = async () => {
        // Never played, or a game with no achievements at all (stats only): the public list says
        // everything there is, with no call using the key.
        const list = await gameAchievements(appid, ctx).catch(() => null);
        if (list && (unplayed || !list.length)) {
          return list.map((item) => ({ id: item.id, name: item.name, description: item.description, achieved: false, time: 0 }));
        }
        asked = true;
        return askSteam(appid);
      };
      // Kept ({ data, skip }): in the player's store; else (kept before the store existed, or
      // without it) in this data centre's cache, which then moves into the store; else asked of Steam.
      const keptMine = async () => {
        // Failed recently, with the same stamp: not asked again yet.
        if (stored[appid]?.failed) throw Object.assign(new Error(`${appid}: failed recently`), { held: true });
        // Kept empty though the game has achievements: hidden by Steam then, maybe public by now (see HIDDEN_SECONDS).
        const hid = stored[appid]?.data?.length === 0 && !stored[appid].held
          && (await gameAchievements(appid, ctx).catch(() => null))?.length > 0;
        if (stored[appid]?.data && !hid) {
          if (stored[appid].perfect) moved = true;   // kept again, under the new stamp
          return stored[appid];
        }
        if (!store) return { data: await cached(ctx, kept, fetchMine, KEPT_ACHIEVEMENTS_DAYS * DAY), skip: [] };
        const old = await cacheGet(kept);
        if (old) { moved = true; return { data: old, skip: [] }; }
        try {
          const data = await fetchMine();
          // No achievements in the game at all (the public list said so): kept too, or the loading queue and the
          // preload would pick this game again on every run, and the profile would never be done.
          if (!asked) moved = true;
          return { data, skip: [] };
        } catch (error) {
          // A hidden game asked again while Steam can't be (busy, paused): what's kept still answers, as before.
          if (hid && (error.busy || error.outage || error.keyDown)) {
            asked = false;   // (Steam wasn't asked after all: nothing to store again, no hold)
            return stored[appid];
          }
          if (error.gameFails) failedNow.push([appid, String(stamp(appid))]);
          throw error;
        }
      };
      // (percents: the main sets' list, also for telling that a game gained achievements; rates: every achievement's.
      // listed: the game's own list, asked here anyway — its sets and the game's XP come from it, no extra call.)
      let [copy, percents, listed] = await Promise.all([
        keepable ? keptMine() : fetchMine().then((data) => ({ data, skip: [] })),
        globalPercents(appid, ctx).catch(() => ({})),
        gameAchievements(appid, ctx).catch(() => null),
      ]);
      const sets = listed ? setsOf(listed) : { extra: {}, archived: [], rates: {} };
      const rates = { ...sets.rates, ...percents };
      let mine = copy.data;
      // The achievements in the game's global list that this answer lacks.
      const missingFrom = (list) => {
        const known = new Set(list.map((item) => item.id));
        return Object.keys(percents).filter((id) => !known.has(id));
      };
      let missing = missingFrom(mine);
      // A game that added achievements (an update or DLC) since they were kept: its global list
      // (refreshed daily) names ones the kept copy lacks. Ask Steam again, once. Not for ones Steam's
      // answer lacked already when it was asked (`skip`): some games' global list always has a few a
      // player's answer doesn't, and asking again for those would cost a call on every load. Nor
      // right after asking, nor while the site-wide guard holds (then the kept copy does).
      if (keepable && !asked && !steamBusy()) {
        const skip = new Set(copy.skip ?? []);
        if (missing.some((id) => !skip.has(id))) {
          // When that fails, the kept copy answers.
          try {
            mine = store ? await fetchMine() : await cached(ctx, kept, fetchMine, KEPT_ACHIEVEMENTS_DAYS * DAY, true);
            missing = missingFrom(mine);
          } catch (error) {
            if (error.busy || error.outage || error.keyDown) {
              // Held back (a big library's share, or this visitor's, for today: see BIG_GUARD and
              // VISITOR_DAILY_KEY_CALLS), or Steam paused: the kept copy answers as it is, unchanged in
              // the store, so this is asked again on a later load.
              asked = false;
            } else {
              // Kept as checked (the missing ones skipped), so a game that always fails isn't asked on
              // every load; it's asked again once it's played.
              asked = false;
              moved = true;
            }
          }
        }
      }
      if (store && keepable && (asked || moved) && (!checkUnplayed || mine.some((item) => item.achieved))) {
        // The level's XP for this game, worked out now that its own list is here anyway (see xpOfGame).
        // Without the list none is kept: the background fill (see xpFacts) tries again on a later look.
        const xp = listed ? xpOfGame(mine, listed) : null;
        toStore.push([appid, String(stamp(appid)), mine, missing, xp]);
        if (asked && !mine.length && missing.length) failedNow.push([appid, String(stamp(appid)), HIDDEN_SECONDS]);
      }
      // The game's rarity, for the Cheevio profile (from what's here anyway: no calls).
      if (store && keepable) {
        const rarity = rarityOf(mine, rates);
        if (rarity && (rarity.got > 0 || rated[appid]) && !sameRarity(rated[appid], rarity)) toRate.push([appid, rarity]);
      }
      return { appid, achievements: withRates(mine, rates, sets) };
    }));
    if (store && (toStore.length || failedNow.length || callsNow || toRate.length)) {
      // (The slower check's calls aren't one of an expedition's stretches.)
      ctx.waitUntil(store.put(toStore, failedNow, callsNow, toRate, { stretch: !checkUnplayed }).catch((error) => trouble("achievement store:", error)));
    }
    const games = settled.filter((item) => item.status === "fulfilled").map((item) => item.value);
    const failed = appids.filter((_, i) => settled[i].status === "rejected");
    // The site-wide guard stopped some: the page says Cheevio is busy today, not that Steam failed.
    const busy = appids.filter((_, i) => settled[i].status === "rejected" && settled[i].reason?.busy);
    // Steam paused (an outage, the key refused: see steamGate): not asked at all, so nothing to count as 0.
    const paused = new Set(appids.filter((_, i) => settled[i].status === "rejected" && (settled[i].reason?.outage || settled[i].reason?.keyDown)));
    const onPurpose = (reason) => reason?.busy || reason?.outage || reason?.keyDown || reason?.held;   // paused on purpose: logged once
    for (const item of settled) if (item.status === "rejected" && !onPurpose(item.reason)) console.warn(String(item.reason));
    if (!games.length && !busy.length && !settled.every((item) => item.reason?.held)) {
      // Steam paused (see steamGate): throw that, so the page is told how long to wait.
      const pause = settled.find((item) => item.reason?.keyDown || item.reason?.outage)?.reason;
      throw pause ?? new Error("Steam answered for none of the games");
    }
    // The weekly challenge: what these games gained this week (from the answer itself: no calls).
    const week = challengeWeek();
    // (And last week's, until its honours are given: unlocks made then but only loaded now, see HONOURS_GRACE.)
    const weeks = Date.now() / 1000 < week.start + HONOURS_GRACE ? [challengeWeek(week.start - 1), week] : [week];
    for (const which of quiet ? [] : weeks) {
      const gained = games.map((item) => ({ appid: item.appid, ...weekGain(item.achievements, which) }))
        .filter((item) => item.unlocks > 0);
      if (gained.length) ctx.waitUntil(board(env, (it) => it.gainsNote(which.key, steamid, gained)));
    }
    // The Hunt Score: these games' points, counted here from Steam's own answers. A game Steam won't
    // answer for (even after a retry) counts 0, as on the page: else one such game, and some always
    // fail, would keep the player off the scoreboard for good.
    // (Not for a game outside the library: it isn't part of the score.)
    const points = [
      ...games.map((item) => [item.appid, gamePoints(item.achievements)]),
      // (Not the guard's, nor those Steam couldn't be asked for while paused: their points stay as they were.)
      ...failed.filter((appid) => !busy.includes(appid) && !notOwned.has(appid) && !paused.has(appid)).map((appid) => [appid, 0]),
    ];
    // Why games were held back, for the page to say: this visitor's own share ("you"), a big library's
    // ("big"), or the whole site's ("site"); the visitor's own first, as it's the one they can act on.
    const reasons = new Set(settled.map((item) => item.reason?.why).filter(Boolean));
    const why = ["you", "expedition", "big", "queue", "site"].find((reason) => reasons.has(reason)) ?? "site";
    // The expedition, for the page's card: which day of it this is (the days that had a stretch, today
    // included once it has one), and today's stretch so far.
    const trip = expedition ? {
      day: stretches.today ? Math.max(1, stretches.days) : stretches.days + 1,   // today is always one of its days
      used: callsBefore + callsNow, limit: playerCap, ...(charted ? { night: charted } : {}),
    } : null;
    // A profile loading on the page (not the queue's own run): noted as active, for the loading queue
    // (any size; with the store, which knows the library's size and what's loaded).
    if (store && !night) noteExpedition(env, ctx, steamid, size);
    return {
      text: JSON.stringify({ games, failed, busy: busy.length > 0, ...(busy.length ? { why } : {}), ...(trip ? { expedition: trip } : {}) }),
      note: JSON.stringify(points),
      keep: !failed.length,
    };
  }, PLAYER_SECONDS);
  const points = JSON.parse(answer.note || "[]");
  if (points.length) {   // (a preload's too: it's on the scoreboard, see preloadRun)
    ctx.waitUntil(board(env, (it) => it.tally(steamid, points.map(([appid, value]) => ({ appid, points: value })))));
  }
  return replyText(answer.text, 200, { ...cors, "Cache-Control": "no-store" });
}

/** A player's achievements in one game (with English names); [] when the game has none. */
async function playerAchievements(steamid, appid, env, retry = true) {
  // The site-wide guard: past the day's share, only what's kept answers (see STEAM_GUARD).
  if (steamBusy()) throw Object.assign(new Error("Steam's daily allowance is nearly used up"), { busy: true, why: "site" });
  // Gated and counted: while Steam is paused (an outage, or it refuses the key) this throws without asking.
  const response = await steamFetch(`${STEAM_API}/ISteamUserStats/GetPlayerAchievements/v1/?` + new URLSearchParams({
    key: env.STEAM_API_KEY, steamid, appid: String(appid), l: "english",
  }));
  // Steam answers 400 for "this game has no stats" and 403 for a private profile: both mean "nothing to show".
  if (response.status === 400 || response.status === 403) return [];
  if (!response.ok) {
    // Steam stumbles now and then under load (5xx): one more try after a moment. Not for 429 (the
    // key's own limit: trying again only makes it worse); steamFetch skips it while Steam is paused.
    if (retry && response.status !== 429) {
      await new Promise((resolve) => setTimeout(resolve, 700));
      // (Whatever stops the second try, the first one did ask Steam: askSteam keeps it counted.)
      return playerAchievements(steamid, appid, env, false).catch((error) => { throw Object.assign(error, { asked: true }); });
    }
    // A failure of this game's own (not the key's limit): its store remembers it (see FAILED_SECONDS).
    throw Object.assign(new Error(`GetPlayerAchievements ${appid}: HTTP ${response.status}`), { gameFails: response.status !== 429 });
  }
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
  return sharedGameData(ctx, "percents", appid);
}

/**
 * { apiname: percent } for every achievement of a game, its extra sets' (DLC) too: Steam's global list
 * only has the main set's, the store's list (gameAchievements, asked for anyway) has them all. When Steam
 * won't give one of the two, the other does; `strict`: throws instead (for numbers that are kept).
 */
async function gameRates(appid, ctx, strict = false) {
  const without = (nothing) => (error) => { if (strict) throw error; return nothing; };
  const [percents, listed] = await Promise.all([
    globalPercents(appid, ctx).catch(without({})),
    gameAchievements(appid, ctx).catch(without([])),
  ]);
  return { ...listedRates(listed), ...percents };
}

/** { apiname: percent } from the store's list of a game's achievements (see gameAchievements). */
const listedRates = (listed) => Object.fromEntries(listed.filter((item) => Number.isFinite(item.percent)).map((item) => [item.id, item.percent]));

/**
 * Steam's global percentages for a game ({} for one without achievements: Steam answers 403 or 400).
 * Throws when Steam fails otherwise: then the game's store keeps its older copy, not an empty one.
 */
async function fetchPercents(appid) {
  const response = await fetch(`${STEAM_API}/ISteamUserStats/GetGlobalAchievementPercentagesForApp/v2/?gameid=${appid}`);
  if (response.status === 403 || response.status === 400) return {};
  if (!response.ok) throw new Error(`GetGlobalAchievementPercentagesForApp ${appid}: HTTP ${response.status}`);
  const list = (await response.json())?.achievementpercentages?.achievements ?? [];
  return Object.fromEntries(list.map((item) => [item.name, Number(item.percent)]));
}

// Where the store's own list keeps achievement pictures (it gives only their file names).
const ACHIEVEMENT_PICTURES = "https://shared.akamai.steamstatic.com/community_assets/images/apps/";

/**
 * A game's achievements from the store's own list, kept for a day: [{ id, name, description, icon,
 * iconGray, hidden, set, archived, percent }] ([] for a game without any). No key needed, so it doesn't use
 * the key's daily allowance; shared by every player of the game. Throws when Steam won't say.
 */
function gameAchievements(appid, ctx) {
  return sharedGameData(ctx, "listed", appid);
}

/** The store's own list of a game's achievements (see gameAchievements); throws when Steam won't say. */
async function fetchGameAchievements(appid) {
  const response = await fetch(`${STEAM_API}/IPlayerService/GetGameAchievements/v1/?appid=${appid}&language=english`);
  if (!response.ok) throw new Error(`GetGameAchievements ${appid}: HTTP ${response.status}`);
  const data = await response.json().catch(() => null);
  if (!data?.response) throw new Error(`GetGameAchievements ${appid}: no answer`);
  return (data.response.achievements ?? []).filter((item) => item.internal_name).map((item) => ({
    id: String(item.internal_name),
    name: String(item.localized_name ?? item.internal_name),
    description: String(item.localized_desc ?? ""),
    icon: item.icon ? `${ACHIEVEMENT_PICTURES}${appid}/${item.icon}` : "",
    iconGray: item.icon_gray ? `${ACHIEVEMENT_PICTURES}${appid}/${item.icon_gray}` : "",
    hidden: item.hidden === true,
    set: Number(item.groupid) || 0,
    archived: item.archived === true,
    percent: item.player_percent_unlocked == null || item.player_percent_unlocked === "" ? null : Number(item.player_percent_unlocked),
  }));
}

/**
 * A game's achievement sets from its own list: { extra: { apiname: set id }, archived: [apiname, …],
 * rates: { apiname: percent } } for the achievements outside the base set (0), the ones Steam has retired,
 * and how rare each is (see gameRates).
 */
function setsOf(listed) {
  const extra = {};
  const archived = [];
  for (const item of listed) {
    if (item.set > 0) extra[item.id] = item.set;
    if (item.archived) archived.push(item.id);
  }
  return { extra, archived, rates: listedRates(listed) };
}

/** A game's achievement sets (see setsOf), from its own list (shared, kept a day, no key). */
async function gameSets(appid, ctx) {
  return setsOf(await gameAchievements(appid, ctx));
}

// --- /game ----------------------------------------------------------------------------------------

/**
 * A game's achievements: [{ id, name, description, icon, iconGray, hidden }]. From the store's own list (no key);
 * only when Steam won't give that, from the game's schema (with the key).
 */
async function listedAchievements(appid, env, ctx) {
  const listed = await gameAchievements(appid, ctx).catch(() => null);
  return listed
    ? listed.map(({ id, name, description, icon, iconGray, hidden }) => ({ id, name, description, icon, iconGray, hidden }))
    : cached(ctx, `schema/${appid}`, async () => {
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
  }, 7 * DAY);
}

async function game(url, env, ctx, cors) {
  const appid = Number(url.searchParams.get("appid"));
  if (!Number.isInteger(appid) || appid <= 0) return reply({ error: "No game in the request." }, 400, cors);

  const achievements = await listedAchievements(appid, env, ctx);
  const [name, percents] = await Promise.all([
    storeInfo(appid, ctx).then((info) => info.name).catch(() => null),
    gameRates(appid, ctx).catch(() => ({})),
  ]);
  return reply({
    appid,
    name: name || null,
    achievements: achievements.map((item) => ({ ...item, percent: Number.isFinite(percents[item.id]) ? percents[item.id] : null })),
  }, 200, { ...cors, "Cache-Control": "public, max-age=3600" });
}

/**
 * A game's name and header picture from the Steam store ({ name, header }: "" when the store doesn't
 * know them), kept for a week. Newer games keep their picture under a folder named by a hash
 * (…/apps/<id>/<hash>/header.jpg), which only the store says: the page's usual address misses those.
 */
async function storeInfo(appid, ctx) {
  const make = async () => {
    const response = await fetch(`https://store.steampowered.com/api/appdetails?appids=${appid}&filters=basic`).catch(() => null);
    const data = response?.ok ? (await response.json().catch(() => null))?.[appid]?.data : null;
    const found = { name: String(data?.name ?? ""), header: /^https:\/\//.test(data?.header_image ?? "") ? data.header_image : "" };
    if (found.name && found.header) return found;
    // appdetails often turns Cloudflare's addresses away (its limit per address): the store service then,
    // which also knows the header of newer games (kept under a hashed folder). null: try again next time.
    const backup = await storeItemArt(appid).catch(() => null);
    if (!backup) return found.name || found.header ? found : null;
    return { name: found.name || backup.name, header: found.header || backup.header };
  };
  // /store used to keep its facts under this same key: one of those (no name, no header) is asked for again.
  let info = await cached(ctx, `store/${appid}`, make, 7 * DAY);
  if (info && !("header" in info)) info = await cached(ctx, `store/${appid}`, make, 7 * DAY, true);
  return info ?? { name: "", header: "" };
}

// --- /store: what the Steam store says about each game (who made it, when, its price) ----------------

// Asked of the Steam store's own service (IStoreBrowseService/GetItems): one call for the whole batch, and
// without the API key, so it costs none of the key's daily calls. Each game's answer is kept for a week.
const STORE_BATCH = 200;   // the most the store answers in one call

async function storeFacts(url, ctx, cors) {
  const appids = [...new Set(String(url.searchParams.get("appids") ?? "").split(",").map(Number)
    .filter((appid) => Number.isInteger(appid) && appid > 0))].slice(0, STORE_BATCH);
  if (!appids.length) return reply({ error: "No games in the request." }, 400, cors);
  const developers = {}, released = {}, prices = {}, tags = {}, franchises = {}, pictures = {}, early = [], free = [], adult = [];
  const keep = (appid, fact) => {
    developers[appid] = fact.d; released[appid] = fact.r; prices[appid] = fact.p; tags[appid] = fact.t ?? []; pictures[appid] = fact.pic;
    if (fact.fr?.length) franchises[appid] = fact.fr;
    if (fact.e) early.push(appid);
    if (fact.f) free.push(appid);
    if (fact.a) adult.push(appid);
  };
  // (Its own key: "store/<appid>" is storeInfo's, a game's name and picture.)
  const factKey = (appid) => `storefacts/${appid}`;
  const missing = new Set();
  await Promise.all(appids.map(async (appid) => {
    const hit = await cacheGet(factKey(appid)).catch(() => null);
    if (Array.isArray(hit?.d) && Array.isArray(hit?.t) && "e" in hit && "a" in hit && Array.isArray(hit.fr) && hit.pic) keep(appid, hit);
    else missing.add(appid);
  }));
  const ask = async (ids, country) => {
    const input = { ids: ids.map((appid) => ({ appid })), context: { language: "english", country_code: country },
      data_request: { include_basic_info: true, include_release: true, include_all_purchase_options: true, include_tag_count: 10, include_assets: true } };
    const response = await fetch(`${STEAM_API}/IStoreBrowseService/GetItems/v1/?` + new URLSearchParams({ input_json: JSON.stringify(input) }))
      .catch(() => null);
    return response?.ok ? (await response.json().catch(() => null))?.response?.store_items ?? [] : [];
  };
  if (missing.size) {
    // German store prices: in euros, like Dealium's.
    const items = await ask([...missing], "DE");
    // Germany's store hides adult-only games ("unavailable for country restriction"): those are asked of
    // the US store, for everything but the price (in dollars there, so 0: not counted in a library's value).
    const hidden = items.filter((item) => item?.success !== 1 && item?.unvailable_for_country_restriction)
      .map((item) => Number(item.appid ?? item.id)).filter((appid) => missing.has(appid));
    const elsewhere = hidden.length ? new Map((await ask(hidden, "US")).map((item) => [Number(item?.appid ?? item?.id), item])) : new Map();
    for (const asked of items) {
      const appid = Number(asked?.appid ?? asked?.id);
      if (!missing.has(appid)) continue;
      const us = elsewhere.get(appid)?.success === 1;
      const item = us ? elsewhere.get(appid) : asked;
      // Not on the store (success isn't 1): nothing known, kept as such.
      const listed = item.success === 1;
      const descriptors = (item.content_descriptorids ?? []).map(Number);
      const fact = {
        d: listed ? (item.basic_info?.developers ?? []).map((entry) => String(entry?.name ?? "").trim()).filter(Boolean).slice(0, 5) : [],
        // The first release: the original one (older games re-released on Steam), else the Early Access launch
        // (a game out of Early Access has its 1.0 date as Steam's), else Steam's.
        r: listed ? Number(item.release?.original_release_date) || Number(item.release?.original_steam_release_date)
          || Number(item.release?.steam_release_date) || 0 : 0,
        e: listed && item.release?.is_early_access === true,
        f: listed && item.is_free === true,
        p: listed && !us ? fullPrice(item) : 0,
        t: listed ? (item.tags ?? []).map((tag) => Number(tag?.tagid)).filter((id) => id > 0).slice(0, 10) : [],
      };
      // For adults: Steam's content descriptors 3 (Adult Only Sexual Content) or 4 (Frequent Nudity or Sexual
      // Content), or the Hentai tag (9130). Not the Nudity or Sexual Content tags: Cyberpunk 2077 and Baldur's Gate 3 have those.
      fact.a = listed && (descriptors.includes(3) || descriptors.includes(4) || fact.t.includes(9130));
      // Its series, as the store names it (Franchise Fan): [] when none.
      fact.fr = listed ? (item.basic_info?.franchises ?? []).map((entry) => String(entry?.name ?? "").trim()).filter(Boolean).slice(0, 3) : [];
      // Its header and wide art, for games whose aren't at the usual address.
      fact.pic = picturesOf(item);
      keep(appid, fact);
      ctx.waitUntil(cachePut(factKey(appid), fact, 7 * DAY).catch(() => {}));
    }
  }
  return reply({ developers, released, prices, tags, franchises, pictures, early, free, adult }, 200, { ...cors, "Cache-Control": "public, max-age=86400" });
}

/** A game's full price in cents: its cheapest edition sold on its own (not in a bundle), before any sale; 0 when free or not sold. */
function fullPrice(item) {
  if (item.is_free) return 0;
  const own = (item.purchase_options ?? []).filter((option) => option.packageid && !option.bundleid)
    .map((option) => Number(option.original_price_in_cents ?? option.final_price_in_cents))
    .filter((cents) => Number.isFinite(cents) && cents > 0);
  return own.length ? Math.min(...own) : 0;
}

// --- /art: a game's header picture, when the usual address has none -----------------------------

/**
 * With appids=1,2,3 (up to STORE_BATCH): { art: { appid: { header, hero } } }, the header and the wide library art of
 * each ("" when it has none), in one call to the store (no key). Games the store didn't answer for are left out.
 */
async function artBatch(url, ctx, cors) {
  const appids = [...new Set(url.searchParams.get("appids").split(",").map(Number)
    .filter((appid) => Number.isInteger(appid) && appid > 0))].slice(0, STORE_BATCH);
  if (!appids.length) return reply({ error: "No games in the request." }, 400, cors);
  const found = {};
  const missing = [];
  await Promise.all(appids.map(async (appid) => {
    const hit = await cacheGet(`art/${appid}`).catch(() => null);
    if (hit) found[appid] = hit; else missing.push(appid);
  }));
  if (missing.length) {
    const items = await storeItemAssets(missing, "US");
    // (Not in the US store: Germany's, as /store asks.)
    const elsewhere = missing.filter((appid) => !items.get(appid)?.header);
    if (elsewhere.length) for (const [appid, item] of await storeItemAssets(elsewhere, "DE")) if (item.header) items.set(appid, item);
    for (const appid of missing) {
      const item = items.get(appid);
      if (!item) {
        if (items.size) found[appid] = { header: "", hero: "" };   // the store answered, but doesn't know this one
        continue;
      }
      found[appid] = { header: item.header, hero: item.hero, box: item.box };
      // (None: asked again tomorrow, not in a week.)
      ctx.waitUntil(cachePut(`art/${appid}`, found[appid], item.header ? 7 * DAY : DAY).catch(() => {}));
    }
  }
  return reply({ art: found }, 200, { ...cors, "Cache-Control": "no-store" });
}

async function art(url, ctx, cors) {
  if (url.searchParams.has("appids")) return artBatch(url, ctx, cors);
  const appid = Number(url.searchParams.get("appid"));
  if (!Number.isInteger(appid) || appid <= 0) return reply({ error: "No game in the request." }, 400, cors);
  const { header } = await storeInfo(appid, ctx);
  // (None found, maybe only for now: not kept by the browser, so the page can ask again.)
  return reply({ appid, header }, 200, { ...cors, "Cache-Control": header ? "public, max-age=86400" : "no-store" });
}

/** A game's name and header from the store service (IStoreBrowseService/GetItems, no key): { name, header } or null. */
async function storeItemArt(appid) {
  const item = (await storeItemAssets([Number(appid)], "US")).get(Number(appid));
  return item?.name ? { name: item.name, header: item.header } : null;
}

/** Up to STORE_BATCH games' names and pictures from that service: Map of appid → { name, header, hero } ("" when none). */
async function storeItemAssets(appids, country) {
  const input = { ids: appids.map((appid) => ({ appid })), context: { language: "english", country_code: country },
    data_request: { include_assets: true } };
  const response = await fetch(`${STEAM_API}/IStoreBrowseService/GetItems/v1/?` + new URLSearchParams({ input_json: JSON.stringify(input) }))
    .catch(() => null);
  const items = response?.ok ? (await response.json().catch(() => null))?.response?.store_items ?? [] : [];
  return new Map(items.map((item) => [Number(item?.appid ?? item?.id), { name: String(item?.name ?? ""), ...picturesOf(item) }]));
}

/** A store item's { header, hero, box } addresses ("" when none): its header picture, its wide library art and its upright box art. */
function picturesOf(item) {
  const format = String(item?.assets?.asset_url_format ?? "");
  const address = (file) => (format.includes("${FILENAME}") && /^[\w./-]+$/.test(file ?? "")
    ? `https://shared.akamai.steamstatic.com/store_item_assets/${format.replace("${FILENAME}", file)}` : "");
  return { header: address(item?.assets?.header), hero: address(item?.assets?.library_hero),
    box: address(item?.assets?.library_capsule_2x ?? item?.assets?.library_capsule) };
}

// --- /wishlist: wishlisted games on sale, and how easy their achievements are ------------------------

const WISHLIST_PICKS = 6;         // games answered, the first ones of "deals" on the wishlist
const WISHLIST_DEALS = 400;       // at most this many deals asked about
const WISHLIST_SECONDS = 3600;     // a wishlist (with the key) is kept for an hour

async function wishlist(url, env, ctx, cors) {
  const steamid = String(url.searchParams.get("steamid") ?? "");
  if (!/^7656\d{13}$/.test(steamid)) return reply({ error: "No Steam account in the request." }, 400, cors);
  const deals = [...new Set(String(url.searchParams.get("deals") ?? "").split(",").map(Number)
    .filter((appid) => Number.isInteger(appid) && appid > 0))].slice(0, WISHLIST_DEALS);

  const wished = new Set(await cached(ctx, `wishlist/${steamid}`, async () => {
    const response = await steamFetch(`${STEAM_API}/IWishlistService/GetWishlist/v1/?` + new URLSearchParams({
      key: env.STEAM_API_KEY, steamid,
    }));
    if (!response.ok) return null;   // not kept: a failure is asked again next time, not kept for an hour
    return ((await response.json())?.response?.items ?? []).map((item) => Number(item.appid)).filter(Boolean);
  }, WISHLIST_SECONDS) ?? []);

  const games = [];
  for (const appid of deals) {
    if (games.length >= WISHLIST_PICKS) break;
    if (!wished.has(appid)) continue;
    const percents = Object.values(await globalPercents(appid, ctx).catch(() => ({}))).filter(Number.isFinite).sort((a, b) => a - b);
    if (!percents.length) continue;   // no achievements: nothing to hunt
    const middle = percents.length >> 1;
    const median = percents.length % 2 ? percents[middle] : (percents[middle - 1] + percents[middle]) / 2;
    games.push({ appid, achievements: percents.length, median: Math.round(median * 10) / 10 });
  }
  return reply({ games, count: wished.size }, 200, { ...cors, "Cache-Control": "no-store" });
}

// --- /friend-games: games a player's friends hunted that the player doesn't own (Hunt next's wheel) ----

// Only friends on the scoreboard (public games, counted on Cheevio): their games are read from what Cheevio
// keeps for them, so the only Steam call is the friends list (kept for an hour, as for the friends' board).
const FRIEND_GAMES_FRIENDS = 15;   // friends read, picked at random
const FRIEND_GAMES_PICKS = 15;     // games answered (the wheel takes 5, Shuffle others)
const FRIEND_GAMES_SECONDS = 3600;

/**
 * GET /friend-games?steamid=7656…
 *   { games: [{ appid, name, header, total, friends: [{ steamid, name, avatar, got }] }], friends, private? }
 *   Games the player's friends on Cheevio have unlocked something in and the player doesn't own; friends:
 *   how many friends are on Cheevio; private: the friends list isn't public.
 */
async function friendGames(url, env, ctx, cors) {
  const steamid = String(url.searchParams.get("steamid") ?? "");
  if (!/^7656\d{13}$/.test(steamid)) return reply({ error: "No Steam account in the request." }, 400, cors);
  if (!env.ACHIEVEMENTS || !env.SCOREBOARD) return reply({ games: [], friends: 0 }, 200, cors);
  let found;
  try {
    found = await cached(ctx, `friendgames/${steamid}`, async () => {
      const circle = await friendIds(steamid, env, ctx);
      if (circle.private) return { games: [], friends: 0, private: true };
      const onBoard = circle.ids.length ? (await board(env, (it) => it.friendsOnBoard(circle.ids))) ?? [] : [];
      const asked = randomOrder(onBoard).slice(0, FRIEND_GAMES_FRIENDS);
      const [mine, ...theirs] = await Promise.all([achievementStore(env, steamid).ownedIds().catch(() => null),
        ...asked.map((friend) => achievementStore(env, friend.steamid).huntable().catch(() => []))]);
      const owned = new Set(mine ?? []);
      // Each game, with every friend asked who hunted it.
      const games = new Map();
      asked.forEach((friend, index) => {
        for (const row of theirs[index]) {
          if (owned.has(row.appid)) continue;
          if (!games.has(row.appid)) games.set(row.appid, { appid: row.appid, total: row.total, friends: [] });
          games.get(row.appid).friends.push({ steamid: friend.steamid, name: friend.name, avatar: friend.avatar, got: row.got });
        }
      });
      // Picked a friend at a time, so one big library doesn't fill the wheel.
      const lists = asked.map((friend, index) => randomOrder(theirs[index].filter((row) => games.has(row.appid))));
      const picked = new Set();
      for (let round = 0; picked.size < FRIEND_GAMES_PICKS && lists.some((list) => list.length); round++) {
        for (const list of lists) {
          while (list.length && picked.has(list[0].appid)) list.shift();
          if (list.length && picked.size < FRIEND_GAMES_PICKS) picked.add(list.shift().appid);
        }
      }
      const named = await Promise.all([...picked].map(async (appid) => ({ ...games.get(appid), ...(await storeInfo(appid, ctx)) })));
      return { games: named.filter((game) => game.name), friends: onBoard.length };
    }, FRIEND_GAMES_SECONDS);
  } catch (error) {
    if (error.outage || error.keyDown) throw error;
    trouble("friend games:", error);
    return reply({ error: "Steam didn't answer. Try again in a minute." }, 502, cors);
  }
  return reply(found, 200, { ...cors, "Cache-Control": "no-store" });
}

// --- /store-games: games with achievements from the Steam store, at random (Hunt next's wheel) ---------

// From the store's own search (no key, so none of the key's calls): games only (category1 998), with Steam
// achievements (category2 22), in its usual order, which puts the better-known ones first. A few pages at random
// from the first STORE_GAMES_DEPTH, the same for everyone for an hour; the page leaves out the ones the player owns.
const STORE_GAMES_DEPTH = 3000;
const STORE_GAMES_PAGES = 2;
const STORE_GAMES_PAGE = 50;
const STORE_GAMES_SECONDS = 3600;

/**
 * GET /store-games
 *   { games: [{ appid, name, image, price (euro cents; 0: free; null: not for sale), discount }] }
 *   Adult-only games (content descriptors 3, 4) are left out.
 */
async function storeGames(ctx, cors) {
  const hour = Math.floor(Date.now() / (STORE_GAMES_SECONDS * 1000));
  const found = await cached(ctx, `storegames/${hour}`, async () => {
    const starts = new Set();
    while (starts.size < STORE_GAMES_PAGES) starts.add(Math.floor(Math.random() * (STORE_GAMES_DEPTH / STORE_GAMES_PAGE)) * STORE_GAMES_PAGE);
    const pages = await Promise.all([...starts].map(async (start) => {
      const response = await fetch("https://store.steampowered.com/search/results/?" + new URLSearchParams({
        query: "", start: String(start), count: String(STORE_GAMES_PAGE), category1: "998", category2: "22", infinite: "1", cc: "de", l: "english",
      })).catch(() => null);
      if (!response?.ok) return [];
      const html = String((await response.json().catch(() => null))?.results_html ?? "");
      return html.split("<a ").slice(1).map(storeSearchRow).filter(Boolean);
    }));
    const games = [...new Map(pages.flat().map((game) => [game.appid, game])).values()];
    return games.length ? { games } : null;   // null: not kept, asked again next time
  }, STORE_GAMES_SECONDS);
  if (!found) return reply({ error: "The Steam store didn't answer. Try again in a minute." }, 502, cors);
  return reply(found, 200, { ...cors, "Cache-Control": "no-store" });
}

// --- /friends-now: a player's Steam friends who are in a game right now ("Playing now") ----------------

const FRIENDS_NOW_SECONDS = 120;

/**
 * GET /friends-now?steamid=7656…
 *   { friends: [{ steamid, name, avatar, appid, game }], private? }: only friends whose game Steam shows to everyone.
 *   private: the friends list isn't public. A key call per 100 friends, kept for FRIENDS_NOW_SECONDS.
 */
async function friendsNow(url, env, ctx, cors, usage) {
  const steamid = String(url.searchParams.get("steamid") ?? "");
  if (!/^7656\d{13}$/.test(steamid)) return reply({ error: "No Steam account in the request." }, 400, cors);
  const found = await cached(ctx, `friendsnow/${steamid}`, async () => {
    const circle = await friendIds(steamid, env, ctx);
    if (circle.private) return { friends: [], private: true };
    const pages = [];
    for (let i = 0; i < circle.ids.length; i += 100) pages.push(circle.ids.slice(i, i + 100));
    const answers = await Promise.all(pages.map((ids) => {
      usage.keys++;
      return steam("ISteamUser/GetPlayerSummaries/v2", { key: env.STEAM_API_KEY, steamids: ids.join(",") });
    }));
    return { friends: answers.flatMap((data) => data?.response?.players ?? [])
      // (A game added to Steam by hand has a huge number of its own: it's no Steam game.)
      .filter((friend) => friend.gameextrainfo && Number(friend.gameid) > 0 && Number(friend.gameid) < 2 ** 32)
      .map((friend) => ({ steamid: String(friend.steamid), name: String(friend.personaname ?? ""),
        avatar: String(friend.avatarmedium ?? friend.avatar ?? ""), appid: Number(friend.gameid), game: String(friend.gameextrainfo) })) };
  }, FRIENDS_NOW_SECONDS);
  return reply(found, 200, { ...cors, "Cache-Control": "no-store" });
}

// --- /play: the most played games and how many people are in them now (Higher or lower) ----------------

const PLAY_SECONDS = 600;

/**
 * GET /play
 *   { games: [{ appid, name, players, picture, wide }] }: Steam's 100 most played right now (no key), without the
 *   programs, demos and adult-only games on that list. picture: the upright box art (or the header); wide: the wide art, without words on it.
 */
async function playersNow(ctx, cors) {
  const found = await cached(ctx, "play", async () => {
    const chart = await fetch(`${STEAM_API}/ISteamChartsService/GetGamesByConcurrentPlayers/v1/`).catch(() => null);
    const ranks = chart?.ok ? (await chart.json().catch(() => null))?.response?.ranks ?? [] : [];
    if (!ranks.length) return null;   // null: not kept, asked again next time
    const input = { ids: ranks.map(({ appid }) => ({ appid })), context: { language: "english", country_code: "US" },
      data_request: { include_assets: true } };
    const store = await fetch(`${STEAM_API}/IStoreBrowseService/GetItems/v1/?` + new URLSearchParams({ input_json: JSON.stringify(input) }))
      .catch(() => null);
    const items = store?.ok ? (await store.json().catch(() => null))?.response?.store_items ?? [] : [];
    const byId = new Map(items.map((item) => [Number(item?.appid ?? item?.id), item]));
    const games = ranks.flatMap(({ appid, concurrent_in_game: players }) => {
      const item = byId.get(appid);
      const descriptors = (item?.content_descriptorids ?? []).map(Number);
      // (type 0: a game.)
      if (item?.success !== 1 || item.type !== 0 || !item.name || !(players > 0) || descriptors.includes(3) || descriptors.includes(4)) return [];
      const { box, header, hero } = picturesOf(item);
      return [{ appid, name: String(item.name), players, picture: box || header, wide: hero || header }];
    });
    return games.length ? { games } : null;
  }, PLAY_SECONDS);
  if (!found) return reply({ error: "Steam didn't answer. Try again in a minute." }, 502, cors);
  return reply(found, 200, { ...cors, "Cache-Control": "no-store" });
}

/** One row of the store's search results (its HTML): { appid, name, image, price, discount }, or null. */
function storeSearchRow(row) {
  const appid = Number(row.match(/data-ds-appid="(\d+)"/)?.[1]);
  const name = decodeEntities(row.match(/<span class="title">([^<]*)<\/span>/)?.[1] ?? "").trim();
  if (!appid || !name) return null;
  const descriptors = JSON.parse(row.match(/data-ds-descids="(\[[\d,]*\])"/)?.[1] ?? "[]");
  if (descriptors.includes(3) || descriptors.includes(4)) return null;
  const image = row.match(/<img src="(https:\/\/[^"]+)"/)?.[1] ?? "";
  const cents = row.match(/data-price-final="(\d+)"/)?.[1];
  return { appid, name, image, price: cents == null ? null : Number(cents), discount: Number(row.match(/data-discount="(\d+)"/)?.[1]) || 0 };
}

/** The few HTML entities a game's name has in the store's markup. */
function decodeEntities(text) {
  return text.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
}

/** The items in a random order (a copy). */
function randomOrder(items) {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

// --- Hunt Score -------------------------------------------------------------------------------------

// The same rules as the page's js/score.js (keep the two in step): points for an achievement grow
// with its rarity, 10 to 70; a game's main set done (a perfect game) earns its points + 25%, each extra set
// (DLC) done its own points + 25%.
const SCORE = { base: 10, perTenfold: 20, rarest: 0.1, unknown: 10, perfectBonus: 0.25, setBonus: 0.25 };
const SCORE_RULES = 1;            // bump when SCORE changes: older scores are counted again on the next visit
// (Not bumped for the set bonus and the extra sets' rarity, 2026-12-17: that would empty the scoreboard. The
// page's SAVED_DATA was instead: each profile's next Refresh sends every game through here again.)
const TALLY_DAYS = 2;             // an unfinished count is dropped after this many days
const NEIGHBOURS = 2;             // players shown just above and below "me" on the scoreboard

function achievementPoints(percent) {
  if (percent == null || !Number.isFinite(percent)) return SCORE.unknown;
  const share = Math.min(100, Math.max(SCORE.rarest, percent));
  return Math.round(SCORE.base + SCORE.perTenfold * Math.log10(100 / share));
}

/**
 * A game's finished sets: [{ main (the main set: a perfect game), bonus, newest (its last unlock) }]. Retired
 * achievements ("archived") aren't needed; a game with only extra sets counts as one main set.
 */
function finishedSets(achievements) {
  const hasMain = achievements.some((item) => !item.set && !item.archived);
  const sets = new Map();   // 0: the main set
  for (const item of achievements) {
    if (item.archived && !item.achieved) continue;
    const id = hasMain ? item.set || 0 : 0;
    if (!sets.has(id)) sets.set(id, { main: !id, earned: 0, needed: 0, left: 0, newest: 0 });
    const set = sets.get(id);
    if (item.achieved) set.earned += achievementPoints(item.percent); else set.left++;
    if (item.archived) continue;
    set.needed++;
    set.newest = Math.max(set.newest, item.time || 0);
  }
  return [...sets.values()].filter((set) => set.needed && !set.left)
    .map(({ main, earned, newest }) => ({ main, newest, bonus: Math.round(earned * (main ? SCORE.perfectBonus : SCORE.setBonus)) }));
}

/** One game's points: its unlocked achievements' points, + the bonus of each finished set. */
function gamePoints(achievements) {
  let points = 0;
  for (const item of achievements) if (item.achieved) points += achievementPoints(item.percent);
  return finishedSets(achievements).reduce((sum, set) => sum + set.bonus, points);
}

/** Run `work` on the one Scoreboard; a failure is logged and never breaks the answer to the page. */
async function board(env, work) {
  if (!env.SCOREBOARD) return null;
  try {
    return await work(env.SCOREBOARD.get(env.SCOREBOARD.idFromName("global")));
  } catch (error) {
    trouble("scoreboard:", error);
    return null;
  }
}

/** A board's players (highest first) with `moved`: the places each went up since `before` ({ steamid: rank }); the same score, the same place. */
function withMoves(players, before) {
  let rank = 0;
  return players.map((item, i) => {
    if (!i || item.score !== players[i - 1].score) rank = i + 1;
    return before.has(item.steamid) ? { ...item, moved: before.get(item.steamid) - rank } : item;
  });
}

// The scoreboard lists it keeps: any &limit is answered from the smallest one that holds it, so
// changing the number can't make every request a new database read.
const BOARD_SIZES = [100, 500];

async function scoreboard(url, env, ctx, cors) {
  const among = url.searchParams.get("among") ?? "";
  if (among === "friends" || among === "group") return circleBoard(url, among, env, ctx, cors);
  const limit = Math.min(500, Math.max(1, Math.floor(Number(url.searchParams.get("limit"))) || 100));
  const size = BOARD_SIZES.find((value) => value >= limit);
  // &country=DE: only the players whose Steam profile shows that country (ranks counted among them).
  const country = /^[A-Z]{2}$/i.test(url.searchParams.get("country") ?? "") ? url.searchParams.get("country").toUpperCase() : "";
  if (!env.SCOREBOARD) return reply({ error: "The scoreboard isn't set up yet." }, 502, cors);
  try {
    const it = () => env.SCOREBOARD.get(env.SCOREBOARD.idFromName("global"));
    // Kept for a minute: everyone opening the scoreboard costs the database one read a minute.
    const [countries, total] = await Promise.all([
      cached(ctx, `countries/${SCORE_RULES}`, () => it().countries(), 60),
      cached(ctx, `total/${SCORE_RULES}`, () => it().total(), 60),
    ]);
    // A country nobody on the scoreboard is from: an empty list, without asking the database.
    const known = !country || countries.some((item) => item.code === country);
    const players = known
      ? (await cached(ctx, `scoreboard/${SCORE_RULES}/${size}/${country}`, () => it().top(size, country), 60)).slice(0, limit)
      : [];
    // &me=<steamid>: that player's place too (the page's "My profile"), also kept for a minute.
    const me = url.searchParams.get("me") ?? "";
    const standing = known && /^7656\d{13}$/.test(me)
      ? await cached(ctx, `standing/${SCORE_RULES}/${me}/${country}`, async () =>
        ({ player: await it().standing(me, country), veiled: await it().veiled(me) }), 60)
      : null;
    const honours = await honoursMap(env, ctx);
    // (meHidden: `me` hid themselves, so it has no place to show: see Scoreboard.selfHide)
    return reply({ players: withHonours(players, honours), me: withHonours(standing?.player ?? null, honours), meHidden: Boolean(standing?.veiled), countries,
      total: total?.players ?? null, latest: total?.latest ?? null, since: total?.since ?? "" }, 200, { ...cors, "Cache-Control": "no-store" });
  } catch (error) {
    trouble("scoreboard:", error);
    return reply({ error: "The scoreboard didn't answer. Try again in a minute." }, 502, cors);
  }
}

/** The hunters who finished one game first: GET /fastest?appid=440 → { players: [{ steamid, name, avatar, at }] }.
 *  From `finishes` (when each player finished the game's main set, kept for good),
 *  so only finishes Cheevio has seen count. No Steam calls; kept a minute, like /scoreboard. */
async function fastest(url, env, ctx, cors) {
  const appid = Math.floor(Number(url.searchParams.get("appid"))) || 0;
  if (!(appid > 0 && appid < 1e10)) return reply({ error: "No game in the request." }, 400, cors);
  if (!env.SCOREBOARD) return reply({ error: "The scoreboard isn't set up yet." }, 502, cors);
  try {
    const it = () => env.SCOREBOARD.get(env.SCOREBOARD.idFromName("global"));
    const players = await cached(ctx, `fastest/${SCORE_RULES}/${appid}`, () => it().fastest(appid), 60);
    return reply({ players }, 200, { ...cors, "Cache-Control": "no-store" });
  } catch (error) {
    trouble("fastest:", error);
    return reply({ error: "The scoreboard didn't answer. Try again in a minute." }, 502, cors);
  }
}

// Cheevio's own Steam group (steamcommunity.com/groups/cheevio): its board lists its members.
const GROUP = "cheevio";
const GROUP_PAGES = 10;           // its member list comes 1,000 a page: at most this many pages read
const CIRCLE_SECONDS = 3600;      // the group's members are kept for an hour (no key: a new member shows soon)
const GROUP_RETRY_SECONDS = 300;  // Steam refused the list: the saved one is used, and Steam asked again after this
const GROUP_OLD_SECONDS = 86400;   // refused, and the saved list is older than this: only then a problem for the owner
const FRIENDS_SECONDS = 3600;     // a friends list (with the key) is kept for an hour

/** A board of only some players: someone's Steam friends (`among=friends&of=`), or the group's members. */
async function circleBoard(url, among, env, ctx, cors) {
  if (!env.SCOREBOARD) return reply({ error: "The scoreboard isn't set up yet." }, 502, cors);
  const of = url.searchParams.get("of") ?? "";
  if (among === "friends" && !/^7656\d{13}$/.test(of)) return reply({ error: "No profile in the request." }, 400, cors);
  let circle;
  try {
    circle = among === "friends" ? await friendIds(of, env, ctx) : await groupIds(env, ctx);
  } catch (error) {
    if (error.outage || error.keyDown) throw error;
    trouble("scoreboard circle:", error);
    return reply({ error: "Steam didn't answer. Try again in a minute." }, 502, cors);
  }
  const ids = among === "friends" ? [of, ...circle.ids] : circle.ids;
  const key = among === "friends" ? `friends/${of}` : `group/${GROUP}`;
  const it = () => env.SCOREBOARD.get(env.SCOREBOARD.idFromName("global"));
  const [players, total] = await Promise.all([
    ids.length ? cached(ctx, `among/${SCORE_RULES}/${key}`, () => it().among(ids), 60) : [],
    cached(ctx, `total/${SCORE_RULES}`, () => it().total(), 60),
  ]);
  return reply({ players: withHonours(players, await honoursMap(env, ctx)), me: null, countries: [], total: players.length, since: total?.since ?? "",
    ...(circle.private ? { private: true } : {}) },
    200, { ...cors, "Cache-Control": "no-store" });
}

/** A player's Steam friends: { ids } (steamids), or { ids: [], private: true } when the list isn't public. */
function friendIds(steamid, env, ctx) {
  return cached(ctx, `friends/${steamid}`, async () => {
    // Not through steam(): a private friends list answers 401, which mustn't count against the key.
    steamGate();
    const url = `${STEAM_API}/ISteamUser/GetFriendList/v1/?${new URLSearchParams({ key: env.STEAM_API_KEY, steamid, relationship: "friend" })}`;
    countSteamCall(url);
    const response = await fetch(url);
    if (response.status === 401 || response.status === 403) return { ids: [], private: true };
    noteSteam(response.status);
    if (!response.ok) throw new Error(`GetFriendList: HTTP ${response.status}`);
    const list = (await response.json())?.friendslist?.friends ?? [];
    return { ids: list.map((item) => String(item.steamid)).filter((id) => /^7656\d{13}$/.test(id)) };
  }, FRIENDS_SECONDS);
}

/**
 * The members of Cheevio's Steam group: { ids }, from its public member list (no key). Steam often
 * refuses that list to Cloudflare's servers (HTTP 429), so the last list that came is kept in the
 * scoreboard and answered while Steam says no (Steam is asked again after GROUP_RETRY_SECONDS).
 * That's a problem for the owner only once the saved list is older than GROUP_OLD_SECONDS.
 */
async function groupIds(env, ctx) {
  const key = `group/${GROUP}`;
  const hit = await cacheGet(key);
  if (hit) return hit;
  const board = () => env.SCOREBOARD.get(env.SCOREBOARD.idFromName("global"));
  try {
    const ids = [];
    for (let page = 1; page <= GROUP_PAGES; page++) {
      const response = await fetch(`https://steamcommunity.com/groups/${GROUP}/memberslistxml/?xml=1&p=${page}`);
      if (!response.ok) throw new Error(`group members: HTTP ${response.status}`);
      const xml = await response.text();
      for (const match of xml.matchAll(/<steamID64>(7656\d{13})<\/steamID64>/g)) ids.push(match[1]);
      const pages = Number(xml.match(/<totalPages>(\d+)<\/totalPages>/)?.[1]) || 1;
      if (page >= pages) break;
    }
    ctx.waitUntil(cachePut(key, { ids }, CIRCLE_SECONDS));
    if (ids.length) ctx.waitUntil(board().saveGroup(ids).catch((error) => trouble("save group:", error)));
    return { ids };
  } catch (error) {
    const saved = await board().savedGroup().catch(() => null);
    if (!saved?.length) throw error;
    const at = await board().setting("group-at").catch(() => null);   // (null: saved before the time was kept)
    const age = at ? Math.floor(Date.now() / 1000) - at : Infinity;
    if (age > GROUP_OLD_SECONDS) trouble(`${error.message}: the saved list instead, ${at ? `${Math.floor(age / 3600)} hours old` : "age not known"}`);
    ctx.waitUntil(cachePut(key, { ids: saved }, GROUP_RETRY_SECONDS));
    return { ids: saved };
  }
}

/**
 * Whether the request was typed in the address bar (or sent by a tool such as curl), not made by a
 * web page: a page the owner visits could otherwise hide players with a plain <img src="…/hide?…">.
 */
function typedIn(request) {
  // Fail closed: only a visit typed into the address bar sends Sec-Fetch-Site: none.
  // A page embedding Cheevio sends "cross-site"; tools like curl send nothing and are refused.
  return request.headers.get("Sec-Fetch-Site") === "none";
}

/** The owner takes a player off the scoreboard for good (they asked to be), or puts them back (&undo=1). */
async function hidePlayer(url, env, cors, owner) {
  if (!owner) return reply({ error: "Not found." }, 404, cors);
  const steamid = url.searchParams.get("steamid") ?? "";
  if (!/^7656\d{13}$/.test(steamid)) return reply({ error: "Give ?steamid= (the 17-digit id)." }, 400, cors);
  if (!env.SCOREBOARD) return reply({ error: "The scoreboard isn't set up yet." }, 502, cors);
  const undo = url.searchParams.get("undo") === "1";
  await env.SCOREBOARD.get(env.SCOREBOARD.idFromName("global")).hide(steamid, !undo);
  await dropKeptLists();
  return reply(undo ? { shown: steamid } : { hidden: steamid }, 200, { ...cors, "Cache-Control": "no-store" });
}

// Players who hid themselves (Scoreboard.selfHide) stay counted but off every board others see: a condition on
// a players-like table's steamid (`p.${SHOWN}` with an alias), and VEILED, 1 for them (history's ranks: among themselves).
const SHOWN = "steamid NOT IN (SELECT steamid FROM veiled)";
const VEILED = "(steamid IN (SELECT steamid FROM veiled))";

/**
 * Every player's Hunt Score, in one Durable Object with SQLite storage (three small tables):
 *   players   steamid, name, avatar, level, country, score (null until counted), games, counted (Unix seconds), rules
 *   hidden    steamids taken off the scoreboard for good (they asked): never counted again
 *   veiled    steamids that hid themselves (a verified account): still counted, only left off the boards (SHOWN)
 *   counting  one row per count in progress: steamid, the appids still to come (a JSON list), the
 *             points so far (unused now: 0), how many games in all, since (Unix seconds)
 *   points    steamid, rules, each game's latest points ({ appid: points }, JSON), complete (1: every
 *             game of the library has points): a lookup only waits for games never scored, and a
 *             quick refresh (the games played since) updates the score
 * One row per player, not per game, keeps the work small: a whole lookup costs about two row writes
 * per /progress batch (Cloudflare's free plan counts rows read and written per day).
 */
export class Scoreboard extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    // Who's on Cheevio right now (see pulse): visitor network → { at: when last seen, member: when last seen
    // signed in, or 0 }, and the accounts signed in (id → when last seen). In memory only, never
    // stored: it starts empty again whenever this object restarts, and fills back up within a minute.
    this.online = new Map();
    this.members = new Map();
    // Friends of Cheevio (VIPs, see VIP_CODE_LENGTH): one row each, added and taken back in the owner's panel.
    this.sql.exec(`CREATE TABLE IF NOT EXISTS vips (
      steamid TEXT PRIMARY KEY, code TEXT UNIQUE, name TEXT, avatar TEXT, added INTEGER)`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS players (
      steamid TEXT PRIMARY KEY, name TEXT, avatar TEXT, level INTEGER,
      score INTEGER, games INTEGER, counted INTEGER, rules INTEGER)`);
    this.sql.exec("CREATE INDEX IF NOT EXISTS players_by_score ON players (rules, score)");
    // The profile's country (added later: older rows get it at their next lookup).
    if (!this.sql.exec("SELECT 1 FROM pragma_table_info('players') WHERE name = 'country'").toArray().length) {
      this.sql.exec("ALTER TABLE players ADD COLUMN country TEXT");
    }
    // When the profile first came on the scoreboard (added later: older rows have none). The home page's "newest".
    if (!this.sql.exec("SELECT 1 FROM pragma_table_info('players') WHERE name = 'added'").toArray().length) {
      this.sql.exec("ALTER TABLE players ADD COLUMN added INTEGER");
    }
    this.sql.exec("CREATE TABLE IF NOT EXISTS hidden (steamid TEXT PRIMARY KEY)");
    for (const [column, type] of [["at", "INTEGER"], ["why", "TEXT"]]) {   // (when, and the owner's note: the owner's page)
      if (!this.sql.exec("SELECT 1 FROM pragma_table_info('hidden') WHERE name = ?", column).toArray().length) this.sql.exec(`ALTER TABLE hidden ADD COLUMN ${column} ${type}`);
    }
    // Players who hid themselves (a verified Cheevio account: selfHide). Unlike hidden, everything about them is
    // kept and still counted (score, history, challenge weeks, rosettes): only the boards others see leave them out (SHOWN).
    this.sql.exec("CREATE TABLE IF NOT EXISTS veiled (steamid TEXT PRIMARY KEY)");
    // The owner's page: small settings (the site notice, a day's preload forced on or off) and today's spam blocks.
    this.sql.exec("CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT)");
    this.sql.exec("CREATE TABLE IF NOT EXISTS blocks (visitor TEXT, day TEXT, at INTEGER, PRIMARY KEY (visitor, day))");
    this.sql.exec(`CREATE TABLE IF NOT EXISTS counting (
      steamid TEXT PRIMARY KEY, pending TEXT, total INTEGER, games INTEGER, since INTEGER)`);
    // Each player's points per game, under the SCORE_RULES they were counted with. (New: counts begun
    // before it lack the points of games already tallied, so they start over.)
    if (!this.sql.exec("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'points'").toArray().length) {
      this.sql.exec("CREATE TABLE points (steamid TEXT PRIMARY KEY, rules INTEGER, games TEXT, complete INTEGER)");
      this.sql.exec("DELETE FROM counting");
    }
    // The site-wide guard: the Steam key's calls per UTC day (see STEAM_GUARD).
    this.sql.exec("CREATE TABLE IF NOT EXISTS steam_calls (day TEXT PRIMARY KEY, calls INTEGER)");
    // The same calls by Steam method, and by the player they were about (for /guard; STEAM_REPORT_DAYS kept).
    this.sql.exec("CREATE TABLE IF NOT EXISTS steam_kinds (day TEXT, kind TEXT, calls INTEGER, PRIMARY KEY (day, kind))");
    this.sql.exec("CREATE TABLE IF NOT EXISTS steam_players (day TEXT, steamid TEXT, calls INTEGER, PRIMARY KEY (day, steamid))");
    // Who used the key's calls today, and for which profiles (the owner's page): `who` is an account's name ("@name"),
    // "owner", or a code made of a guest's address (never the address itself). Only today's: see forgetWho.
    this.sql.exec("CREATE TABLE IF NOT EXISTS steam_who (day TEXT, who TEXT, steamid TEXT, calls INTEGER, PRIMARY KEY (day, who, steamid))");
    // Steam's health for /guard: calls it refused the key on (429 and the like), and the pauses that caused
    // (`kind`: "key", 10 minutes, or "outage", a minute of server errors), each copy's, as they happened.
    this.sql.exec("CREATE TABLE IF NOT EXISTS steam_refused (day TEXT PRIMARY KEY, n INTEGER)");
    this.sql.exec("CREATE TABLE IF NOT EXISTS steam_pauses (at INTEGER, kind TEXT, colo TEXT)");
    // The spending guard: the billing cycle in which it switched the Worker off ("" when it didn't).
    this.sql.exec("CREATE TABLE IF NOT EXISTS guard (key TEXT PRIMARY KEY, value TEXT)");
    // The Hunt Score history: everyone's score and place at the start of each UTC day.
    this.sql.exec(`CREATE TABLE IF NOT EXISTS history (
      steamid TEXT, day TEXT, score INTEGER, rank INTEGER, PRIMARY KEY (steamid, day))`);
    this.sql.exec("CREATE INDEX IF NOT EXISTS history_by_day ON history (day)");
    // The weekly challenge: what each player gained in each game, per week (see weekGain). The
    // one-game-a-week challenge's table before it is gone.
    this.sql.exec("DROP TABLE IF EXISTS challenge");
    this.sql.exec(`CREATE TABLE IF NOT EXISTS gains (
      week TEXT, steamid TEXT, appid INTEGER, points INTEGER, unlocks INTEGER, last INTEGER,
      PRIMARY KEY (week, steamid, appid))`);
    // For the rotating challenges (added later: older rows have 0): whether the game became perfect that
    // week, and the points of its rarest unlock that week; whether it was begun before it, the unlocks of each
    // of its days (d0: Monday), and the minutes played in it ("Most hours": see noteHours).
    for (const column of ["perfect", "best", "old", "minutes", "d0", "d1", "d2", "d3", "d4", "d5", "d6"]) {
      if (!this.sql.exec("SELECT 1 FROM pragma_table_info('gains') WHERE name = ?", column).toArray().length) {
        this.sql.exec(`ALTER TABLE gains ADD COLUMN ${column} INTEGER DEFAULT 0`);
      }
    }
    // "Duel week": who's against whom, a row for each of the two.
    this.sql.exec("CREATE TABLE IF NOT EXISTS duels (week TEXT, steamid TEXT, rival TEXT, PRIMARY KEY (week, steamid))");
    // "Team week": who's in which team (0 Flame, 1 Frost). "Lucky three": a player's games, [{ appid, name }].
    this.sql.exec("CREATE TABLE IF NOT EXISTS teams (week TEXT, steamid TEXT, team INTEGER, PRIMARY KEY (week, steamid))");
    this.sql.exec("CREATE TABLE IF NOT EXISTS lucky (week TEXT, steamid TEXT, games TEXT, PRIMARY KEY (week, steamid))");
    // "Most hours": a player's minutes in each game ({ appid: minutes }) when the week began, and the latest seen;
    // closed: 1 once the week's end was noted.
    this.sql.exec("CREATE TABLE IF NOT EXISTS hours (week TEXT, steamid TEXT, began TEXT, latest TEXT, closed INTEGER DEFAULT 0, PRIMARY KEY (week, steamid))");
    // A player's perfected games, newest first (Cheevio profiles: socialFacts), without reading every week's gains.
    this.sql.exec("CREATE INDEX IF NOT EXISTS gains_by_player ON gains (steamid, perfect, last)");
    // Expeditions (EXPEDITION_LIBRARY+ libraries) for the overnight run: when each was last opened on the page, the
    // night it last rested (its stretch used up), when it was last run, and whether it's done.
    this.sql.exec(`CREATE TABLE IF NOT EXISTS expeditions (
      steamid TEXT PRIMARY KEY, seen INTEGER, rested TEXT, ran INTEGER, done INTEGER)`);
    // Since the loading queue (2026-12-13) every loading profile is noted here, with its library's size
    // (smallest first). Rows from before have none: they count as big (expeditions, the only ones then).
    if (!this.sql.exec("SELECT 1 FROM pragma_table_info('expeditions') WHERE name = 'size'").toArray().length) {
      this.sql.exec("ALTER TABLE expeditions ADD COLUMN size INTEGER");
    }
    // The end-of-day preload (see PRELOAD_HOUR): each day's decision (the calls when its hour began,
    // whether it's on, whether today's list was made), and the profiles to preload: tier 1 the group,
    // 2 the owner's friends, 3 visitors' friends; state new, loading, done or skip (private, too big).
    this.sql.exec("CREATE TABLE IF NOT EXISTS preload_days (day TEXT PRIMARY KEY, start INTEGER, active INTEGER, found INTEGER)");
    this.sql.exec(`CREATE TABLE IF NOT EXISTS preload (
      steamid TEXT PRIMARY KEY, tier INTEGER, state TEXT, size INTEGER, added INTEGER, ran INTEGER)`);
    // The weekly challenge's honours, kept for good: each closed week's top 3 (see closeLastWeek).
    this.sql.exec(`CREATE TABLE IF NOT EXISTS honours (
      week TEXT, place INTEGER, steamid TEXT, points INTEGER, PRIMARY KEY (week, place))`);
    // Cheevio's own cheevos, for their rarity (/feats): which ones each browser has, by a random id it
    // made itself. No Steam ID and no address: only that id, when it last said, and its cheevos' ids.
    this.sql.exec("CREATE TABLE IF NOT EXISTS feat_hunters (hunter TEXT PRIMARY KEY, seen INTEGER)");
    this.sql.exec("CREATE TABLE IF NOT EXISTS feat_holders (hunter TEXT, feat TEXT, PRIMARY KEY (hunter, feat))");
    // Who finished which game, and when (Fastest hunters): kept for good, as the weekly gains go after CHALLENGE_WEEKS.
    if (!this.sql.exec("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'finishes'").toArray().length) {
      this.sql.exec("CREATE TABLE finishes (appid INTEGER, steamid TEXT, at INTEGER, PRIMARY KEY (appid, steamid))");
      this.sql.exec("INSERT INTO finishes SELECT appid, steamid, MIN(last) FROM gains WHERE perfect = 1 GROUP BY appid, steamid");
    }
    this.purgeHugeLibraries();
  }

  /**
   * Once (2026-12-12, the owner's call; not a rule): everyone counted with more than 5,000 games, or
   * being counted with that many, is taken off with everything kept about them. Not hidden: a new
   * lookup puts them back. Marked done in `guard`, so it never runs again; safe to delete later.
   */
  purgeHugeLibraries() {
    const done = "purge-5000-games";
    if (this.sql.exec("SELECT 1 FROM guard WHERE key = ?", done).toArray().length) return;
    const ids = this.sql.exec(`SELECT steamid FROM players WHERE games > 5000
      UNION SELECT steamid FROM counting WHERE games > 5000`).toArray().map((row) => row.steamid);
    for (const steamid of ids) {
      for (const table of ["players", "counting", "points", "history", "gains"]) {
        this.sql.exec(`DELETE FROM ${table} WHERE steamid = ?`, steamid);
      }
    }
    this.sql.exec("INSERT INTO guard (key, value) VALUES (?, ?)", done, `${ids.length} removed ${new Date().toISOString()}`);
    if (ids.length) console.log(`scoreboard: took off ${ids.length} players with 5,000+ games:`, ids.join(","));
  }

  /** Everyone's score and place today (once a day: false when today's is taken already). */
  snapshot(day) {
    this.sql.exec("DELETE FROM blocks WHERE day < ?", day);   // (the owner's list of spam blocks: never kept past its day)
    if (this.sql.exec("SELECT 1 FROM history WHERE day = ? LIMIT 1", day).toArray().length) return false;
    this.sql.exec(`INSERT INTO history (steamid, day, score, rank)
      SELECT steamid, ?, score, RANK() OVER (PARTITION BY ${VEILED} ORDER BY score DESC) FROM players
      WHERE rules = ? AND score > 0`, day, SCORE_RULES);
    const oldest = new Date(Date.parse(day) - HISTORY_DAYS * DAY * 1000).toISOString().slice(0, 10);
    this.sql.exec("DELETE FROM history WHERE day < ?", oldest);
    return true;
  }

  /** The day the boards' moves count from: the history's a week ago, or its first one after that ("" when there's none before today). */
  weekAgo() {
    const today = utcToday();
    const from = new Date(Date.parse(today) - 7 * DAY * 1000).toISOString().slice(0, 10);
    return this.sql.exec("SELECT MIN(day) AS day FROM history WHERE day >= ? AND day < ?", from, today).one().day ?? "";
  }

  /** Everyone's place on that day, among everyone or one country's players: { steamid: rank }. It can't change any more: kept in memory for the day. */
  ranksBefore(country = "") {
    const day = this.weekAgo();
    if (this.before?.day !== day) this.before = { day, ranks: new Map() };
    const { ranks } = this.before;
    if (!ranks.has(country)) {
      const rows = !day ? [] : country
        ? this.sql.exec(`SELECT h.steamid, RANK() OVER (ORDER BY h.score DESC) AS rank FROM history h
            JOIN players p ON p.steamid = h.steamid WHERE h.day = ? AND p.country = ? AND p.${SHOWN}`, day, country).toArray()
        : this.sql.exec("SELECT steamid, rank FROM history WHERE day = ?", day).toArray();
      ranks.set(country, new Map(rows.map((row) => [row.steamid, row.rank])));
    }
    return ranks.get(country);
  }

  /** One player's history ([[day, score, rank], …], oldest first), with where they stand now. */
  history(steamid) {
    // One who hid themselves: the scores, but no places (theirs were counted only among the others who hid).
    const veiled = this.veiled(steamid);
    const days = this.sql.exec("SELECT day, score, rank FROM history WHERE steamid = ? ORDER BY day", steamid)
      .toArray().map((row) => [row.day, row.score, veiled ? null : row.rank]);
    const place = this.standing(steamid);
    const now = place ? {
      score: place.score, rank: place.rank, games: place.games,
      name: place.name, avatar: place.avatar, country: place.country,
    } : null;
    return { days, now, total: this.total().players };
  }

  /** A game's main set finished at `at` (Unix seconds): kept for good, the first time counts (Fastest hunters). */
  noteFinish(appid, steamid, at) {
    this.sql.exec(`INSERT INTO finishes (appid, steamid, at) VALUES (?, ?, ?)
      ON CONFLICT (appid, steamid) DO UPDATE SET at = MIN(at, excluded.at)`, appid, steamid, at);
  }

  /**
   * Note what a player gained this week in some games ([{ appid, points, unlocks, last, perfect, best }], see weekGain);
   * nothing for a player taken off the scoreboard. A game's row is replaced: it's counted whole each time.
   */
  gainsNote(week, steamid, games) {
    if (this.sql.exec("SELECT 1 FROM hidden WHERE steamid = ?", steamid).toArray().length) return;
    for (const { appid, points, unlocks, last, perfect = 0, best = 0, old = 0, days = [0, 0, 0, 0, 0, 0, 0] } of games) {
      this.sql.exec(`INSERT INTO gains (week, steamid, appid, points, unlocks, last, perfect, best, old, d0, d1, d2, d3, d4, d5, d6)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT (week, steamid, appid) DO UPDATE SET points = excluded.points, unlocks = excluded.unlocks,
          last = excluded.last, perfect = excluded.perfect, best = excluded.best, old = excluded.old, d0 = excluded.d0, d1 = excluded.d1,
          d2 = excluded.d2, d3 = excluded.d3, d4 = excluded.d4, d5 = excluded.d5, d6 = excluded.d6`,
        week, steamid, appid, points, unlocks, last, perfect, best, old, ...days);
    }
    this.fillMinutes(week, steamid);
    for (const { appid, last, perfect = 0, finished = 0 } of games) if (perfect) this.noteFinish(appid, steamid, finished || last);
    // Weeks older than CHALLENGE_WEEKS: not shown any more.
    const oldest = new Date(Date.parse(week) - CHALLENGE_WEEKS * 7 * DAY * 1000).toISOString().slice(0, 10);
    this.sql.exec("DELETE FROM gains WHERE week < ?", oldest);
    for (const table of ["duels", "teams", "lucky"]) this.sql.exec(`DELETE FROM ${table} WHERE week < ?`, oldest);
  }

  /**
   * "Most hours": a player's minutes in each game now (`minutes`, { appid: n }). The first of a week is where its count
   * starts; `closing`: the week is over, and these are its last (nothing after them counts).
   */
  noteHours(week, steamid, minutes, closing = false) {
    if (this.sql.exec("SELECT 1 FROM hidden WHERE steamid = ?", steamid).toArray().length) return;
    const now = JSON.stringify(minutes);
    this.sql.exec(`INSERT INTO hours (week, steamid, began, latest, closed) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT (week, steamid) DO UPDATE SET latest = excluded.latest, closed = excluded.closed WHERE closed = 0`, week, steamid, now, now, closing ? 1 : 0);
    this.fillMinutes(week, steamid);
    // (Only this week's and the last one's are of use.)
    this.sql.exec("DELETE FROM hours WHERE week < ?", new Date(Date.parse(week) - 7 * DAY * 1000).toISOString().slice(0, 10));
  }

  /** The minutes of a player's games with unlocks this week, from what noteHours noted (nothing noted: left as they are). */
  fillMinutes(week, steamid) {
    const row = this.sql.exec("SELECT began, latest FROM hours WHERE week = ? AND steamid = ?", week, steamid).toArray()[0];
    if (!row) return;
    const began = JSON.parse(row.began), latest = JSON.parse(row.latest);
    for (const { appid } of this.sql.exec("SELECT appid FROM gains WHERE week = ? AND steamid = ?", week, steamid).toArray()) {
      this.sql.exec("UPDATE gains SET minutes = ? WHERE week = ? AND steamid = ? AND appid = ?",
        Math.max(0, (latest[appid] ?? 0) - (began[appid] ?? 0)), week, steamid, appid);
    }
  }

  /** Up to `limit` of `members` on the scoreboard whose hours are still to be noted: this week's start, or (`closing`) its end. */
  hoursOwed(week, members, closing, limit) {
    return this.sql.exec(`SELECT steamid FROM players WHERE score IS NOT NULL AND steamid IN (SELECT value FROM json_each(?))
      AND steamid ${closing ? "IN (SELECT steamid FROM hours WHERE week = ? AND closed = 0)" : "NOT IN (SELECT steamid FROM hours WHERE week = ?)"} LIMIT ?`,
      JSON.stringify(members), week, limit).toArray().map((row) => row.steamid);
  }

  /** "Duel week": the members with an unlock this week and no rival yet, paired at random (one left over waits for the next). */
  pairDuels(week, members) {
    const waiting = this.sql.exec(`SELECT DISTINCT g.steamid FROM gains g JOIN players p ON p.steamid = g.steamid
      WHERE g.week = ? AND g.unlocks > 0 AND g.steamid IN (SELECT value FROM json_each(?)) AND g.${SHOWN}
        AND g.steamid NOT IN (SELECT steamid FROM duels WHERE week = ?) ORDER BY RANDOM()`, week, JSON.stringify(members), week).toArray().map((row) => row.steamid);
    for (let i = 0; i + 1 < waiting.length; i += 2) {
      this.sql.exec("INSERT INTO duels (week, steamid, rival) VALUES (?, ?, ?), (?, ?, ?)", week, waiting[i], waiting[i + 1], week, waiting[i + 1], waiting[i]);
    }
  }

  /** "Team week": the members with an unlock this week and no team yet join the smaller one; as big: the one behind; level: either. */
  joinTeams(week, members) {
    const waiting = this.sql.exec(`SELECT DISTINCT g.steamid FROM gains g JOIN players p ON p.steamid = g.steamid
      WHERE g.week = ? AND g.unlocks > 0 AND g.steamid IN (SELECT value FROM json_each(?)) AND g.${SHOWN}
        AND g.steamid NOT IN (SELECT steamid FROM teams WHERE week = ?) ORDER BY RANDOM()`, week, JSON.stringify(members), week).toArray().map((row) => row.steamid);
    for (const steamid of waiting) {
      const [flame, frost] = this.teamsOf(week).sides;
      const gap = flame.hunters - frost.hunters || flame.points - frost.points || Math.random() - 0.5;
      this.sql.exec("INSERT INTO teams (week, steamid, team) VALUES (?, ?, ?)", week, steamid, gap > 0 ? 1 : 0);
    }
  }

  /** The week's teams: { sides: [{ points, hunters }, { points, hunters }] (Flame, Frost), of: { steamid: 0 | 1 } }. */
  teamsOf(week) {
    const rows = this.sql.exec(`SELECT t.steamid, t.team, (SELECT COALESCE(SUM(points), 0) FROM gains WHERE week = t.week AND steamid = t.steamid) AS points
      FROM teams t WHERE t.week = ?`, week).toArray();
    const side = (team) => rows.filter((row) => row.team === team);
    return { sides: [0, 1].map((team) => ({ points: side(team).reduce((sum, row) => sum + row.points, 0), hunters: side(team).length })),
      of: Object.fromEntries(rows.map((row) => [row.steamid, row.team])) };
  }

  /** "Beat yourself": the usual week of each player with unlocks this week and two earlier weeks, { steamid: points }. */
  usualOf(week) {
    return Object.fromEntries(this.sql.exec(`SELECT g.steamid, ROUND(${USUAL_WEEK}) AS usual FROM gains g WHERE g.week = ? AND ${EARLIER_WEEKS} >= 2
      GROUP BY g.steamid`, week).toArray().map((row) => [row.steamid, row.usual]));
  }

  /** "Lucky three": a player's games, kept as drawn first. */
  setLucky(week, steamid, games) {
    if (this.sql.exec("SELECT 1 FROM hidden WHERE steamid = ?", steamid).toArray().length) return;
    this.sql.exec("INSERT OR IGNORE INTO lucky (week, steamid, games) VALUES (?, ?, ?)", week, steamid, JSON.stringify(games));
  }

  /** A player's lucky games with what they gained in each, [{ appid, name, points, unlocks }]; null: not drawn yet. */
  luckyOf(week, steamid) {
    const row = this.sql.exec("SELECT games FROM lucky WHERE week = ? AND steamid = ?", week, steamid).toArray()[0];
    if (!row) return null;
    const gained = new Map(this.sql.exec("SELECT appid, points, unlocks FROM gains WHERE week = ? AND steamid = ?", week, steamid).toArray().map((game) => [game.appid, game]));
    return JSON.parse(row.games).map((game) => ({ ...game, points: gained.get(game.appid)?.points ?? 0, unlocks: gained.get(game.appid)?.unlocks ?? 0 }));
  }

  /** In how many of their lucky games each player unlocked something: { steamid: n } (only those whose games are drawn). */
  luckyHits(week) {
    return Object.fromEntries(this.sql.exec(`SELECT l.steamid, (SELECT COUNT(*) FROM gains g WHERE g.week = l.week AND g.steamid = l.steamid
        AND g.appid IN (SELECT json_extract(value, '$.appid') FROM json_each(l.games))) AS hits
      FROM lucky l WHERE l.week = ?`, week).toArray().map((row) => [row.steamid, row.hits]));
  }

  /** The week's rivals: { steamid: { steamid, name, avatar, points } } (one who hid themselves since: only the points). */
  duelsOf(week) {
    return Object.fromEntries(this.sql.exec(`SELECT d.steamid, d.rival, p.name, p.avatar, d.rival IN (SELECT steamid FROM veiled) AS veiled,
        (SELECT COALESCE(SUM(points), 0) FROM gains WHERE week = d.week AND steamid = d.rival) AS points
      FROM duels d LEFT JOIN players p ON p.steamid = d.rival WHERE d.week = ?`, week).toArray()
      .map((row) => [row.steamid, { ...(row.veiled || !row.name ? { steamid: "", name: "", avatar: "" } : { steamid: row.rival, name: row.name, avatar: row.avatar }), points: row.points }]));
  }

  /**
   * Up to `limit` of these players, on the scoreboard, whose gains weren't caught up yet (see catchUpGains). Only
   * profiles opened on the page since `since` (Unix seconds): a preload alone doesn't count for the challenge (quiet).
   */
  catchUpOwed(steamids, limit, since) {
    return this.sql.exec(`SELECT steamid FROM players WHERE steamid IN (SELECT value FROM json_each(?))
      AND steamid IN (SELECT steamid FROM expeditions WHERE seen >= ?)
      AND 'catch-up-' || steamid NOT IN (SELECT key FROM guard) LIMIT ?`, JSON.stringify(steamids), since * 1000, limit).toArray().map((row) => row.steamid);
  }

  /** Note a player's caught-up gains, and that it's done. */
  catchUp(week, steamid, games) {
    this.gainsNote(week, steamid, games);
    this.sql.exec("INSERT OR IGNORE INTO guard (key, value) VALUES (?, ?)", `catch-up-${steamid}`, week);
  }

  /** A profile loading on the page just now (`size`: its games): active again (and not done: it may have new games). */
  expeditionSeen(steamid, at, size = null) {
    this.sql.exec(`INSERT INTO expeditions (steamid, seen, ran, done, size) VALUES (?, ?, 0, 0, ?)
      ON CONFLICT (steamid) DO UPDATE SET seen = excluded.seen, done = 0, size = COALESCE(excluded.size, size)`,
      steamid, at, size);
  }

  /**
   * Up to `limit` profiles opened since `since`, not done, not resting today. kind "big": expeditions
   * (EXPEDITION_LIBRARY+, or size unknown) for the overnight run, the longest waiting first. "small": the
   * loading queue's (under EXPEDITION_LIBRARY), the smallest library first (most players get a whole
   * profile soon), then the longest waiting. Otherwise both, the smallest first (the end-of-day preload).
   */
  activeExpeditions(since, day, limit, kind = null) {
    this.sql.exec("DELETE FROM expeditions WHERE seen < ?", since - 30 * DAY * 1000);   // long gone: forgotten
    const big = EXPEDITION_LIBRARY;
    const [which, whichArgs] = kind === "big" ? ["AND COALESCE(size, ?) >= ?", [big, big]] : kind === "small" ? ["AND size < ?", [big]] : ["", []];
    const [order, orderArgs] = kind === "big" ? ["ran ASC", []] : ["COALESCE(size, ?) ASC, ran ASC", [big]];
    return this.sql.exec(`SELECT steamid FROM expeditions WHERE seen >= ? AND done = 0 AND (rested IS NULL OR rested <> ?)
      ${which} ORDER BY ${order} LIMIT ?`, since, day, ...whichArgs, ...orderArgs, limit).toArray().map((row) => row.steamid);
  }

  /** Profiles opened lately (the loading queue's), the latest first: for the preload's friends of visitors. */
  recentVisitors(since, limit) {
    return this.sql.exec("SELECT steamid FROM expeditions WHERE seen >= ? ORDER BY seen DESC LIMIT ?", since, limit)
      .toArray().map((row) => row.steamid);
  }

  /**
   * Today's preload: decided once, by the first ask in PRELOAD_HOUR, from the day's calls then (`total`):
   * on when under PRELOAD_BELOW of Steam's allowance. { start, on, found }.
   */
  preloadDay(day, total) {
    this.sql.exec("DELETE FROM preload_days WHERE day < ?", new Date(Date.now() - 7 * DAY * 1000).toISOString().slice(0, 10));
    this.sql.exec("INSERT OR IGNORE INTO preload_days (day, start, active, found) VALUES (?, ?, ?, 0)",
      day, total, total < STEAM_DAILY_CALLS * PRELOAD_BELOW ? 1 : 0);
    const row = this.sql.exec("SELECT start, active, found FROM preload_days WHERE day = ?", day).one();
    return { start: row.start, on: row.active === 1, found: row.found === 1 };
  }

  /** Today's preload list is made. */
  preloadFound(day) {
    // Done, yet without a score (their count never ended, before 2027-01-02): one more look, to count them.
    this.sql.exec("UPDATE preload SET state = 'loading' WHERE state = 'done' AND steamid IN (SELECT steamid FROM players WHERE score IS NULL)");
    this.sql.exec("UPDATE preload_days SET found = 1 WHERE day = ?", day);
  }

  /**
   * Profiles to preload, at `tier` (a lower tier wins). Not anyone who came on the scoreboard by opening Cheevio
   * (the loading queue has them; a preload puts its own players there too) or was taken off it. One done or skipped PRELOAD_KEEP_DAYS ago is due again.
   */
  preloadAdd(ids, tier) {
    const now = Date.now();
    const old = now - PRELOAD_KEEP_DAYS * DAY * 1000;
    for (const steamid of new Set(ids)) {
      if (!/^7656\d{13}$/.test(steamid)) continue;
      if (this.sql.exec("SELECT 1 FROM players WHERE steamid = ? AND steamid NOT IN (SELECT steamid FROM preload) UNION SELECT 1 FROM hidden WHERE steamid = ?", steamid, steamid)
        .toArray().length) continue;
      this.sql.exec(`INSERT INTO preload (steamid, tier, state, size, added, ran) VALUES (?, ?, 'new', NULL, ?, NULL)
        ON CONFLICT (steamid) DO UPDATE SET tier = MIN(tier, excluded.tier),
          state = CASE WHEN state IN ('done', 'skip') AND added < ? THEN 'new' ELSE state END,
          added = CASE WHEN state IN ('done', 'skip') AND added < ? THEN excluded.added ELSE added END`,
        steamid, tier, now, old, old);
    }
  }

  /**
   * Up to `limit` profiles to preload now ({ steamid, state, tier }): lowest tier first, then the longest
   * listed; not one a run took in the last 2 minutes (still under way), nor one who opened Cheevio since.
   */
  preloadNext(limit) {
    const now = Date.now();
    const rows = this.sql.exec(`SELECT steamid, state, tier FROM preload WHERE state IN ('new', 'loading')
      AND (ran IS NULL OR ran < ?) AND steamid NOT IN (SELECT steamid FROM expeditions)
      ORDER BY tier ASC, added ASC LIMIT ?`, now - 2 * 60 * 1000, limit).toArray();
    for (const row of rows) this.sql.exec("UPDATE preload SET ran = ? WHERE steamid = ?", now, row.steamid);
    return rows.map((row) => ({ steamid: row.steamid, state: row.state, tier: row.tier }));
  }

  /** The preload for /guard: its last days ({ day, callsAtHour, on, listMade }) and how many profiles are in each state. */
  preloadReport() {
    const days = this.sql.exec("SELECT day, start, active, found FROM preload_days ORDER BY day DESC").toArray()
      .map((row) => ({ day: row.day, callsAtHour: row.start, on: Boolean(row.active), listMade: Boolean(row.found) }));
    const states = Object.fromEntries(this.sql.exec("SELECT state, COUNT(*) AS n FROM preload GROUP BY state").toArray().map((row) => [row.state, row.n]));
    return { days, states };
  }

  /** A preload's state: "loading", "done" or "skip" (with its library's size, when known). */
  preloadMark(steamid, state, size = null) {
    this.sql.exec("UPDATE preload SET state = ?, size = COALESCE(?, size) WHERE steamid = ?", state, size, steamid);
  }

  /** How an overnight run went: "ran" (more to do tonight), "rest" (today's stretch used up), "done" (all charted). */
  expeditionNight(steamid, day, how) {
    this.sql.exec(`UPDATE expeditions SET ran = ?, rested = CASE WHEN ? = 'rest' THEN ? ELSE rested END,
      done = CASE WHEN ? = 'done' THEN 1 ELSE done END WHERE steamid = ?`, Date.now(), how, day, how, steamid);
  }

  /** One player's week, member or not: { value (by challenge `kind`), points, unlocks, games, perfects, best } (zeros when nothing). */
  gainsOf(week, steamid, kind = "gains") {
    const row = this.sql.exec(`SELECT COALESCE(${challengeById(kind).value}, 0) AS value, COALESCE(SUM(g.points), 0) AS points,
      COALESCE(SUM(g.unlocks), 0) AS unlocks, COUNT(*) AS games, COALESCE(SUM(g.perfect), 0) AS perfects,
      COALESCE(MAX(g.best), 0) AS best FROM gains g WHERE g.week = ? AND g.steamid = ?`, week, steamid).one();
    return { value: row.value, points: row.points, unlocks: row.unlocks, games: row.games, perfects: row.perfects, best: row.best };
  }

  /** Keep `week`'s top 3 among `members` as honours (once: a week already kept is left as it is). */
  closeWeek(week, members, kind = "gains") {
    if (this.sql.exec("SELECT 1 FROM honours WHERE week = ? LIMIT 1", week).toArray().length) return false;
    const top = this.gainsBoard(week, members, 3, kind).filter((row) => row.value > 0);
    // (the honours' `points`: the winning value, whatever the week measured)
    top.forEach((row, i) => this.sql.exec("INSERT INTO honours (week, place, steamid, points) VALUES (?, ?, ?, ?)",
      week, i + 1, row.steamid, row.value));
    // A week nobody gained in: a row with no one, so it isn't looked at again.
    if (!top.length) this.sql.exec("INSERT INTO honours (week, place, steamid, points) VALUES (?, 0, '', 0)", week);
    return true;
  }

  /**
   * The honours: the last closed week's winner (the Champion) and the name of the challenge they won,
   * and everyone's medals [gold, silver, bronze].
   */
  honours() {
    const won = this.sql.exec(`SELECT week, steamid FROM honours WHERE place = 1
      AND week = (SELECT MAX(week) FROM honours)`).toArray()[0];
    const champion = won && !this.veiled(won.steamid) ? won.steamid : "";
    const championFor = won ? challengeWeek(Date.parse(won.week) / 1000).challenge.name : "";
    const medals = {};
    for (const row of this.sql.exec("SELECT steamid, place, COUNT(*) AS n FROM honours WHERE place BETWEEN 1 AND 3 GROUP BY steamid, place")) {
      (medals[row.steamid] ??= [0, 0, 0])[row.place - 1] = row.n;
    }
    return { champion, championFor, medals };
  }

  /**
   * The week's board among `steamids`, by challenge `kind` (CHALLENGES): its value, then points gained,
   * then unlocks, then who got there first.
   */
  gainsBoard(week, steamids, limit = 100, kind = "gains") {
    return this.sql.exec(`SELECT g.steamid, p.name, p.avatar, p.level, p.country, ${challengeById(kind).value} AS value,
        SUM(g.points) AS points, SUM(g.unlocks) AS unlocks, COUNT(*) AS games, SUM(g.perfect) AS perfects,
        MAX(g.best) AS best, MAX(g.last) AS last
      FROM gains g JOIN players p ON p.steamid = g.steamid
      WHERE g.week = ? AND g.steamid IN (SELECT value FROM json_each(?)) AND g.${SHOWN}
      GROUP BY g.steamid
      ORDER BY ${challengeById(kind).order ? `${challengeById(kind).order}, ` : ""}6 DESC, points DESC, unlocks DESC, last ASC LIMIT ?`, week, JSON.stringify(steamids), limit).toArray();
  }

  /** The cycle (its start, ISO) in which the spending guard switched the Worker off; "" when it didn't. */
  guardOff() {
    return this.sql.exec("SELECT value FROM guard WHERE key = 'off'").toArray()[0]?.value ?? "";
  }

  /** Note that the spending guard switched the Worker off in `cycle` ("" : it switched it back on). */
  setGuardOff(cycle) {
    this.sql.exec("INSERT INTO guard (key, value) VALUES ('off', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value", cycle);
  }

  /**
   * Adds `calls` to `day`'s Steam calls, with how many of them each method (`kinds`, { method: n }) and
   * each player (`players`, { steamid: n }) took; the day's total so far.
   */
  addSteamCalls(day, calls, kinds = {}, players = {}, health = null) {
    if (health?.refused) {
      this.sql.exec(`INSERT INTO steam_refused (day, n) VALUES (?, ?) ON CONFLICT (day) DO UPDATE SET n = n + excluded.n`, day, health.refused);
    }
    for (const pause of health?.pauses ?? []) {
      this.sql.exec("INSERT INTO steam_pauses (at, kind, colo) VALUES (?, ?, ?)", pause.at, pause.kind, pause.colo ?? "");
    }
    this.sql.exec(`INSERT INTO steam_calls (day, calls) VALUES (?, ?)
      ON CONFLICT (day) DO UPDATE SET calls = calls + excluded.calls`, day, calls);
    for (const [kind, n] of Object.entries(kinds)) {
      this.sql.exec(`INSERT INTO steam_kinds (day, kind, calls) VALUES (?, ?, ?)
        ON CONFLICT (day, kind) DO UPDATE SET calls = calls + excluded.calls`, day, kind, n);
    }
    for (const [steamid, n] of Object.entries(players)) {
      this.sql.exec(`INSERT INTO steam_players (day, steamid, calls) VALUES (?, ?, ?)
        ON CONFLICT (day, steamid) DO UPDATE SET calls = calls + excluded.calls`, day, steamid, n);
    }
    // Older days: only the last STEAM_REPORT_DAYS are kept (for /guard).
    const oldest = new Date(Date.parse(day) - (STEAM_REPORT_DAYS - 1) * DAY * 1000).toISOString().slice(0, 10);
    for (const table of ["steam_calls", "steam_kinds", "steam_players", "steam_refused"]) this.sql.exec(`DELETE FROM ${table} WHERE day < ?`, oldest);
    this.sql.exec("DELETE FROM steam_pauses WHERE at < ?", Date.parse(oldest));
    return this.sql.exec("SELECT calls FROM steam_calls WHERE day = ?", day).toArray()[0]?.calls ?? calls;
  }

  /** Counts `calls` a visitor made for a profile (see steam_who). */
  addWho(day, who, steamid, calls) {
    this.forgetWho(day);
    this.sql.exec(`INSERT INTO steam_who (day, who, steamid, calls) VALUES (?, ?, ?, ?)
      ON CONFLICT (day, who, steamid) DO UPDATE SET calls = calls + excluded.calls`, day, who, steamid, calls);
  }

  /** Who used calls on the days before `day`: forgotten. */
  forgetWho(day) {
    this.sql.exec("DELETE FROM steam_who WHERE day < ?", day);
  }

  /** `day`'s users of the calls, most first: [{ kind: "member" | "guest" | "owner", name (a guest's: its number today), calls, profiles: [{ steamid, name }] }]. */
  whoReport(day) {
    const people = new Map();
    for (const row of this.sql.exec(`SELECT w.who, w.steamid, w.calls, p.name FROM steam_who w
      LEFT JOIN players p ON p.steamid = w.steamid WHERE w.day = ? ORDER BY w.rowid`, day)) {
      if (!people.has(row.who)) people.set(row.who, { calls: 0, profiles: [] });
      const person = people.get(row.who);
      person.calls += row.calls;
      person.profiles.push({ steamid: row.steamid, name: row.name ?? "", calls: row.calls });
    }
    let guests = 0;
    return [...people].map(([who, { calls, profiles }]) => ({
      ...(who.startsWith("@") ? { kind: "member", name: who.slice(1) } : who === "owner" ? { kind: "owner", name: "" } : { kind: "guest", name: String(++guests) }),
      calls, profiles: profiles.sort((a, b) => b.calls - a.calls).map(({ steamid, name }) => ({ steamid, name })),
    })).sort((a, b) => b.calls - a.calls);
  }

  /** `day`'s Steam calls for /guard: { calls, byMethod: { method: n }, topPlayers: [{ steamid, name, games, calls }] }. */
  steamReport(day) {
    const calls = this.steamCallsToday(day);
    const byMethod = Object.fromEntries(this.sql.exec("SELECT kind, calls FROM steam_kinds WHERE day = ? ORDER BY calls DESC", day)
      .toArray().map((row) => [row.kind, row.calls]));
    const topPlayers = this.sql.exec(`SELECT s.steamid, p.name, p.games, s.calls FROM steam_players s
      LEFT JOIN players p ON p.steamid = s.steamid WHERE s.day = ? ORDER BY s.calls DESC LIMIT ?`, day, STEAM_REPORT_TOP).toArray()
      .map((row) => ({ steamid: row.steamid, name: row.name ?? "", games: row.games ?? null, calls: row.calls }));
    const refused = this.sql.exec("SELECT n FROM steam_refused WHERE day = ?", day).toArray()[0]?.n ?? 0;
    const start = Date.parse(day);
    const pauses = this.sql.exec("SELECT at, kind, colo FROM steam_pauses WHERE at >= ? AND at < ? ORDER BY at DESC LIMIT 50",
      start, start + DAY * 1000).toArray().map((row) => ({ at: new Date(row.at).toISOString(), kind: row.kind, ...(row.colo ? { colo: row.colo } : {}) }));
    return { calls, byMethod, topPlayers, refused, pauses };
  }

  /** `day`'s Steam calls so far (0 when none), without counting any. */
  /** A Friend of Cheevio by their link's code; null when it's no one's. */
  vipByCode(code) {
    return this.sql.exec("SELECT steamid FROM vips WHERE code = ?", code).toArray()[0] ?? null;
  }

  /** Every Friend of Cheevio, newest first, with their codes (the owner's panel only). */
  vipList() {
    return this.sql.exec("SELECT steamid, code, name, avatar, added FROM vips ORDER BY added DESC").toArray();
  }

  /** The Friends of Cheevio's Steam IDs (for the flair). */
  vipSteamIds() {
    return this.sql.exec("SELECT steamid FROM vips").toArray().map((row) => row.steamid);
  }

  /** Make a Friend of Cheevio (one already: their name and avatar updated, the same code kept). */
  vipAdd(steamid, name, avatar, code, now) {
    this.sql.exec(`INSERT INTO vips (steamid, code, name, avatar, added) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT (steamid) DO UPDATE SET name = excluded.name, avatar = excluded.avatar`, steamid, code, name, avatar, now);
    return this.sql.exec("SELECT steamid, code, name, avatar, added FROM vips WHERE steamid = ?", steamid).toArray()[0];
  }

  /** Take a Friend of Cheevio back: their link stops working. */
  vipRemove(steamid) {
    this.sql.exec("DELETE FROM vips WHERE steamid = ?", steamid);
  }

  /**
   * A page open on Cheevio just now (`visitor`; `account`: signed in as it). Who was, in the last ONLINE_WINDOW_MS:
   * { online: visitors, members: accounts signed in, guests: visitors with no account signed in }.
   */
  presence(visitor, now, account = "") {
    const member = account ? now : this.online.get(visitor)?.member ?? 0;
    // (Taken out and put back: a Map keeps the order things were added, so the first one is always the least
    // recently seen, the one to drop when it's full.)
    this.online.delete(visitor);
    this.online.set(visitor, { at: now, member });
    if (account) { this.members.delete(account); this.members.set(account, now); }
    if (this.online.size > ONLINE_MAX) this.online.delete(this.online.keys().next().value);   // the oldest
    for (const [who, { at }] of this.online) if (now - at > ONLINE_WINDOW_MS) this.online.delete(who);
    for (const [who, at] of this.members) if (now - at > ONLINE_WINDOW_MS) this.members.delete(who);
    const guests = [...this.online.values()].filter(({ member }) => now - member > ONLINE_WINDOW_MS).length;
    return { online: this.online.size, members: this.members.size, guests, notice: this.notice(now) };
  }

  /** The notices planned for later ([{ id, from, until, text, tone }], times in ms), the first one first. */
  planned() {
    if (this.plannedKept === undefined) {
      const row = this.sql.exec("SELECT value FROM settings WHERE key = 'notice-plan'").toArray()[0];
      try { this.plannedKept = row ? JSON.parse(row.value) : []; } catch { this.plannedKept = []; }
    }
    return this.plannedKept;
  }
  setPlanned(list) {
    this.plannedKept = [...list].sort((a, b) => a.from - b.from);
    if (list.length) this.setSetting("notice-plan", this.plannedKept);
    else this.sql.exec("DELETE FROM settings WHERE key = 'notice-plan'");
  }
  /** Plan one, for `from` to `until`. False when there are NOTICES_PLANNED already. */
  planNotice(notice) {
    const list = this.planned();
    if (list.length >= NOTICES_PLANNED) return false;
    this.setPlanned([...list, { ...notice, id: Math.max(0, ...list.map((item) => item.id)) + 1 }]);
    return true;
  }
  unplanNotice(id) {
    const gone = this.planned().find((item) => item.id === id);
    if (gone) this.setPlanned(this.planned().filter((item) => item.id !== id));
    return gone ?? null;
  }

  /** The site notice the owner wrote ({ text, tone, until }), while it lasts; null otherwise. A planned one goes up here, once it's time. */
  notice(now) {
    const due = this.planned().filter((item) => item.from <= now);
    if (due.length) {
      const { text, tone, until } = due[due.length - 1];
      this.setPlanned(this.planned().filter((item) => item.from > now));
      if (until > now) this.setNotice({ text, tone, until });
    }
    if (this.noticeKept === undefined) {
      const row = this.sql.exec("SELECT value FROM settings WHERE key = 'notice'").toArray()[0];
      try { this.noticeKept = row ? JSON.parse(row.value) : null; } catch { this.noticeKept = null; }
    }
    return this.noticeKept && this.noticeKept.until > now ? this.noticeKept : null;
  }

  /** The last member list of Cheevio's Steam group that came (groupIds), or null. */
  savedGroup() {
    const row = this.sql.exec("SELECT value FROM settings WHERE key = 'group'").toArray()[0];
    try { return row ? JSON.parse(row.value) : null; } catch { return null; }
  }

  /** Keep the group's member list, for when Steam refuses it (groupIds). */
  saveGroup(ids) {
    if (!Array.isArray(ids) || !ids.every((id) => /^7656\d{13}$/.test(id))) return;
    // Someone not in the list before: the group's newest member (Steam's list has no join dates: when it was
    // first seen here, within CIRCLE_SECONDS). No list before (the first one): nobody is new.
    const before = this.savedGroup();
    if (Array.isArray(before) && before.length) {
      const known = new Set(before);
      const fresh = ids.find((id) => !known.has(id));
      if (fresh) this.setSetting("group-newest", { steamid: fresh, at: Math.floor(Date.now() / 1000) });
    }
    this.sql.exec("INSERT OR REPLACE INTO settings (key, value) VALUES ('group', ?)", JSON.stringify(ids));
    this.setSetting("group-at", Math.floor(Date.now() / 1000));
  }

  /** Put up the site notice, or take it down (null). */
  setNotice(notice) {
    if (notice) this.sql.exec("INSERT OR REPLACE INTO settings (key, value) VALUES ('notice', ?)", JSON.stringify(notice));
    else this.sql.exec("DELETE FROM settings WHERE key = 'notice'");
    this.noticeKept = notice;
  }

  /** A visitor blocked for spamming today (the owner's list: kept for the day only, as the block). */
  noteBlock(visitor, day) {
    this.sql.exec("DELETE FROM blocks WHERE day < ?", day);
    this.sql.exec("INSERT OR IGNORE INTO blocks (visitor, day, at) VALUES (?, ?, ?)", visitor, day, Date.now());
  }

  /** Today's blocks, the latest first: [{ visitor, at }]. */
  blockList(day) {
    this.sql.exec("DELETE FROM blocks WHERE day < ?", day);
    return this.sql.exec("SELECT visitor, at FROM blocks WHERE day = ? ORDER BY at DESC LIMIT 200", day).toArray();
  }

  /** A block the owner lifted: off the list. */
  unblock(visitor) {
    this.sql.exec("DELETE FROM blocks WHERE visitor = ?", visitor);
  }

  /**
   * The preload for the owner's page: today's decision ({ day, on, forced, start }, null before its hour unless
   * forced), its last days, the counts by state, and the queue (new and loading first, then the latest done or skipped).
   */
  preloadAdmin(day) {
    const today = this.sql.exec("SELECT day, start, active, found FROM preload_days WHERE day = ?", day).toArray()[0] ?? null;
    const forced = this.sql.exec("SELECT value FROM settings WHERE key = ?", `preload/${day}`).toArray()[0]?.value ?? "";
    const states = Object.fromEntries(this.sql.exec("SELECT state, COUNT(*) AS n FROM preload GROUP BY state").toArray().map((row) => [row.state, row.n]));
    const queue = this.sql.exec(`SELECT q.steamid, q.tier, q.state, q.size, q.added, q.ran, p.name, p.avatar, p.score
      FROM preload q LEFT JOIN players p ON p.steamid = q.steamid
      ORDER BY CASE WHEN q.state IN ('new', 'loading') THEN 0 ELSE 1 END, CASE WHEN q.state IN ('new', 'loading') THEN q.tier END, q.added DESC
      LIMIT 150`).toArray();
    return { hourUtc: PRELOAD_HOUR, today: today ? { on: today.active === 1, start: today.start, listMade: today.found === 1 } : null,
      forced, states, queue, onWhenUnder: STEAM_DAILY_CALLS * PRELOAD_BELOW };
  }

  /** Take a profile out of the preload. */
  preloadRemove(steamid) {
    this.sql.exec("DELETE FROM preload WHERE steamid = ?", steamid);
  }

  /** Today's preload on ("on") or off ("off") whatever the rule says, or back to the rule ("auto"). */
  preloadTonight(day, how, total) {
    if (how === "auto") {
      this.sql.exec("DELETE FROM settings WHERE key = ?", `preload/${day}`);
      // Before the hour: no decision yet (the hour makes it, from the calls then); after: the rule, from the calls at the hour.
      if (new Date().getUTCHours() < PRELOAD_HOUR) this.sql.exec("DELETE FROM preload_days WHERE day = ? AND found = 0", day);
      else this.sql.exec("UPDATE preload_days SET active = CASE WHEN start < ? THEN 1 ELSE 0 END WHERE day = ?", STEAM_DAILY_CALLS * PRELOAD_BELOW, day);
      return;
    }
    const on = how === "on" ? 1 : 0;
    this.sql.exec("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)", `preload/${day}`, how === "on" ? "on" : "off");
    this.sql.exec(`INSERT INTO preload_days (day, start, active, found) VALUES (?, ?, ?, 0)
      ON CONFLICT (day) DO UPDATE SET active = excluded.active`, day, total, on);
  }

  steamCallsToday(day) {
    return this.sql.exec("SELECT calls FROM steam_calls WHERE day = ?", day).toArray()[0]?.calls ?? 0;
  }

  /**
   * A player's points per game ({ appid: points }) as counted under today's SCORE_RULES, and whether
   * every game of their library has points ({ games: {}, complete: false } when none).
   */
  gamePoints(steamid) {
    const row = this.sql.exec("SELECT rules, games, complete FROM points WHERE steamid = ?", steamid).toArray()[0];
    return row && row.rules === SCORE_RULES
      ? { games: JSON.parse(row.games), complete: row.complete === 1 }
      : { games: {}, complete: false };
  }

  savePoints(steamid, games, complete) {
    this.sql.exec(`INSERT INTO points (steamid, rules, games, complete) VALUES (?, ?, ?, ?)
      ON CONFLICT (steamid) DO UPDATE SET rules = excluded.rules, games = excluded.games, complete = excluded.complete`,
      steamid, SCORE_RULES, JSON.stringify(games), complete ? 1 : 0);
  }

  /** A browser's cheevos (/feats): kept once each, never taken back. What was new: { first: a hunter not counted yet, ids }. */
  noteFeats(hunter, ids) {
    const now = Math.floor(Date.now() / 1000);
    // Browsers not heard from in FEAT_HUNTER_DAYS: out of the counts.
    const stale = now - FEAT_HUNTER_DAYS * 86400;
    this.sql.exec("DELETE FROM feat_holders WHERE hunter IN (SELECT hunter FROM feat_hunters WHERE seen < ?)", stale);
    this.sql.exec("DELETE FROM feat_hunters WHERE seen < ?", stale);
    const first = !this.knownHunter(hunter);
    const had = new Set(this.sql.exec("SELECT feat FROM feat_holders WHERE hunter = ?", hunter).toArray().map((row) => row.feat));
    this.sql.exec(`INSERT INTO feat_hunters (hunter, seen) VALUES (?, ?)
      ON CONFLICT (hunter) DO UPDATE SET seen = excluded.seen`, hunter, now);
    const added = [...new Set(ids)].filter((id) => !had.has(id));
    for (const id of added) this.sql.exec("INSERT OR IGNORE INTO feat_holders (hunter, feat) VALUES (?, ?)", hunter, id);
    // The home page's latest cheevo: one just unlocked (a browser's first report brings everything it ever had: not that).
    if (!first && added.length) this.setSetting("feat-latest", { id: added[added.length - 1], at: now });
    return { first, ids: added };
  }

  /**
   * For Cheevio profiles (social.js): each player's Hunt Score (and with `withRank`, place) and the games they
   * perfected lately (the weekly gains: since those were kept), newest first. Hidden players: nothing.
   */
  socialFacts(steamids, withRank = false) {
    const out = {};
    for (const steamid of [...new Set(steamids)].slice(0, 200)) {
      if (!/^7656\d{13}$/.test(steamid) || this.sql.exec("SELECT 1 FROM hidden WHERE steamid = ?", steamid).toArray().length) continue;
      const row = this.sql.exec(`SELECT name, avatar, level, country, score FROM players WHERE steamid = ? AND rules = ?`,
        steamid, SCORE_RULES).toArray()[0];
      const rank = withRank && row?.score != null && !this.veiled(steamid)
        ? this.sql.exec(`SELECT COUNT(*) AS n FROM players WHERE rules = ? AND score > ? AND ${SHOWN}`, SCORE_RULES, row.score).toArray()[0].n + 1 : null;
      const perfects = this.sql.exec(`SELECT appid, MAX(last) AS at FROM gains WHERE steamid = ? AND perfect = 1
        GROUP BY appid ORDER BY at DESC LIMIT 12`, steamid).toArray();
      out[steamid] = { name: row?.name ?? "", avatar: row?.avatar ?? "", level: row?.level ?? null, country: row?.country ?? "",
        score: row?.score ?? null, rank, perfects };
    }
    return out;
  }

  /** A shared link's preview: { name, avatar }, or null for a player who isn't on the boards others see (hidden, veiled, not counted). */
  shareCard(steamid) {
    return this.sql.exec(`SELECT name, avatar FROM players WHERE steamid = ? AND rules = ? AND score IS NOT NULL
      AND ${SHOWN} AND steamid NOT IN (SELECT steamid FROM hidden)`, steamid, SCORE_RULES).toArray()[0] ?? null;
  }

  /** The hunters who finished one game first (the /fastest endpoint): [{ steamid, name, avatar, at }] (at: when
   *  they finished, unix seconds), the earliest first. Hidden and veiled players are left out, as on the boards. */
  fastest(appid) {
    return this.sql.exec(`SELECT p.steamid, p.name, p.avatar, g.at FROM finishes g
      JOIN players p ON p.steamid = g.steamid
      WHERE g.appid = ? AND p.rules = ? AND p.score > 0 AND p.${SHOWN}
        AND p.steamid NOT IN (SELECT steamid FROM hidden)
      ORDER BY g.at ASC LIMIT 10`, appid, SCORE_RULES).toArray();
  }

  /** One cheevo of a hunter's out of the counts (the owner took it: accounts.js, adminCheevo). */
  dropFeat(hunter, id) {
    this.sql.exec("DELETE FROM feat_holders WHERE hunter = ? AND feat = ?", hunter, id);
  }

  /** A hunter's cheevos out of the counts: a deleted account's, or a browser's now counted under its account. */
  dropHunter(hunter) {
    this.sql.exec("DELETE FROM feat_holders WHERE hunter = ?", hunter);
    this.sql.exec("DELETE FROM feat_hunters WHERE hunter = ?", hunter);
  }

  /** Whether this browser's id said what it has before (a known one isn't a new one: DailyCounter.newHunter). */
  knownHunter(hunter) {
    return this.sql.exec("SELECT 1 FROM feat_hunters WHERE hunter = ?", hunter).toArray().length > 0;
  }

  /** How many browsers have each cheevo, and how many said at all (within FEAT_HUNTER_DAYS): { hunters, counts: { id: n } }. */
  featCounts() {
    const since = Math.floor(Date.now() / 1000) - FEAT_HUNTER_DAYS * 86400;
    const hunters = this.sql.exec("SELECT COUNT(*) AS n FROM feat_hunters WHERE seen >= ?", since).toArray()[0]?.n ?? 0;
    const counts = Object.fromEntries(this.sql.exec(`SELECT feat, COUNT(*) AS n FROM feat_holders
      WHERE hunter IN (SELECT hunter FROM feat_hunters WHERE seen >= ?) GROUP BY feat`, since).toArray()
      .map((row) => [row.feat, FEAT_IDS.has(row.feat) ? row.n : 0]).filter(([, n]) => n > 0));
    return { hunters, counts };
  }

  /** The score is the sum of every game's latest points. */
  setScore(steamid, games) {
    const values = Object.values(games);
    this.sql.exec("UPDATE players SET score = ?, games = ?, counted = ?, rules = ? WHERE steamid = ?",
      values.reduce((sum, points) => sum + points, 0), values.length, Math.floor(Date.now() / 1000), SCORE_RULES, steamid);
  }

  /**
   * A player was looked up: count the games never scored (a game's points are kept, and updated
   * whenever /progress answers for it). Their last score stays until every game has points.
   * `unplayed`: the never-played ones, 0 points until an answer says otherwise: the preload and the loading queue
   * don't ask about those, so a count that waited for them never ended.
   */
  expect(steamid, { name, avatar, level, country = "", appids, unplayed = [] }) {
    const now = Math.floor(Date.now() / 1000);
    // Someone who asked to be left off: nothing about them is kept.
    if (this.sql.exec("SELECT 1 FROM hidden WHERE steamid = ?", steamid).toArray().length) return;
    this.sql.exec("DELETE FROM counting WHERE since < ?", now - TALLY_DAYS * 86400);   // abandoned counts
    this.sql.exec(`INSERT INTO players (steamid, name, avatar, level, country, added) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT (steamid) DO UPDATE SET name = excluded.name, avatar = excluded.avatar, level = excluded.level,
        country = excluded.country`,
      steamid, name, avatar, Number.isInteger(level) ? level : null, country || null, now);
    // The library as it is now: games no longer in it drop out of the score.
    const unique = [...new Set(appids)];
    const { games: kept, complete } = this.gamePoints(steamid);
    const games = Object.fromEntries(unique.filter((appid) => appid in kept).map((appid) => [appid, kept[appid]]));
    const dropped = Object.keys(games).length !== Object.keys(kept).length;
    const zeros = unplayed.filter((appid) => !(appid in games));
    for (const appid of zeros) games[appid] = 0;
    const pending = unique.filter((appid) => !(appid in games));
    if (dropped || zeros.length || complete !== !pending.length) this.savePoints(steamid, games, !pending.length);
    if (!pending.length) {
      // Every game has points already: the score now; /progress answers update it as they come.
      this.sql.exec("DELETE FROM counting WHERE steamid = ?", steamid);
      this.setScore(steamid, games);
      return;
    }
    this.sql.exec(`INSERT INTO counting (steamid, pending, total, games, since) VALUES (?, ?, 0, ?, ?)
      ON CONFLICT (steamid) DO UPDATE SET pending = excluded.pending, games = excluded.games`,
      steamid, JSON.stringify(pending), unique.length, now);
  }

  /**
   * Some of a player's games were answered: keep their points, and update the score once every game
   * has points (at once, when none is still to come).
   */
  tally(steamid, answered) {
    // Only players looked up (expect), and never one taken off.
    const player = this.sql.exec("SELECT score, rules FROM players WHERE steamid = ?", steamid).toArray()[0];
    if (!player) return;
    const { games, complete } = this.gamePoints(steamid);
    let changed = false;
    for (const { appid, points } of answered) {
      if (games[appid] === points) continue;
      games[appid] = points;
      changed = true;
    }
    const row = this.sql.exec("SELECT pending FROM counting WHERE steamid = ?", steamid).toArray()[0];
    // No count under way and not every game has points (a count dropped unfinished): keep the points,
    // and the score waits for the next lookup to count the rest.
    if (!row && !complete) {
      if (changed) this.savePoints(steamid, games, false);
      return;
    }
    const pending = new Set(row ? JSON.parse(row.pending) : []);
    let less = false;
    for (const { appid } of answered) less = pending.delete(appid) || less;
    if (pending.size) {
      if (changed) this.savePoints(steamid, games, false);
      if (less) this.sql.exec("UPDATE counting SET pending = ? WHERE steamid = ?", JSON.stringify([...pending]), steamid);
      return;
    }
    if (changed || !complete) this.savePoints(steamid, games, true);
    if (row) this.sql.exec("DELETE FROM counting WHERE steamid = ?", steamid);
    // Every game has points: the score, when it changed (or was never counted under these rules).
    if (changed || row || player.score === null || player.rules !== SCORE_RULES) this.setScore(steamid, games);
  }

  /** Off the scoreboard while their games aren't public: no score, until a lookup counts them again (expect). */
  unrank(steamid) {
    this.sql.exec("DELETE FROM counting WHERE steamid = ?", steamid);
    this.sql.exec("UPDATE players SET score = NULL WHERE steamid = ?", steamid);
  }

  /** Off the scoreboard for good, with everything kept about them deleted (or back on, when `hide` is false). */
  hide(steamid, hide, why = "") {
    if (!hide) return void this.sql.exec("DELETE FROM hidden WHERE steamid = ?", steamid);
    this.sql.exec("INSERT OR IGNORE INTO hidden (steamid, at) VALUES (?, ?)", steamid, Math.floor(Date.now() / 1000));
    if (why) this.sql.exec("UPDATE hidden SET why = ? WHERE steamid = ?", why, steamid);
    this.sql.exec("DELETE FROM veiled WHERE steamid = ?", steamid);
    this.sql.exec("DELETE FROM players WHERE steamid = ?", steamid);
    this.sql.exec("DELETE FROM counting WHERE steamid = ?", steamid);
    this.sql.exec("DELETE FROM points WHERE steamid = ?", steamid);
    this.sql.exec("DELETE FROM history WHERE steamid = ?", steamid);
    this.sql.exec("DELETE FROM gains WHERE steamid = ?", steamid);
    this.sql.exec("DELETE FROM hours WHERE steamid = ?", steamid);
    this.sql.exec("DELETE FROM duels WHERE steamid = ? OR rival = ?", steamid, steamid);   // (the rival gets a new one)
    for (const table of ["teams", "lucky"]) this.sql.exec(`DELETE FROM ${table} WHERE steamid = ?`, steamid);
    this.sql.exec("DELETE FROM finishes WHERE steamid = ?", steamid);
    this.sql.exec("DELETE FROM honours WHERE steamid = ?", steamid);
    this.sql.exec("DELETE FROM expeditions WHERE steamid = ?", steamid);
    this.sql.exec("DELETE FROM preload WHERE steamid = ?", steamid);
    this.before = null;   // (last week's places, kept for the day: worked out again without them)
  }

  /** Everyone the owner took off (hide), the newest first: [{ steamid, at, why }]. Their names aren't kept: the owner's page asks Steam. */
  hiddenList() {
    return this.sql.exec("SELECT steamid, at, why FROM hidden ORDER BY at IS NULL, at DESC, steamid LIMIT 500").toArray();
  }

  /**
   * A verified Cheevio account's own choice for its Steam profile (accounts.js: board-hide): `hide` true leaves it
   * off every board others see, false puts it back, null only asks. Nothing is deleted: it's still counted (score,
   * history, challenge weeks, rosettes), so back on it is where it would have been. → { hidden, who } (who: "self";
   * "owner" when the owner took it off with hide, which this can't undo; null when it's on the boards).
   */
  selfHide(steamid, hide) {
    if (this.sql.exec("SELECT 1 FROM hidden WHERE steamid = ?", steamid).toArray().length) return { hidden: true, who: "owner" };
    if (hide === true) this.sql.exec("INSERT OR IGNORE INTO veiled (steamid) VALUES (?)", steamid);
    if (hide === false) this.sql.exec("DELETE FROM veiled WHERE steamid = ?", steamid);
    if (hide !== null) this.before = null;   // (last week's places, kept for the day: worked out again)
    const veiled = this.veiled(steamid);
    return { hidden: veiled, who: veiled ? "self" : null };
  }

  /**
   * Where each of these players is, for the owner's friend loader (/vips/friends): { steamid: "board" (on the
   * scoreboard, also one who hid themselves), "counting" (a count under way), "queued" (in the preload, not yet
   * done), "hidden" (the owner took them off) }; nothing for the rest.
   */
  ownerStatus(ids) {
    const out = {};
    const json = JSON.stringify(ids);
    const mark = (sql, state) => {
      for (const row of this.sql.exec(sql, json)) out[row.steamid] ??= state;
    };
    mark("SELECT steamid FROM hidden WHERE steamid IN (SELECT value FROM json_each(?))", "hidden");
    mark(`SELECT steamid FROM players WHERE steamid IN (SELECT value FROM json_each(?)) AND rules = '${SCORE_RULES}' AND score > 0`, "board");
    mark("SELECT steamid FROM counting WHERE steamid IN (SELECT value FROM json_each(?))", "counting");
    mark("SELECT steamid FROM preload WHERE steamid IN (SELECT value FROM json_each(?)) AND state IN ('new', 'loading')", "queued");
    return out;
  }

  /** The game counts already known for these players (the scoreboard's, a count's, the preload's): { steamid: games }. */
  ownerSizes(ids) {
    const out = {};
    const json = JSON.stringify(ids);
    for (const sql of ["SELECT steamid, games FROM players WHERE steamid IN (SELECT value FROM json_each(?)) AND games IS NOT NULL",
      "SELECT steamid, games FROM counting WHERE steamid IN (SELECT value FROM json_each(?)) AND games IS NOT NULL",
      "SELECT steamid, size AS games FROM preload WHERE steamid IN (SELECT value FROM json_each(?)) AND size IS NOT NULL"]) {
      for (const row of this.sql.exec(sql, json)) out[row.steamid] ??= row.games;
    }
    return out;
  }

  /** Which of these players are on the scoreboard (and not hidden there): [{ steamid, name, avatar }] (/friend-games). */
  friendsOnBoard(ids) {
    return this.sql.exec(`SELECT steamid, name, avatar FROM players WHERE steamid IN (SELECT value FROM json_each(?))
      AND rules = ? AND score > 0 AND ${SHOWN} AND steamid NOT IN (SELECT steamid FROM hidden)`, JSON.stringify(ids), SCORE_RULES).toArray();
  }

  /** Whether this player hid themselves (selfHide). */
  veiled(steamid) {
    return this.sql.exec("SELECT 1 FROM veiled WHERE steamid = ?", steamid).toArray().length > 0;
  }

  /**
   * One player's place: their row and `rank` (1 + how many score higher), with up to NEIGHBOURS
   * players just above and below (`above`, `below`, each with its rank), or null when they have no
   * score yet (never looked up, still counting, or taken off).
   */
  standing(steamid, country = "") {
    const columns = "steamid, name, avatar, level, country, score, games, counted";
    // With a country: the place among that country's players (null when the player isn't one of them).
    const where = country ? `rules = ? AND country = ? AND ${SHOWN}` : `rules = ? AND ${SHOWN}`;
    const args = country ? [SCORE_RULES, country] : [SCORE_RULES];
    const row = this.sql.exec(`SELECT ${columns} FROM players
      WHERE steamid = ? AND ${where} AND score > 0`, steamid, ...args).toArray()[0];
    if (!row) return null;
    // A place is 1 + how many score higher: the same score, the same place (as on the list and in the history).
    const rankOf = (score) => this.sql.exec(`SELECT COUNT(*) AS n FROM players WHERE ${where} AND score > ?`,
      ...args, score).toArray()[0].n + 1;
    const rank = rankOf(row.score);
    // Equal scores count as below (they don't push the rank down), as in the list's order.
    const above = this.sql.exec(`SELECT ${columns} FROM players WHERE ${where} AND score > ?
      ORDER BY score ASC LIMIT ?`, ...args, row.score, NEIGHBOURS).toArray().reverse()
      .map((item) => ({ ...item, rank: rankOf(item.score) }));
    const below = this.sql.exec(`SELECT ${columns} FROM players WHERE ${where} AND score <= ? AND steamid != ?
      ORDER BY score DESC LIMIT ?`, ...args, row.score, steamid, NEIGHBOURS).toArray()
      .map((item) => ({ ...item, rank: rankOf(item.score) }));
    const before = this.ranksBefore(country);
    const withMove = (item) => (before.has(item.steamid) ? { ...item, moved: before.get(item.steamid) - item.rank } : item);
    return { ...withMove({ ...row, rank }), above: above.map(withMove), below: below.map(withMove) };
  }

  /** The highest scores (counted with the current rules; nobody at 0: nothing to show), highest first; only one country's with `country`. */
  top(limit, country = "") {
    const columns = "steamid, name, avatar, level, country, score, games, counted";
    if (country) {
      return withMoves(this.sql.exec(`SELECT ${columns} FROM players WHERE rules = ? AND country = ? AND score > 0 AND ${SHOWN}
        ORDER BY score DESC LIMIT ?`, SCORE_RULES, country, limit).toArray(), this.ranksBefore(country));
    }
    return withMoves(this.sql.exec(`SELECT ${columns} FROM players
      WHERE rules = ? AND score > 0 AND ${SHOWN} ORDER BY score DESC LIMIT ?`, SCORE_RULES, limit).toArray(), this.ranksBefore());
  }

  /** The players among `steamids` with a score, highest first (at most 500). */
  among(steamids) {
    const ids = JSON.stringify(steamids);
    const before = this.sql.exec(`SELECT steamid, RANK() OVER (ORDER BY score DESC) AS rank FROM history
      WHERE day = ? AND steamid IN (SELECT value FROM json_each(?)) AND ${SHOWN}`, this.weekAgo(), ids).toArray();
    return withMoves(this.sql.exec(`SELECT steamid, name, avatar, level, country, score, games, counted FROM players
      WHERE steamid IN (SELECT value FROM json_each(?)) AND rules = ? AND score > 0 AND ${SHOWN}
      ORDER BY score DESC LIMIT 500`, ids, SCORE_RULES).toArray(), new Map(before.map((row) => [row.steamid, row.rank])));
  }

  /** How many players are on the scoreboard, and when the last was counted: { players, latest } (for sylent.eu). */
  /** How big the counted players' libraries are: { players, split: [<300, 300–999, 1,000–2,499, 2,500+], median }. */
  librarySplit() {
    const row = this.sql.exec(`SELECT COUNT(*) AS players,
        SUM(games < 300) AS a, SUM(games >= 300 AND games < 1000) AS b,
        SUM(games >= 1000 AND games < ?) AS c, SUM(games >= ?) AS d
      FROM players WHERE rules = ? AND score > 0 AND games IS NOT NULL`, EXPEDITION_LIBRARY, EXPEDITION_LIBRARY, SCORE_RULES).one();
    const median = row.players
      ? this.sql.exec(`SELECT games FROM players WHERE rules = ? AND score > 0 AND games IS NOT NULL
          ORDER BY games LIMIT 1 OFFSET ?`, SCORE_RULES, Math.floor(row.players / 2)).toArray()[0]?.games ?? 0
      : 0;
    return { players: row.players, split: [row.a ?? 0, row.b ?? 0, row.c ?? 0, row.d ?? 0], median };
  }

  /**
   * The home page's shared facts: how many players are on the scoreboard and the games they have counted
   * between them, and the latest game someone on it perfected (this week or last: { steamid, name, avatar,
   * appid, at }), or null.
   */
  homeFacts(weekKey, verified) {
    const { players, games } = this.sql.exec(`SELECT COUNT(*) AS players, COALESCE(SUM(games), 0) AS games FROM players
      WHERE rules = ? AND score > 0 AND ${SHOWN}`, SCORE_RULES).one();
    const lastWeek = new Date(Date.parse(weekKey) - 7 * DAY * 1000).toISOString().slice(0, 10);
    const latest = this.sql.exec(`SELECT g.steamid, g.appid, g.last AS at, p.name, p.avatar FROM gains g
      JOIN players p ON p.steamid = g.steamid WHERE g.week IN (?, ?) AND g.perfect = 1 AND p.rules = ? AND p.score > 0 AND p.${SHOWN}
      ORDER BY g.last DESC LIMIT 1`, weekKey, lastWeek, SCORE_RULES).toArray()[0] ?? null;
    // "Live on Cheevio": the rest of the home page's facts (see liveFacts).
    return { players, games, latest, together: verified ? this.togetherFacts(weekKey, verified) : null, ...this.liveFacts(weekKey) };
  }

  /** A small setting (a JSON value) by key, or null. */
  setting(key) {
    const row = this.sql.exec("SELECT value FROM settings WHERE key = ?", key).toArray()[0];
    try { return row ? JSON.parse(row.value) : null; } catch { return null; }
  }

  setSetting(key, value) {
    this.sql.exec("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)", key, JSON.stringify(value));
  }

  /**
   * The home page's "Live on Cheevio", from the scoreboard (players who hid themselves left out):
   *   newest   the profile that came on the scoreboard last { steamid, name, avatar, at }
   *   climber  the most Hunt Score gained today (since the day's history) { steamid, name, avatar, gain }
   *   rarest   this week's rarest unlock { steamid, name, appid, points, at } (its points: how rare; not which one)
   *   hunted   this week's most hunted game { appid, hunters, unlocks }
   *   winner   the last challenge winner kept (honours) { week, steamid, name, avatar, points }
   *   group    the Steam group's newest member { steamid, at, name?, avatar? } (name: when on the scoreboard)
   *   feat     the latest cheevo unlocked { id, at }
   * Each null when there's none.
   */
  liveFacts(weekKey) {
    const one = (query, ...values) => this.sql.exec(query, ...values).toArray()[0] ?? null;
    const on = `p.rules = ${SCORE_RULES} AND p.score > 0 AND p.${SHOWN}`;
    const newest = one(`SELECT p.steamid, p.name, p.avatar, p.added AS at FROM players p WHERE p.added IS NOT NULL AND ${on}
      ORDER BY p.added DESC LIMIT 1`);
    const climber = one(`SELECT p.steamid, p.name, p.avatar, p.score - h.score AS gain FROM players p
      JOIN history h ON h.steamid = p.steamid AND h.day = ? WHERE ${on} AND p.score > h.score ORDER BY gain DESC LIMIT 1`, utcToday());
    const rarest = one(`SELECT g.steamid, p.name, g.appid, g.best AS points, g.last AS at FROM gains g JOIN players p ON p.steamid = g.steamid
      WHERE g.week = ? AND g.best > 0 AND ${on} ORDER BY g.best DESC, g.last DESC LIMIT 1`, weekKey);
    const hunted = one(`SELECT g.appid, COUNT(*) AS hunters, SUM(g.unlocks) AS unlocks FROM gains g JOIN players p ON p.steamid = g.steamid
      WHERE g.week = ? AND g.unlocks > 0 AND ${on} GROUP BY g.appid ORDER BY hunters DESC, unlocks DESC LIMIT 1`, weekKey);
    const winner = one(`SELECT h.week, h.steamid, h.points, p.name, p.avatar FROM honours h JOIN players p ON p.steamid = h.steamid
      WHERE h.place = 1 AND p.${SHOWN} ORDER BY h.week DESC LIMIT 1`);
    let group = this.setting("group-newest");
    // (hidden, by the owner or by themselves: no row until someone new joins)
    if (group?.steamid && !one("SELECT 1 FROM hidden WHERE steamid = ? UNION SELECT 1 FROM veiled WHERE steamid = ?", group.steamid, group.steamid)) {
      const player = one("SELECT name, avatar FROM players WHERE steamid = ?", group.steamid);
      if (player) group = { ...group, name: player.name, avatar: player.avatar };
    } else group = null;
    const feat = this.setting("feat-latest");
    return { newest, climber, rarest, hunted, winner, group, feat: feat?.id ? feat : null };
  }

  /**
   * The shared goal this week, of the hunters with an account and a proven Steam profile (`verified`: their Steam IDs):
   * { unlocks, hunters, goal, most }. Only `most` unlocks a hunter count (TOGETHER_MOST: some games
   * give thousands for nothing, and one player would fill it alone). The goal: a tenth more than all unlocked the week before
   * (TOGETHER_LEAST at least), worked out once a week and kept, so it doesn't move while they're at it.
   */
  togetherFacts(weekKey, verified) {
    const all = (week) => this.sql.exec(`SELECT COALESCE(SUM(MIN(n, ${TOGETHER_MOST})), 0) AS unlocks, COUNT(*) AS hunters FROM (SELECT SUM(g.unlocks) AS n FROM gains g
      JOIN players p ON p.steamid = g.steamid WHERE g.week = ? AND g.unlocks > 0 AND p.rules = ${SCORE_RULES} AND p.score > 0 AND p.${SHOWN}
      AND g.steamid IN (SELECT value FROM json_each(?)) GROUP BY g.steamid)`, week, JSON.stringify(verified)).one();
    let kept = this.setting("together");
    if (kept?.week !== weekKey || kept.most !== TOGETHER_MOST || kept.least !== TOGETHER_LEAST) {
      const before = all(new Date(Date.parse(weekKey) - 7 * DAY * 1000).toISOString().slice(0, 10)).unlocks;
      kept = { week: weekKey, most: TOGETHER_MOST, least: TOGETHER_LEAST, goal: Math.max(TOGETHER_LEAST, Math.ceil(before * 1.1 / 50) * 50) };
      this.setSetting("together", kept);
    }
    return { ...all(weekKey), goal: kept.goal, most: TOGETHER_MOST };
  }

  /** Hunt Scores now for these profiles ({ steamid: score }, the ones on the scoreboard), and `me`'s { score, rank, week: its unlocks in that week, as the shared goal counts them }. */
  homeScores(ids, me, weekKey) {
    const scores = {};
    for (const steamid of ids) {
      const row = this.sql.exec("SELECT score FROM players WHERE steamid = ? AND rules = ? AND score > 0", steamid, SCORE_RULES).toArray()[0];
      if (row) scores[steamid] = row.score;
    }
    const row = me && !this.veiled(me) ? this.sql.exec("SELECT score FROM players WHERE steamid = ? AND rules = ? AND score > 0", me, SCORE_RULES).toArray()[0] : null;
    const rank = row ? this.sql.exec(`SELECT COUNT(*) AS n FROM players WHERE rules = ? AND score > ? AND ${SHOWN}`, SCORE_RULES, row.score).one().n + 1 : 0;
    const week = row ? this.sql.exec("SELECT COALESCE(SUM(unlocks), 0) AS n FROM gains WHERE week = ? AND steamid = ?", weekKey, me).one().n : 0;
    return { scores, me: row ? { score: row.score, rank, week: Math.min(week, TOGETHER_MOST) } : null };
  }

  total() {
    return { ...this.sql.exec(`SELECT COUNT(*) AS players, MAX(counted) AS latest FROM players WHERE rules = ? AND score > 0 AND ${SHOWN}`,
      SCORE_RULES).one(), since: this.weekAgo() };
  }

  /** The countries on the scoreboard, most players first: [{ code, players }]. */
  countries() {
    return this.sql.exec(`SELECT country AS code, COUNT(*) AS players FROM players
      WHERE rules = ? AND score > 0 AND country IS NOT NULL AND country != '' AND ${SHOWN}
      GROUP BY country ORDER BY players DESC, country`, SCORE_RULES).toArray();
  }
}

// --- Hunt Score history (/history) ------------------------------------------------------------------

const HISTORY_DAYS = 400;         // days of history kept per player

async function history(url, env, ctx, cors) {
  const steamid = String(url.searchParams.get("steamid") ?? "");
  if (!/^7656\d{13}$/.test(steamid)) return reply({ error: "No Steam account in the request." }, 400, cors);
  if (!env.SCOREBOARD) return reply({ error: "The scoreboard isn't set up yet." }, 502, cors);
  const answer = await cached(ctx, `history/${SCORE_RULES}/${steamid}`,
    () => env.SCOREBOARD.get(env.SCOREBOARD.idFromName("global")).history(steamid), 600);
  // The weekly challenge's honours (crown, medals), for the profile's header.
  const honours = withHonours({ steamid }, await honoursMap(env, ctx));
  // Medals: null (all three empty) only for the group's members, who can enter the challenge; others get none
  // unless they won some (and left the group since).
  const member = !honours.medals && (await groupIds(env, ctx).catch(() => null))?.ids.includes(steamid);
  return reply({ ...answer, champion: honours.champion ?? false, championFor: honours.championFor ?? "",
    ...(honours.medals ? { medals: honours.medals } : member ? { medals: null } : {}) }, 200, { ...cors, "Cache-Control": "no-store" });
}

// --- Expeditions overnight (see NIGHT_ACTIVE_DAYS), and the loading queue (see queueCap) ---------------

const expeditionNoted = new Map();   // steamid → when this copy last noted it active (a few writes, not one a request)

/** Note a profile as loading just now, with its library's size (at most every 10 minutes from one copy). */
function noteExpedition(env, ctx, steamid, size = null) {
  const now = Date.now();
  if (now - (expeditionNoted.get(steamid) ?? 0) < 10 * 60 * 1000) return;
  if (expeditionNoted.size > 5000) expeditionNoted.clear();
  expeditionNoted.set(steamid, now);
  ctx.waitUntil(board(env, (it) => it.expeditionSeen(steamid, now, size || null)));
}

/**
 * The overnight stretch: in the quiet hours, a portion of each active expedition's games not charted
 * yet, through /progress as a visit would ask (the same limits; its points go to the scoreboard the
 * same way). A player whose stretch is used up rests till the next night; one with nothing left is done.
 * Returns how many players it ran (their slots aren't the loading queue's this run).
 */
async function nightExpeditions(env, ctx) {
  if (!env.ACHIEVEMENTS || !env.SCOREBOARD || new Date().getUTCHours() >= NIGHT_HOURS) return 0;
  const day = utcToday();
  const players = await board(env, (it) => it.activeExpeditions(Date.now() - NIGHT_ACTIVE_DAYS * DAY * 1000, day, NIGHT_PLAYERS, "big"));
  if (!players?.length) return 0;
  // The site's calls today, so BIG_GUARD holds here too (this copy may not have counted any yet).
  await seedSteamCalls(env, day);
  let ran = 0;
  for (const steamid of players) {
    let result;
    try {
      result = await chartPlayer(env, ctx, steamid, { cap: null, games: NIGHT_GAMES, unplayed: true });
    } catch (error) {
      // Steam paused (an outage, or it refuses the key): stop for tonight; the next run tries again.
      console.warn("night expedition:", String(error));
      flushSteamCalls(env, ctx);   // the calls made so far still count
      return NIGHT_PLAYERS;        // nothing for the loading queue this run either
    }
    ran++;
    if (result.done) await achievementStore(env, steamid).addNight(day, result.done);
    await board(env, (it) => it.expeditionNight(steamid, day, result.none ? "done" : result.rest ? "rest" : "ran"));
    if (result.stop) {
      flushSteamCalls(env, ctx);
      return NIGHT_PLAYERS;        // the site's budget is used up: the queue would stop at once
    }
  }
  flushSteamCalls(env, ctx);
  return ran;
}

/**
 * The loading queue: every scheduled run, a portion of the games not loaded yet of up to `slots`
 * profiles under EXPEDITION_LIBRARY opened lately, through /progress as a visit would ask (the same
 * limits; its points go to the scoreboard the same way), within the day's spare budget (queueCap). A
 * player whose share is used up rests till the next day; one with nothing left is done (until opened again).
 */
async function loadingQueue(env, ctx, slots) {
  if (slots <= 0 || !env.ACHIEVEMENTS || !env.SCOREBOARD) return;
  const day = utcToday();
  // The site's calls today, so the caps hold here too (this copy may not have counted any yet).
  const total = await seedSteamCalls(env, day);
  if (!Number.isFinite(total)) return;   // unknown: no spending blind
  // The end-of-day preload has its hour to itself when it's on (it runs the queue first).
  if (new Date().getUTCHours() === PRELOAD_HOUR && (await board(env, (it) => it.preloadDay(day, total)))?.on) return;
  const cap = queueCap();
  if (steamCallsKnown() >= cap) return;   // no spare budget yet: visitors first
  const players = await board(env, (it) => it.activeExpeditions(Date.now() - NIGHT_ACTIVE_DAYS * DAY * 1000, day, slots, "small"));
  if (!players?.length) return;
  for (const steamid of players) {
    let result;
    try {
      result = await chartPlayer(env, ctx, steamid, { cap, games: NIGHT_GAMES, unplayed: true });
    } catch (error) {
      // Steam paused (an outage, or it refuses the key): stop this run; the next one tries again.
      console.warn("loading queue:", String(error));
      break;
    }
    await board(env, (it) => it.expeditionNight(steamid, day, result.none ? "done" : result.rest ? "rest" : "ran"));
    if (result.stop) break;
  }
  flushSteamCalls(env, ctx);   // the calls made still count
}

/** The site's calls today (from the Scoreboard), into this copy's count; null when unknown. */
async function seedSteamCalls(env, day = utcToday()) {
  const total = await board(env, (it) => it.steamCallsToday(day));
  if (!Number.isFinite(total)) return null;
  if (steamCalls.day !== day) Object.assign(steamCalls, { day, pending: 0, total: 0, flushedAt: 0, kinds: {}, players: {} });
  steamCalls.total = Math.max(steamCalls.total, total);
  return total;
}

/**
 * Load up to `games` of a player's games not loaded yet, through /progress as a visit would ask (see
 * progress's night, cap, bigGuard and quiet). { none } when nothing was left; else { done: games
 * answered, rest: this player's own share for today is used up, stop: the budget (`cap`, or the
 * site's) is used up or Steam pushed back, so the whole run stops }. Throws while Steam is paused.
 * `unplayed`: with nothing left, the slower check of never-played games instead (see UNPLAYED_AGAIN_DAYS),
 * one portion a day: { done: 0, rest: true }.
 */
async function chartPlayer(env, ctx, steamid, { cap, bigGuard = BIG_GUARD, quiet = false, unplayed = false, games }) {
  const store = achievementStore(env, steamid);
  let todo = await store.uncharted(games);
  const checking = unplayed && !todo.length;
  if (checking) todo = await store.unchecked(games);
  if (!todo.length) return { none: true, done: 0 };
  let done = 0;
  let rest = false;
  let stop = false;
  for (let i = 0; i < todo.length && !rest && !stop; i += BATCH) {
    const batch = todo.slice(i, i + BATCH);
    const url = new URL(`https://cheevio.night/progress?${new URLSearchParams({ steamid, appids: batch.join(",") })}`);
    const response = await progress(url, env, ctx, {}, { night: true, cap, bigGuard, quiet, unplayed: checking });
    const answer = await response.json().catch(() => null);
    if (checking && answer?.games?.length) await store.noteChecked(answer.games.map((game) => game.appid));
    done += answer?.games?.length ?? 0;
    if (!response.ok || answer?.busy) {
      if (answer?.why === "queue" || answer?.why === "site") stop = true;
      else rest = true;   // the expedition's stretch, or the big-library share
    }
    // Steam said "slow down" (429) even once: stop before the key gets paused for visitors too.
    if (steamHealth.keyErrors.length) stop = true;
  }
  return checking ? { done: 0, rest: true, stop } : { done, rest, stop };
}

// --- The end-of-day preload (since 2026-12-13) --------------------------------------------------------
// Steam's daily allowance starts again at midnight UTC, and what's left of it then is lost. When the
// day has used less than PRELOAD_BELOW of it by PRELOAD_HOUR (the last hour but one), up to PRELOAD_EXTRA more
// goes on loading profiles, past BIG_GUARD and the queue's pacing (never past STEAM_GUARD): first the
// loading queue's profiles (opened, not fully loaded), then profiles nobody opened yet, so they open
// fast the day they do: Cheevio's Steam group members, then the owner's Steam friends, then the friends
// of people who opened Cheevio lately (PRELOAD_FRIENDS_OF of them a day). Only public profiles of up to
// PRELOAD_MAX_LIBRARY games: every run first checks that everyone may see the games (preloadCheck; the owner's
// friends' friends-only ones can't be). And only active hunters (activeHunter), but for the owner's own picks (tier 0). A preloaded profile goes on the scoreboard once all its games are counted
// (since 2026-12-16; before, only when its owner opened it), but not the weekly challenge (quiet). The burst: a cron every minute of that hour (wrangler.toml)
// starts PRELOAD_RUNS runs at once, each its own invocation (the SELF service binding: an invocation may
// only use the Cache API about 1,000 times, ~5 a game), PRELOAD_RUN_GAMES games each.
const PRELOAD_HOUR = 22;
const PRELOAD_CRON = "* 22 * * *";       // keep in step with wrangler.toml and PRELOAD_HOUR
const PRELOAD_BELOW = 0.2;
const PRELOAD_EXTRA = 0.7;
const PRELOAD_MAX_LIBRARY = 1000;
const PRELOAD_RUNS = 8;
const PRELOAD_RUN_GAMES = 150;           // 8 runs × 150 games × 60 minutes: up to ~72,000 calls in the hour
const PRELOAD_FRIENDS_OF = 50;
const PRELOAD_KEEP_DAYS = 30;            // a preloaded profile isn't preloaded again for this long
// An active hunter, for the preload only (the owner's rules; the page tells them too: js/app.js, makePreloadAdmin).
const HUNTER_PLAYED_DAYS = 30;           // played something this lately
const HUNTER_MINUTES = 10 * 60;          // in all, in games with achievements
const HUNTER_LEVEL = 10;                 // Steam level
const HUNTER_UNLOCKS = 100;

/** The minute's preload: decide whether today has one (once, at the hour's first run), then start the runs. */
async function preloadHour(env, ctx) {
  if (!env.ACHIEVEMENTS || !env.SCOREBOARD || new Date().getUTCHours() !== PRELOAD_HOUR) return;
  const day = utcToday();
  const total = await seedSteamCalls(env, day);
  if (!Number.isFinite(total)) return;
  const today = await board(env, (it) => it.preloadDay(day, total));
  if (!today?.on) return;
  const cap = Math.min(today.start + STEAM_DAILY_CALLS * PRELOAD_EXTRA, STEAM_GUARD);
  if (total >= cap) return;
  if (!today.found) await findPreloads(env, ctx, day);
  // The loading queue's profiles first (people who opened Cheevio), then the preloads.
  const queued = await board(env, (it) => it.activeExpeditions(Date.now() - NIGHT_ACTIVE_DAYS * DAY * 1000, day, PRELOAD_RUNS)) ?? [];
  const fresh = queued.length < PRELOAD_RUNS ? await board(env, (it) => it.preloadNext(PRELOAD_RUNS - queued.length)) ?? [] : [];
  const jobs = [
    ...queued.map((steamid) => ({ steamid, kind: "queue" })),
    ...fresh.map(({ steamid, state, tier }) => ({ steamid, kind: state === "new" ? "new" : "preload", ...(tier === 0 ? { picked: "1" } : {}) })),
  ];
  const token = await internalToken(env);
  await Promise.allSettled(jobs.map((job) => {
    const params = new URLSearchParams({ ...job, cap: String(cap) });
    // Each run its own invocation; without the binding (not set up), in this one.
    if (!env.SELF) return preloadRun(params, env, ctx);
    return env.SELF.fetch(new Request(`https://cheevio.internal/internal/preload?${params}`, { headers: { "X-Cheevio-Internal": token } }));
  }));
}

/** Today's preload list: the group, the owner's friends, recent visitors' friends (see above). */
async function findPreloads(env, ctx, day) {
  const add = async (tier, find) => {
    try {
      const ids = await find();
      if (ids?.length) await board(env, (it) => it.preloadAdd(ids, tier));
    } catch (error) {
      if (error.outage || error.keyDown) throw error;
      console.warn("preload list:", String(error));
    }
  };
  await add(1, async () => (await groupIds(env, ctx)).ids);
  await add(2, async () => (await friendIds(OWNER_STEAMID, env, ctx)).ids);
  const visitors = await board(env, (it) => it.recentVisitors(Date.now() - NIGHT_ACTIVE_DAYS * DAY * 1000, PRELOAD_FRIENDS_OF)) ?? [];
  for (const steamid of visitors) await add(3, async () => (await friendIds(steamid, env, ctx)).ids);
  await board(env, (it) => it.preloadFound(day));
}

/** The header the preload's own runs carry: from the Steam key, so no one else can start one. */
let internalTokenMemo = null;
async function internalToken(env) {
  if (!internalTokenMemo) {
    const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`cheevio-preload/${env.STEAM_API_KEY}`));
    internalTokenMemo = [...new Uint8Array(hash)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  }
  return internalTokenMemo;
}

/**
 * A preloaded player, expected on the scoreboard (as /profile does for a visit): its points then count
 * as the runs load its games, and it's listed once all are in. `games`: its library, just checked (see
 * preloadCheck). Someone who asked to be left off stays off (expect). False when that failed.
 */
async function preloadExpect(env, ctx, steamid, games) {
  try {
    const summary = await playerSummary(steamid, env, ctx);
    if (!summary) return false;
    const level = await steamLevel(steamid, env, ctx);
    await board(env, (it) => it.expect(steamid, { name: summary.name, avatar: summary.avatar, level, country: summary.country ?? "",
      created: summary.created ?? 0, appids: games.map((item) => item.appid), unplayed: neverPlayedIn(games) }));
    return true;
  } catch (error) {
    if (error.outage || error.keyDown) throw error;
    console.warn("preload expect:", String(error));
    return false;
  }
}

const PRELOAD_CHECK_SECONDS = 3600;   // a preload checks a player once in the hour it runs
const preloadCheckKey = (steamid) => `preload-public/${steamid}`;

/**
 * Whether everyone may see this player's games, asked of Steam before a preload run loads any: { open: true,
 * games } (games: null when it was checked this hour already), { open: false } for a private profile, hidden or
 * friends-only games, or none; null when Steam can't say now (then it isn't loaded, and is asked again later).
 */
async function preloadCheck(env, ctx, steamid) {
  if (await cacheGet(preloadCheckKey(steamid))) return { open: true, games: null };
  const summary = await playerSummary(steamid, env, ctx);
  if (!summary?.public) return { open: false };
  const games = await listedGames(steamid, env);
  if (!games.length) return { open: false };
  const hidden = await friendsOnly(steamid, games, env, ctx);
  return hidden === null ? null : hidden ? { open: false } : { open: true, games };
}

/**
 * Whether a player is an active achievement hunter (HUNTER_*), from their `games` (listedGames): what costs no
 * call first, then their level, then their unlocks (one call for them all). null when Steam won't say their level
 * now; throws when Steam stumbles (either way they're asked again later).
 */
async function activeHunter(env, ctx, steamid, games) {
  const since = Date.now() / 1000 - HUNTER_PLAYED_DAYS * DAY;
  // (`recent` too: some profiles hide when they last played.)
  if (!games.some((item) => item.lastPlayed >= since || item.recent > 0)) return false;
  if (games.reduce((sum, item) => sum + item.playtime, 0) < HUNTER_MINUTES) return false;
  const level = await steamLevel(steamid, env, ctx);
  if (level === null) return null;
  if (level < HUNTER_LEVEL) return false;
  // shortcut: only their 100 most played games are counted, the call's address has no room for many more (400 over ~200)
  const most = games.filter((item) => item.playtime > 0).sort((a, b) => b.playtime - a.playtime).slice(0, 100);
  const data = await steam("IPlayerService/GetTopAchievementsForGames/v1", { key: env.STEAM_API_KEY, steamid, language: "english",
    max_achievements: 1000, ...Object.fromEntries(most.map((item, i) => [`appids[${i}]`, item.appid])) });
  return (data?.response?.games ?? []).reduce((sum, item) => sum + (item.achievements?.length ?? 0), 0) >= HUNTER_UNLOCKS;
}

/**
 * One preload run (its own invocation, from preloadHour): one player's next PRELOAD_RUN_GAMES games, once
 * their games turn out to be public (preloadCheck).
 * kind "queue": a profile someone opened (the loading queue's rules); "new": a preload not looked at
 * yet (small enough? an active hunter? its games listed); "preload": one under way. picked: the owner's own
 * pick, loaded active or not.
 */
async function preloadRun(params, env, ctx) {
  const steamid = params.get("steamid") ?? "";
  const kind = params.get("kind");
  const cap = Number(params.get("cap"));
  if (!/^7656\d{13}$/.test(steamid) || !Number.isFinite(cap)) return reply({ error: "bad run" }, 400, {});
  const day = utcToday();
  if (!Number.isFinite(await seedSteamCalls(env, day)) || steamCallsKnown() >= cap) return reply({ stop: true }, 200, {});
  try {
    const queue = kind === "queue";
    const check = await preloadCheck(env, ctx, steamid);
    if (!check) return reply({ later: true }, 200, {});
    if (!check.open) {
      // Not public (any more): nothing is loaded, and it's off the scoreboard, until a visit finds them public.
      await achievementStore(env, steamid).setOwned([]);
      await board(env, (it) => it.unrank(steamid));
      await board(env, (it) => (queue ? it.expeditionNight(steamid, day, "done") : it.preloadMark(steamid, "skip", 0)));
      return reply({ skipped: true }, 200, {});
    }
    if (check.games) {
      const { games } = check;
      if (!queue && games.length > PRELOAD_MAX_LIBRARY) {
        await board(env, (it) => it.preloadMark(steamid, "skip", games.length));
        return reply({ skipped: true }, 200, {});
      }
      if (!queue && params.get("picked") !== "1") {
        const active = await activeHunter(env, ctx, steamid, games);
        if (active === null) return reply({ later: true }, 200, {});
        if (!active) {
          await board(env, (it) => it.preloadMark(steamid, "skip", games.length));
          return reply({ skipped: true }, 200, {});
        }
      }
      await noteOwned(env, ctx, steamid, games);
      if (kind === "new") await board(env, (it) => it.preloadMark(steamid, "loading", games.length));
      if (queue || await preloadExpect(env, ctx, steamid, games)) await cachePut(preloadCheckKey(steamid), { open: true }, PRELOAD_CHECK_SECONDS);
    }
    const result = await chartPlayer(env, ctx, steamid, { cap, bigGuard: cap, quiet: !queue, games: PRELOAD_RUN_GAMES });
    if (queue) await board(env, (it) => it.expeditionNight(steamid, day, result.none ? "done" : result.rest ? "rest" : "ran"));
    else if (result.none) await board(env, (it) => it.preloadMark(steamid, "done"));
    return reply({ done: result.done ?? 0, stop: Boolean(result.stop) }, 200, {});
  } catch (error) {
    console.warn("preload:", String(error));
    return reply({ stop: true }, 200, {});
  } finally {
    flushSteamCalls(env, ctx);
  }
}

// --- The site's deploy status (/deploy) ---------------------------------------------------------------

const DEPLOY_REPO = "sylentxd/cheevio";   // keep in step with js/updating.js and .github/workflows/deploy.yml
const DEPLOY_WORKFLOW = "deploy.yml";
const DEPLOY_SECONDS = 10;                // GitHub is asked at most this often per data centre (with GITHUB_TOKEN)
const DEPLOY_SECONDS_NO_TOKEN = 90;       // without it: GitHub allows only 60 questions an hour

async function deployStatus(env, ctx, cors) {
  // GitHub refused lately: the last finished run meanwhile (never one under way, which would look stuck).
  const last = () => cacheGet("deploy/last").catch(() => null);
  const seconds = env.GITHUB_TOKEN ? DEPLOY_SECONDS : DEPLOY_SECONDS_NO_TOKEN;
  const asked = await cached(ctx, "deploy", async () => {
    const headers = { Accept: "application/vnd.github+json", "User-Agent": "cheevio-helper" };
    if (env.GITHUB_TOKEN) headers.Authorization = `Bearer ${env.GITHUB_TOKEN}`;
    const response = await fetch(
      `https://api.github.com/repos/${DEPLOY_REPO}/actions/workflows/${DEPLOY_WORKFLOW}/runs?per_page=1`, { headers });
    if (!response.ok) return { refused: true };   // (kept too: asking again at once would only be refused again)
    const latest = (await response.json())?.workflow_runs?.[0];
    return latest
      ? { id: latest.id, status: latest.status, conclusion: latest.conclusion, started: latest.run_started_at || latest.created_at }
      : { run: null };
  }, seconds).catch(() => null);
  const run = !asked || asked.refused ? await last() : asked;
  if (run === asked && run?.status === "completed") ctx.waitUntil(cachePut("deploy/last", run, DAY));
  if (!run) return reply({ error: "GitHub didn't answer." }, 502, cors);
  return reply(run, 200, { ...cors, "Cache-Control": "no-store" });
}

// --- Library sizes (/libraries) ---------------------------------------------------------------------

const LIBRARIES_SECONDS = 3600;   // the split is made again at most this often per data centre

async function libraries(env, ctx, cors) {
  if (!env.SCOREBOARD) return reply({ error: "The scoreboard isn't set up yet." }, 502, cors);
  const answer = await cached(ctx, "libraries", () => board(env, (it) => it.librarySplit()), LIBRARIES_SECONDS);
  return reply(answer ?? { players: 0, split: [0, 0, 0, 0], median: 0 }, 200, { ...cors, "Cache-Control": "no-store" });
}

// --- The home page (/home) ---------------------------------------------------------------------------
// What the home page shows under the search, in one ask: the site's totals and its latest perfect game (the same
// for everyone: kept HOME_SECONDS), this week's challenge, and for the profiles on the visitor's shelf (`ids`, at
// most HOME_IDS) their Hunt Scores now, with `me` (their ♡ profile) its place too. Only what the scoreboard
// shows anyway: a profile that isn't on it is left out.
const HOME_SECONDS = 300;
const LIVE_UNLOCKS_SECONDS = 20;   // "Just unlocked" (the Companion app's unlocks): kept only this long, so it stays live
const HOME_IDS = 24;
const TOGETHER_LEAST = 1000;  // the week's shared goal, at least (see togetherFacts)
const TOGETHER_MOST = 100;    // unlocks a hunter that count towards it in a week, at most

async function home(url, env, ctx, cors) {
  if (!env.SCOREBOARD) return reply({ error: "The scoreboard isn't set up yet." }, 502, cors);
  const steamid = (value) => /^7656\d{13}$/.test(value);
  const ids = [...new Set(String(url.searchParams.get("ids") ?? "").split(",").filter(steamid))].slice(0, HOME_IDS);
  const me = String(url.searchParams.get("me") ?? "");
  const week = challengeWeek();
  // (The accounts not answering: null, and the page leaves the shared goal out this time.)
  const accounts = env.ACCOUNTS ? env.ACCOUNTS.get(env.ACCOUNTS.idFromName("accounts")) : null;
  const verified = accounts ? await cached(ctx, "home/verified", () => accounts.verifiedSteam(), HOME_SECONDS).catch(() => null) : null;
  const [shared, mine] = await Promise.all([
    cached(ctx, `home/${SCORE_RULES}/${week.key}`, () => board(env, (it) => it.homeFacts(week.key, verified)), HOME_SECONDS),
    ids.length || steamid(me) ? board(env, (it) => it.homeScores(ids, steamid(me) ? me : "", week.key)) : null,
  ]);
  if (mine?.me && !verified?.includes(me)) mine.me.week = null;   // (not in the shared goal)
  const { name, emblem } = week.challenge;
  return reply({ players: shared?.players ?? null, games: shared?.games ?? null, latest: shared?.latest ?? null,
    challenge: { name, emblem, end: week.end }, scores: mine?.scores ?? {}, me: mine?.me ?? null,
    together: shared?.together ?? null, live: await liveExtras(shared, env, ctx) },
  200, { ...cors, "Cache-Control": "no-store" });
}

/**
 * The home page's "Live on Cheevio" (see Scoreboard.liveFacts), with what the scoreboard doesn't have: the newest
 * account and the OG spots left (the accounts), the last winner's challenge, the group member's Steam name.
 */
async function liveExtras(shared, env, ctx) {
  const { newest, climber, rarest, hunted, winner, group, feat } = shared ?? {};
  const store = env.ACCOUNTS ? env.ACCOUNTS.get(env.ACCOUNTS.idFromName("accounts")) : null;
  const [accounts, unlocks] = store ? await Promise.all([
    cached(ctx, "home/accounts", () => store.homeFacts(), HOME_SECONDS).catch(() => null),
    cached(ctx, "home/app-unlocks", () => store.liveUnlocks(), LIVE_UNLOCKS_SECONDS).catch(() => null),
  ]) : [null, null];
  let member = group ?? null;
  if (member && !member.name) {
    // Not on the scoreboard: their Steam name and picture (kept by playerSummary, so asked of Steam about once a day).
    const summary = await playerSummary(member.steamid, env, ctx).catch(() => null);
    member = summary?.name ? { ...member, name: summary.name, avatar: summary.avatar } : null;
  }
  const won = winner ? challengeWeek(Date.parse(winner.week) / 1000 + DAY).challenge : null;
  return {
    account: accounts?.newest ?? null,
    unlocks: unlocks ?? [],
    og: accounts ? { left: accounts.ogLeft, total: accounts.ogTotal } : null,
    newest: newest ?? null, climber: climber ?? null, rarest: rarest ?? null, hunted: hunted ?? null, feat: feat ?? null, group: member,
    winner: winner ? { ...winner, challenge: { name: won.name, emblem: won.emblem, unit: won.unit, plus: Boolean(won.plus) } } : null,
  };
}

// --- Weekly challenge (/challenge) ------------------------------------------------------------------

// "Beat yourself": how many earlier weeks with unlocks a player has (the gains of CHALLENGE_WEEKS are kept), and their average points.
const EARLIER_WEEKS = "(SELECT COUNT(DISTINCT e.week) FROM gains e WHERE e.steamid = g.steamid AND e.week < g.week)";
const USUAL_WEEK = "(SELECT 1.0 * SUM(e.points) / COUNT(DISTINCT e.week) FROM gains e WHERE e.steamid = g.steamid AND e.week < g.week)";

// The challenges, one a week (see challengeOf): each ranks the week by one measure, any game counts.
// `value`: its SQL over the week's gains rows (g), one per game (see weekGain). `label`: the board's
// column; `unit`: [one, many]; `plus`: shown as a gain (+12). `rule`: the page's explanation.
const CHALLENGES = [
  { id: "gains", name: "Biggest gains", emblem: "📈", label: "Gained", unit: ["point", "points"], plus: true, value: "SUM(g.points)",
    rule: "every achievement you unlock adds its Hunt Score points, rarer ones more, and finishing a game or one of its DLC sets adds its bonus" },
  { id: "unlocks", name: "Unlock spree", emblem: "🔓", label: "Unlocks", unit: ["unlock", "unlocks"], value: "SUM(g.unlocks)",
    rule: "every achievement you unlock counts as one, rare or common: the most unlocks wins" },
  { id: "variety", name: "Variety pack", emblem: "🎲", label: "Games", unit: ["game", "games"], value: "COUNT(*)",
    rule: "every game you unlock at least one achievement in counts as one: the most different games wins" },
  { id: "perfects", name: "Perfect week", emblem: "💯", label: "Perfects", unit: ["perfect game", "perfect games"], value: "SUM(g.perfect)",
    rule: "every game you finish counts as one (★: the last achievement of its main set unlocked this week, DLC not needed): the most perfect games wins" },
  { id: "rare", name: "Rare hunt", emblem: "💎", label: "Rarest", unit: ["point", "points"], value: "MAX(g.best)",
    rule: "only your rarest unlock counts, by its Hunt Score points: the rarer the achievement, the more it's worth" },
  { id: "deep", name: "Deep dive", emblem: "🤿", label: "Best game", unit: ["point", "points"], plus: true, value: "MAX(g.points)",
    rule: "only your best game counts: the Hunt Score you gain in a single game, perfect bonus included. Pick one and dig in" },
  { id: "allin", name: "All in", emblem: "🎰", label: "Best game", unit: ["unlock", "unlocks"], value: "MAX(g.unlocks)",
    rule: "only one game counts, the one you unlock the most achievements in. Pick one and go all in" },
  { id: "day", name: "Big day", emblem: "⚡", label: "Best day", unit: ["unlock", "unlocks"],
    value: `MAX(${[0, 1, 2, 3, 4, 5, 6].map((i) => `SUM(g.d${i})`).join(", ")})`,
    rule: "only your best day counts: the most achievements unlocked in one day, midnight to midnight UTC" },
  { id: "old", name: "Finish what you started", emblem: "🏁", label: "Finished", unit: ["old game", "old games"], value: "SUM(g.perfect * g.old)",
    rule: "every game you finish counts as one, if you got your first achievement in it before this week (DLC not needed): the most old games wins" },
  // (value: how far ahead of the rival, under 0 when behind; 0 without one. The page adds the + itself: an older app would write "+-5".)
  { id: "duel", name: "Duel week", emblem: "⚔️", label: "Lead", unit: ["point", "points"],
    value: `CASE WHEN EXISTS (SELECT 1 FROM duels d WHERE d.week = g.week AND d.steamid = g.steamid) THEN SUM(g.points)
      - (SELECT COALESCE(SUM(r.points), 0) FROM duels d JOIN gains r ON r.week = d.week AND r.steamid = d.rival WHERE d.week = g.week AND d.steamid = g.steamid) ELSE 0 END`,
    rule: "your first unlock of the week gets you a rival, another hunter picked at random. Gain more Hunt Score than they do: the biggest lead wins" },
  { id: "hours", name: "Most hours", emblem: "⏱️", label: "Hours", unit: ["hour", "hours"], value: "ROUND(SUM(g.minutes) / 60.0, 1)",
    rule: "the hours you play count, in games where you also unlock at least one achievement this week, so leaving a game running isn't enough: the most hours wins" },
  // (`order`: ranks before the value: the winning team's hunters come first.)
  { id: "team", name: "Team week", emblem: "🤝", label: "Points", unit: ["point", "points"], plus: true, value: "SUM(g.points)",
    order: `(SELECT SUM(r.points) FROM teams t JOIN gains r ON r.week = t.week AND r.steamid = t.steamid
      WHERE t.week = g.week AND t.team = (SELECT team FROM teams WHERE week = g.week AND steamid = g.steamid)) DESC,
      (SELECT team FROM teams WHERE week = g.week AND steamid = g.steamid)`,
    rule: "your first unlock of the week puts you in Team Flame or Team Frost, always as many hunters in each. Every point helps your team: the team with the most Hunt Score wins, and its best three get the rosettes" },
  // (value: percent of the average of their earlier weeks with unlocks; 0 before they have two. Under 100 points a week counts as 100.)
  { id: "self", name: "Beat yourself", emblem: "🪞", label: "Of usual", unit: ["% of a usual week", "% of a usual week"],
    value: `CASE WHEN ${EARLIER_WEEKS} >= 2 THEN ROUND(100.0 * SUM(g.points) / MAX(100.0, ${USUAL_WEEK})) ELSE 0 END`,
    rule: "you play against your own usual week, the average Hunt Score of your last weeks on Cheevio (8 at most, you need two): the biggest jump over it wins" },
  { id: "lucky", name: "Lucky three", emblem: "🍀", label: "Points", unit: ["point", "points"], plus: true,
    value: `SUM(CASE WHEN g.appid IN (SELECT json_extract(j.value, '$.appid') FROM lucky l, json_each(l.games) j
      WHERE l.week = g.week AND l.steamid = g.steamid) THEN g.points ELSE 0 END)`,
    rule: "Cheevio draws three games from your library, at random, ones you haven't finished. Only the Hunt Score you gain in those three counts" },
];
const challengeById = (id) => CHALLENGES.find((item) => item.id === id) ?? CHALLENGES[0];
/** A challenge as the page gets it (without its SQL). */
const challengeInfo = ({ value, order, ...info }) => info;

const WEEK_ZERO = Date.UTC(2024, 0, 1) / 1000;   // a Monday, 00:00 UTC: weeks count from here
// When the challenges were first dealt, and again when there were more of them: [the first week, how many of CHALLENGES
// (new ones go at the end), the rounds' seed]. Never change a line whose weeks began: past winners keep their challenge.
const DEALS = [
  [154, 6, 0],     // 2026-12-14 (every week before was "Biggest gains")
  [158, 11, 684274],   // 2027-01-11
  [164, 14, 1916245],   // 2027-02-22
];
const CHALLENGE_WEEKS = 8;        // weeks of results kept

/**
 * Week `index`'s challenge, the same for everyone: the challenges are dealt in rounds, each round all of
 * them in a random order (seeded by the round), so each comes up once a round; never twice in a row,
 * even where two rounds meet.
 */
function challengeOf(index) {
  const [from, count, start] = DEALS.findLast(([first]) => index >= first) ?? [];
  if (!from) return CHALLENGES[0];
  const deal = (round) => {
    let seed = ((round + start) * 2654435761 + 0x9e3779b9) >>> 0;   // mulberry32
    const random = () => {
      seed = (seed + 0x6d2b79f5) >>> 0;
      let x = Math.imul(seed ^ (seed >>> 15), seed | 1);
      x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
      return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
    };
    const order = Array.from({ length: count }, (_, i) => i);
    for (let i = count - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    return order;
  };
  const round = Math.floor((index - from) / count);
  const order = deal(round);
  const before = round > 0 ? CHALLENGES[deal(round - 1)[count - 1]] : challengeOf(from - 1);
  if (CHALLENGES[order[0]] === before) [order[0], order[1]] = [order[1], order[0]];
  return CHALLENGES[order[(index - from) % count]];
}

/** The week around `at` (Unix seconds): { key (its Monday, "2026-12-07"), start, end, index, challenge }. */
function challengeWeek(at = Date.now() / 1000) {
  const index = Math.floor((at - WEEK_ZERO) / (7 * DAY));
  const start = WEEK_ZERO + index * 7 * DAY;
  return { key: new Date(start * 1000).toISOString().slice(0, 10), start, end: start + 7 * DAY, index, challenge: challengeOf(index) };
}

/** A player's achievements in a game with what the score needs: each one's percentage, its set (DLC), and whether it's archived (see gameSets). */
const withRates = (mine, rates, sets) => mine.map((item) => ({
  ...item,
  percent: Number.isFinite(rates[item.id]) ? rates[item.id] : null,
  ...(sets.extra?.[item.id] ? { set: sets.extra[item.id] } : {}),
  ...(sets.archived?.includes(item.id) ? { archived: true } : {}),
}));

/**
 * What one game added to the player's Hunt Score in `week`: { points, unlocks, last, perfect, best }. The
 * points of each achievement unlocked that week (as gamePoints counts them), plus the bonus of each set
 * whose last achievement was unlocked that week (the main set: the game became perfect then, `perfect` 1); `best`, the
 * points of the rarest achievement unlocked that week.
 */
function weekGain(achievements, week) {
  let points = 0;
  let unlocks = 0;
  let last = 0;
  let best = 0;
  let old = 0;   // 1: something in it was unlocked before this week ("Finish what you started")
  const days = [0, 0, 0, 0, 0, 0, 0];   // the unlocks of each day, Monday first ("Big day")
  for (const item of achievements) {
    if (!item.achieved) continue;
    const worth = achievementPoints(item.percent);
    if (item.time > 0 && item.time < week.start) old = 1;
    if (item.time >= week.start && item.time < week.end) {
      days[Math.floor((item.time - week.start) / DAY)]++;
      points += worth;
      unlocks++;
      last = Math.max(last, item.time);
      best = Math.max(best, worth);
    }
  }
  const finished = finishedSets(achievements).filter((set) => set.newest >= week.start && set.newest < week.end);
  points += finished.reduce((sum, set) => sum + set.bonus, 0);
  const main = finished.find((set) => set.main);
  return { points, unlocks, last, perfect: main ? 1 : 0, best, old, days, finished: main?.newest ?? 0 };
}

// Nobody's gains were noted from 2026-12-13 until the fix of 2026-12-17, and the page doesn't ask again for a
// game it has. So for that week only, the group's players' gains are counted from their kept achievements
// (no calls with the key), each player once, CATCH_UP_PLAYERS a run. Does nothing after that week: safe to delete then.
const CATCH_UP_WEEK = "2026-12-14";
const CATCH_UP_PLAYERS = 5;

async function catchUpGains(env, ctx) {
  const week = challengeWeek();
  if (week.key !== CATCH_UP_WEEK || !env.ACHIEVEMENTS) return;
  const members = await groupIds(env, ctx);
  const slots = limiter(6);
  for (const steamid of (await board(env, (it) => it.catchUpOwed(members.ids, CATCH_UP_PLAYERS, week.start))) ?? []) {
    const kept = await achievementStore(env, steamid).unlockedSince(week.start);
    const gained = await Promise.all(kept.map(({ appid, data }) => slots(async () => {
      const [percents, sets] = await Promise.all([
        globalPercents(appid, ctx).catch(() => ({})),
        gameSets(appid, ctx).catch(() => ({})),
      ]);
      return { appid, ...weekGain(withRates(data, { ...sets.rates, ...percents }, sets), week) };
    })));
    await board(env, (it) => it.catchUp(week.key, steamid, gained.filter((item) => item.unlocks > 0)));
  }
}

/** { appid: minutes played } of a library (listedGames), for "Most hours": the games played at all. */
const minutesIn = (games) => Object.fromEntries(games.filter((item) => item.playtime > 0).map((item) => [item.appid, item.playtime]));

const LUCKY_GAMES = 3;
const LUCKY_TRIES = 12;      // games looked at for them: some have no achievements

/** "Lucky three": draw a group member's games for the week, once, from `games` (their library): at random, with achievements and not finished. */
async function drawLucky(env, ctx, week, steamid, games) {
  if (!env.ACHIEVEMENTS || !(await groupIds(env, ctx)).ids.includes(steamid) || await board(env, (it) => it.luckyOf(week, steamid))) return;
  const out = new Set(await achievementStore(env, steamid).nothingLeft());
  const left = games.filter((item) => !out.has(item.appid));
  const drawn = [];
  for (let tries = 0; tries < LUCKY_TRIES && left.length && drawn.length < LUCKY_GAMES; tries++) {
    const [{ appid, name }] = left.splice(Math.floor(Math.random() * left.length), 1);
    if (Object.keys((await globalPercents(appid, ctx).catch(() => null)) ?? {}).length) drawn.push({ appid, name });
  }
  if (drawn.length) await board(env, (it) => it.setLucky(week, steamid, drawn));
}

const HOURS_PLAYERS = 40;   // players a run notes the hours of (a Steam call each)

/**
 * What some of the challenges need every 15 minutes. "Duel week": rivals for those without one. "Team week": a team. "Most hours": the members'
 * hours when its week begins and when it ends, so what they played counts whenever they open Cheevio.
 */
async function challengeChores(env, ctx) {
  const week = challengeWeek();
  const before = challengeWeek(week.start - 1);
  const closing = before.challenge.id === "hours" && Date.now() / 1000 < week.start + HONOURS_GRACE;
  if (!["duel", "team", "hours"].includes(week.challenge.id) && !closing) return;
  const { ids } = await groupIds(env, ctx);
  if (week.challenge.id === "duel") await board(env, (it) => it.pairDuels(week.key, ids));
  if (week.challenge.id === "team") await board(env, (it) => it.joinTeams(week.key, ids));
  if (week.challenge.id !== "hours" && !closing) return;
  const key = closing ? before.key : week.key;
  for (const steamid of (await board(env, (it) => it.hoursOwed(key, ids, closing, HOURS_PLAYERS))) ?? []) {
    const games = await listedGames(steamid, env).catch((error) => {
      if (error.outage || error.keyDown) throw error;
      return [];
    });
    // (None: a private library, or Steam stumbled. Asked again at the next run.)
    if (games.length) await board(env, (it) => it.noteHours(key, steamid, minutesIn(games), closing));
  }
}

async function challenge(url, env, ctx, cors) {
  if (!env.SCOREBOARD) return reply({ error: "The scoreboard isn't set up yet." }, 502, cors);
  const week = challengeWeek();
  const before = challengeWeek(week.start - 1);
  const it = () => env.SCOREBOARD.get(env.SCOREBOARD.idFromName("global"));
  const members = await groupIds(env, ctx);
  // &me=: that player's own week, member or not (a non-member sees where they'd place: the page's nudge to join).
  const me = url.searchParams.get("me") ?? "";
  const kind = week.challenge.id, lastKind = before.challenge.id;
  const [shown, winners, honours, mine, lucky] = await Promise.all([
    cached(ctx, `challenge/${week.key}/${kind}`, async () => {
      // (Each row with what its challenge shows beside the value.)
      const rows = async (add) => (await it().gainsBoard(week.key, members.ids, 100, kind)).map((row) => ({ ...row, ...add(row.steamid) }));
      if (kind === "team") {
        await it().joinTeams(week.key, members.ids);
        const teams = await it().teamsOf(week.key);
        return { teams: teams.sides, players: await rows((steamid) => ({ team: teams.of[steamid] ?? null })) };
      }
      if (kind === "self") {
        const usual = await it().usualOf(week.key);
        return { players: await rows((steamid) => ({ usual: usual[steamid] ?? null })) };
      }
      if (kind === "lucky") {
        const hits = await it().luckyHits(week.key);
        return { players: await rows((steamid) => ({ hits: hits[steamid] ?? null })) };
      }
      if (kind !== "duel") return it().gainsBoard(week.key, members.ids, 100, kind);
      // (The rivals first: a new pair's leads and names then show together.)
      await it().pairDuels(week.key, members.ids);
      const rivals = await it().duelsOf(week.key);
      return (await it().gainsBoard(week.key, members.ids, 100, kind)).map((row) => (rivals[row.steamid] ? { ...row, rival: rivals[row.steamid] } : row));
    }, 60),
    cached(ctx, `challenge/${before.key}/${lastKind}`, () => it().gainsBoard(before.key, members.ids, 3, lastKind), 3600),
    honoursMap(env, ctx),
    /^7656\d{13}$/.test(me) ? cached(ctx, `challenge/${week.key}/${kind}/${me}`, () => it().gainsOf(week.key, me, kind), 60) : null,
    kind === "lucky" && members.ids.includes(me) ? it().luckyOf(week.key, me) : null,
  ]);
  const { players, teams } = Array.isArray(shown) ? { players: shown } : shown ?? {};
  return reply({
    week: { start: week.start, end: week.end },
    challenge: challengeInfo(week.challenge),
    players: withHonours(players ?? [], honours),
    ...(teams ? { teams } : {}),
    last: { challenge: challengeInfo(before.challenge), players: (winners ?? []).filter((row) => row.value > 0) },
    me: mine ? { ...mine, member: members.ids.includes(me), ...(lucky ? { lucky } : {}) } : null,
  }, 200, { ...cors, "Cache-Control": "no-store" });
}

// The week's top 3 become honours HONOURS_GRACE after it ends: unlocks made that week but loaded a little
// later (the next morning) still count. Then they're kept for good.
const HONOURS_GRACE = 12 * 3600;
const HONOURS_SECONDS = 300;      // the honours (crown, medals) are read again at most this often per data centre

/** Keep last week's top 3 (Steam group members), once it's HONOURS_GRACE past its end; only once. */
async function closeLastWeek(env, ctx) {
  const week = challengeWeek();
  if (Date.now() / 1000 < week.start + HONOURS_GRACE) return;
  const before = challengeWeek(week.start - 1);
  const members = await groupIds(env, ctx);
  if (!members.ids.length) return;   // the group's list didn't come: try again at the next run
  await board(env, (it) => it.closeWeek(before.key, members.ids, before.challenge.id));
}

/** The honours: { champion (steamid or ""), medals: { steamid: [gold, silver, bronze] } }, kept a few minutes. */
async function honoursMap(env, ctx) {
  return (await cached(ctx, "honours", () => board(env, (it) => it.honours()), HONOURS_SECONDS)) ?? { champion: "", championFor: "", medals: {} };
}

/** Rows (or one row, or null) with `champion` and `medals` added for the players who have them. */
function withHonours(rows, honours) {
  const add = (row) => {
    if (!row?.steamid) return row;
    const medals = honours.medals?.[row.steamid];
    const champion = honours.champion === row.steamid ? { champion: true, championFor: honours.championFor || "Biggest gains" } : {};
    return { ...row, ...champion, ...(medals ? { medals } : {}) };
  };
  return Array.isArray(rows) ? rows.map(add) : add(rows);
}

// --- Kept achievements: one store per player --------------------------------------------------------

const STORE_DAYS = 90;   // a player's store deletes itself this long after it was last used
// A game Steam fails for (some always do) isn't asked again for an hour, and for a day once it has
// failed twice in a row; sooner when it's played again (a new stamp). Else such a game would cost
// a few calls on every load.
const FAILED_SECONDS = [3600, DAY];
// Steam gave no achievements for a game that has some: the player's game details aren't public. Asked again
// after this long, so the games fill in soon after they're made public.
const HIDDEN_SECONDS = 600;

/** The player's AchievementStore. */
const achievementStore = (env, steamid) => env.ACHIEVEMENTS.get(env.ACHIEVEMENTS.idFromName(steamid));

/**
 * A fresh list of the player's games from Steam: kept in the store (setOwned), and the playtime since
 * the last look noted for the Cheevio level (the linked account's, by RPC; the first look only sets the
 * baseline, so no XP for minutes played before the level existed). The group's member list is public and
 * kept an hour (groupIds): no Steam calls of its own.
 */
async function noteOwned(env, ctx, steamid, games) {
  await achievementStore(env, steamid).setOwned(games.map((item) => [item.appid, item.lastPlayed, item.playtime]));
  if (!env.ACCOUNTS || !games.length) return;
  const total = games.reduce((sum, item) => sum + (Number(item.playtime) || 0), 0);
  const member = await groupIds(env, ctx).then((group) => group.ids.includes(steamid)).catch(() => false);
  await env.ACCOUNTS.get(env.ACCOUNTS.idFromName("accounts")).xpPlaytime(steamid, total, member)
    .catch((error) => trouble("xp playtime:", error));
}

// The Cheevio profile's extras, from the store (see summary): an unlock had by fewer than RARE_UNDER % of
// a game's players counts as rare (the page's rare, epic and legendary); "Now hunting" is the game not perfect
// yet with their latest unlock, if that came in the last HUNTING_DAYS days; the wall shows the PERFECT_WALL
// latest perfect games. RATE_BATCH: kept games rated at most at once (see rateKept).
const RARE_UNDER = 10;
const HUNTING_DAYS = 30;
const PERFECT_WALL = 14;
const RATE_BATCH = 40;
const rating = new Set();   // the players rateKept is busy with, in this copy of the Worker

/**
 * What a player's unlocks in one game say about rarity, by the game's global percentages: how many
 * unlocks have a known percentage (`got`) and how many of those are rare (`rare`, see RARE_UNDER).
 * null with no percentages to go by.
 */
function rarityOf(achievements, percents) {
  if (!percents || !Object.keys(percents).length) return null;
  let got = 0;
  let rare = 0;
  for (const item of achievements) {
    const percent = percents[item.id];
    if (!item.achieved || !Number.isFinite(percent)) continue;
    got++;
    if (percent < RARE_UNDER) rare++;
  }
  return { got, rare };
}

/** Whether a kept rarity still holds (then nothing to write). */
const sameRarity = (kept, now) => Boolean(kept) && kept.got === now.got && kept.rare === now.rare;

/**
 * Rate the player's kept games that have no rarity yet (kept before rarity was, or when the game's
 * percentages couldn't be had), RATE_BATCH at a time, from the games' global percentages (no key):
 * for their Cheevio profile (accounts.js), whose hunter type goes by it. A game whose
 * percentages Steam won't give now is rated another time.
 */
async function rateKept(steamid, env, ctx) {
  if (!env.ACHIEVEMENTS || rating.has(steamid)) return;
  rating.add(steamid);
  try {
    const store = achievementStore(env, steamid);
    const games = await store.unrated(RATE_BATCH);
    const slots = limiter(6);
    const rows = (await Promise.all(games.map(({ appid, data }) => slots(async () => {
      const percents = await gameRates(appid, ctx, true).catch(() => null);
      if (!percents) return null;
      return [appid, rarityOf(data, percents) ?? { got: 0, rare: 0 }];
    })))).filter(Boolean);
    if (rows.length) await store.rate(rows);
  } finally {
    rating.delete(steamid);
  }
}

// --- The Cheevio level: the Steam-side XP ---------------------------------------------------------------------
// (Owned games, perfect games and finished extra sets, from what the store keeps and the games' own lists
// (shared, kept a day, no key): no Steam calls of its own. The playtime, visit and GG parts are the
// account's own (accounts.js); the site cheevos' XP is counted on the page (js/xp.js).)

const XP_OWNED = 250;       // a game in the library (multiplied on the page)
const XP_SET = 500;         // a finished extra set (DLC, the developer's extras)
const XP_BATCH = 60;        // games whose XP one round of the background fill works out
const XP_PARALLEL = 8;      // games worked out at the same time in a round (their lists are shared, kept a day)
const XP_ROUNDS = 25;       // rounds one background fill runs at most (60 games each: a huge library in one run)

/**
 * One kept game's XP: [perfect, sets, main] (main: 1 when its main set is finished, a perfect game as everywhere
 * else on Cheevio, DLC not needed; null: not known without the list). Perfect: every cheevo kept unlocked (the wall's own count,
 * summary()), at the higher of two tiers — its size (how many cheevos it has: up to 4 → 100, 20 → 500,
 * 50 → 1,000, more → 2,000) and its rarity (the average share of players who have them: over 50% → 250,
 * 10–50% → 1,000, 1–10% → 2,500, under 1% → 5,000). Sets: each extra set (set id over 0) fully unlocked,
 * by the game's own list (without it the kept copy can't tell sets apart, so no set XP).
 */
function xpOfGame(items, listed) {
  const meta = new Map((listed ?? []).map((item) => [item.id, item]));
  const all = items.map((item) => ({ ...item, set: Number(meta.get(item.id)?.set) || 0,
    archived: Boolean(meta.get(item.id)?.archived), percent: meta.get(item.id)?.percent ?? null }));
  const tier = (list) => {
    const size = list.length <= 4 ? 100 : list.length <= 20 ? 500 : list.length <= 50 ? 1000 : 2000;
    const percents = list.map((item) => item.percent).filter(Number.isFinite);
    if (!percents.length) return size;
    const average = percents.reduce((sum, value) => sum + value, 0) / percents.length;
    return Math.max(size, average > 50 ? 250 : average >= 10 ? 1000 : average >= 1 ? 2500 : 5000);
  };
  const done = (list) => list.length > 0 && list.every((item) => item.achieved);
  // The main set alone, or everything, whichever is worth more: finishing the DLC too never lowers it.
  const mainSet = all.filter((item) => !item.set && !item.archived);
  const main = done(mainSet) || done(all);
  const perfect = Math.max(done(mainSet) ? tier(mainSet) : 0, done(all) ? tier(all) : 0);
  let sets = 0;
  if (listed) {
    // By the game's own list: every cheevo of an extra set unlocked (retired ones aren't needed).
    // (Without the list the kept copy can't tell sets apart, so no set XP then.)
    const have = new Set(all.filter((item) => item.achieved).map((item) => item.id));
    const extra = new Map();
    for (const item of listed) {
      const set = Number(item.set) || 0;
      if (!set || item.archived) continue;
      if (!extra.has(set)) extra.set(set, []);
      extra.get(set).push(item.id);
    }
    for (const ids of extra.values()) if (ids.length && ids.every((id) => have.has(id))) sets += XP_SET;
  }
  return [perfect, sets, listed ? (main ? 1 : 0) : null];
}

/**
 * Work out these games' XP and keep it (their own lists: shared, kept a day, no key), a few at a time at
 * once. Returns the appids that could not be worked out (no kept data, or no list from Steam): they are
 * left for a later run, so a game is never kept half-counted.
 */
async function xpBatch(store, games, ctx) {
  const data = await store.xpData(games.map((game) => game.appid)).catch(() => ({}));
  const rows = [];
  const failed = [];
  for (let i = 0; i < games.length; i += XP_PARALLEL) {
    const chunk = games.slice(i, i + XP_PARALLEL);
    const results = await Promise.all(chunk.map(async (game) => {
      const items = data[game.appid];
      if (!items?.length) return null;
      const listed = await gameAchievements(game.appid, ctx).catch(() => null);
      if (!listed) return null;   // (no list: not kept half-counted, tried again on a later look)
      const [perfect, sets, main] = xpOfGame(items, listed);
      return [game.appid, perfect, sets, main];
    }));
    for (let j = 0; j < chunk.length; j++) {
      if (results[j]) rows.push(results[j]);
      else failed.push(chunk[j].appid);
    }
  }
  if (rows.length) await store.putXp(rows);
  return failed;
}

/**
 * The rest of a player's games, a batch at a time, until none is missing (games Steam won't give a list
 * for are skipped within the run and tried again on a later look). Runs after the answer (see xpFacts).
 */
async function fillXp(steamid, env, ctx) {
  const store = achievementStore(env, steamid);
  const skipped = new Set();
  for (let round = 0; round < XP_ROUNDS; round++) {
    const base = await store.xpBase();
    const missing = base.games.filter((game) => base.done[game.appid]?.main == null && !skipped.has(game.appid)).slice(0, XP_BATCH);
    if (!missing.length) return;
    for (const appid of await xpBatch(store, missing, ctx)) skipped.add(appid);
  }
}

// --- The one-time XP backfill ---------------------------------------------------------------------------
// The games kept before a game's XP was worked out as it is kept (see progress) still miss theirs. The
// profile answers fill them in lazily (see xpFacts); this walks every account with a Steam profile once,
// a few each cron run, so nobody's number grows while they wait. Its place is kept in the accounts store
// (Accounts.xpBackfillBatch), so a stopped run starts where it left off; once through, it never runs again.
const XP_BACKFILL_EACH = 5;      // accounts one cron run takes at most
const XP_BACKFILL_MS = 20000;    // and never runs longer than this

async function xpBackfill(env, ctx) {
  if (!env.ACHIEVEMENTS || !env.ACCOUNTS) return;
  const accounts = env.ACCOUNTS.get(env.ACCOUNTS.idFromName("accounts"));
  const stopAt = Date.now() + XP_BACKFILL_MS;
  for (;;) {
    const batch = await accounts.xpBackfillBatch(XP_BACKFILL_EACH)
      .catch((error) => { trouble("xp backfill batch:", error); return null; });
    if (!batch || batch.done || !batch.accounts.length) return;
    for (const { rowid, steamid } of batch.accounts) {
      if (Date.now() > stopAt) return;   // (the cursor stays at the last finished one: the rest wait for the next run)
      await fillXp(steamid, env, ctx).catch((error) => trouble("xp backfill:", steamid, error));
      await accounts.xpBackfillCursor(rowid).catch((error) => trouble("xp backfill cursor:", error));
    }
  }
}

/**
 * The Steam-side XP of a player's level: { owned, perfect, perfectN, sets, setsN } (owned: games in the
 * library, at XP_OWNED each on the page; perfect/sets: the XP sums, with how many games/sets they came
 * from). A game's XP is worked out when its achievements are kept (see progress); games kept before that
 * are filled in after the answer (see fillXp), never before it, so a profile always answers at once.
 */
async function xpFacts(steamid, env, ctx) {
  if (!env.ACHIEVEMENTS) return null;
  const store = achievementStore(env, steamid);
  let base;
  try { base = await store.xpBase(); } catch (error) { trouble("xp base:", error); return null; }
  if (base.games.some((game) => base.done[game.appid]?.main == null)) {
    ctx.waitUntil(fillXp(steamid, env, ctx).catch((error) => trouble("xp fill:", error)));
  }
  let perfect = 0, perfectN = 0, sets = 0, setsN = 0;
  for (const game of base.games) {
    const done = base.done[game.appid];
    if (!done) continue;
    perfect += done.perfect; sets += done.sets;
    if (done.perfect) perfectN++;
    if (done.sets) setsN += done.sets / XP_SET;
  }
  return { owned: base.owned, perfect, perfectN, sets, setsN };
}

/**
 * What a game's kept achievements are filed under: its last-played time, or (when Steam hides that:
 * 0) its playtime, "0-<minutes>"; 0 when neither is known. A known time keeps its old name, so
 * nothing kept is lost.
 */
const stampOf = (played, playtime) => played || (Number.isInteger(playtime) ? `0-${playtime}` : 0);

/**
 * One player's kept achievements: a row per game (appid, the stamp it was kept under, the
 * achievements as JSON). Called once per /progress request to read, once to write.
 */
export class AchievementStore extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec("CREATE TABLE IF NOT EXISTS games (appid INTEGER PRIMARY KEY, stamp TEXT, data TEXT)");
    // skip: the achievements of the game's global list that Steam's answer lacked when it was asked
    // (added later: older rows have none).
    if (!this.sql.exec("SELECT 1 FROM pragma_table_info('games') WHERE name = 'skip'").toArray().length) {
      this.sql.exec("ALTER TABLE games ADD COLUMN skip TEXT");
    }
    // Games Steam failed for: under which stamp, how many times in a row, and until when they're held.
    this.sql.exec("CREATE TABLE IF NOT EXISTS fails (appid INTEGER PRIMARY KEY, stamp TEXT, count INTEGER, until INTEGER)");
    // The games the player's last /profile listed, from Steam: { appid: [lastPlayed, playtime] } (one row).
    this.sql.exec("CREATE TABLE IF NOT EXISTS owned (id INTEGER PRIMARY KEY, games TEXT)");
    // Key calls for this player's achievements today (UTC; one row, for BIG_PLAYER_DAILY_CALLS).
    this.sql.exec("CREATE TABLE IF NOT EXISTS calls (day TEXT PRIMARY KEY, n INTEGER)");
    // The UTC days that had key calls for this player: the expedition's stretches (see EXPEDITION_LIBRARY).
    this.sql.exec("CREATE TABLE IF NOT EXISTS stretches (day TEXT PRIMARY KEY)");
    // Games charted overnight, per UTC day (see nightExpeditions): the page says so.
    this.sql.exec("CREATE TABLE IF NOT EXISTS nights (day TEXT PRIMARY KEY, games INTEGER)");
    // Each kept game's rarity, for the Cheevio profile (see rarityOf): the unlocks with a known
    // percentage (got), and the rare ones among them (rare).
    this.sql.exec("CREATE TABLE IF NOT EXISTS rarity (appid INTEGER PRIMARY KEY, got INTEGER, rare INTEGER)");
    // The level's XP worked out per game (see xpOfGame): kept when the game's achievements are kept, dropped
    // when they are rewritten without the game's own list (worked out again on a later look, see fillXp).
    this.sql.exec("CREATE TABLE IF NOT EXISTS xp (appid INTEGER PRIMARY KEY, perfect INTEGER, sets INTEGER)");
    // (main: whether the game's main set is finished, see xpOfGame; null: from before it was kept, worked out by fillXp.)
    if (!this.sql.exec("SELECT 1 FROM pragma_table_info('xp') WHERE name = 'main'").toArray().length) this.sql.exec("ALTER TABLE xp ADD COLUMN main INTEGER");
    // Never-played games the slower check asked Steam about, and when (ms; see UNPLAYED_AGAIN_DAYS).
    this.sql.exec("CREATE TABLE IF NOT EXISTS checked (appid INTEGER PRIMARY KEY, at INTEGER)");
  }

  /**
   * Up to `limit` of the player's games not charted yet: played (one never played waits for the slower check),
   * with nothing kept and not held after failing; the most recently played first, as the page loads them.
   */
  async uncharted(limit) {
    await this.keep();
    const all = JSON.parse(this.sql.exec("SELECT games FROM owned WHERE id = 1").toArray()[0]?.games ?? "{}");
    const kept = new Set(this.sql.exec("SELECT appid FROM games").toArray().map((row) => row.appid));
    const held = new Set(this.sql.exec("SELECT appid FROM fails WHERE until > ?", Date.now()).toArray().map((row) => row.appid));
    return Object.entries(all)
      .map(([appid, [played, playtime]]) => [Number(appid), played || 0, playtime || 0])
      .filter(([appid, played, playtime]) => (played || playtime) && !kept.has(appid) && !held.has(appid))
      .sort((a, b) => b[1] - a[1] || b[2] - a[2])
      .slice(0, limit)
      .map(([appid]) => appid);
  }

  /** Up to `limit` of the player's never-played games the slower check hasn't asked about in UNPLAYED_AGAIN_DAYS. */
  async unchecked(limit) {
    const all = JSON.parse(this.sql.exec("SELECT games FROM owned WHERE id = 1").toArray()[0]?.games ?? "{}");
    const skip = new Set([
      ...this.sql.exec("SELECT appid FROM games").toArray(),
      ...this.sql.exec("SELECT appid FROM fails WHERE until > ?", Date.now()).toArray(),
      ...this.sql.exec("SELECT appid FROM checked WHERE at > ?", Date.now() - UNPLAYED_AGAIN_DAYS * DAY * 1000).toArray(),
    ].map((row) => row.appid));
    return Object.entries(all).filter(([appid, [played, playtime]]) => !played && !playtime && !skip.has(Number(appid)))
      .slice(0, limit).map(([appid]) => Number(appid));
  }

  /** These never-played games were asked about just now (see unchecked). */
  async noteChecked(appids) {
    for (const appid of appids) {
      this.sql.exec("INSERT INTO checked (appid, at) VALUES (?, ?) ON CONFLICT (appid) DO UPDATE SET at = excluded.at", Number(appid), Date.now());
    }
  }

  /** Count `games` charted overnight on `day`. */
  async addNight(day, games) {
    this.sql.exec("DELETE FROM nights WHERE day <> ?", day);
    this.sql.exec("INSERT INTO nights (day, games) VALUES (?, ?) ON CONFLICT (day) DO UPDATE SET games = games + excluded.games", day, games);
  }

  /** Note the player's games as Steam just listed them ([[appid, lastPlayed, playtime], …]). */
  async setOwned(games) {
    await this.keep();
    const list = JSON.stringify(Object.fromEntries(games.map(([appid, played, playtime]) => [appid, [played, playtime]])));
    this.sql.exec("INSERT INTO owned (id, games) VALUES (1, ?) ON CONFLICT (id) DO UPDATE SET games = excluded.games", list);
  }

  /**
   * For these appids: `listed`, whether any list was kept yet; `size`, how many games it lists;
   * `callsToday`, the key calls for this player today; `owned`, { appid: [lastPlayed, playtime] }
   * as the last /profile listed them (a game it didn't list is left out); and `found`, the kept achievements whose stamp still matches
   * that: { appid: { data, skip } }, or { appid: { failed: true } } for a game held after failing
   * (see FAILED_SECONDS). A game never played has something kept only when the slower check found an unlock in it.
   * `rated`: the games' kept rarity, { appid: { got, rare } } (see rarityOf).
   */
  async get(appids) {
    await this.keep();
    const list = this.sql.exec("SELECT games FROM owned WHERE id = 1").toArray()[0]?.games;
    const listed = list != null;
    const all = JSON.parse(list ?? "{}");
    const size = Object.keys(all).length;
    const callsToday = this.sql.exec("SELECT n FROM calls WHERE day = ?", utcToday()).toArray()[0]?.n ?? 0;
    const stretches = {
      days: this.sql.exec("SELECT COUNT(*) AS n FROM stretches").toArray()[0]?.n ?? 0,
      today: this.sql.exec("SELECT 1 FROM stretches WHERE day = ?", utcToday()).toArray().length > 0,
    };
    const night = this.sql.exec("SELECT games FROM nights WHERE day = ?", utcToday()).toArray()[0]?.games ?? 0;
    const rated = {};
    for (const row of this.sql.exec("SELECT appid, got, rare FROM rarity WHERE appid IN (SELECT value FROM json_each(?))",
      JSON.stringify(appids))) {
      rated[row.appid] = { got: row.got, rare: row.rare };
    }
    const owned = {};
    for (const appid of appids) if (all[appid]) owned[appid] = all[appid];
    const stamps = new Map(Object.entries(owned)
      .map(([appid, [played, playtime]]) => [Number(appid), String(stampOf(played, playtime))]));
    const found = {};
    if (!stamps.size) return { listed, size, callsToday, stretches, night, owned, found, rated };
    for (const row of this.sql.exec("SELECT appid, stamp, data, skip FROM games WHERE appid IN (SELECT value FROM json_each(?))",
      JSON.stringify([...stamps.keys()]))) {
      if (stamps.get(row.appid) === row.stamp) {
        found[row.appid] = { data: JSON.parse(row.data), skip: row.skip ? JSON.parse(row.skip) : [] };
      } else {
        // Played since, but every achievement was unlocked already: playing can't unlock more, so the
        // copy still holds (`perfect`). A game that added achievements is still asked (see /progress).
        const data = JSON.parse(row.data);
        if (data.length && data.every((item) => item.achieved)) {
          found[row.appid] = { data, skip: row.skip ? JSON.parse(row.skip) : [], perfect: true };
        }
      }
    }
    for (const row of this.sql.exec("SELECT appid, stamp FROM fails WHERE until > ? AND appid IN (SELECT value FROM json_each(?))",
      Date.now(), JSON.stringify([...stamps.keys()]))) {
      if (stamps.get(row.appid) !== row.stamp) continue;
      if (!found[row.appid]) found[row.appid] = { failed: true };
      else found[row.appid].held = true;   // kept empty, and asked not long ago (see HIDDEN_SECONDS)
    }
    return { listed, size, callsToday, stretches, night, owned, found, rated };
  }

  /**
   * Keep these games' achievements ([[appid, stamp, achievements, skip, xp], …], xp: the game's [perfect, sets]
   * worked out as it was kept, or none), replacing older ones, note the games Steam just failed for
   * ([[appid, stamp], …], or with how many seconds to hold them: see HIDDEN_SECONDS), count `calls` key calls
   * today, and keep the games' changed rarity (`rated`: see rate).
   */
  // `stretch`: whether these calls make today one of an expedition's stretches (not the slower unplayed check's,
  // whose calls still count toward the player's day).
  async put(entries, failed = [], calls = 0, rated = [], { stretch = true } = {}) {
    await this.keep();
    await this.rate(rated);
    if (calls > 0) {
      const day = utcToday();
      this.sql.exec("DELETE FROM calls WHERE day <> ?", day);
      this.sql.exec("INSERT INTO calls (day, n) VALUES (?, ?) ON CONFLICT (day) DO UPDATE SET n = n + excluded.n", day, calls);
      if (stretch) this.sql.exec("INSERT OR IGNORE INTO stretches (day) VALUES (?)", day);
    }
    for (const [appid, stamp, achievements, skip = [], xp = null] of entries) {
      this.sql.exec(`INSERT INTO games (appid, stamp, data, skip) VALUES (?, ?, ?, ?)
        ON CONFLICT (appid) DO UPDATE SET stamp = excluded.stamp, data = excluded.data, skip = excluded.skip`,
        Number(appid), String(stamp), JSON.stringify(achievements), JSON.stringify(skip));
      this.sql.exec("DELETE FROM fails WHERE appid = ?", Number(appid));
      if (xp) {   // (worked out as the game was kept: see progress and xpOfGame)
        this.sql.exec(`INSERT INTO xp (appid, perfect, sets, main) VALUES (?, ?, ?, ?)
          ON CONFLICT (appid) DO UPDATE SET perfect = excluded.perfect, sets = excluded.sets, main = excluded.main`,
          Number(appid), Number(xp[0]) || 0, Number(xp[1]) || 0, xp[2] ?? null);
      } else {
        this.sql.exec("DELETE FROM xp WHERE appid = ?", Number(appid));   // (no list then: worked out on a later look)
      }
    }
    for (const [appid, stamp, seconds] of failed) {
      const before = this.sql.exec("SELECT stamp, count FROM fails WHERE appid = ?", Number(appid)).toArray()[0];
      const count = before?.stamp === String(stamp) ? before.count + 1 : 1;
      const until = Date.now() + (seconds ?? FAILED_SECONDS[Math.min(count, FAILED_SECONDS.length) - 1]) * 1000;
      this.sql.exec(`INSERT INTO fails (appid, stamp, count, until) VALUES (?, ?, ?, ?)
        ON CONFLICT (appid) DO UPDATE SET stamp = excluded.stamp, count = excluded.count, until = excluded.until`,
        Number(appid), String(stamp), count, until);
    }
  }

  /** The player's games as last listed (appids), or null when no list was kept yet (/friend-games). */
  async ownedIds() {
    const list = this.sql.exec("SELECT games FROM owned WHERE id = 1").toArray()[0]?.games;
    return list == null ? null : Object.keys(JSON.parse(list)).map(Number);
  }

  /** The kept games with something unlocked: [{ appid, total, got }], at most `limit`, the furthest along first (/friend-games). */
  async huntable(limit = 200) {
    return this.sql.exec(`SELECT appid, total, got FROM (SELECT appid, json_array_length(data) AS total,
        (SELECT COUNT(*) FROM json_each(games.data) WHERE json_extract(value, '$.achieved')) AS got FROM games)
      WHERE total > 0 AND got > 0 ORDER BY got * 1.0 / total DESC LIMIT ?`, limit).toArray();
  }

  /** Which of these games are in the player's library, as last listed (accounts.js: Hunting buddies); `listed`: whether it ever was. */
  async owns(appids) {
    const list = this.sql.exec("SELECT games FROM owned WHERE id = 1").toArray()[0]?.games;
    const all = JSON.parse(list ?? "{}");
    return { listed: list != null, owned: appids.filter((appid) => appid in all) };
  }

  /** Which of these games the player has perfect, as kept here: { <appid>: when the last achievement came } (accounts.js: Better Together). */
  async perfected(appids) {
    const out = {};
    for (const appid of appids.slice(0, 60)) {
      const row = this.sql.exec(`SELECT json_array_length(data) AS total,
          (SELECT COUNT(*) FROM json_each(games.data) WHERE json_extract(value, '$.achieved')) AS got,
          (SELECT MAX(json_extract(value, '$.time')) FROM json_each(games.data)) AS last,
          (SELECT main FROM xp WHERE xp.appid = games.appid) AS main
        FROM games WHERE appid = ?`, appid).toArray()[0];
      if (row?.total > 0 && (row.got >= row.total || row.main === 1)) out[appid] = row.last || 0;
    }
    return out;
  }

  /**
   * The level's Steam-side base: the library's size, the kept games ({ appid, total, got }), and the XP
   * already worked out per game ({ appid: { perfect, sets } }: see xpOfGame in cheevio.js).
   */
  async xpBase() {
    await this.keep();
    const owned = JSON.parse(this.sql.exec("SELECT games FROM owned WHERE id = 1").toArray()[0]?.games ?? "{}");
    const games = this.sql.exec(`SELECT appid, total, got FROM (SELECT appid, json_array_length(data) AS total,
        (SELECT COUNT(*) FROM json_each(games.data) WHERE json_extract(value, '$.achieved')) AS got FROM games)
      WHERE total > 0`).toArray();
    const done = {};
    for (const row of this.sql.exec("SELECT appid, perfect, sets, main FROM xp").toArray()) done[row.appid] = { perfect: row.perfect, sets: row.sets, main: row.main };
    return { owned: Object.keys(owned).length, games, done };
  }

  /** The kept achievements of these games ({ appid: [{ id, achieved }] }), for working out their XP. */
  async xpData(appids) {
    const out = {};
    for (const row of this.sql.exec("SELECT appid, data FROM games WHERE appid IN (SELECT value FROM json_each(?))",
      JSON.stringify(appids.map(Number))).toArray()) {
      out[row.appid] = JSON.parse(row.data).map((item) => ({ id: String(item.id), achieved: Boolean(item.achieved) }));
    }
    return out;
  }

  /** Keep the XP worked out for these games ([[appid, perfect, sets], …]: see xpOfGame). */
  async putXp(rows) {
    for (const [appid, perfect, sets, main = null] of rows) {
      this.sql.exec(`INSERT INTO xp (appid, perfect, sets, main) VALUES (?, ?, ?, ?)
        ON CONFLICT (appid) DO UPDATE SET perfect = excluded.perfect, sets = excluded.sets, main = excluded.main`,
        Number(appid), Number(perfect) || 0, Number(sets) || 0, main);
    }
  }

  /** Kept games with something unlocked and no rarity yet, the latest hunted first: [{ appid, data }], at most `limit` (see rateKept). */
  async unrated(limit) {
    return this.sql.exec(`SELECT appid, data FROM games WHERE appid NOT IN (SELECT appid FROM rarity)
        AND EXISTS (SELECT 1 FROM json_each(games.data) WHERE json_extract(value, '$.achieved'))
      ORDER BY (SELECT MAX(json_extract(value, '$.time')) FROM json_each(games.data)) DESC LIMIT ?`, limit).toArray()
      .map((row) => ({ appid: row.appid, data: JSON.parse(row.data).map(({ id, achieved, time }) => ({ id, achieved, time })) }));
  }

  /** The app ids of the kept games with nothing left to unlock: finished (the main set), or without achievements. */
  async nothingLeft() {
    return this.sql.exec(`SELECT appid FROM games WHERE NOT EXISTS (SELECT 1 FROM json_each(games.data) WHERE NOT json_extract(value, '$.achieved'))
      UNION SELECT appid FROM xp WHERE main = 1`).toArray().map((row) => row.appid);
  }

  /** Kept games with an unlock since `start` (Unix seconds): [{ appid, data }] (see catchUpGains). */
  async unlockedSince(start) {
    return this.sql.exec(`SELECT appid, data FROM games WHERE EXISTS (SELECT 1 FROM json_each(games.data)
        WHERE json_extract(value, '$.achieved') AND json_extract(value, '$.time') >= ?)`, start).toArray()
      .map((row) => ({ appid: row.appid, data: JSON.parse(row.data) }));
  }

  /** Keep these games' rarity ([[appid, { got, rare }], …]: see rarityOf), replacing older. */
  async rate(rows) {
    for (const [appid, { got, rare }] of rows) {
      this.sql.exec(`INSERT INTO rarity (appid, got, rare) VALUES (?, ?, ?)
        ON CONFLICT (appid) DO UPDATE SET got = excluded.got, rare = excluded.rare`, Number(appid), Number(got) || 0, Number(rare) || 0);
    }
  }

  /**
   * For the player's Cheevio profile (accounts.js): the kept games they've unlocked something in, the most
   * recently hunted first ({ appid, got, total, last, playtime } each, at most `limit`), and totals over all
   * of them. Counted by SQLite itself (no JSON read here), and reading doesn't keep the store any longer.
   * Also: `hunting`, the game they're hunting now (see HUNTING_DAYS), with `week`, its unlocks this week (the
   * weekly challenge's, from Monday); `perfects`, the latest perfect games ({ appid, at }, PERFECT_WALL at most);
   * `rarity`, the unlocks with a known percentage (`got`) and the rare ones (`rare`); `unrated`, the games
   * not rated yet (rateKept); and `perfectAll`, every perfect game ({ appid, at }, the latest first: accounts.js
   * picks the Overview's wall from it, as its owner chose).
   */
  async summary(limit = 40) {
    const owned = JSON.parse(this.sql.exec("SELECT games FROM owned WHERE id = 1").toArray()[0]?.games ?? "{}");
    const rows = this.sql.exec(`SELECT appid, json_array_length(data) AS total,
        (SELECT COUNT(*) FROM json_each(games.data) WHERE json_extract(value, '$.achieved')) AS got,
        (SELECT MAX(json_extract(value, '$.time')) FROM json_each(games.data)) AS last,
        (SELECT main FROM xp WHERE xp.appid = games.appid) AS main
      FROM games`).toArray().filter((row) => row.total > 0 && row.got > 0);
    rows.sort((a, b) => (b.last || 0) - (a.last || 0));
    const totals = {
      owned: Object.keys(owned).length,
      started: rows.length,
      perfect: rows.filter((row) => row.got >= row.total || row.main === 1).length,
      achievements: rows.reduce((sum, row) => sum + row.got, 0),
      completion: rows.length ? Math.round(rows.reduce((sum, row) => sum + row.got / row.total, 0) / rows.length * 1000) / 10 : null,
      playtime: Object.values(owned).reduce((sum, item) => sum + (Number(item?.[1]) || 0), 0),
    };
    const games = rows.slice(0, limit).map((row) => ({
      appid: row.appid, got: row.got, total: row.total, last: row.last || 0, playtime: Number(owned[row.appid]?.[1]) || 0 }));

    const now = Math.floor(Date.now() / 1000);
    const latest = rows.find((row) => row.got < row.total);
    let hunting = null;
    if (latest && latest.last >= now - HUNTING_DAYS * DAY) {
      const week = this.sql.exec(`SELECT COUNT(*) AS n FROM games, json_each(games.data) WHERE games.appid = ?
        AND json_extract(value, '$.achieved') AND json_extract(value, '$.time') >= ?`, latest.appid, challengeWeek(now).start).toArray()[0]?.n ?? 0;
      hunting = { appid: latest.appid, got: latest.got, total: latest.total, last: latest.last, week };
    }
    const perfectAll = rows.filter((row) => row.got >= row.total || row.main === 1).map((row) => ({ appid: row.appid, at: row.last || 0 }));
    const perfects = perfectAll.slice(0, PERFECT_WALL);

    const rated = this.sql.exec("SELECT appid, got, rare FROM rarity").toArray();
    const ratedIds = new Set(rated.map((row) => row.appid));
    const started = new Set(rows.map((row) => row.appid));
    const rarity = { got: 0, rare: 0 };
    for (const row of rated) {
      if (!started.has(row.appid)) continue;
      rarity.got += row.got || 0;
      rarity.rare += row.rare || 0;
    }
    const unrated = rows.filter((row) => !ratedIds.has(row.appid)).length;
    return { totals, games, hunting, perfects, perfectAll, rarity, unrated };
  }

  /** Their progress in these games, as kept: { <appid>: { got, total, have: [the ids they have] } } (a game not kept: left out). */
  async progressOf(appids) {
    const out = {};
    for (const appid of appids.slice(0, 40)) {   // (a profile's hunts, favorites and help: 33 at most)
      const row = this.sql.exec(`SELECT json_array_length(data) AS total,
          (SELECT json_group_array(json_extract(value, '$.id')) FROM json_each(games.data) WHERE json_extract(value, '$.achieved')) AS have
        FROM games WHERE appid = ?`, appid).toArray()[0];
      if (!(row?.total > 0)) continue;
      const have = JSON.parse(row.have || "[]").map(String);
      out[appid] = { got: have.length, total: row.total, have };
    }
    return out;
  }

  /** Their minutes in one game, as Steam last listed them (0: none, hidden by them on Steam, or not in the list). */
  async minutesIn(appid) {
    const owned = JSON.parse(this.sql.exec("SELECT games FROM owned WHERE id = 1").toArray()[0]?.games ?? "{}");
    return Number(owned[appid]?.[1]) || 0;
  }

  /** What they have in one game, as kept: { <achievement id>: when (Unix seconds; 0: Steam didn't say) }; null when it isn't kept. */
  async unlocksOf(appid) {
    const row = this.sql.exec("SELECT data FROM games WHERE appid = ?", appid).toArray()[0];
    if (!row) return null;
    return Object.fromEntries(JSON.parse(row.data || "[]").filter((item) => item.achieved).map((item) => [String(item.id), item.time || 0]));
  }

  /** Used now: delete it all STORE_DAYS from now (moved on by each use, at most once a day). */
  async keep() {
    const at = Date.now() + STORE_DAYS * DAY * 1000;
    const current = await this.ctx.storage.getAlarm();
    if (!current || at - current > DAY * 1000) await this.ctx.storage.setAlarm(at);
  }

  async alarm() {
    await this.ctx.storage.deleteAll();
  }
}

// --- Anti-abuse: requests per visitor ------------------------------------------------------------

const memoryCounts = new Map();   // key → { minute, count }: the fallback, kept per Worker instance

/**
 * Whether this request may go ahead: under `perMinute` requests for `key` in the current minute.
 * Uses Cloudflare's rate limiting binding when there is one (counted across all of Cloudflare),
 * otherwise a count in this Worker instance's memory (good enough against one busy visitor).
 */
async function allowed(binding, key, perMinute) {
  if (binding?.limit) {
    try {
      return (await binding.limit({ key })).success;
    } catch {
      // the binding failed: fall through to the memory count rather than block everyone
    }
  }
  const minute = Math.floor(Date.now() / 60000);
  const entry = memoryCounts.get(key);
  if (!entry || entry.minute !== minute) {
    if (memoryCounts.size > 10000) memoryCounts.clear();   // keep the memory small
    memoryCounts.set(key, { minute, count: 1 });
    return true;
  }
  entry.count++;
  return entry.count <= perMinute;
}

// --- Anti-abuse: the daily cap --------------------------------------------------------------------

/** Seconds until the next midnight UTC, when the daily counts start again. */
function secondsUntilMidnight() {
  const now = new Date();
  const midnight = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
  return Math.max(1, Math.ceil((midnight - now.getTime()) / 1000));
}

/**
 * Whether this visitor still has requests left today (and counts this one). Each visitor has their
 * own DailyCounter. Without the DAILY_LIMIT binding, or when it fails, the request is let through.
 */
// The name the daily counters are kept under. Change it to give every visitor a fresh day at once
// (blocks, strikes and lookups cleared); the old counters still delete themselves at midnight.
const DAILY_GENERATION = "2";

/** This visitor's DailyCounter. */
const dailyCounter = (namespace, visitor) => namespace.get(namespace.idFromName(`${DAILY_GENERATION}:${visitor}`));

/** Counts one request refused by the per-minute limit: true when that makes the visitor blocked for the day. */
// `odd`: a request Cheevio's page never makes (malformed, or an address the helper doesn't have), as
// opposed to a per-minute refusal, which the page can meet once before it waits.
async function strikeToday(namespace, visitor, odd = false) {
  if (!namespace) return false;
  try {
    return await dailyCounter(namespace, visitor).strike(SPAM_STRIKES, odd);
  } catch (error) {
    trouble("daily strikes:", error);
    return false;
  }
}

/**
 * true when this request may go ahead; false past the daily limit, "big" past a big library's
 * allowance, "blocked" when the visitor is blocked for spamming today.
 */
async function allowedToday(namespace, visitor, player = "", loading = "", vip = false) {
  if (!namespace) return true;
  try {
    const counter = dailyCounter(namespace, visitor);
    return await counter.take(DAILY_LIMITS.all, player, loading, vip);
  } catch (error) {
    trouble("daily cap:", error);
    return true;
  }
}

/**
 * Whether this visitor may open `steamid` now: { allowed, used, next, after } (see DailyCounter.lookup).
 * Null without the binding or when it fails (let through).
 */
async function lookupToday(namespace, visitor, steamid, check = {}) {
  if (!namespace) return null;
  try {
    return await dailyCounter(namespace, visitor).lookup(steamid, check);
  } catch (error) {
    trouble("daily lookups:", error);
    return null;
  }
}

/**
 * One visitor's day: { day: "2026-12-06", all (requests), profiles (the steamids looked up) }. The
 * record deletes itself at midnight UTC (an alarm), so nothing is kept about anyone for longer than a day.
 */
export class DailyCounter extends DurableObject {
  // One step at a time: two requests can't read the same record and overwrite each other.
  // `work` runs once every earlier step of this object has fully finished.
  serial(work) {
    const run = (this.queue ??= Promise.resolve()).then(work, work);
    this.queue = run.then(() => undefined, () => undefined);
    return run;
  }

  /** Today's record (a new one, and the midnight alarm, on a new day). */
  async today() {
    const day = new Date().toISOString().slice(0, 10);
    const today = await this.ctx.storage.get("today");
    if (today?.day === day) return { profiles: [], ...today };   // used: the lookups counted
    await this.ctx.storage.setAlarm(Date.now() + secondsUntilMidnight() * 1000);
    return { day, all: 0, profiles: [] };
  }

  /**
   * Counts one request: { keys, grace } (allowed, with the key calls used today, and the profile that
   * may finish loading past VISITOR_DAILY_KEY_CALLS), false when the visitor has used `limit` today, or
   * "big" when `player` (a /progress request's) is a big library whose allowance for today is used up.
   * `loading`: the profile a /progress request loads; while under the share, it becomes the one with grace.
   */
  // `vip`: a VIP isn't held by a spam block (one on their network, from before or from someone else).
  async take(limit, player = "", loading = "", vip = false) {
    return this.serial(() => this.takeStep(limit, player, loading, vip));
  }

  async takeStep(limit, player = "", loading = "", vip = false) {
    const today = await this.today();
    if (today.blocked && !vip) return "blocked";
    if (today.all >= limit) return false;
    const size = player ? today.sizes?.[player] ?? 0 : 0;
    if (size >= BIG_LIBRARY) {
      const used = today.loads?.[player] ?? 0;
      if (used >= bigAllowance(size)) return "big";
      today.loads = { ...today.loads, [player]: used + 1 };
    }
    today.all++;
    if (loading && (today.keys ?? 0) < VISITOR_DAILY_KEY_CALLS) today.grace = loading;   // frozen once past the share
    await this.ctx.storage.put("today", today);
    // Allowed; the key calls used today (see VISITOR_DAILY_KEY_CALLS).
    return { keys: today.keys ?? 0, grace: today.grace ?? "" };
  }

  /** A new account from this network: `take` true takes one of today's `cap` places (false: none left), false gives one back. */
  async accountSlot(take, cap) {
    return this.serial(async () => {
      const today = await this.today();
      const made = today.accounts ?? 0;
      if (take && made >= cap) return false;
      today.accounts = Math.max(0, made + (take ? 1 : -1));
      await this.ctx.storage.put("today", today);
      return true;
    });
  }

  /** A browser's id new to the cheevos' counts: allowed for `cap` different ones a day from this network. */
  async newHunter(hunter, cap) {
    return this.serial(() => this.newHunterStep(hunter, cap));
  }

  async newHunterStep(hunter, cap) {
    const today = await this.today();
    const hunters = today.hunters ?? [];
    if (hunters.includes(hunter)) return true;
    if (hunters.length >= cap) return false;
    today.hunters = [...hunters, hunter];
    await this.ctx.storage.put("today", today);
    return true;
  }

  /** Today's use, read only: { day, requests, keys (Steam key calls), strikes, blocked }. */
  async usage() {
    const day = new Date().toISOString().slice(0, 10);
    const today = await this.ctx.storage.get("today");
    const now = today?.day === day ? today : {};
    return { day, requests: now.all ?? 0, keys: now.keys ?? 0, strikes: now.strikes ?? 0, blocked: Boolean(now.blocked) };
  }

  /** Counts `n` key calls this visitor's requests just made. */
  async addKeys(n) {
    return this.serial(() => this.addKeysStep(n));
  }

  async addKeysStep(n) {
    const today = await this.today();
    today.keys = (today.keys ?? 0) + n;
    await this.ctx.storage.put("today", today);
  }

  /** One request refused by the per-minute limit; `limit` of them today blocks the visitor. True when blocked. */
  async strike(limit, odd = false) {
    return this.serial(() => this.strikeStep(limit, odd));
  }

  async strikeStep(limit, odd = false) {
    const today = await this.today();
    if (today.blocked) return true;
    today.strikes = (today.strikes ?? 0) + 1;
    if (odd) today.odd = (today.odd ?? 0) + 1;   // requests Cheevio's page never makes (see HUMAN_SUSPICIOUS_STRIKES)
    if (today.strikes >= limit) today.blocked = true;
    await this.ctx.storage.put("today", today);
    return Boolean(today.blocked);
  }

  /** The owner lifts today's block (and its strikes). */
  async unblock() {
    return this.serial(() => this.unblockStep());
  }

  async unblockStep() {
    const today = await this.today();
    today.blocked = false;
    today.strikes = 0;
    today.odd = 0;
    await this.ctx.storage.put("today", today);
  }

  /** A big library was looked up: remember its size for today, for take(). */
  async noteSize(steamid, games) {
    return this.serial(() => this.noteSizeStep(steamid, games));
  }

  async noteSizeStep(steamid, games) {
    const today = await this.today();
    if (today.sizes?.[steamid] === games) return;
    today.sizes = { ...today.sizes, [steamid]: games };
    await this.ctx.storage.put("today", today);
  }

  /**
   * Where the visitor stands with new profiles today: { used, next (Unix seconds, 0: now), after
   * (the wait the next new one will start, minutes) }.
   */
  lookupState(today) {
    const used = today.profiles.length;
    const nextMs = (today.lastLookup ?? 0) + lookupWait(used) * 60000;
    return { used, next: nextMs > Date.now() ? Math.ceil(nextMs / 1000) : 0, after: lookupWait(used + 1) };
  }

  /**
   * Opens `steamid`: { allowed, used, next, after }. A profile already opened today is always
   * allowed and not counted again; a new one only once the wait after the last new one is over,
   * and once the visitor has passed today's human checks (`check`: which are on): { allowed: false,
   * puzzle: true } or { allowed: false, human: true } until then.
   */
  async lookup(steamid, check = {}) {
    return this.serial(() => this.lookupStep(steamid, check));
  }

  async lookupStep(steamid, check = {}) {
    const today = await this.today();
    if (today.profiles.includes(steamid)) return { allowed: true, ...this.lookupState(today) };
    const state = this.lookupState(today);
    if (state.next) return { allowed: false, ...state };
    // The human checks first (see "Human checks"): today's puzzle, then Turnstile when this visitor
    // looks suspicious.
    if (check.puzzle && !today.solved) return { allowed: false, puzzle: true, ...state };
    const suspicious = today.profiles.length >= HUMAN_SUSPICIOUS_LOOKUPS || (today.odd ?? 0) >= HUMAN_SUSPICIOUS_STRIKES
      || (today.strikes ?? 0) >= HUMAN_SUSPICIOUS_SLOWDOWNS;
    if (check.turnstile && suspicious && !today.human) return { allowed: false, human: true, ...state };
    const before = today.lastLookup ?? 0;
    today.profiles.push(steamid);
    today.lastLookup = Date.now();
    const at = today.lastLookup;   // giveBack rewinds the wait only if no later lookup came
    await this.ctx.storage.put("today", today);
    return { allowed: true, counted: true, before, at, ...this.lookupState(today) };
  }

  /**
   * A new profile counted by lookup() that turned out private: nothing could be loaded, so it's given
   * back (no longer counted, and the wait it started is undone: `before`, the last lookup's time then).
   */
  async giveBack(steamid, before, at) {
    return this.serial(() => this.giveBackStep(steamid, before, at));
  }

  async giveBackStep(steamid, before, at) {
    const today = await this.today();
    const index = today.profiles.lastIndexOf(steamid);
    if (index < 0) return this.lookupState(today);
    today.profiles.splice(index, 1);
    // Rewind the wait only when no lookup happened after this one (`at` is still the last).
    if (today.lastLookup === at) today.lastLookup = Number(before) || 0;
    await this.ctx.storage.put("today", today);
    return this.lookupState(today);
  }

  /** The visitor passed a human check: "solved" (the puzzle) or "human" (Turnstile), for the rest of today. */
  async markHuman(kind = "human") {
    return this.serial(() => this.markHumanStep(kind));
  }

  async markHumanStep(kind = "human") {
    const today = await this.today();
    if (today[kind]) return;
    today[kind] = true;
    await this.ctx.storage.put("today", today);
  }

  /** Where the visitor stands with new profiles today, without counting one: { used, next, after }. */
  async quota() {
    return this.lookupState(await this.today());
  }

  async alarm() {
    return this.serial(() => this.alarmStep());
  }

  async alarmStep() {
    await this.ctx.storage.deleteAll();
  }
}

// --- Human checks ------------------------------------------------------------------------------------
//
// Before a new profile opens, the helper wants to know a person is asking, not a script driving it to
// spend the Steam key. Both checks are noted in the visitor's DailyCounter record (on the server:
// nothing in the browser to edit) and hold for the rest of the UTC day. The owner and VIPs never see
// them; profiles already opened today don't ask.
//
// 1. The puzzle, for everyone, before their first new profile of the day: the page finds a number n
//    such that SHA-256(salt + n) starts with PUZZLE_BITS zero bits (about half a second on a phone,
//    nothing to click). It costs a script the same, so it stops lazy scripts, not determined ones.
//    The puzzle is signed by the helper (HMAC; key PUZZLE_SECRET, or the Steam key when that isn't
//    set) and tied to the visitor's network, so one answer can't be passed around. On while the
//    HUMAN_PUZZLE setting is "on".
// 2. Cloudflare Turnstile, only when a visitor looks suspicious: before their 5th new profile of the
//    day (HUMAN_SUSPICIOUS_LOOKUPS opened), after one request Cheevio's page never makes
//    (HUMAN_SUSPICIOUS_STRIKES), or after HUMAN_SUSPICIOUS_SLOWDOWNS per-minute refusals (requests Cheevio's page never makes). Most people never
//    see it. On only with both settings: TURNSTILE_SITE_KEY (a [vars] entry in wrangler.toml, public)
//    and the TURNSTILE_SECRET secret (npx wrangler secret put TURNSTILE_SECRET). If Cloudflare's check
//    can't be reached, the visitor is let through: their usual limits still hold, and an outage there
//    mustn't lock everyone out.

const PUZZLE_BITS = 18;              // ~262,000 tries on average
const PUZZLE_SECONDS = 300;          // a puzzle must be answered within this
const HUMAN_SUSPICIOUS_LOOKUPS = 4;  // new profiles already opened today: Turnstile before the 5th
const HUMAN_SUSPICIOUS_STRIKES = 1;  // requests Cheevio's page never makes (malformed, unknown address)
const HUMAN_SUSPICIOUS_SLOWDOWNS = 3; // per-minute refusals: the page meets one at most, then waits
const puzzleOn = (env) => env.HUMAN_PUZZLE === "on" && Boolean(env.DAILY_LIMIT && (env.PUZZLE_SECRET || env.STEAM_API_KEY));

const hex = (bytes) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");

/** The helper's signature over `text` (hex). */
async function puzzleSignature(env, text) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(`cheevio-puzzle:${env.PUZZLE_SECRET || env.STEAM_API_KEY}`),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(text)));
}

/** True when `hash` (bytes) starts with `bits` zero bits. */
function leadingZeros(hash, bits) {
  const bytes = new Uint8Array(hash);
  for (let i = 0; i < bits; i++) if (bytes[i >> 3] & (0x80 >> (i & 7))) return false;
  return true;
}

async function puzzle(url, env, cors, visitor) {
  if (!puzzleOn(env)) return reply({ solved: true }, 200, cors);
  const now = Math.floor(Date.now() / 1000);
  const q = url.searchParams;
  if (!q.has("n")) {
    const salt = hex(crypto.getRandomValues(new Uint8Array(8)));
    const expires = now + PUZZLE_SECONDS;
    const signature = await puzzleSignature(env, `${visitor}|${salt}|${PUZZLE_BITS}|${expires}`);
    return reply({ salt, bits: PUZZLE_BITS, expires, signature }, 200, cors);
  }
  const salt = q.get("salt") ?? "", bits = Number(q.get("bits")), expires = Number(q.get("expires"));
  const n = q.get("n") ?? "", signature = q.get("signature") ?? "";
  const wrong = () => reply({ error: "The quick check didn't work out. Reload to try again.", puzzle: true }, 403, cors);
  if (!/^[0-9a-f]{16}$/.test(salt) || !/^\d{1,12}$/.test(n) || bits !== PUZZLE_BITS || !(expires >= now)) return wrong();
  if (signature !== await puzzleSignature(env, `${visitor}|${salt}|${bits}|${expires}`)) return wrong();
  if (!leadingZeros(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(salt + n)), bits)) return wrong();
  await dailyCounter(env.DAILY_LIMIT, visitor).markHuman("solved");
  return reply({ solved: true }, 200, cors);
}

const TURNSTILE_VERIFY = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const humanCheckOn = (env) => Boolean(env.TURNSTILE_SECRET && env.TURNSTILE_SITE_KEY && env.DAILY_LIMIT);

async function humanCheck(url, env, cors, visitor, address) {
  if (!humanCheckOn(env)) return reply({ human: true }, 200, cors);
  const token = url.searchParams.get("token") ?? "";
  if (!token || token.length > 2048) return reply({ error: "No check to confirm." }, 400, cors);
  let passed;
  try {
    const body = new FormData();
    body.append("secret", env.TURNSTILE_SECRET);
    body.append("response", token);
    if (address) body.append("remoteip", address);
    const response = await fetch(TURNSTILE_VERIFY, { method: "POST", body });
    if (!response.ok) throw new Error(`Turnstile answered ${response.status}`);
    const result = await response.json();
    passed = result.success === true;
    if (!passed) console.log("human check failed:", (result["error-codes"] ?? []).join(","));
  } catch (error) {
    trouble("human check (let through):", error);   // Cloudflare's check is down: don't lock people out
    passed = true;
  }
  if (!passed) {
    return reply({ error: "The check didn't go through. Try it once more.", human: true, sitekey: env.TURNSTILE_SITE_KEY }, 403, cors);
  }
  await dailyCounter(env.DAILY_LIMIT, visitor).markHuman("human");
  return reply({ human: true }, 200, cors);
}

// --- Shared game data: one store per game -------------------------------------------------------------

// A game's global percentages and its store's list of achievements are the same for everyone, and
// don't need the key. Each data centre's cache keeps them (as before); behind that, the game's
// GameStore (a Durable Object, binding GAMES) keeps one copy for every data centre, so Steam is asked
// at most once a day per game, worldwide, instead of once a day in each data centre. Without the
// binding, each data centre asks Steam itself.
const GAME_DATA = {
  percents: { cache: "percents", fetch: fetchPercents },
  listed: { cache: "achievements3", fetch: fetchGameAchievements },   // ("achievements" until 2026-12-17: without percentages)
};
const GAME_STORE_DAYS = 30;   // a game's store deletes itself this long after it was last used
let gameStores = null;        // env.GAMES (set by each request: the same for all of them)
// A request's asks of the stores (its ctx → appid → the answer): a game's two kinds come in one, as each ask is billed.
const gameAsks = new WeakMap();

/** Both kinds of a game's shared data from its store ({ percents, listed }, see GameStore.get), kept in this data centre's cache. */
function askGameStore(ctx, appid) {
  if (!gameAsks.has(ctx)) gameAsks.set(ctx, new Map());
  const asks = gameAsks.get(ctx);
  if (!asks.has(appid)) {
    asks.set(appid, gameStores.get(gameStores.idFromName(String(appid))).all(appid).then((answers) => {
      for (const [kind, { value, age }] of Object.entries(answers)) {
        // Kept here until the store's copy is a day old (an hour at least).
        if (value != null) ctx.waitUntil(cachePut(`${GAME_DATA[kind].cache}/${appid}`, value, Math.max(3600, DAY - age)));
      }
      return answers;
    }));
  }
  return asks.get(appid);
}

/**
 * A game's shared data (`kind`: see GAME_DATA): from this data centre's cache, else from the game's
 * store (which asks Steam when its copy is a day old), else from Steam. Throws as the fetch does.
 */
async function sharedGameData(ctx, kind, appid) {
  const { cache, fetch: fromSteam } = GAME_DATA[kind];
  const key = `${cache}/${appid}`;
  const kept = await cacheGet(key);
  if (kept) return kept;
  let answer = null;
  if (gameStores) {
    try {
      answer = (await askGameStore(ctx, appid))[kind];
    } catch (error) {
      trouble("game store:", error);   // the store itself failed (not Steam): ask Steam here
    }
  }
  if (answer?.failed) throw new Error(answer.failed);
  if (answer) return answer.value;
  const value = await fromSteam(appid);
  if (value != null) ctx.waitUntil(cachePut(key, value, DAY));
  return value;
}

/** One game's shared data (see sharedGameData): a row per kind, with when Steam was asked. */
export class GameStore extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec("CREATE TABLE IF NOT EXISTS data (kind TEXT PRIMARY KEY, value TEXT, at INTEGER)");
    this.asking = new Map();   // kind → the request to Steam under way (many data centres may ask at once)
  }

  /** Every kind at once: { percents, listed }, each as get() gives it. */
  async all(appid) {
    return Object.fromEntries(await Promise.all(Object.keys(GAME_DATA).map(async (kind) => [kind, await this.get(kind, appid)])));
  }

  /**
   * { value, age } (age: seconds since Steam was asked), asking Steam when the copy is a day old;
   * { failed: message } when Steam won't say and there's no copy (an older copy answers meanwhile).
   */
  async get(kind, appid) {
    if (!GAME_DATA[kind]) return { failed: `No such data: ${kind}` };
    await this.keep();
    // Kept under its cache's name, which carries the version ("achievements3"): a new version in GAME_DATA
    // leaves the older copy unused here as well, not just in the data centres' caches.
    const name = GAME_DATA[kind].cache;
    const row = this.sql.exec("SELECT value, at FROM data WHERE kind = ?", name).toArray()[0];
    const now = Date.now();
    if (row && now - row.at < DAY * 1000) return { value: JSON.parse(row.value), age: Math.floor((now - row.at) / 1000) };
    if (!this.asking.has(name)) {
      this.asking.set(name, (async () => {
        const value = await GAME_DATA[kind].fetch(appid);
        this.sql.exec(`INSERT INTO data (kind, value, at) VALUES (?, ?, ?)
          ON CONFLICT (kind) DO UPDATE SET value = excluded.value, at = excluded.at`, name, JSON.stringify(value), Date.now());
        return value;
      })().finally(() => this.asking.delete(name)));
    }
    try {
      return { value: await this.asking.get(name), age: 0 };
    } catch (error) {
      // Steam failed: the older copy, if any, for another hour (data centres keep it that long).
      if (row) return { value: JSON.parse(row.value), age: DAY - 3600 };
      return { failed: String(error?.message ?? error) };
    }
  }

  /** Used now: delete it all GAME_STORE_DAYS from now (moved on by each use, at most once a day). */
  async keep() {
    const at = Date.now() + GAME_STORE_DAYS * DAY * 1000;
    const current = await this.ctx.storage.getAlarm();
    if (!current || at - current > DAY * 1000) await this.ctx.storage.setAlarm(at);
  }

  async alarm() {
    await this.ctx.storage.deleteAll();
  }
}

// --- Shared ---------------------------------------------------------------------------------------

// --- Site-wide guard: the Steam key's calls for the whole day -----------------------------------------

// The key allows about STEAM_DAILY_CALLS a day for everyone together. Past STEAM_GUARD of them (counted
// by UTC day), Steam isn't asked about games' achievements any more until midnight UTC: what's kept
// still answers (profiles opened recently, quick refreshes), the rest waits. Profile lookups and game
// pages still go ahead: they're a few calls each.
const STEAM_DAILY_CALLS = 100000;
const STEAM_GUARD = 99000;        // 99%: the last 1,000 left for profile lookups and game pages

// The day's calls are counted in this copy's memory and added to the Scoreboard's total now and then
// (FLUSH_CALLS calls or FLUSH_MS, whichever first): one database write per batch, not per call. The
// total that comes back tells this copy where the whole site stands.
const FLUSH_CALLS = 50;
const FLUSH_MS = 20000;
const steamCalls = { day: "", pending: 0, total: 0, flushedAt: 0, kinds: {}, players: {} };
const STEAM_REPORT_DAYS = 7;   // days of calls by method and by player kept for /guard
const STEAM_REPORT_TOP = 20;   // players listed there

const utcToday = () => new Date().toISOString().slice(0, 10);

/** One call to Steam with the key (`url`: what was asked; its method and player are counted too). */
function countSteamCall(url = "") {
  const day = utcToday();
  if (steamCalls.day !== day) Object.assign(steamCalls, { day, pending: 0, total: 0, flushedAt: 0, kinds: {}, players: {} });
  steamCalls.pending++;
  let kind = "other";
  let steamid = "";
  try {
    const parsed = new URL(url);
    kind = parsed.pathname.split("/").filter(Boolean).at(-2) ?? "other";   // …/ISteamUserStats/GetPlayerAchievements/v1/
    steamid = parsed.searchParams.get("steamid") ?? parsed.searchParams.get("steamids") ?? "";
  } catch { /* not a URL: counted as "other" */ }
  steamCalls.kinds[kind] = (steamCalls.kinds[kind] ?? 0) + 1;
  if (/^7656\d{13}$/.test(steamid)) steamCalls.players[steamid] = (steamCalls.players[steamid] ?? 0) + 1;
}

/** The day's key calls site-wide, as far as this copy knows. */
const steamCallsKnown = () => (steamCalls.day === utcToday() ? steamCalls.total + steamCalls.pending : 0);

/** A runner that lets at most `size` of the functions given to it run at once (the rest queue). */
function limiter(size) {
  let running = 0;
  const queue = [];
  const next = () => {
    if (running >= size || !queue.length) return;
    running++;
    const { make, resolve, reject } = queue.shift();
    make().then(resolve, reject).finally(() => { running--; next(); });
  };
  return (make) => new Promise((resolve, reject) => { queue.push({ make, resolve, reject }); next(); });
}

/** Whether the day's calls are past STEAM_GUARD, as far as this copy knows. */
const steamBusy = () => steamCalls.day === utcToday() && steamCalls.total + steamCalls.pending >= STEAM_GUARD;

/**
 * How much of today's Steam allowance for achievements is left, 0–100 (%), for the page's meter; null
 * when unknown. From the site's count (read at most once a minute per data centre: no Steam call).
 */
async function steamFuel(env, ctx) {
  const day = utcToday();
  const known = await cached(ctx, `steam-today/${day}`, async () =>
    ({ calls: (await board(env, (it) => it.steamCallsToday(day))) ?? null }), 60).catch(() => null);
  if (known?.calls == null) return null;
  const calls = known.calls + (steamCalls.day === day ? steamCalls.pending : 0);
  return Math.max(0, Math.min(100, Math.floor(((STEAM_GUARD - calls) / STEAM_GUARD) * 100)));
}

/** Adds this copy's counted calls to the site's total when due (in the background, after answering). */
function flushSteamCalls(env, ctx) {
  const health = steamHealth.report;
  if (!env.SCOREBOARD || (!steamCalls.pending && !health.refused && !health.pauses.length)) return;
  // (A pause goes out at once; the rest now and then.)
  if (!health.pauses.length && steamCalls.pending < FLUSH_CALLS && Date.now() - steamCalls.flushedAt < FLUSH_MS) return;
  const { pending, kinds, players } = steamCalls;
  const day = steamCalls.day || utcToday();
  Object.assign(steamCalls, { pending: 0, flushedAt: Date.now(), kinds: {}, players: {} });
  steamHealth.report = { refused: 0, pauses: [] };
  ctx.waitUntil(board(env, (it) => it.addSteamCalls(day, pending, kinds, players, health)).then((total) => {
    if (Number.isFinite(total)) {
      if (steamCalls.day === day) steamCalls.total = total;
      return;
    }
    // Not written (the scoreboard didn't answer): the counts go back, to go out with the next flush, so the
    // day's guard still sees every call made. (Not past midnight: a new day counts from nothing.)
    if ((steamCalls.day || utcToday()) !== day) return;
    steamCalls.pending += pending;
    const add = (into, from) => { for (const [key, n] of Object.entries(from)) into[key] = (into[key] ?? 0) + n; };
    add(steamCalls.kinds, kinds);
    add(steamCalls.players, players);
    steamHealth.report.refused += health.refused;
    steamHealth.report.pauses.unshift(...health.pauses);
  }));
}

// --- Steam's health: an outage breaker, and a key Steam refuses ---------------------------------------

// Outage: when Steam keeps failing (OUTAGE_ERRORS server errors or timeouts within OUTAGE_WINDOW_MS),
// stop asking it for OUTAGE_PAUSE_MS instead of retrying into it: failed calls still use the key's
// allowance. Bad key: when Steam refuses the key itself (401/403 on calls that only fail that way, or
// 429: the key's own limit) KEY_ERRORS times within KEY_WINDOW_MS, stop for KEY_PAUSE_MS, then try
// again. Both are this copy's memory: each copy finds out on its own within a few calls.
const OUTAGE_ERRORS = 15;
const OUTAGE_WINDOW_MS = 30 * 1000;
const OUTAGE_PAUSE_MS = 60 * 1000;
const KEY_ERRORS = 3;
const KEY_WINDOW_MS = 5 * 60 * 1000;
const KEY_PAUSE_MS = 10 * 60 * 1000;
// (report: what /guard is told next, see flushSteamCalls: key refusals counted, and the pauses started.)
const steamHealth = { errors: [], keyErrors: [], outageUntil: 0, keyDownUntil: 0, report: { refused: 0, pauses: [] } };

/** While Steam is paused: an error saying why (`outage` or `keyDown`); else null. */
function steamPaused() {
  const now = Date.now();
  if (steamHealth.keyDownUntil > now) return Object.assign(new Error("Steam refuses the key for now"), { keyDown: true });
  if (steamHealth.outageUntil > now) return Object.assign(new Error("Steam is having trouble"), { outage: true });
  return null;
}

/** Throws (without calling Steam) while Steam is paused. */
function steamGate() {
  const paused = steamPaused();
  if (paused) throw paused;
}

/**
 * Notes how a call to Steam went: its HTTP status (0: no answer at all). `keyRefusal`: a 401/403 here
 * can only mean the key (not a private profile, as GetPlayerAchievements' 403 does).
 */
function noteSteam(status, keyRefusal = false) {
  const now = Date.now();
  const recent = (list, window) => list.filter((at) => now - at < window);
  if (status === 429 || status === 401 || (keyRefusal && status === 403)) {
    steamHealth.keyErrors = [...recent(steamHealth.keyErrors, KEY_WINDOW_MS), now];
    steamHealth.report.refused++;
    if (steamHealth.keyErrors.length >= KEY_ERRORS && steamHealth.keyDownUntil <= now) {
      steamHealth.keyDownUntil = now + KEY_PAUSE_MS;
      steamHealth.report.pauses.push({ at: now, kind: "key", colo: steamHealth.colo ?? "" });
      steamHealth.keyErrors = [];
      trouble("Steam refuses the key: pausing Steam calls for", KEY_PAUSE_MS / 60000, "minutes");
    }
  } else if (status === 0 || status >= 500) {
    steamHealth.errors = [...recent(steamHealth.errors, OUTAGE_WINDOW_MS), now];
    if (steamHealth.errors.length >= OUTAGE_ERRORS && steamHealth.outageUntil <= now) {
      steamHealth.outageUntil = now + OUTAGE_PAUSE_MS;
      steamHealth.report.pauses.push({ at: now, kind: "outage", colo: steamHealth.colo ?? "" });
      steamHealth.errors = [];
      trouble("Steam keeps failing: pausing Steam calls for", OUTAGE_PAUSE_MS / 1000, "seconds");
    }
  }
}

/** The answer while Steam is paused: 503 with how long to wait (Retry-After). */
function steamPausedReply(error, cors) {
  const until = error.keyDown ? steamHealth.keyDownUntil : steamHealth.outageUntil;
  const seconds = Math.max(5, Math.ceil((until - Date.now()) / 1000));
  return reply({
    error: "Steam isn't answering right now, so Cheevio is giving it a moment. Try again in a few minutes.",
    steamDown: true,
  }, 503, { ...cors, "Retry-After": String(seconds), "Access-Control-Expose-Headers": "Retry-After" });
}

/** fetch() for a call to Steam with the key: gated, counted, and its outcome noted. */
async function steamFetch(url, keyRefusal = false) {
  steamGate();
  countSteamCall(url);
  let response;
  try {
    response = await fetch(url);
  } catch (error) {
    noteSteam(0);
    throw error;
  }
  noteSteam(response.status, keyRefusal);
  return response;
}

/** GET a Steam Web API method and read its JSON. */
async function steam(method, params) {
  const url = `${STEAM_API}/${method}/?${new URLSearchParams(params)}`;
  // With the key: every method called this way answers 401/403 only for a bad key.
  const response = params.key ? await steamFetch(url, true) : await fetch(url);
  if (!response.ok) throw new Error(`${method}: HTTP ${response.status}`);
  return response.json();
}

/** A value from the Worker's cache, or made by `make` and kept for `seconds` (`fresh`: made anew either way). */
async function cached(ctx, key, make, seconds, fresh = false) {
  const cache = caches.default;
  const cacheKey = new Request(`https://cheevio.cache/${key}`);
  const hit = fresh ? null : await cache.match(cacheKey);
  if (hit) return hit.json();
  const value = await make();
  if (value != null) {
    ctx.waitUntil(cache.put(cacheKey, new Response(JSON.stringify(value), {
      headers: { "Cache-Control": `max-age=${seconds}` },
    })));
  }
  return value;
}

/**
 * After the owner hid a player or put one back: the lists kept longer than a minute are made anew (the home page's,
 * this week's and last week's challenge, the honours). In this data centre only: elsewhere they run out by themselves.
 */
async function dropKeptLists() {
  const week = challengeWeek();
  const before = challengeWeek(week.start - 1);
  await Promise.allSettled([`home/${SCORE_RULES}/${week.key}`, `challenge/${week.key}/${week.challenge.id}`,
    `challenge/${before.key}/${before.challenge.id}`, "honours", `total/${SCORE_RULES}`, `countries/${SCORE_RULES}`]
    .map((key) => caches.default.delete(new Request(`https://cheevio.cache/${key}`))));
}

/** Keep `value` in the Worker's cache for `seconds`. */
function cachePut(key, value, seconds) {
  return caches.default.put(new Request(`https://cheevio.cache/${key}`), new Response(JSON.stringify(value), {
    headers: { "Cache-Control": `max-age=${seconds}` },
  }));
}

/** A value from the Worker's cache, or null (nothing is made or kept). */
async function cacheGet(key) {
  const hit = await caches.default.match(new Request(`https://cheevio.cache/${key}`));
  return hit ? hit.json() : null;
}

/**
 * Like cached(), for a big answer: kept as text and handed back unread, so a reuse costs no CPU time
 * reading and writing JSON. `make` returns { text, note?, keep? } or null: `note` is a short text
 * kept beside it (in a header), `keep: false` answers without keeping. Returns { text, note }.
 */
async function cachedText(ctx, key, make, seconds, fresh = false, maxAge = Infinity) {
  const cache = caches.default;
  const cacheKey = new Request(`https://cheevio.cache/${key}`);
  const hit = fresh ? null : await cache.match(cacheKey);
  // maxAge: a kept answer older than this (seconds) is made anew (and kept again) for this request.
  const age = hit ? (Date.now() - Number(hit.headers.get("X-At") || 0)) / 1000 : 0;
  if (hit && age <= maxAge) return { text: await hit.text(), note: hit.headers.get("X-Note") ?? "" };
  const made = await make();
  if (made && made.keep !== false) {
    ctx.waitUntil(cache.put(cacheKey, new Response(made.text, {
      headers: { "Cache-Control": `max-age=${made.seconds ?? seconds}`, "X-Note": made.note ?? "", "X-At": String(Date.now()) },
    })));
  }
  return made && { text: made.text, note: made.note ?? "" };
}

/**
 * The visitor a request is counted under: an IPv4 address as it is ("::ffff:1.2.3.4" → "1.2.3.4"),
 * an IPv6 address as its /64 network ("2001:db8:1:2:3:4:5:6" → "2001:db8:1:2::/64").
 */
function network(address) {
  if (address.includes(".")) return address.slice(address.lastIndexOf(":") + 1);   // IPv4 (also mapped into IPv6)
  if (!address.includes(":")) return address;
  const [head, tail = ""] = address.toLowerCase().split("::");
  const front = head ? head.split(":") : [];
  const back = tail ? tail.split(":") : [];
  const groups = [...front, ...Array(Math.max(0, 8 - front.length - back.length)).fill("0"), ...back];
  return `${groups.slice(0, 4).map((group) => (parseInt(group, 16) || 0).toString(16)).join(":")}::/64`;
}

/** A setting with several values separated by commas → a list ("a, b" → ["a", "b"]). */
const list = (setting) => String(setting ?? "").split(",").map((item) => item.trim()).filter(Boolean);

// --- Friends of Cheevio (VIPs), managed in the owner's page (?admin on the site) --------------------
// Each one: a Steam profile and a personal link's code (VIP_CODE_LENGTH letters and digits, random),
// kept in the Scoreboard's `vips` table. The code makes its browser a VIP (X-Cheevio-Vip); the Steam
// ID gives the profile the Friend of Cheevio flair (GET /vips: the IDs only, never the codes).
// Only the owner's address (EXEMPT_IPS, TEST_IPS) may list, add or take back (/vips/list, /add,
// /remove): not the owner's link code, so a leaked link can't make VIPs.
const VIP_CODE_LENGTH = 16;
const VIP_CODE_SECONDS = 60;   // how long this copy trusts what it found for a code (a revoked one stops within this)
const VIP_IDS_SECONDS = 60;    // GET /vips is kept this long at the edge
const vipCodeCache = new Map();    // code → { ok, at }: this copy's memory, so a VIP's requests don't each ask the database

/** Whether this copy found `code` a Friend of Cheevio's lately (VIP_KNOWN_SECONDS), without asking the database. */
const VIP_KNOWN_SECONDS = 600;
const knownVipCode = (code) => {
  const known = vipCodeCache.get(code);
  return Boolean(known?.ok && Date.now() - known.at < VIP_KNOWN_SECONDS * 1000);
};

/** Whether `code` is a Friend of Cheevio's (asked of the Scoreboard at most every VIP_CODE_SECONDS per code). */
async function isVipCode(env, code) {
  if (!/^[A-Za-z0-9]{12,40}$/.test(code)) return false;
  const known = vipCodeCache.get(code);
  if (known && Date.now() - known.at < VIP_CODE_SECONDS * 1000) return known.ok;
  const ok = Boolean(await board(env, (it) => it.vipByCode(code)));
  if (vipCodeCache.size > 1000) vipCodeCache.clear();
  vipCodeCache.set(code, { ok, at: Date.now() });
  return ok;
}

/** A new random code: letters and digits. */
function newVipCode() {
  const letters = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";   // no 0/O, 1/l/I
  const bytes = crypto.getRandomValues(new Uint8Array(VIP_CODE_LENGTH));
  return Array.from(bytes, (byte) => letters[byte % letters.length]).join("");
}

/** GET /vips: the Friends of Cheevio's Steam IDs, for their flair (public; never the codes). */
async function vipIds(env, ctx, cors) {
  const ids = await cached(ctx, "vips", async () => ({ ids: (await board(env, (it) => it.vipSteamIds())) ?? [] }), VIP_IDS_SECONDS)
    .catch(() => ({ ids: [] }));
  return reply(ids ?? { ids: [] }, 200, { ...cors, "Cache-Control": "no-store" });
}

/**
 * The owner's panel: /vips/list, /vips/add?profile=<link, name or ID>, /vips/remove?steamid=, /vips/friends?profile=
 * (a profile and its Steam friends, with where each is: see Scoreboard.ownerStatus), /vips/sizes?ids= (their game counts); and Cheevio
 * accounts: /vips/accounts?q=, /vips/accounts/rename?name=&to=, /vips/accounts/delete?name=, .../ban?name=&days=&why=,
 * .../freeze?name=&on=&why=, .../comments?by=, .../comments/clear?name=, .../words, .../message?name=&text=, .../problems, .../backup?from=, .../help, .../growth, .../log and .../switches.
 * Off the scoreboard: /vips/hidden, /vips/hidden/add?profile=&why=, /vips/hidden/remove?steamid=.
 */
const OWNER_FRIENDS_MAX = 500;   // /vips/friends: the most friends listed (5 summary calls)
const NOTICE_MAX = 240;          // the site notice's most characters
const NOTICES_PLANNED = 10;      // planned for later, at once
const OWNER_SIZES_AT_ONCE = 10;  // /vips/sizes: profiles counted per request
// Signed in to the owner's Cheevio account (OWNER_ACCOUNT in social.js; the OWNER_ACCOUNT variable overrides it), the owner's
// page answers from any address too. (/scoreboard/hide and /guard, typed in the address bar, stay the owner's address only.)

const whoNames = new Map();   // session → { name, at }: this copy's memory, so a big load doesn't ask for the name each time
const WHO_MS = 10 * 60 * 1000;

/** Notes who made this request's Steam calls (`usage`: how many, and for which profile), for the owner's page (Scoreboard: steam_who). */
async function noteWho(request, env, visitor, exempt, { keys, steamid }) {
  const day = utcToday();
  const token = (request.headers.get("X-Cheevio-Session") ?? "").slice(0, 100);
  let name = "";
  if (token && env.ACCOUNTS) {
    const known = whoNames.get(token);
    if (known && Date.now() - known.at < WHO_MS) name = known.name;
    else {
      name = (await env.ACCOUNTS.get(env.ACCOUNTS.idFromName("accounts")).signedIn(token, Math.floor(Date.now() / 1000)))?.name ?? "";
      if (whoNames.size > 500) whoNames.clear();
      whoNames.set(token, { name, at: Date.now() });
    }
  }
  let who = name ? `@${name}` : exempt ? "owner" : "";
  if (!who) {
    const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`cheevio-who/${env.STEAM_API_KEY}/${day}/${visitor}`));
    who = [...new Uint8Array(hash)].slice(0, 8).map((byte) => byte.toString(16).padStart(2, "0")).join("");
  }
  await board(env, (it) => it.addWho(day, who, steamid, keys));
}

/** Whether this request is signed in (X-Cheevio-Session) to the owner's Cheevio account. */
async function ownerSignedIn(request, env) {
  const token = (request.headers.get("X-Cheevio-Session") ?? "").slice(0, 100);
  if (!token || !env.ACCOUNTS) return false;
  const account = await env.ACCOUNTS.get(env.ACCOUNTS.idFromName("accounts")).signedIn(token, Math.floor(Date.now() / 1000)).catch(() => null);
  return Boolean(account?.name_key) && account.name_key === String(env.OWNER_ACCOUNT || OWNER_ACCOUNT).toLowerCase();
}

async function vipsAdmin(url, env, ctx, cors, owner, request) {
  if (!owner) return reply({ error: "Not found." }, 404, cors);
  if (url.pathname.startsWith("/vips/accounts")) return accountsAdmin(url, env, cors, request);
  if (!env.SCOREBOARD) return reply({ error: "The scoreboard isn't set up yet." }, 502, cors);
  const done = (body) => reply(body, 200, { ...cors, "Cache-Control": "no-store" });
  const all = async () => (await board(env, (it) => it.vipList())) ?? [];
  // What the owner did, in the log (kept with the accounts: social.js, adminNote). Never in the way of doing it.
  const log = async (what, who = "", note = "") => {
    try { await env.ACCOUNTS?.get(env.ACCOUNTS.idFromName("accounts")).adminNote(what, who, note); } catch (error) { trouble("admin log:", error); }
  };
  const nameOf = async (steamid) => (await playerSummary(steamid, env, ctx).catch(() => null))?.name || steamid;
  if (url.pathname.startsWith("/vips/hidden")) {
    // (Asked with the owner's header, as the accounts' tools: see accountsAdmin.)
    if (request.headers.get("X-Cheevio-Owner") !== "1") return reply({ error: "Not found." }, 404, cors);
    let added = "";
    // (Straight from the scoreboard, not through board(), which keeps a failure quiet: the owner must hear of one.)
    const hide = async (...asked) => {
      try { await env.SCOREBOARD.get(env.SCOREBOARD.idFromName("global")).hide(...asked); await dropKeptLists(); return true; } catch (error) { trouble("hide:", error); return false; }
    };
    const failed = () => reply({ error: "That didn't work. Try again in a moment." }, 502, cors);
    if (url.pathname === "/vips/hidden/add") {
      const steamid = await resolveSteamId(url.searchParams.get("profile") ?? "", env, ctx);
      if (!steamid) return reply({ error: "No Steam profile found for that." }, 400, cors);
      const why = String(url.searchParams.get("why") ?? "").replace(/\s+/g, " ").trim().slice(0, 120);
      if (!await hide(steamid, true, why)) return failed();
      added = await nameOf(steamid);
      await log("hide", added, why);
    } else if (url.pathname === "/vips/hidden/remove") {
      const steamid = url.searchParams.get("steamid") ?? "";
      if (!/^7656\d{13}$/.test(steamid)) return reply({ error: "Give ?steamid= (the 17-digit id)." }, 400, cors);
      if (!await hide(steamid, false)) return failed();
      await log("unhide", await nameOf(steamid));
    } else if (url.pathname !== "/vips/hidden") return reply({ error: "Not found." }, 404, cors);
    const rows = (await board(env, (it) => it.hiddenList())) ?? [];
    const people = {};
    for (let i = 0; i < rows.length; i += 100) {   // (Steam: up to 100 a call; without an answer, only the ids)
      const data = await steam("ISteamUser/GetPlayerSummaries/v2", { key: env.STEAM_API_KEY, steamids: rows.slice(i, i + 100).map((row) => row.steamid).join(",") }).catch(() => null);
      for (const item of data?.response?.players ?? []) people[item.steamid] = { name: String(item.personaname ?? ""), avatar: String(item.avatarmedium ?? item.avatarfull ?? "") };
    }
    return done({ ...(added ? { added } : {}), hidden: rows.map((row) => ({ name: "", avatar: "", ...people[row.steamid], ...row, why: row.why ?? "" })) });
  }
  if (url.pathname === "/vips/list") return done({ vips: await all() });
  if (url.pathname === "/vips/add") {
    const steamid = await resolveSteamId(url.searchParams.get("profile") ?? "", env, ctx);
    if (!steamid) return reply({ error: "No Steam profile found for that." }, 400, cors);
    const summary = await playerSummary(steamid, env, ctx).catch(() => null);
    const added = await board(env, (it) => it.vipAdd(steamid, summary?.name ?? "", summary?.avatar ?? "", newVipCode(),
      Math.floor(Date.now() / 1000)));
    await log("vip-add", summary?.name || steamid);
    return done({ added, vips: await all() });
  }
  if (url.pathname === "/vips/friends") {
    // A profile and its Steam friends, for the owner to pick which to load (the page loads them, as visits do).
    const steamid = await resolveSteamId(url.searchParams.get("profile") ?? "", env, ctx);
    if (!steamid) return reply({ error: "No Steam profile found for that." }, 400, cors);
    try {
      const friends = await friendIds(steamid, env, ctx);
      const ids = [steamid, ...friends.ids.slice(0, OWNER_FRIENDS_MAX)];
      const people = {};
      for (let i = 0; i < ids.length; i += 100) {   // (Steam: up to 100 a call)
        const data = await steam("ISteamUser/GetPlayerSummaries/v2", { key: env.STEAM_API_KEY, steamids: ids.slice(i, i + 100).join(",") });
        for (const item of data?.response?.players ?? []) {
          people[item.steamid] = { name: String(item.personaname ?? ""), avatar: String(item.avatarmedium ?? item.avatarfull ?? ""),
            public: item.communityvisibilitystate === 3 };
        }
      }
      const status = (await board(env, (it) => it.ownerStatus(ids))) ?? {};
      const sizes = (await board(env, (it) => it.ownerSizes(ids))) ?? {};
      const card = (id) => ({ steamid: id, name: "", avatar: "", public: false, ...people[id], status: status[id] ?? "", games: sizes[id] ?? null });
      return done({ player: card(steamid), friends: ids.slice(1).map(card), private: Boolean(friends.private), total: friends.ids.length });
    } catch (error) {
      return reply({ error: `Steam didn't answer (${String(error.message ?? error)}). Try again in a minute.` }, 502, cors);
    }
  }
  if (url.pathname === "/vips/guard") return guardReport(env, cors, true);
  if (url.pathname === "/vips/recount") {
    // A player's count started again (one stuck "being counted", or a score that looks wrong): the page then loads it fresh.
    const steamid = await resolveSteamId(url.searchParams.get("profile") ?? "", env, ctx);
    if (!steamid) return reply({ error: "No Steam profile found for that." }, 400, cors);
    await board(env, (it) => it.unrank(steamid));
    return done({ steamid });
  }
  if (url.pathname === "/vips/preload") return done((await board(env, (it) => it.preloadAdmin(utcToday()))) ?? {});
  if (url.pathname === "/vips/preload/add") {
    const steamid = await resolveSteamId(url.searchParams.get("profile") ?? "", env, ctx);
    if (!steamid) return reply({ error: "No Steam profile found for that." }, 400, cors);
    await board(env, (it) => it.preloadAdd([steamid], 0));   // tier 0: the owner's own picks, first in line
    return done((await board(env, (it) => it.preloadAdmin(utcToday()))) ?? {});
  }
  if (url.pathname === "/vips/preload/remove") {
    await board(env, (it) => it.preloadRemove(url.searchParams.get("steamid") ?? ""));
    return done((await board(env, (it) => it.preloadAdmin(utcToday()))) ?? {});
  }
  if (url.pathname === "/vips/preload/tonight") {
    // On or off for today's preload hour, whatever the day's use says (auto: as the rule decides at the hour).
    const day = utcToday();
    const total = await seedSteamCalls(env, day);
    await board(env, (it) => it.preloadTonight(day, url.searchParams.get("on") ?? "auto", Number.isFinite(total) ? total : 0));
    return done((await board(env, (it) => it.preloadAdmin(day))) ?? {});
  }
  // (Planned ones: their times in seconds, as the page's other times.)
  const notices = async () => {
    const notice = (await board(env, (it) => it.notice(Date.now()))) ?? null;
    const planned = (await board(env, (it) => it.planned())) ?? [];
    return done({ notice, planned: planned.map((item) => ({ ...item, from: Math.floor(item.from / 1000), until: Math.floor(item.until / 1000) })) });
  };
  if (url.pathname === "/vips/notice") return notices();
  if (url.pathname === "/vips/notice/cancel") {
    const gone = await board(env, (it) => it.unplanNotice(Number(url.searchParams.get("id")) || 0));
    if (gone) await log("notice-cancel", "", `"${gone.text}"`);
    return notices();
  }
  if (url.pathname === "/vips/notice/set") {
    // The site notice (on every page, through /pulse): text, for `hours` (0 or no text: taken down).
    const text = String(url.searchParams.get("text") ?? "").replace(/\s+/g, " ").trim().slice(0, NOTICE_MAX);
    const hours = Math.min(Math.max(Number(url.searchParams.get("hours")) || 0, 0), 24 * 30);
    const tone = url.searchParams.get("tone") === "warn" ? "warn" : "info";
    const from = (Number(url.searchParams.get("from")) || 0) * 1000;
    if (from) {
      // Planned: it goes up by itself then.
      if (!text || !hours) return reply({ error: "Write the notice first." }, 400, cors);
      if (from <= Date.now() || from > Date.now() + 366 * DAY * 1000) return reply({ error: "Pick a day and time within the next year." }, 400, cors);
      const planned = await board(env, (it) => it.planNotice({ text, tone, from, until: from + hours * 3600 * 1000 }));
      if (planned === null) return reply({ error: "That didn't work. Try again in a moment." }, 502, cors);
      if (!planned) return reply({ error: `${NOTICES_PLANNED} planned notices is the most. Cancel one first.` }, 400, cors);
      await log("notice-plan", "", `"${text}" from ${new Date(from).toUTCString().slice(5, 22)} UTC, for ${hours} ${hours === 1 ? "hour" : "hours"}`);
      return notices();
    }
    await board(env, (it) => it.setNotice(text && hours ? { text, tone, until: Date.now() + hours * 3600 * 1000 } : null));
    await (text && hours ? log("notice", "", `"${text}" for ${hours} ${hours === 1 ? "hour" : "hours"}`) : log("notice-off"));
    return notices();
  }
  if (url.pathname === "/vips/blocks") return done({ blocks: (await board(env, (it) => it.blockList(utcToday()))) ?? [], strikes: SPAM_STRIKES });
  if (url.pathname === "/vips/blocks/lift") {
    const visitor = url.searchParams.get("visitor") ?? "";
    if (!visitor || !env.DAILY_LIMIT) return reply({ error: "Nothing to lift." }, 400, cors);
    await dailyCounter(env.DAILY_LIMIT, visitor).unblock();
    blocked.delete(visitor);   // this copy at once; the others within BLOCK_RECHECK_MS
    await board(env, (it) => it.unblock(visitor));
    await log("lift");   // (not whose: a visitor's address is forgotten at midnight)
    return done({ blocks: (await board(env, (it) => it.blockList(utcToday()))) ?? [] });
  }
  if (url.pathname === "/vips/sizes") {
    // How many games (with achievements) each of up to OWNER_SIZES_AT_ONCE profiles has: { steamid: games, or null
    // when Steam didn't say }. 0: none, or its game details are private. One GetOwnedGames each.
    const ids = String(url.searchParams.get("ids") ?? "").split(",").filter((id) => /^7656\d{13}$/.test(id)).slice(0, OWNER_SIZES_AT_ONCE);
    const counts = await Promise.all(ids.map((id) => listedGames(id, env).then((games) => games.length, () => null)));
    return done({ sizes: Object.fromEntries(ids.map((id, i) => [id, counts[i]])) });
  }
  if (url.pathname === "/vips/remove") {
    const steamid = url.searchParams.get("steamid") ?? "";
    if (!/^7656\d{13}$/.test(steamid)) return reply({ error: "Give ?steamid= (the 17-digit id)." }, 400, cors);
    const was = (await all()).find((row) => row.steamid === steamid);
    await board(env, (it) => it.vipRemove(steamid));
    await log("vip-remove", was?.name || steamid);
    vipCodeCache.clear();   // this copy forgets at once; others within VIP_CODE_SECONDS
    return done({ vips: await all() });
  }
  return reply({ error: "Not found." }, 404, { ...cors, "X-Cheevio-Unknown": "1" });
}

/**
 * The owner's account tools (past the owner's-address check). Only with the X-Cheevio-Owner header: a page
 * can't send it to the helper without the browser asking first (and the helper answers only Cheevio's own
 * pages), so another site the owner visits can't delete accounts with a plain link or picture.
 */
async function accountsAdmin(url, env, cors, request) {
  if (request.headers.get("X-Cheevio-Owner") !== "1") return reply({ error: "Not found." }, 404, cors);
  if (!env.ACCOUNTS) return reply({ error: "Accounts aren't set up yet." }, 502, cors);
  const accounts = env.ACCOUNTS.get(env.ACCOUNTS.idFromName("accounts"));
  const done = (answer) => reply(answer.body ?? answer, answer.status ?? 200, { ...cors, "Cache-Control": "no-store" });
  const name = url.searchParams.get("name") ?? "";
  if (url.pathname === "/vips/accounts") return done(await accounts.adminList(url.searchParams.get("q") ?? ""));
  if (url.pathname === "/vips/accounts/rename") return done(await accounts.adminRename(name, url.searchParams.get("to") ?? "", url.searchParams.get("why") ?? "", url.searchParams.get("tell") === "1"));
  if (url.pathname === "/vips/accounts/warn") return done(await accounts.adminWarn(name, url.searchParams.get("why") ?? ""));
  if (url.pathname === "/vips/accounts/warn/remove") return done(await accounts.adminWarnRemove(name, url.searchParams.get("id")));
  if (url.pathname === "/vips/accounts/note") return done(await accounts.adminAccountNote(name, url.searchParams.get("text") ?? ""));
  if (url.pathname === "/vips/accounts/note/remove") return done(await accounts.adminAccountNoteRemove(name, url.searchParams.get("id")));
  if (url.pathname === "/vips/accounts/cheevo") {
    const id = url.searchParams.get("id") ?? "";
    const answer = await accounts.adminCheevo(name, id, url.searchParams.get("on") === "1");
    if (answer.dropFeat) await board(env, (it) => it.dropFeat(answer.dropFeat, id));   // out of its rarity count too
    delete answer.dropFeat;
    return done(answer);
  }
  if (url.pathname === "/vips/accounts/bin") return done(await accounts.adminBin());
  if (url.pathname === "/vips/accounts/bin/back") return done(await accounts.adminBinBack(url.searchParams.get("id")));
  if (url.pathname === "/vips/accounts/bin/empty") return done(await accounts.adminBinEmpty(url.searchParams.get("id")));
  if (url.pathname === "/vips/accounts/today") {
    const answer = await accounts.adminToday();
    // The notices, with the bans that end: what comes first, first.
    const up = await board(env, (it) => it.notice(Date.now())).catch(() => null);
    const planned = (await board(env, (it) => it.planned()).catch(() => null)) ?? [];
    answer.body.coming = [...answer.body.coming, ...(up ? [{ kind: "notice-end", at: Math.floor(up.until / 1000), text: up.text }] : []),
      ...planned.map((item) => ({ kind: "notice", at: Math.floor(item.from / 1000), text: item.text }))].sort((a, b) => a.at - b.at);
    return done(answer);
  }
  if (url.pathname === "/vips/accounts/details") return done(await accounts.adminDetails(name));
  if (url.pathname === "/vips/accounts/signout") return done(await accounts.adminSignOut(name));
  if (url.pathname === "/vips/accounts/ban") {
    // (`on`, without `days`: a page from before bans that end.)
    const days = url.searchParams.get("days") ?? (url.searchParams.get("on") === "1" ? -1 : 0);
    return done(await accounts.adminCommentBan(name, days, url.searchParams.get("why") ?? ""));
  }
  if (url.pathname === "/vips/accounts/freeze") return done(await accounts.adminFreeze(name, url.searchParams.get("on") === "1", url.searchParams.get("why") ?? ""));
  if (url.pathname === "/vips/accounts/comments/clear") return done(await accounts.adminCommentsClear(name));
  if (url.pathname === "/vips/accounts/help") return done(await accounts.adminHelp());
  if (url.pathname === "/vips/accounts/help/ok") return done(await accounts.adminHelpDone(name, url.searchParams.get("appid"), false));
  if (url.pathname === "/vips/accounts/help/delete") return done(await accounts.adminHelpDone(name, url.searchParams.get("appid"), true));
  if (url.pathname === "/vips/accounts/photos") return done(await accounts.adminPhotos());
  if (url.pathname === "/vips/accounts/photos/set") return done(await accounts.adminPhoto(url.searchParams.get("id"), url.searchParams.get("ok") === "1", url.searchParams.get("why") ?? ""));
  if (url.pathname === "/vips/accounts/chats") return done(await accounts.adminChats());
  if (url.pathname === "/vips/accounts/chats/ok") return done(await accounts.adminChatDone(url.searchParams.get("id")));
  if (url.pathname === "/vips/accounts/growth") return done(await accounts.adminGrowth());
  if (url.pathname === "/vips/accounts/log") return done(await accounts.adminLog(url.searchParams.get("before") ?? 0));
  if (url.pathname === "/vips/accounts/switches") {
    const which = url.searchParams.get("which");
    return done(which ? await accounts.adminSwitch(which, url.searchParams.get("on") === "1") : await accounts.switches());
  }
  if (url.pathname === "/vips/accounts/unlink") {
    const answer = await accounts.adminUnlink(name);
    if (answer.unhide) await board(env, (it) => it.selfHide(answer.unhide, false));   // (not verified now: a hide of its own ends)
    delete answer.unhide;
    return done(answer);
  }
  if (url.pathname === "/vips/accounts/comments") return done(await accounts.adminComments(url.searchParams.get("before") ?? 0, url.searchParams.get("flagged") === "1",
    url.searchParams.get("by") ?? "", url.searchParams.get("has") ?? ""));
  if (url.pathname === "/vips/accounts/comments/clear-text") return done(await accounts.adminCommentsClearText(url.searchParams.get("has") ?? ""));
  if (url.pathname === "/vips/accounts/words") return done(await accounts.adminWords());
  if (url.pathname === "/vips/accounts/words/set") return done(await accounts.adminWordSet(url.searchParams.get("word") ?? "", url.searchParams.get("stop") === "1"));
  if (url.pathname === "/vips/accounts/words/remove") return done(await accounts.adminWordRemove(url.searchParams.get("word") ?? ""));
  if (url.pathname === "/vips/accounts/message") return done(await accounts.adminMessage(name, url.searchParams.get("text") ?? ""));
  if (url.pathname === "/vips/accounts/problems") return done(await accounts.adminProblems());
  if (url.pathname === "/vips/accounts/problems/clear") return done(await accounts.adminProblemClear(url.searchParams.get("id")));
  if (url.pathname === "/vips/accounts/backup") return done(await accounts.adminBackup(url.searchParams.get("from")));
  if (url.pathname === "/vips/accounts/comments/ok") return done(await accounts.adminCommentOk(url.searchParams.get("id")));
  if (url.pathname === "/vips/accounts/comments/delete") return done(await accounts.adminDeleteComment(url.searchParams.get("id")));
  if (url.pathname === "/vips/accounts/delete") {
    const answer = await accounts.adminDelete(name);
    if (answer.hunter) await board(env, (it) => it.dropHunter(answer.hunter));   // out of the rarity counts too
    if (answer.unhide) await board(env, (it) => it.selfHide(answer.unhide, false));   // (hidden by itself: back, no account now)
    delete answer.unhide;
    return done(answer);
  }
  return reply({ error: "Not found." }, 404, cors);
}

/** Every VIP code: the VIP_CODES list, and each VIP_CODE_<name> secret (one VIP's code each). */
const vipCodes = (env) => [
  ...list(env.VIP_CODES),
  ...Object.keys(env).filter((name) => name.startsWith("VIP_CODE_")).flatMap((name) => list(env[name])),
];

// --- Spending guard -------------------------------------------------------------------------------

// What Workers Paid includes each billing cycle, for the whole account (beyond it, each is billed).
const INCLUDED = {
  requests: 10_000_000,          // Worker requests
  cpuMs: 30_000_000,             // Worker CPU time, ms
  objectRequests: 1_000_000,     // Durable Object requests
  objectGbSeconds: 400_000,      // Durable Object duration, GB-s
  rowsRead: 25_000_000_000,      // Durable Object SQLite rows read
  rowsWritten: 50_000_000,       // Durable Object SQLite rows written
};
// What each million past that costs, in dollars. A million begun is billed whole (pricing, 2027-01-02), so the first
// GB-second too many costs $12.50.
const MILLION_COSTS = { requests: 0.3, cpuMs: 0.02, objectRequests: 0.15, objectGbSeconds: 12.5, rowsRead: 0.001, rowsWritten: 1 };
const EXTRA_MAX = 1.5;           // dollars past the plan the guard allows a cycle: the owner pays 2 euros at most, tax included
const GUARD_SHARE = 0.9;         // it counts the usage as if this were 90% of it: room for the 15 minutes between checks
const GUARD_SCRIPT = "cheevio";  // this Worker's name (wrangler.toml)

/** What `usage` costs past the plan, in dollars: { extra: { name: dollars } (those over), total }. */
function extraCost(usage) {
  const extra = {};
  for (const [name, included] of Object.entries(INCLUDED)) {
    const over = (usage[name] ?? 0) - included;
    if (over > 0) extra[name] = Math.ceil(over / 1e6) * MILLION_COSTS[name];
  }
  return { extra, total: Math.round(Object.values(extra).reduce((sum, cost) => sum + cost, 0) * 1000) / 1000 };
}

/** Whether the bill is about to go past EXTRA_MAX: the usage's cost with GUARD_SHARE's room on top. */
const overBudget = (usage) => extraCost(Object.fromEntries(Object.entries(usage).map(([name, n]) => [name, n / GUARD_SHARE]))).total > EXTRA_MAX;

/** Check this cycle's usage: switch the Worker off before it costs more than EXTRA_MAX extra, back on in a new cycle. */
async function guardSpending(env) {
  if (!env.CF_API_TOKEN || !env.CF_ACCOUNT_ID) return;   // not set up
  const cycle = cycleStart(env.BILLING_DAY);
  const usage = await accountUsage(env, cycle);
  const over = overBudget(usage);
  const off = (await board(env, (it) => it.guardOff())) ?? "";
  // (Off already, yet reachable: a deploy switched it on again. Off once more, else nothing would hold the costs.)
  if (over && (!off || await isReachable(env))) {
    await setReachable(env, false);
    await board(env, (it) => it.setGuardOff(cycle.toISOString()));
    trouble("spending guard: switched off, the extra costs near", `$${EXTRA_MAX}`, JSON.stringify(usage));
  } else if (!over && off) {
    // Only what the guard itself switched off, and (usage only grows within a cycle) in a new cycle.
    await setReachable(env, true);
    await board(env, (it) => it.setGuardOff(""));
    console.log("spending guard: switched back on", JSON.stringify(usage));
  }
}

/** The owner's look at the guard: this cycle's usage against what's included. */
async function guardReport(env, cors, owner) {
  if (!owner) return reply({ error: "Not found." }, 404, cors);
  // The Steam key's calls today: the site's total so far, with this copy's not yet added.
  const day = utcToday();
  const yesterday = new Date(Date.parse(day) - DAY * 1000).toISOString().slice(0, 10);
  const [today, before] = await Promise.all([day, yesterday].map((which) => board(env, (it) => it.steamReport(which))));
  const counted = today?.calls ?? 0;
  const steam = {
    day,
    calls: counted + (steamCalls.day === day ? steamCalls.pending : 0),
    guard: STEAM_GUARD,
    bigLibraryGuard: BIG_GUARD,
    limit: STEAM_DAILY_CALLS,
    resetsIn: `${Math.floor(secondsUntilMidnight() / 3600)} h ${Math.floor((secondsUntilMidnight() % 3600) / 60)} min`,
    // By Steam method and by player (counted from now on; this copy's last few calls not added yet).
    byMethod: today?.byMethod ?? {},
    topPlayers: today?.topPlayers ?? [],
    who: (await board(env, (it) => it.whoReport(day))) ?? [],
    // Steam refusing: calls refused (429 and the like), and the pauses that caused ("key": 10 minutes for
    // that copy, "outage": a minute). Pauses after big loads: lower BIG_PARALLEL (or the page's CONCURRENT).
    health: { refused: (today?.refused ?? 0) + steamHealth.report.refused, pauses: [...steamHealth.report.pauses.map((pause) =>
      ({ ...pause, at: new Date(pause.at).toISOString() })), ...(today?.pauses ?? [])], pauseMinutes: { key: KEY_PAUSE_MS / 60000, outage: OUTAGE_PAUSE_MS / 60000 } },
    yesterday: before ? { day: yesterday, ...before } : null,
  };
  // The end-of-day preload: on only when the day had used under PRELOAD_BELOW of Steam's allowance by its hour.
  const kept = await board(env, (it) => it.preloadReport());
  const preload = {
    hourUtc: PRELOAD_HOUR, onWhenUnder: STEAM_DAILY_CALLS * PRELOAD_BELOW,
    note: "Preloaded profiles go on the scoreboard once all their games are counted (not the weekly challenge).",
    days: kept?.days ?? [], profiles: kept?.states ?? {},
  };
  if (!env.CF_API_TOKEN || !env.CF_ACCOUNT_ID) {
    return reply({ steam, preload, spending: "Set the CF_ACCOUNT_ID and CF_API_TOKEN secrets to see it." }, 200, { ...cors, "Cache-Control": "no-store" });
  }
  const cycle = cycleStart(env.BILLING_DAY);
  try {
    const usage = await accountUsage(env, cycle);
    return reply({
      steam, preload,
      cycleStart: cycle.toISOString(), usage, included: INCLUDED, share: GUARD_SHARE,
      ...extraCost(usage), extraMax: EXTRA_MAX, off: (await board(env, (it) => it.guardOff())) ?? "",
      reachable: await isReachable(env),   // whether the workers.dev address is on (and the token can see it)
    }, 200, { ...cors, "Cache-Control": "no-store" });
  } catch (error) {
    return reply({ steam, preload, error: String(error.message ?? error) }, 502, cors);
  }
}

/** When the current billing cycle began: the last BILLING_DAY (1–28; else the 1st) at midnight UTC. */
function cycleStart(billingDay) {
  const day = Math.min(28, Math.max(1, Number.parseInt(billingDay, 10) || 1));
  const now = new Date();
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), day));
  if (start > now) start.setUTCMonth(start.getUTCMonth() - 1);
  return start;
}

/** The account's usage since `since`, from Cloudflare's GraphQL analytics (the figures it bills on). */
async function accountUsage(env, since) {
  const query = `query ($account: String!, $start: Time!, $end: Time!) {
    viewer { accounts(filter: { accountTag: $account }) {
      workers: workersInvocationsAdaptive(limit: 1, filter: { datetime_geq: $start, datetime_leq: $end }) {
        sum { requests cpuTimeUs }
      }
      objects: durableObjectsInvocationsAdaptiveGroups(limit: 1, filter: { datetime_geq: $start, datetime_leq: $end }) {
        sum { requests }
      }
      periodic: durableObjectsPeriodicGroups(limit: 1, filter: { datetime_geq: $start, datetime_leq: $end }) {
        sum { activeTime rowsRead rowsWritten }
      }
    } }
  }`;
  const response = await fetch("https://api.cloudflare.com/client/v4/graphql", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.CF_API_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify({ query, variables: { account: env.CF_ACCOUNT_ID, start: since.toISOString(), end: new Date().toISOString() } }),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || data?.errors?.length || !data?.data?.viewer?.accounts?.[0]) {
    throw new Error(`analytics: HTTP ${response.status} ${JSON.stringify(data?.errors ?? null).slice(0, 300)}`);
  }
  const account = data.data.viewer.accounts[0];
  const workers = account.workers?.[0]?.sum ?? {};
  const objects = account.objects?.[0]?.sum ?? {};
  const periodic = account.periodic?.[0]?.sum ?? {};
  return {
    requests: Number(workers.requests) || 0,
    cpuMs: Math.round((Number(workers.cpuTimeUs) || 0) / 1000),
    objectRequests: Number(objects.requests) || 0,
    // Billed at 128 MB for as long as an object is active (activeTime: microseconds).
    objectGbSeconds: Math.round(((Number(periodic.activeTime) || 0) / 1e6) * 0.125),
    rowsRead: Number(periodic.rowsRead) || 0,
    rowsWritten: Number(periodic.rowsWritten) || 0,
  };
}

/** Whether this Worker's workers.dev address is on. */
async function isReachable(env) {
  const response = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${env.CF_ACCOUNT_ID}/workers/scripts/${GUARD_SCRIPT}/subdomain`,
    { headers: { Authorization: `Bearer ${env.CF_API_TOKEN}` } });
  if (!response.ok) throw new Error(`workers.dev status: HTTP ${response.status} ${(await response.text()).slice(0, 300)}`);
  return Boolean((await response.json())?.result?.enabled);
}

/** Switch this Worker's workers.dev address (and its preview addresses) on or off. */
async function setReachable(env, enabled) {
  const response = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${env.CF_ACCOUNT_ID}/workers/scripts/${GUARD_SCRIPT}/subdomain`, {
      method: "POST",
      headers: { Authorization: `Bearer ${env.CF_API_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({ enabled, previews_enabled: enabled }),
    });
  if (!response.ok) throw new Error(`workers.dev switch: HTTP ${response.status} ${(await response.text()).slice(0, 300)}`);
}

/** Only Cheevio's own pages (ALLOWED_ORIGINS) may read the answers. */
function corsHeaders(request, env) {
  const origin = request.headers.get("Origin") ?? "";
  const allowed = list(env.ALLOWED_ORIGINS);
  // X-Cheevio-Vip: a VIP's code (only VIPs' pages send it, so only their requests need the browser's
  // preflight check, which it then remembers for Access-Control-Max-Age seconds).
  const headers = {
    // (POST and the rest: the accounts' requests, accounts.js; X-Cheevio-Session: a signed-in page's token.)
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Allow-Headers": "X-Cheevio-Vip, X-Cheevio-Session, X-Cheevio-Owner, Content-Type",
    "Access-Control-Max-Age": "7200", Vary: "Origin",
  };
  if (allowed.includes(origin)) headers["Access-Control-Allow-Origin"] = origin;
  return headers;
}

function reply(body, status, headers) {
  return replyText(JSON.stringify(body), status, headers);
}

/** An answer that is JSON text already. */
function replyText(text, status, headers) {
  return new Response(text, {
    status,
    headers: { ...headers, "Content-Type": "application/json; charset=utf-8" },
  });
}
