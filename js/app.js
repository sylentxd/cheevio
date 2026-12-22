/* Cheevio: app.js
   The whole page, in three views picked by the address:
     ./                        home: paste a Steam profile link
     ./?u=<profile>            a player: overview, rarest and recent unlocks, every game with achievements
     ./?u=<profile>&app=<id>   one game: every achievement, unlocked or not, with how rare it is
     ./?u=<profile>&wrapped=<year>  the player's year in review ("Wrapped")
     ./?u=<profile>&on-this-day  the player's unlocks on this date in past years ("On this day")
     ./?board                  the scoreboard: everyone counted so far, by Hunt Score
     ./?board&among=challenge  the weekly challenge: the Steam group's members by Hunt Score gained this week (any game)
     ./?board&among=friends    only your Steam friends (of the ♡ profile); &among=group: Cheevio's Steam group
     ./?features               Cheevio's features, and what it does differently from other achievement sites (?why: the old address)
     ./?hunt-score             the Hunt Score explained: how many points an achievement is worth

   A player's games are checked in the background, 25 at a time (most recently played first), and
   the overview fills in as they arrive. Going from a game back to the player reuses what is loaded.
   Once loaded, a player's stats are saved in this browser (js/store.js): the next visit shows them
   at once, and Steam is only asked again with "Refresh", at most every refreshCooldown() (2 to 10
   minutes by library size; not for the owner and VIPs, whom the helper recognises by IP). */

(() => {
  "use strict";
  const {
    make, safeUrl, makeLink, makeNavLink, makeImage, memory, format, RARITIES, rarity, headerImage, api, share, score, store,
  } = window.cheevio;

  const app = document.getElementById("app");
  const topSearch = document.getElementById("top-search");
  // What an account carries to every device: said the same way everywhere (perks, features, FAQ).
  const ACCOUNT_SYNCS = "your cheevos, ♡ profile, pins, recent profiles and games, and settings";
  /** "1 game", "3 games": a count and its noun, singular or plural. */
  const counted = (count, one, many = `${one}s`) => `${format.number(count)} ${Number(count) === 1 ? one : many}`;

  const CONCURRENT = 6;          // /progress requests running at once (4 until 2026-12-16: raised for speed; lower it if /guard shows Steam refusing)
  const LIST_KEY = "cheevio.list";
  const LAST_KEY = "cheevio.last";        // the last profile (older pages); RECENT_KEY replaces it
  const RECENT_KEY = "cheevio.recent";    // the last RECENT_MAX profiles looked up: [{ input, steamid, name, avatar }]
  const MINE_KEY = "cheevio.mine";        // the visitor's own profile (the heart): { input, steamid, name, avatar }
  const SAVED_KEY = "cheevio.saved";      // profiles saved with the pin (at most SAVED_MAX), the same shape
  const RECENT_MAX = 5;
  const RECENT_GAMES_KEY = "cheevio.recentGames";   // the last RECENT_GAMES_MAX games opened: [{ appid, name, input, owner, at }]
  const RECENT_GAMES_MAX = 6;
  const GAME_SORT_KEY = "cheevio.gameSort";   // a game's achievements: their order
  const SAVED_MAX = 5;
  const FREE_KEY = "cheevio.free";       // whether the helper last said this visitor has no cooldown
  // "Bookmark Cheevio", once, for a new visitor: "due" on the first visit (nothing of Cheevio's in this
  // browser yet), "shown" once it has been (see offerSuggestion).
  const BOOKMARK_KEY = "cheevio.bookmark";
  // "Join the Steam group": now and then (GROUP_CHANCE of visits), for everyone, never on the visit
  // with the bookmark one. "joined" once they've followed the link: then never again (see offerSuggestion).
  const GROUP_KEY = "cheevio.group";
  const GROUP_CHANCE = 0.2;
  // OG Hunter: the hunters who joined after Sylent (#1), up to #1000, by their number (never given again: worker/social.js).
  const OG_FIRST = 2, OG_LAST = 1000;
  const isOgHunter = (number) => Number.isInteger(number) && number >= OG_FIRST && number <= OG_LAST;
  // Signed out with cheevos only in this browser: now and then, a suggestion to keep them with an account
  // (offerSuggestion). { at: when it was last shown (ms), count: how many cheevos then }.
  const CLAIM_KEY = "cheevio.claimNudge";
  const CLAIM_MIN = 5;                          // cheevos before the first one
  const CLAIM_EVERY_MS = 3 * 24 * 3600 * 1000;  // and at most this often, only once there are more than last time
  const GROUP_URL = "https://steamcommunity.com/groups/cheevio";
  try {
    if (!Object.keys(localStorage).some((key) => key.startsWith("cheevio."))) memory.set(BOOKMARK_KEY, "due");
  } catch { /* storage unavailable: no offer */ }
  // Seconds between refreshes of one profile, by library size: a big one costs many more Steam calls.
  // The helper keeps its answers for the shortest of these (PLAYER_SECONDS in worker/cheevio.js).
  const REFRESH_COOLDOWNS = [
    { games: 1000, seconds: 24 * 3600 },   // 1,000 games or more: a full load (every game) once a day
    { games: 300, seconds: 5 * 60 },     // 300 to 999
    { games: 0, seconds: 2 * 60 },       // fewer than 300
  ];
  // A quick refresh (only the games played since) of a 1,000+ library: the helper asks Steam for its game list
  // anew this often (BIG_REFRESH_SECONDS in worker/cheevio.js).
  const BIG_QUICK_REFRESH_SECONDS = 10 * 60;
  const refreshCooldown = (profile) =>
    REFRESH_COOLDOWNS.find(({ games }) => (profile?.games.length ?? 0) >= games).seconds;
  const STEAM_PRIVACY_URL = "https://steamcommunity.com/my/edit/settings";

  /**
   * Everything known about one player being loaded. `player` is the one on screen; Compare loads
   * its other side into a second one (compareLoad), at the same time.
   */
  const newLoad = () => ({
    input: null,          // as typed in the address (?u=)
    profile: null,        // the helper's /profile answer
    loading: null,        // the promise of that answer
    progress: new Map(),  // appid → achievements
    failed: new Set(),    // appids that could not be loaded
    checked: 0,           // games answered so far (with or without achievements)
    waitUntil: 0,         // while the helper's limit per visitor is reached: when to carry on
    outForToday: false,   // the helper's daily cap is reached (true; "big": a big library's daily load; "blocked": spam; "steam": Steam refuses for a while): the rest waits
    busy: false,          // the helper's site-wide guard held some games back today (Steam's allowance nearly used up)
    run: 0,               // which background load is current (a new player stops the old one)
    savedAt: 0,           // when the stats on screen were loaded from Steam (Unix seconds); 0 while loading
    fullAt: 0,            // when every game was last loaded (a quick refresh only loads the ones played since)
    loadStart: null,      // { at, checked, done } when the current load began (and ended): for "about 3 minutes left"
    full: true,           // whether the current load is of every game (for saving it halfway)
    retrying: false,      // "Try again" is loading the games that failed
    abort: null,          // cancels the current load's requests when a new one starts
    inFlight: new Set(),  // the /progress requests under way: { size, at }, for the loading bar between answers
    expedition: null,     // a 2,500+ library: { day, used, limit, at } from the helper (see makeExpedition)
    requestMs: 1500,      // how long a /progress request takes, lately (a running average)
    onProgress: null,     // for a load not on screen (Compare's other side): called as its games arrive
  });
  const player = newLoad();
  const compareLoad = newLoad();

  /**
   * Games checked, counting the requests under way in part (by how long they've been waiting against
   * how long one usually takes, at most 90% each): the loading bar fills smoothly between answers
   * instead of jumping a whole batch at a time. Only for showing: state.checked is the real count.
   */
  function estimatedChecked(state = player) {
    const now = Date.now();
    if (state.waitUntil > now) return state.checked;   // a break: nothing is under way
    let partial = 0;
    for (const request of state.inFlight) partial += request.size * Math.min(0.9, (now - request.at) / state.requestMs);
    return state.checked + partial;
  }

  /** A timer of the view on screen (the Refresh countdown); stopped when the view changes. */
  let viewTimer = null;

  /** Called when more of the player's games arrive; set by the view on screen. */
  let onProgress = null;

  // --- Address and navigation -----------------------------------------------------------------------

  /**
   * What was typed → what goes in ?u=: the custom name or the 17-digit SteamID64. Accepts a full
   * profile link (also with a page after it, like …/id/name/games), "id/name", "profiles/7656…",
   * a SteamID64 or just the custom name.
   */
  function profileKey(input) {
    const text = String(input).trim().replace(/[?#].*$/, "").replace(/\/+$/, "");
    return text.match(/(?:^|\/)(?:id|profiles)\/([^/]+)/i)?.[1] ?? text;
  }

  function go(params, { replace = false } = {}) {
    // Remember how far down this page was, so Back can return to the same place.
    if (!replace) history.replaceState({ ...history.state, scroll: window.scrollY }, "");
    const query = new URLSearchParams(params).toString();
    history[replace ? "replaceState" : "pushState"](null, "", query ? `?${query}` : location.pathname);
    route();
    window.scrollTo(0, 0);
    if (!replace) fadePageIn();
  }

  /** Another page: it fades in softly, and once more when what it was loading takes the loader's place. */
  let fadeWatch = null;
  function fadePageIn() {
    fadeWatch?.disconnect();
    fadeWatch = null;
    if (!app.animate || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const fade = () => app.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220, easing: "ease-out" });
    const loading = () => Boolean(app.querySelector(":scope > .loading"));
    fade();
    if (!loading()) return;
    fadeWatch = new MutationObserver((_, watch) => {
      if (loading()) return;
      watch.disconnect();
      fade();
    });
    fadeWatch.observe(app, { childList: true });
  }

  // Counts the pages routed to: a page still waiting on an answer (or its error) when this moved on stays quiet.
  let routeTurn = 0;

  function route() {
    routeTurn++;
    placeNotice(false);   // (the home page puts it back: showHome)
    const params = new URLSearchParams(location.search);
    const input = params.get("u")?.trim();   // (an address with only spaces: the home page, not an empty lookup)
    const appid = Number(params.get("app"));
    onProgress = null;
    clearInterval(viewTimer);
    clearTimeout(personCardTimer);
    closePersonCard();   // (a hunter's card left open over the page that was)
    closeOnlineList();
    placeCat();
    placeDontPress();
    openTopMenu(false);
    // The top bar's link to this page (?board, ?features) is marked, so you can see where you are.
    // (In the app: the sidebar's links too — buildAppShell.)
    for (const link of document.querySelectorAll(".topbar-nav, .topbar-menu-link, .app-side-link")) {
      const [page] = new URL(link.href).searchParams.keys();
      if (page && params.has(page)) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    }
    // The sidebar's Home has no ?page of its own: it is current when the address has no page either.
    const homeLink = document.querySelector(".app-side-link[data-app-home]");
    if (homeLink) {
      if ([...params.keys()].length) homeLink.removeAttribute("aria-current");
      else homeLink.setAttribute("aria-current", "page");
    }
    drawAppRecents();   // (the app's sidebar; no-op in a browser)
    placeSlider();
    if (params.has("board")) return showBoard();
    if (params.has("why")) {   // the old address of the features page
      history.replaceState(history.state, "", "?features");
      return route();
    }
    if (params.has("features")) return showFeatures();
    if (params.has("expedition")) return showExpeditionInfo();
    if (params.has("admin")) return showAdmin();
    if (params.has("achievements")) return showAchievementsPage();
    if (params.has("p")) return showSocialProfile(params.get("p"));
    if (params.has("hunter")) return showSocialProfile(`Hunter #${params.get("hunter").replace(/\D/g, "")}`);   // (from when profiles went by number: on to ?p=)
    if (params.has("account")) return showAccountPage();
    if (params.has("hunt-score")) return showHuntScore();
    if (params.has("privacy")) return showPrivacy();
    if (params.has("settings")) return showSettings();
    if (params.has("journal")) return showJournal();
    if (params.has("ranks")) {   // the old address, from when there were ranks
      history.replaceState(null, "", "?hunt-score");
      return route();
    }
    if (!input) return showHome();
    if (Number.isInteger(appid) && appid > 0) return showGame(input, appid);
    if (params.get("vs")) return showCompare(input, params.get("vs"));
    if (params.has("wrapped")) return showWrapped(input, Number(params.get("wrapped")) || wrappedYear());
    if (params.has("on-this-day")) return showOnThisDay(input);
    return showProfile(input);
  }

  // The top bar's menu: the counts and pills there's no room for beside the search, on phones the page links
  // too (css: .topbar-more; on a wide screen it's not a menu, they're all in the bar).
  const topMenu = document.querySelector(".topbar-more");
  const topMenuButton = topMenu.querySelector(".topbar-more-button");
  function openTopMenu(open) {
    topMenu.classList.toggle("is-open", open);
    topMenuButton.setAttribute("aria-expanded", String(open));
  }
  topMenuButton.addEventListener("click", () => openTopMenu(!topMenu.classList.contains("is-open")));
  document.addEventListener("pointerdown", (event) => { if (!topMenu.contains(event.target)) openTopMenu(false); }, true);
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || !topMenu.classList.contains("is-open")) return;
    openTopMenu(false);
    topMenuButton.focus();
  });

  // The glowing line under the top bar's link to the page you're on (css: .topbar-slider). It glides
  // from link to link; on a page without one it fades away, and it grows back in where it's needed.
  const topSlider = document.querySelector(".topbar-slider");
  function placeSlider() {
    if (!topSlider) return;
    const link = document.querySelector('.topbar-nav[aria-current="page"]');
    const on = topSlider.classList.contains("topbar-slider--on");
    if (!link) return topSlider.classList.remove("topbar-slider--on");
    const place = () => {
      topSlider.style.left = `${link.offsetLeft}px`;
      topSlider.style.width = `${link.offsetWidth}px`;
      topSlider.style.top = `${link.offsetTop + link.offsetHeight + 6}px`;
    };
    if (on) return place();
    // Not shown yet: jump to the link unseen, then grow in there.
    topSlider.style.transition = "none";
    place();
    void topSlider.offsetWidth;
    topSlider.style.transition = "";
    topSlider.classList.add("topbar-slider--on");
  }
  // The links move when the window's size changes, and once the font has loaded.
  window.addEventListener("resize", placeSlider);
  document.fonts?.ready.then(placeSlider);

  // The top bar stays at the top of the window (css: .topbar). Where it's two rows (phones, small tablets) it slides
  // away on the way down and comes back on the way up; never while its menu is open or its search is in use.
  const topBar = document.querySelector(".topbar");
  const smallBar = window.matchMedia("(max-width: 1060px)");
  let barY = window.scrollY;
  const showTopBar = () => topBar.classList.remove("topbar--away");
  window.addEventListener("scroll", () => {
    // (Kept inside the page: iPhones scroll a little past both ends and spring back.)
    const y = Math.max(0, Math.min(window.scrollY, document.documentElement.scrollHeight - window.innerHeight));
    topBar.classList.toggle("topbar--over", y > 8);
    if (y <= topBar.offsetHeight || !smallBar.matches) { barY = y; return showTopBar(); }
    if (Math.abs(y - barY) < 8) return;   // (a finger resting on the page)
    const away = y > barY && !topMenu.classList.contains("is-open") && !topBar.contains(document.activeElement);
    topBar.classList.toggle("topbar--away", away);
    barY = y;
  }, { passive: true });
  topBar.addEventListener("focusin", showTopBar);

  // Links inside Cheevio change the view without a reload (a new tab still works as usual).
  document.addEventListener("click", (event) => {
    const link = event.target.closest("a[data-nav]");
    if (!link || event.defaultPrevented || event.button !== 0) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    go(Object.fromEntries(new URL(link.href).searchParams));
  });
  // Back and Forward: the page as it was, scrolled to where it was left (once it's drawn).
  window.addEventListener("popstate", async (event) => {
    // Back from the sign-in popup (?account): it closes, and the page under it stays as it was.
    const signInBox = document.querySelector(".account-dialog");
    if (signInBox) {
      const under = signInUnder;
      signInBox.close();
      if (location.href === under) return;
    }
    const scroll = Number(event.state?.scroll) || 0;
    route();
    fadePageIn();
    if (scroll) restoreScroll(scroll);
  });

  /**
   * Back to a page: down to where it was. A profile draws a moment later (its saved stats, then the games list),
   * so it tries again every 100 ms until the page is tall enough, for up to 4 seconds. Not once the visitor
   * scrolls themselves, or goes on to another page.
   */
  function restoreScroll(y) {
    const turn = routeTurn;
    const until = Date.now() + 4000;
    let moved = false;
    const stop = () => { moved = true; };
    const events = ["wheel", "touchstart", "keydown", "pointerdown"];
    for (const type of events) addEventListener(type, stop, { passive: true, capture: true });
    const done = () => { for (const type of events) removeEventListener(type, stop, { capture: true }); };
    const attempt = () => {
      if (moved || turn !== routeTurn) return done();
      window.scrollTo(0, y);
      if (Math.abs(window.scrollY - y) <= 2 || Date.now() > until) return done();
      setTimeout(attempt, 100);
    };
    requestAnimationFrame(attempt);
  }
  if ("scrollRestoration" in history) history.scrollRestoration = "manual";   // the page does it itself

  // --- Loading a player -------------------------------------------------------------------------------

  /** Tell the view that a load moved on: the page's onProgress for `player`, the load's own otherwise. */
  const notify = (state) => (state === player ? onProgress : state.onProgress)?.();

  /** Wait `ms`, or less when `signal` cancels the load. */
  const sleep = (ms, signal) => new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => { clearTimeout(timer); resolve(); }, { once: true });
  });

  /**
   * One tab at a time asks Steam about a profile: the Web Locks API, shared by every Cheevio tab in
   * this browser. tryLock → the lock's release function, or null when another tab has it.
   * waitForLock resolves once that tab is done (or closed). Without Web Locks: always free.
   */
  const lockName = (key) => `cheevio-load:${key}`;
  function tryLock(key) {
    if (!navigator.locks) return Promise.resolve(() => {});
    return new Promise((resolve) => {
      navigator.locks.request(lockName(key), { ifAvailable: true }, (lock) => {
        if (!lock) return resolve(null);
        return new Promise((release) => resolve(release));   // held until release() is called
      }).catch(() => resolve(() => {}));
    });
  }
  const waitForLock = (key) => (navigator.locks ? navigator.locks.request(lockName(key), () => {}).catch(() => {}) : Promise.resolve());

  /** The saved profiles never to remove from this browser: the visitor's own, the saved and the recent ones. */
  const keptKeys = () => [memory.get(MINE_KEY), ...memory.get(SAVED_KEY, []), ...memory.get(RECENT_KEY, [])]
    .filter((item) => item?.input).map((item) => profileKey(item.input).toLowerCase());

  /** The player's profile and their games' progress, into `player` (the one on screen). See loadInto. */
  const loadPlayer = (input, options) => loadInto(player, input, options);

  /**
   * The player's profile, and their games' progress, into `state`. From this browser's saved copy
   * when there is one (nothing asked of Steam), else from Steam, in the background, saved once every
   * game is in. `fresh` (Refresh): always from Steam, past the saved copy (the helper may still answer
   * from what it kept for a moment, PLAYER_SECONDS). When another tab is already loading this profile from Steam,
   * this one waits for it (`onWait` is called) and then opens what it saved.
   */
  function loadInto(state, input, { fresh = false, onWait = null } = {}) {
    const key = profileKey(input).toLowerCase();
    if (!fresh && state.input === key && state.loading) return state.loading;

    // Refresh of the player on screen: what's loaded now is the base for a quick refresh, and what
    // stays on screen for any game Steam doesn't answer for this time (or for all, when the lookup fails).
    const before = fresh && state.input === key && state.profile && state.savedAt
      ? { profile: state.profile, progress: state.progress, failed: state.failed, fullAt: state.fullAt,
        savedAt: state.savedAt, outForToday: state.outForToday, busy: state.busy, expedition: state.expedition }
      : null;

    const run = ++state.run;
    state.abort?.abort();   // the previous load's requests: no longer wanted
    const abort = new AbortController();
    Object.assign(state, {
      input: key, profile: null, progress: new Map(), failed: new Set(), checked: 0, waitUntil: 0,
      outForToday: false, busy: false, savedAt: 0, fullAt: 0, retrying: false, abort, inFlight: new Set(),
      todo: new Set(), refreshFailed: "", expedition: before?.expedition ?? null,
    });
    const stale = () => run !== state.run;
    // A load stopped by a limit (the daily cap, a big library's daily load, a block, Steam pausing):
    // its unchecked games are among `failed`. Opening it again tries them: the limit may be over (a
    // new day, or the block lifted). If it isn't, the first answer says so again, and that's no strike.
    const stopped = (saved) => Boolean(saved?.profile && saved.complete !== false && saved.outForToday && saved.failed?.length);
    const finished = (saved) => Boolean(saved?.profile && saved.complete !== false && !stopped(saved));

    /** A complete saved copy → on screen. */
    const useSaved = (saved) => {
      state.profile = saved.profile;
      state.progress = new Map(saved.progress);
      state.failed = new Set(saved.failed);
      state.outForToday = saved.outForToday || false;
      state.busy = saved.busy === true ? "site" : saved.busy || false;   // older copies: true (the site's)
      state.expedition = saved.expedition ?? null;
      state.fullAt = savedFullAt(saved);   // records from before quick refreshes: every load was full
      state.checked = saved.profile.games.length;
      state.savedAt = saved.savedAt;
      if (saved.complete !== false) offerSuggestion();   // opened from its saved copy: no load to wait for
      return saved.profile;
    };

    state.loading = (async () => {
      let saved = fresh ? null : await store.get(key);
      if (stale()) return state.loading;
      if (finished(saved)) return useSaved(saved);

      // Steam is asked from here on: only by one tab at a time.
      let release = await tryLock(key);
      if (stale()) { release?.(); return state.loading; }
      if (!release) {
        onWait?.();
        await waitForLock(key);
        if (stale()) return state.loading;
        // The other tab is done: its saved copy (a Refresh there counts for this tab too).
        saved = await store.get(key);
        if (stale()) return state.loading;
        if (finished(saved)) return useSaved(saved);
        release = (await tryLock(key)) ?? (() => {});   // it stopped halfway: carry on here
        fresh = false;
      }
      const done = (promise) => { promise.finally(release); };

      if (saved?.profile) {
        // A load left halfway (the tab was closed) or stopped by a limit: carry on with the games still to check.
        const wasStopped = stopped(saved);
        useSaved(saved);
        state.savedAt = 0;
        state.fullAt = savedFullAt(saved);
        state.outForToday = false;   // maybe a new day: the helper says again if it isn't
        state.busy = false;
        // Still to check: the games the load hadn't got to (they may show older progress meanwhile),
        // the ones stopped by the limit, and any without progress.
        const pending = new Set(saved.todo ?? []);
        if (wasStopped) {
          for (const appid of saved.failed ?? []) pending.add(appid);
          state.failed = new Set();
        }
        const todo = saved.profile.games.filter((game) => pending.has(game.appid)
          || (!state.progress.has(game.appid) && !state.failed.has(game.appid)));
        state.checked = saved.profile.games.length - todo.length;
        // Carrying on after a limit doesn't make it a full load (it keeps the last full one's time).
        const full = wasStopped ? false : saved.full;
        done(loadProgress(state, saved.profile, run, { games: todo, full })
          .then(() => saveLoaded(state, key, run, full)));
        return saved.profile;
      }

      let profile;
      try {
        profile = await api.profile(input, { refresh: Boolean(before) });
      } catch (error) {
        release();
        // A Refresh Steam (or the helper) turned down: the profile stays as it was, with a note why.
        // (Not the human checks: those are their own pages, see showPuzzleCheck and showHumanCheck.)
        if (before && !error.aborted && !error.human && !error.puzzle && !stale()) {
          if (error.lookups) setLookups(error.lookups);
          Object.assign(state, {
            profile: before.profile, progress: before.progress, failed: before.failed, fullAt: before.fullAt,
            savedAt: before.savedAt, outForToday: before.outForToday, busy: before.busy,
            checked: before.profile.games.length, refreshFailed: error.message,
          });
          return before.profile;
        }
        throw error;
      }
      if (profile.lookups) setLookups(profile.lookups);
      noteOpened(profile.steamid);   // refreshing it again today is free
      if (stale()) { release(); return state.loading; }
      state.profile = profile;
      if (typeof profile.free === "boolean") memory.set(FREE_KEY, profile.free);
      if (profile.public && profile.games.length) {
        memory.set(LAST_KEY, { input: profileKey(input), name: profile.name, avatar: profile.avatar });
        const quick = before?.profile.steamid === profile.steamid && !fullRefreshDue(before.fullAt);
        let todo = profile.games;
        if (quick) {
          // Only the games that can have changed: played since, new, or not loaded last time.
          const old = new Map(before.profile.games.map((game) => [game.appid, game]));
          todo = profile.games.filter((game) => {
            const was = old.get(game.appid);
            return !was || !before.progress.has(game.appid) || before.failed.has(game.appid)
              || was.playtime !== game.playtime || was.lastPlayed !== game.lastPlayed;
          });
          if (achievementsHidden(before.profile, before.progress)) todo = profile.games;   // maybe public by now
          state.fullAt = before.fullAt;
          state.checked = profile.games.length - todo.length;
        }
        // Every game shows what it had until Steam answers for it: one Steam doesn't answer for (a
        // limit, Cheevio busy for the day, Steam down) keeps its last progress instead of going blank.
        if (before?.profile.steamid === profile.steamid) {
          for (const game of profile.games) {
            if (before.progress.has(game.appid)) state.progress.set(game.appid, before.progress.get(game.appid));
          }
        }
        done(loadProgress(state, profile, run, { games: todo, fresh, full: !quick })
          .then(() => saveLoaded(state, key, run, !quick)));
      } else {
        state.savedAt = Math.floor(Date.now() / 1000);
        release();
      }
      return profile;
    })();
    state.loading.catch(() => { if (!stale()) state.loading = null; });
    return state.loading;
  }

  /**
   * Steam lists this player's games but gave no achievement for any of them: the game details aren't public
   * (a library of only games without achievements looks the same, but a few played games rarely are that).
   */
  const achievementsHidden = (profile, progress) => profile.games.filter((game) => game.playtime > 0).length >= 3
    && profile.games.every((game) => progress.get(game.appid)?.length === 0);

  /**
   * Whether the next Refresh reloads every game: only when this browser never loaded them all (or
   * only older data: SAVED_DATA). Otherwise it checks the games played since, new, or not loaded
   * last time: a big library's full load is many calls to Steam. (The helper keeps each game's Hunt
   * Score points, so the score stays up to date; an unplayed game's rarities update when it's played.)
   */
  const fullRefreshDue = (fullAt) => !fullAt;
  // By the UTC date, as the helper's daily limits: a new day here is always a new day there too.
  const utcDay = (date) => date.toISOString().slice(0, 10);

  // What the saved games hold: 2 = with Steam's achievement sets ("set", "archived": see summarizeFrom);
  // 3 = loaded in full since the helper keeps each game's Hunt Score points (once, to fill those in);
  // 4 = with the rarity of the extra sets' achievements too (they had none), and the points that go with it.
  // A copy saved before (or any older one) counts as never fully loaded, so the next Refresh (and the
  // own profile's daily refresh) loads every game again and brings it up to date. Bump when the
  // helper's answers gain something a quick refresh wouldn't fetch.
  const SAVED_DATA = 4;
  /** When `saved` last had every game loaded (Unix seconds); 0 for a copy of older data (see SAVED_DATA). */
  const savedFullAt = (saved) => (saved.data === SAVED_DATA ? saved.fullAt ?? saved.savedAt ?? 0 : 0);

  /** The record saved in this browser for a load. */
  const savedRecord = (state, key, extra) => ({
    key,
    data: SAVED_DATA,
    profile: state.profile,
    progress: [...state.progress],
    failed: [...state.failed],
    outForToday: state.outForToday,
    busy: state.busy,
    expedition: state.expedition,
    todo: [...(state.todo ?? [])],   // games a load hadn't got to yet (they may show older progress)
    ...extra,
  });

  /** Save what was just loaded in this browser (when it's still the current load). `full`: every game was loaded. */
  async function saveLoaded(state, key, run, full = true) {
    if (run !== state.run) return;
    state.savedAt = Math.floor(Date.now() / 1000);
    if (full) state.fullAt = state.savedAt;
    notify(state);
    await store.put(savedRecord(state, key, { savedAt: state.savedAt, fullAt: state.fullAt, complete: true }), keptKeys());
    offerSuggestion();
  }

  /** Save a load halfway, so closing the tab doesn't lose it: the next visit carries on from here. */
  function savePartial(state, key, run, full) {
    if (run !== state.run || !state.profile) return;
    store.put(savedRecord(state, key, { savedAt: 0, fullAt: state.fullAt, complete: false, full }));
  }

  /** Whether a load from Steam is under way (not a saved copy, not "Try again"). */
  const loadingNow = (state) => Boolean(state.profile && !state.savedAt && !state.retrying
    && state.checked < state.profile.games.length);

  // Leaving the page or switching tabs: save any load halfway now, not at the next 15-second save
  // (the browser may not give the page another chance).
  function saveLoadsNow() {
    for (const state of [player, compareLoad]) {
      if (loadingNow(state)) savePartial(state, state.input, state.run, state.full);
    }
  }
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") saveLoadsNow(); });
  window.addEventListener("pagehide", saveLoadsNow);

  /**
   * Seconds until this profile may be refreshed again: 0 when it may (always 0 for the owner; for VIPs
   * too, except on a 1,000+ library: those wait like everyone, as the helper asks Steam for its game list only so often).
   * A quick refresh (only the games played since): 2 minutes, 10 on a 1,000+ library; a full one, by library size.
   */
  function refreshWait() {
    if (!player.savedAt) return 0;
    const big = (player.profile?.games.length ?? 0) >= REFRESH_COOLDOWNS[0].games;
    if (memory.get(FREE_KEY, false) && (!big || lookups?.role === "owner")) return 0;
    return Math.max(0, player.savedAt + nextRefreshCooldown() - Math.floor(Date.now() / 1000));
  }
  // A full load waits by library size; a quick one the shortest, or BIG_QUICK_REFRESH_SECONDS for a 1,000+ library.
  const nextRefreshCooldown = () =>
    (fullRefreshDue(player.fullAt) ? refreshCooldown(player.profile)
      : (player.profile?.games.length ?? 0) >= REFRESH_COOLDOWNS[0].games ? BIG_QUICK_REFRESH_SECONDS : REFRESH_COOLDOWNS.at(-1).seconds);

  const PARTIAL_SAVE_MS = 15000;   // a load in progress is saved this often
  const RETRY_PAUSE_MS = 3000;     // before trying the games that failed once more, at the end of a load

  /**
   * These games' achievements (all of them by default), CONCURRENT requests at a time, most recently
   * played first. A game Steam didn't answer for is tried once more at the end, after a short pause
   * (most such failures are a passing hiccup); only then is it counted as failed. `partial`: save
   * the load halfway as it goes (not for "Try again", which changes a finished load).
   */
  async function loadProgress(state, profile, run, { games = profile.games, fresh = false, full = true, partial = true } = {}) {
    const key = state.input;
    const signal = state.abort?.signal;
    state.full = full;
    state.loadStart = { at: Date.now(), checked: state.checked };   // for the time left
    let lastSave = Date.now();
    const lastPlayed = new Map(profile.games.map((g) => [g.appid, g.lastPlayed]));
    const playtime = new Map(profile.games.map((g) => [g.appid, g.playtime]));
    const toBatches = (list) => {
      const order = [...list].sort((a, b) => b.lastPlayed - a.lastPlayed || b.playtime - a.playtime);
      const batches = [];
      for (let i = 0; i < order.length; i += api.BATCH) batches.push(order.slice(i, i + api.BATCH).map((g) => g.appid));
      return batches;
    };
    const later = [];   // appids that failed in the first round
    for (const game of games) state.todo?.add(game.appid);

    const giveUp = (appids) => {
      for (const appid of appids) {
        state.failed.add(appid);
        state.todo?.delete(appid);
      }
      state.checked += appids.length;
    };

    const worker = (batches, last) => async () => {
      while (batches.length && run === state.run) {
        if (state.outForToday) {
          // Today's cap is reached: the rest can't be checked until tomorrow.
          giveUp(batches.flat());
          batches.length = 0;
          notify(state);
          return;
        }
        const batch = batches.shift();
        const request = { size: batch.length, at: Date.now() };
        state.inFlight.add(request);
        const answer = await fetchBatch(state, profile.steamid, batch, fresh, lastPlayed, playtime);
        state.inFlight.delete(request);
        if (run !== state.run) return;
        const took = Date.now() - request.at;
        if (answer && took < 20000) state.requestMs = state.requestMs * 0.7 + took * 0.3;   // not one that waited out a break
        const missed = [];
        if (answer) {
          for (const game of answer.games) {
            state.progress.set(game.appid, game.achievements);
            state.todo?.delete(game.appid);
          }
          missed.push(...answer.failed);
          // The expedition's day and today's stretch: the furthest answer wins (answers come out of order).
          // (`tripped`: it was held back by a stretch at some point, so it really was an expedition;
          // `finishedOn`: the day it was done, the only day the "complete" card shows. Both kept.)
          if (answer.expedition && (!state.expedition || state.expedition.at !== utcDay(new Date())
            || answer.expedition.used >= state.expedition.used)) {
            state.expedition = { ...state.expedition, ...answer.expedition, at: utcDay(new Date()) };
          }
          if (answer.busy === "expedition" && state.expedition) state.expedition.tripped = true;
          // The player's calls today, as of this load's first answer and by now (see isExploring).
          if (answer.expedition) {
            state.loadStart.usedFrom ??= answer.expedition.used;
            state.loadStart.usedTo = Math.max(state.loadStart.usedTo ?? 0, answer.expedition.used);
          }
          if (answer.busy) {
            // Held back for today: this visitor's own share, a big library's, or the whole site's (only
            // then is the server load full). The visitor's own wins: it's the one they can act on.
            const order = ["you", "expedition", "big", "site"];
            if (!state.busy || order.indexOf(answer.busy) < order.indexOf(state.busy)) state.busy = answer.busy;
            if (answer.busy === "site") setFuel(0);
          }
        } else {
          missed.push(...batch);
        }
        // Not worth a second try: the last round, or held back for the day (it would only fail again).
        if (last || state.outForToday || state.busy) giveUp(missed);
        else later.push(...missed);
        state.checked += batch.length - missed.length;
        if (state.checked >= profile.games.length) state.loadStart.done ||= Date.now();   // Speedy Delivery
        notify(state);
        if (partial && batches.length && Date.now() - lastSave > PARTIAL_SAVE_MS) {
          lastSave = Date.now();
          savePartial(state, key, run, full);
        }
      }
    };
    const round = (list, last) => {
      const batches = toBatches(list);
      return Promise.all(Array.from({ length: CONCURRENT }, worker(batches, last)));
    };

    await round(games, false);
    if (!later.length || run !== state.run) return;
    if (state.outForToday || state.busy) {
      giveUp(later);
      notify(state);
      return;
    }
    await sleep(RETRY_PAUSE_MS, signal);
    if (run !== state.run) return;
    const appids = new Set(later);
    await round(profile.games.filter((game) => appids.has(game.appid)), true);
  }

  /**
   * "Try again" under a finished load's failed games: only those games, asked again. Uses no
   * profile lookup and has no cooldown (it's only /progress requests). Not while today's cap holds:
   * then only from the next day (UTC) on, or after Steam's pause.
   */
  function canRetry(state = player) {
    if (!state.profile || !state.failed.size || state.retrying || !state.savedAt) return false;
    if (state.checked < state.profile.games.length) return false;
    const newDay = utcDay(new Date(state.savedAt * 1000)) !== utcDay(new Date());
    if (state.outForToday && state.outForToday !== "steam" && !newDay) return false;
    return !state.busy || newDay;
  }

  async function retryFailed(state = player) {
    if (!canRetry(state)) return;
    const { profile, input: key, run } = state;
    const games = profile.games.filter((game) => state.failed.has(game.appid));
    for (const game of games) state.failed.delete(game.appid);
    state.checked -= games.length;
    state.outForToday = false;
    state.busy = false;
    state.retrying = true;
    notify(state);
    await loadProgress(state, profile, run, { games, full: false, partial: false });
    if (run !== state.run) return;
    state.retrying = false;
    notify(state);
    // Saved as it was (same "Updated …" time and refresh cooldown), now with these games in.
    await store.put(savedRecord(state, key, { savedAt: state.savedAt, fullAt: state.fullAt, complete: true }), keptKeys());
  }

  /**
   * One /progress request, tried up to three times with a short wait between. When the helper says
   * "too many requests" (its limit per visitor), wait as long as it asks and carry on: that isn't a failure.
   */
  async function fetchBatch(state, steamid, appids, fresh = false, lastPlayed = new Map(), playtime = new Map()) {
    const played = appids.map((appid) => lastPlayed.get(appid) ?? 0);
    const minutes = appids.map((appid) => playtime.get(appid) ?? 0);
    const signal = state.abort?.signal;
    let failures = 0;
    for (let waits = 0; waits < 10 && failures < 3; ) {
      if (signal?.aborted) return null;
      try {
        return await api.progress(steamid, appids, { played, playtime: minutes, signal });
      } catch (error) {
        if (error.aborted || signal?.aborted) return null;   // a newer load took over
        if (error.status === 503 && error.steamDown && error.retryAfter > 120) {
          // Steam refuses Cheevio for a while: stop here, the rest comes with a Refresh later.
          state.outForToday = "steam";
          return null;
        }
        if (error.status === 429 && error.retryAfter > 120) {
          // The daily cap, not the limit per minute: no point waiting for hours.
          state.outForToday = error.blocked ? "blocked" : error.big ? "big" : true;   // "big": this big library's load for today is used up
          return null;
        }
        if (error.status === 429 || (error.status === 503 && error.steamDown)) {
          // The limit per minute, or Steam having a short wobble: wait as long as asked, then carry on.
          waits++;
          state.waitUntil = Date.now() + error.retryAfter * 1000;
          notify(state);
          await sleep(error.retryAfter * 1000, signal);
          state.waitUntil = 0;
        } else {
          failures++;
          await sleep(1500, signal);
        }
      }
    }
    return null;
  }

  /** One game of the player, with its numbers worked out (null fields while not loaded yet). */
  const summarize = (game) => summarizeFrom(player.progress, game);

  /** The same for any player's achievements (`progress`: appid → achievements), as on Compare. */
  function summarizeFrom(progress, game) {
    const list = progress.get(game.appid);
    if (!list) return { ...game, loaded: false, total: 0, unlocked: 0, completion: 0, lastUnlock: 0, minutesPer: null, perfect: false };
    let unlocked = 0;
    let lastUnlock = 0;
    // The base set: Steam splits some games' achievements into sets (DLC, or the developer's extras:
    // "set" in the helper's answer) and retires some ("archived"). Like Steam's "Completed Games", a
    // game is perfect once its base set is all unlocked; the extras still count towards completion.
    let base = 0;
    let baseUnlocked = 0;
    for (const item of list) {
      const inBase = !item.set && !item.archived;
      if (inBase) base++;
      if (!item.achieved) continue;
      unlocked++;
      if (inBase) baseUnlocked++;
      if (item.time > lastUnlock) lastUnlock = item.time;
    }
    const total = list.length;
    const perfect = total > 0 && (base > 0 ? baseUnlocked === base : unlocked === total);
    const minutesPer = unlocked && game.playtime ? game.playtime / unlocked : null;   // play time per achievement
    return { ...game, loaded: true, total, unlocked, completion: total ? (unlocked / total) * 100 : 0, lastUnlock, minutesPer, perfect };
  }

  /** Re-run `render` at most once per animation frame (progress arrives in quick bursts). */
  function throttled(render) {
    // A big library redraws thousands of rows: leave at least 4× the last redraw's time between
    // two, so the page stays responsive while its games load (a small one still redraws every frame).
    let queued = false;
    let readyAt = 0;
    return () => {
      if (queued) return;
      queued = true;
      setTimeout(() => requestAnimationFrame(() => {
        queued = false;
        const start = performance.now();
        render();
        const took = performance.now() - start;
        readyAt = performance.now() + Math.min(4 * took, 5000);
      }), Math.max(0, readyAt - performance.now()));
    };
  }

  // --- Shared pieces ---------------------------------------------------------------------------------

  function setTitle(text) {
    document.title = text ? `${text} | Cheevio` : "Cheevio | Achievement hunting, on your own terms.";
  }

  function makeProgressBar(completion, className = "", perfect = false) {
    const bar = make("div", `bar ${className}`.trim());
    bar.setAttribute("role", "progressbar");
    bar.setAttribute("aria-valuemin", "0");
    bar.setAttribute("aria-valuemax", "100");
    bar.setAttribute("aria-valuenow", String(Math.round(completion)));
    const fill = make("span", "bar-fill");
    fill.style.width = `${Math.min(100, Math.max(0, completion))}%`;
    if (completion >= 100 || perfect) bar.classList.add("bar--perfect");   // perfect: base set done (see summarizeFrom)
    bar.appendChild(fill);
    return bar;
  }

  /** "2.1%" coloured by rarity, with the tier in its tooltip and for screen readers. */
  function makeRarity(percent) {
    const tier = rarity(percent);
    const badge = make("span", `rarity${tier ? ` rarity--${tier.id}` : ""}`, format.percent(percent));
    if (tier) {
      badge.title = `${tier.label}: ${percent.toFixed(2)}% of players have this`;
      badge.appendChild(make("span", "sr-only", ` ${tier.label}`));
    }
    return badge;
  }

  function makeMessage(title, text, ...extra) {
    const box = make("section", "message");
    box.append(make("h1", "message-title", title));   // (under a player's header, which has the page's h1: subMessage)
    if (text) box.append(make("p", "message-text", text));
    box.append(...extra);
    return box;
  }

  /** makeMessage() for under a player's header: its title an h2, so the page keeps one h1 (the name). */
  function subMessage(title, text, ...extra) {
    const box = makeMessage(title, text, ...extra);
    const heading = box.querySelector(".message-title");
    heading.replaceWith(make("h2", "message-title", heading.textContent));
    return box;
  }

  // Small line icons for limit notices (our own SVGs, drawn in the text's colour).
  const svg = (paths) => `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${paths}</svg>`;
  const ICONS = {
    user: svg('<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7"/>'),
    library: svg('<rect x="3" y="4" width="4" height="16" rx="1"/><rect x="9" y="4" width="4" height="16" rx="1"/><path d="m15.5 5.2 3.9-1 3 15-3.9 1z"/>'),
    bolt: svg('<path d="M13.5 2 4 13.5h6.5L9.5 22 20 9.5h-6.5z"/>'),
    check: svg('<path d="M5 12.5l4.5 4.5L19 7.5"/>'),
    shield: svg('<path d="M12 3l7 3v5c0 4.5-3 8.4-7 10-4-1.6-7-5.5-7-10V6l7-3z"/><path d="M9 12l2 2 4-4"/>'),
    stopwatch: svg('<circle cx="12" cy="13.5" r="7.5"/><path d="M12 9.5v4l2.5 2M9.5 2.5h5M12 2.5V6M18.5 6.5l1.5-1.5"/>'),
    calendar: svg('<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4M9.5 15.5l2 2 3.5-3.5"/>'),
  };
  const makeIcon = (name, className) => {
    const icon = make("span", className);
    icon.innerHTML = ICONS[name];   // our own SVG
    return icon;
  };
  /** A warning line with an icon before it (a profile's "held back for today" notes). */
  function warnLine(icon, text) {
    const line = make("p", "status-text status-text--warn status-text--icon");
    line.append(makeIcon(icon, "status-icon"), make("span", "", text));
    return line;
  }
  /** makeMessage() with an icon above the title (limit pages). */
  function makeNotice(icon, title, text, ...extra) {
    const box = makeMessage(title, text, ...extra);
    box.prepend(makeIcon(icon, "message-icon"));
    return box;
  }

  function makeButtonLink(text, href, primary = false) {
    return makeLink(`button${primary ? " button--primary" : ""}`, href, text);
  }

  /** Lets what was just put in `element` fade in (css/styles.css: .fade-in) instead of popping up. */
  function fadeIn(element) {
    element.classList.remove("fade-in");
    void element.offsetWidth;   // so the animation starts again
    element.classList.add("fade-in");
  }

  /**
   * A game's header picture. Steam keeps newer games' pictures under a hashed folder, so when the
   * usual address (headerImage) has none, the helper is asked for the store's own (once per game).
   */
  const artAddresses = new Map();   // appid → the promise of the store's address ("" when none)
  /** The store's address for a game's header: asked once; a failed ask (or none yet) is asked again a little later. */
  async function artAddress(appid) {
    for (const pause of [0, 4000, 15000]) {
      if (pause) await new Promise((done) => setTimeout(done, pause));
      if (!artAddresses.has(appid)) artAddresses.set(appid, api.art(appid).catch(() => ""));
      const address = await artAddresses.get(appid);
      if (address) return address;
      artAddresses.delete(appid);
    }
    artAddresses.set(appid, Promise.resolve(""));   // none after all: not asked again on this visit
    return "";
  }
  function makeArt(className, appid, alt = "") {
    const image = makeImage(className, headerImage(appid), alt);
    image.addEventListener("error", async () => {
      const address = await artAddress(appid);
      if (!address) return;   // none: makeImage's is-broken hides it
      image.addEventListener("error", () => image.classList.add("is-broken"), { once: true });
      image.classList.remove("is-broken");
      image.src = safeUrl(address);
    }, { once: true });
    return image;
  }

  /** "Loading…" with the loading ring (LOADER_MARK): above the words on a page, beside them in a small box (the CSS). */
  function makeLoading(text = "Loading…") {
    const line = make("p", "loading");
    const ring = make("span", "loading-ring");
    ring.innerHTML = LOADER_MARK;   // our own SVG
    line.append(ring, make("span", "loading-text", text));
    return line;
  }

  /**
   * A small waiting line in place of what `element` shows ("Checking…", "Loading honours…"): a tiny loading
   * ring before the words, one piece (a grid or flex box keeps it together). What's shown next replaces it.
   */
  function showLoading(element, text = "Loading…") {
    const line = make("span", "loading-inline");
    const ring = make("span", "loading-inline-ring");
    ring.innerHTML = LOADER_MARK;   // our own SVG
    line.append(ring, text);
    element.replaceChildren(line);
    return element;
  }

  /** The "Paste your Steam profile link" form, on the home page and in the top bar. */
  function wireSearch(form) {
    // Typed into the box: "69" (That's What She Said), or your own Steam name, the ♡ profile's (Say My Name).
    form.elements.profile.addEventListener("input", () => {
      const text = form.elements.profile.value.trim().toLowerCase();
      if (!text) delete form.dataset.pasted;   // emptied: what's typed next is typed (Patrick Jane)
      if (text === "69") unlockSite("thats-what-she-said");
      const name = String(myProfile()?.name ?? "").trim().toLowerCase();
      if (name && text === name) unlockSite("say-my-name");
    });
    form.elements.profile.addEventListener("paste", () => { form.dataset.pasted = "1"; });
    // Sent empty: what goes in it, said under the box until something is typed.
    const problem = make("p", "search-error");
    problem.setAttribute("role", "alert");
    form.appendChild(problem);
    const tell = (text) => {
      problem.textContent = text;
      if (text) form.elements.profile.setAttribute("aria-invalid", "true");
      else form.elements.profile.removeAttribute("aria-invalid");
    };
    form.elements.profile.addEventListener("input", () => tell(""));
    form.elements.profile.addEventListener("blur", () => tell(""));
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const input = form.elements.profile.value.trim();
      typedProfile = profileKey(input);   // asked for by name: no "Open this profile?"
      // A whole Steam ID typed by hand (nothing pasted into the box since it was last empty): Patrick Jane.
      if (/^7656119\d{10}$/.test(input) && !form.dataset.pasted) unlockSite("patrick-jane");
      if (/^[a-z0-9_-]{2,32}$/i.test(input) && !/^\d+$/.test(input) && !form.dataset.pasted) {
        // 10 different names (one typed again doesn't count twice).
        const names = siteState().typedNameList ?? [];
        const name = input.toLowerCase();
        if (!names.includes(name)) {
          const typedNameList = [...names, name].slice(-SITE_LIST_MAX);
          memory.set(SITE_KEY, { ...siteState(), typedNameList });
          if (typedNameList.length >= 10) unlockSite("photographic-memory");
        }
      }
      delete form.dataset.pasted;
      if (input) {
        const searched = input.toLowerCase();
        if (siteState().lastSearch === searched) unlockSite("echo");
        else memory.set(SITE_KEY, { ...siteState(), lastSearch: searched });
      }
      if (!input) {
        form.elements.profile.focus();
        return tell("Paste a Steam profile link, custom URL name or SteamID64.");
      }
      form.elements.profile.blur();
      go({ u: profileKey(input) });
    });
  }

  // --- Home -------------------------------------------------------------------------------------------

  /** The big logo on the home page: the wordmark (assets/logo/cheevio-lowercase-for-dark-bg.svg). */
  function makeHeroTitle() {
    const title = make("h1", "hero-title");
    const lockup = make("img", "hero-lockup");
    const build = document.querySelector('meta[name="cheevio-build"]')?.content ?? "";   // new logo with each deploy
    lockup.src = `assets/logo/cheevio-lowercase-for-dark-bg.svg${/^\d+$/.test(build) ? `?v=${build}` : ""}`;
    lockup.alt = "Cheevio";
    lockup.width = 3408;
    lockup.height = 866;
    // A little secret: the logo can be clicked. It dips, a pink ring expands from the click, and a few clicks "unlock" achievements.
    const button = make("button", "hero-logo");
    button.type = "button";
    button.title = "Go on, click it";
    button.appendChild(lockup);
    button.addEventListener("click", (event) => logoClicked(button, event));
    title.appendChild(button);
    inlineHeroLogo(lockup);
    return title;
  }

  /**
   * The home page logo drawn inline once its file is in (the picture until then, looking the same), so its "o"
   * can be clicked on its own (logoClicked: You Spin Me Round). The arc gets an outer group to animate (a CSS
   * transform would replace its own tilt), and a see-through disc over the whole "o" catches clicks in its hole.
   */
  async function inlineHeroLogo(picture) {
    try {
      const response = await fetch(picture.src);
      if (!response.ok) return;
      const svg = new DOMParser().parseFromString(await response.text(), "image/svg+xml").documentElement;
      if (svg.nodeName !== "svg") return;
      svg.querySelector("title")?.remove();
      const [track, arc] = svg.querySelectorAll("circle");
      if (!track || !arc) return;
      const spin = document.createElementNS(svg.namespaceURI, "g");
      spin.setAttribute("class", "hero-o-arc");
      const tilt = document.createElementNS(svg.namespaceURI, "g");
      tilt.setAttribute("transform", arc.getAttribute("transform") ?? "");
      arc.removeAttribute("transform");
      arc.setAttribute("class", "hero-o-dash");
      // Its lengths, for the animation, from the file (whatever the logo's size): the arc as drawn, and the whole way round.
      const full = 2 * Math.PI * Number(arc.getAttribute("r"));
      const drawn = parseFloat(arc.getAttribute("stroke-dasharray")) || full * 0.66;
      svg.style.setProperty("--o-drawn", `${drawn} ${full}`);
      svg.style.setProperty("--o-empty", `0 ${drawn + full}`);
      svg.style.setProperty("--o-full", `${full} 0`);
      arc.replaceWith(spin);
      tilt.appendChild(arc);
      spin.appendChild(tilt);
      const hit = track.cloneNode();
      Object.entries({ class: "hero-o", fill: "transparent", stroke: "transparent" }).forEach(([key, value]) => hit.setAttribute(key, value));
      svg.appendChild(hit);
      svg.setAttribute("class", "hero-lockup");
      svg.setAttribute("role", "img");
      svg.setAttribute("aria-label", "Cheevio");
      if (picture.isConnected) picture.replaceWith(document.importNode(svg, true));
    } catch {
      // The picture stays: everything but the "o" works the same.
    }
  }

  // You Spin Me Round: a click on the logo's "o" (the ring) loads it, empty to 100%, then back (css/styles.css,
  // .hero-lockup--loading). Not a click for the counted ones (LOGO_UNLOCKS); one load at a time.
  function loadLogoRing(svg) {
    if (svg.classList.contains("hero-lockup--loading")) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return unlockSite("you-spin-me-round");
    svg.classList.add("hero-lockup--loading");
    svg.querySelector(".hero-o-dash").addEventListener("animationend", () => {
      svg.classList.remove("hero-lockup--loading");
      unlockSite("you-spin-me-round");
    }, { once: true });
  }

  // The logo's hidden site achievements (SITE_ACHIEVEMENTS): clicks in one visit → the achievement.
  const LOGO_UNLOCKS = { 10: "curious", 30: "grinder", 69: "nice", 100: "cookie-clicker" };
  let logoClicks = 0;

  // You Bored?: the back-to-top button (js/to-top.js, which says so with a "cheevio:to-top" event) pressed
  // TO_TOP_BORED times within TO_TOP_SECONDS: on purpose, over and over (scroll down, back up…), not now and then while browsing.
  const TO_TOP_BORED = 10;
  const TO_TOP_SECONDS = 60;
  let toTopPresses = [];   // when (ms) it was pressed, the last TO_TOP_SECONDS
  window.addEventListener("cheevio:to-top", () => {
    const now = Date.now();
    toTopPresses = [...toTopPresses.filter((at) => now - at < TO_TOP_SECONDS * 1000), now];
    if (toTopPresses.length >= TO_TOP_BORED) unlockSite("you-bored");
  });

  function logoClicked(button, event) {
    if (event.target.closest?.(".hero-o")) return loadLogoRing(event.target.closest("svg"));
    logoClicks++;
    const unlock = LOGO_UNLOCKS[logoClicks] && !siteUnlocked(LOGO_UNLOCKS[logoClicks]) ? LOGO_UNLOCKS[logoClicks] : "";
    // The pop: restarted on every click (the reflow lets the same animation run again).
    button.classList.remove("hero-logo--pop");
    void button.offsetWidth;
    button.classList.add("hero-logo--pop");
    if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      // A single pink ring expands from where it was clicked (the middle, from the keyboard).
      const box = button.getBoundingClientRect();
      const x = event.clientX ? event.clientX - box.left : box.width / 2;
      const y = event.clientY ? event.clientY - box.top : box.height / 2;
      const ring = make("span", "logo-ring");
      ring.style.left = `${x}px`;
      ring.style.top = `${y}px`;
      ring.addEventListener("animationend", () => ring.remove());
      button.appendChild(ring);
    }
    if (unlock) unlockSite(unlock);
  }

  // --- Site achievements: Cheevio's own, kept in this browser (shown at ?achievements) ---------------------
  // [id, name, what it says, hidden ("???" until unlocked), rare (gold), progress goal]. The ids are kept
  // in the browser: never rename one (that would lose it), only add. A new one goes in worker/feat-ids.js too
  // (the helper keeps no id it doesn't know); its ids, one per line, from here:
  //   node -e "const s=require('fs').readFileSync('js/app.js','utf8');const a=s.indexOf('const SITE_ACHIEVEMENTS = [');
  //     console.log([...s.slice(a,s.indexOf('\n  ];',a)).matchAll(/^\s*\[\"([a-z0-9-]+)\", \"/gm)].map(m=>m[1]).join(' '))"
  const SITE_ACHIEVEMENTS = [
    ["first-hunt", "First Hunt", "Opened your first profile.", false, false],
    ["know-thyself", "Know Thyself", "Marked your own profile with the ♡.", false, false],
    ["collector", "Collector I", "Opened 10 different profiles.", false, false, 10],
    ["collector-2", "Collector II", "Opened 50 different profiles.", false, false, 50],
    ["collector-3", "Collector III", "Opened 151 different profiles. Gotta catch 'em all.", false, true, 151],
    ["rival", "Rival", "Compared two profiles.", false, false],
    ["lurker", "Leaderboard Lurker", "Opened the scoreboard.", false, false],
    ["look-back", "Look Back", "Opened a Wrapped.", false, false],
    ["explorer", "Explorer", "Read about expeditions.", false, false],
    ["regular", "Regular", "Visited Cheevio on 7 different days.", false, false, 7],
    ["show-off", "Show Off", "Made a share image.", false, false],
    ["night-owl", "Night Owl", "Hunting between 2 and 5 in the morning.", true, false],
    ["spoiler", "Spoiler Alert", "Revealed a hidden Steam achievement.", true, false],
    ["among-friends", "Among Friends", "Saw where you rank among your Steam friends.", true, false],
    ["curious", "Curious Hunter", "Clicked the Cheevio logo 10 times.", true, false],
    ["grinder", "Grinder", "30 logo clicks. Sadly, this one doesn't count towards your Hunt Score.", true, true],
    ["nice", "69 clicks", "Nice.", true, true],
    ["cookie-clicker", "Cookie Clicker Enthusiast", "Clicked the Cheevio logo 100 times. Are you okay?", true, true],
    ["you-spin-me-round", "You Spin Me Round", "Clicked the o in the Cheevio logo and watched it load all the way to 100%.", true, false],
    ["among-the-best", "Among the Best", "Made the top 10 of your country's scoreboard.", false, false],
    ["very-best", "The Very Best", "Number one in your country. Like no one ever was.", false, true],
    ["home-alone", "Home Alone", "The only hunter on Cheevio right now.", true, false],
    ["group-activity", "Group Activity", "On Cheevio with at least 5 other hunters at once.", false, false],
    ["credits", "Curious", "Wondered who made this.", true, false],
    ["meow", "Meow!", "Found the hidden cat.", true, true],
    ["dont-press", "What Did You Think Was Going to Happen?", "Pressed the little button that said don't.", true, true],
    ["you-bored", "You Bored?", "Pressed the back-to-top button 10 times in a minute.", true, false],
    // From Sylent's other sites (a cookie on .sylent.eu they leave, read by readSiteCookie):
    ["ball-knower", "Ball-Knower", "Opened a deal on Dealium.", false, false],
    ["deal-hunter", "Deal Hunter", "Opened 5 different game pages on Dealium in one visit.", false, false, 5],
    ["tanker", "Tanker", "Looked up a player on Spotted.", false, false],
    ["best-user", "The Hero We Deserve", "Reported an issue. Thank you!", false, false],
    ["carl", "Found Carl!", "Owns Deep Rock Galactic. Rock and stone!", true, false],
    // Your own profile (the ♡), once it's loaded: checkOwnProfile.
    ["perfectionist", "Perfectionist I", "Your first perfect game.", false, false],
    ["perfectionist-2", "Perfectionist II", "25 perfect games.", false, false],
    ["full-stack", "Full Stack", "64 perfect games. One whole stack, not a single one more fits.", false, false],
    ["perfectionist-3", "Perfectionist III", "100 perfect games.", false, true],
    ["needle", "Needle in a Haystack", "Own an achievement fewer than 1% of players have.", false, false],
    ["addict", "Addict", "1,000 hours in a single game.", false, false],
    ["fresh-unlock", "Fresh Unlock", "Unlocked a Steam achievement today.", false, false],
    ["weekend-warrior", "Week Warrior", "Unlocked something 7 days in a row.", false, false],   // (once "Weekend Warrior": the id stays)
    ["on-fire", "On Fire", "Unlocked something 30 days in a row.", false, true],
    ["grand-collector", "Grand Collector", "Finished an expedition: every game of a 2,500+ library on the map.", false, true],
    ["champion", "Champion", "Won a weekly challenge.", false, true],
    ["podium", "Podium", "Finished top 3 in a weekly challenge.", false, false],
    ["one-of-us", "One of Us", "On the Steam group's board. One of us!", false, false],
    ["together", "We're in This Together", "Found a Steam friend on Cheevio.", false, false],
    // Getting around Cheevio.
    ["scholar", "Scholar", "Read how the Hunt Score works.", false, false],
    ["fine-print", "Fine Print", "Opened every answer under Good to know.", false, false],
    ["detective", "Detective", "Opened 25 different game pages.", false, false, 25],
    ["speedrunner", "Speedrunner", "Opened 3 profiles within a minute.", false, false],
    ["picking-favorites", "Picking Favorites", "Saved 3 profiles with the pin.", false, false],
    ["patience", "Patience", "Waited out a whole countdown.", true, false],
    ["self-love", "Self-Love", "Compared a profile with itself.", true, false],
    ["redacted", "[REDACTED]", "Looked up the one behind Cheevio.", true, false],
    ["lost", "Lost", "Found a page that doesn't exist.", true, false],
    ["gta", "Ah Shit, Here We Go Again", "Typed a cheat code. Old habits die hard.", true, false],
    ["say-my-name", "Say My Name", "Typed your own Steam name into the search box. You're goddamn right.", true, false],
    ["thats-what-she-said", "That's What She Said", "Typed 69 into the search box.", true, false],
    // Game of Thrones, The Mentalist, Supernatural, Dexter, Breaking Bad.
    ["north-remembers", "The North Remembers", "Came back to a profile after 30 days or more.", false, false],
    ["patrick-jane", "Patrick Jane", "Typed a full 17-digit Steam ID by hand. No pasting, no tricks.", true, false],
    ["saving-people", "Saving People, Hunting Things", "1,000 Steam achievements hunted. The family business.", false, false],
    ["carry-on", "Carry On Wayward Son", "Visited Cheevio 7 days in a row.", false, false],
    ["dark-passenger", "The Dark Passenger", "Revealed 25 hidden Steam achievements.", false, false, 25],
    ["blood-slides", "Blood Slides", "Opened 13 different profiles. A collection of your own.", true, false],
    ["surprise", "Surprise, Motherf***er", "A profile you pinned went private.", true, false],
    ["bay-harbor", "Bay Harbor Hunter", "Perfected a game of 10+ achievements in a single day.", false, true],
    ["one-who-knocks", "I Am the One Who Knocks", "Number one among your Steam friends.", false, true],
    ["better-call-saul", "Better Call Saul", "Opened Report an issue.", true, false],
    ["pure", "99.1% Pure", "Your average completion is 99.1% or more.", false, true],
    ["tread-lightly", "Tread Lightly", "Opened your profile while the server load was over 90%.", true, false],
    ["blake", "The Blake Association", "On Cheevio with 6 others at once. A secret society.", true, false],
    // Lucifer, Sons of Anarchy, American Psycho, The Odyssey, The Dark Knight, Project Hail Mary, Punisher,
    // Pluribus, Mr. Robot, The Boys.
    ["desire", "What Do You Desire?", "Opened the wishlist deal on your own profile (the ♡).", false, false],
    ["devils-hour", "The Devil's Hour", "On Cheevio at 3:33 in the morning.", true, false],
    ["mayhem-vote", "Mayhem Vote", "Unpinned a profile you'd kept pinned for 30 days.", true, false],
    ["samcro", "SAMCRO", "5 or more of your Steam friends are on Cheevio.", false, false],
    ["business-card", "Business Card", "Made 5 share images.", false, false, 5],
    ["videotapes", "I Have to Return Some Videotapes", "Left a profile while it was still loading.", true, false],
    ["paul-allen", "Let's See Paul Allen's Card", "Saw a higher Hunt Score than yours, then made a share image of your own.", true, false],
    ["ithaca", "Ithaca", "Came back to Cheevio after 20 days or more away.", false, false],
    ["touch-grass", "Touch Grass", "Came back after 7 days or more away. Hope it was nice out there.", false, false],
    ["weekend-off", "Weekend Off", "Here on a Friday and the Monday after, but not once in between.", false, false],
    ["quality-time", "Quality Time", "Came back after 3 days or more away with a new perfect game on your ♡ profile.", false, false],
    ["necromancer", "Necromancer", "Unlocked a Steam achievement today in a game you hadn't touched for a year.", false, false],
    ["pile-of-shame", "Pile of Shame", "100 or more games in your library never launched. No judgement.", false, false],
    ["window-shopper", "Window Shopper", "50 or more games on your Steam wishlist. Someday.", false, false],
    ["valve-time", "Valve Time", "Own Half-Life 2, Portal 2 and Left 4 Dead 2. Third time's the charm… any day now.", false, false],
    ["new-game-plus", "New Game+", "Unlocked an achievement for New Game+.", false, false],
    ["pixel-perfect", "Pixel Perfect", "10 perfect games with pixel graphics.", false, false],
    ["early-bird", "Early Bird", "Perfected a game that's still in Early Access.", false, false],
    ["instant-classic", "Instant Classic", "Perfected a game within a week of its release.", false, true],
    ["birthday-gift", "Birthday Gift", "Unlocked an achievement on your Steam account's birthday.", false, false],
    ["second-opinion", "Second Opinion", "Had the same profile open in two tabs at once.", true, false],
    ["echo", "Echo", "Searched for the same profile twice in a row. In a row.", true, false],
    ["pong", "Pong", "Typed “ping”. Cheevio answered.", true, false],
    ["morning-coffee", "Morning Coffee", "Visited Cheevio before 8am, 5 days in a row.", false, false],
    ["night-vision", "Night Vision", "Typed “night”. Everything's green now.", true, false],
    ["quick-draw", "Quick Draw", "Clicked a cheevo's popup within a second of it showing up.", true, false],
    ["gravity", "Gravity", "Typed “gravity”. What goes up…", true, false],
    ["free-spirit", "Free Spirit", "5 perfect free-to-play games.", false, false],
    ["castaway", "Castaway", "5 perfect survival games. Stranded, and thriving.", false, false],
    ["butterfly-effect", "Butterfly Effect", "5 perfect games where your choices matter.", false, false],
    ["offline-mode", "Offline Mode", "Lost your internet with Cheevio open, and stayed for when it came back.", true, false],
    ["glass-half-full", "Glass Half Full", "Your average completion is above 50%.", false, false],
    ["im-back-baby", "I'm Back, Baby", "Perfected a game whose first achievement you got 3 or more years earlier.", false, false],
    ["friday-hunter", "Friday Hunter", "100 Steam achievements unlocked on Fridays.", false, false],
    ["matchmaker", "Matchmaker", "Compared two profiles, neither of them yours.", false, false],
    ["underdog", "Underdog", "Compared yourself with someone whose Hunt Score is at least double yours.", false, false],
    ["tourist", "Tourist", "Opened the scoreboard of a country that isn't yours.", false, false],
    ["dethroned", "Dethroned", "You were number one among your Steam friends, then someone passed you.", true, false],
    ["speedy-delivery", "Speedy Delivery", "A profile with 50 or more games loaded fresh from Steam in under 5 seconds.", false, false],
    ["ghost-town", "Ghost Town", "Opened the scoreboard while you were the only one on Cheevio.", true, false],
    ["friday-13", "Friday the 13th", "On Cheevio on a Friday the 13th.", true, false],
    ["hello-there", "Hello There", "Typed hello there. Well, hello to you too.", true, false],
    ["is-anyone-there", "Is Anyone There?", "Typed hello while you were the only one on Cheevio.", true, false],
    ["imposter", "Imposter", "Took the ♡ off your own profile and put it on someone else's.", true, false],
    ["day-one", "Day One", "25 Steam achievements unlocked in a single day.", false, false],
    ["time-traveller", "Time Traveller", "Opened one of your own games you last played 5 or more years ago.", false, false],
    ["amaze", "Amaze! Amaze! Amaze!", "Unlocked 3 cheevos within a minute.", false, false],
    ["fist-my-bump", "Fist My Bump", "Compared your profile with a Steam friend's.", false, false],
    ["one-batch", "One Batch, Two Batch", "Opened two profiles, then compared them.", false, false],
    ["frank-castle", "Frank Castle", "Perfected a shooter.", false, false],
    ["patient-zero", "Patient Zero", "The only one on Cheevio just after midnight.", true, false],
    // The Walking Dead.
    ["flowers", "Look at the Flowers", "Stayed on this page for a whole minute, without touching a thing.", true, false],
    ["coral", "Coral", "Typed coral. CORAL!", true, false],
    ["eeny-meeny", "Eeny, Meeny, Miny, Moe", "Opened 4 profiles from the scoreboard in a row.", true, false],
    ["rock-and-stone", "Rock and Stone!", "Typed rock and stone. Did I hear a rock and stone?", true, false],
    // The Witcher, Cyberpunk 2077.
    ["place-of-power", "Place of Power", "Number one on a scoreboard: your friends', the group's or your country's.", false, true],
    ["preem-choom", "Preem Choom", "Compared your profile with 3 different Steam friends.", false, false, 3],
    ["samurai", "Wake the F*** Up, Samurai", "On Cheevio between 4 and 5 in the morning. We have a city to burn.", true, false],
    ["coin", "Coin for the Witcher", "Perfected a game from your Closest to perfect list. Contract done.", false, false],
    ["netrunner", "Netrunner", "Jacked in through the console. Hello, choom.", true, true],
    ["friend-of-a-friend", "A Friend of a Friend", "One of your Steam friends is friends with Sylent, who made Cheevio.", true, false],
    ["thank-you", "Thank You for Hunting", "Here on the day of your 50th cheevo.", false, true],
    ["shelby", "Shelby Company Limited", "3 profiles pinned and your own marked with the ♡.", false, false],
    ["mentalist", "The Mentalist", "Unlocked 3 hidden cheevos without ever looking at this page.", true, true],
    ["wishful-thinking", "Wishful Thinking", "Opened your wishlist on Dealium.", false, false],
    // Dates.
    ["ho-ho-ho", "Ho Ho Ho!", "Hunted in the Christmas season.", true, false],
    ["new-year", "New Year, New Hunt", "Hunted on the 1st of January.", true, false],
    ["early-adopter", "Early Adopter", "Here while Cheevio was still in beta.", true, true],
    ["anniversary", "1st Anniversary", "A year since your first cheevo.", false, true],
    ["over-9000", "It's Over 9000!", "9,001 Steam achievements on your profile. What, 9,000?!", false, true],
    ["long-haul", "The Long Haul", "Perfected a game with 100 or more achievements.", false, false],
    ["so-close", "So Close, Yet So Far", "5 games each missing just one achievement.", true, false],
    ["globetrotter", "Globetrotter", "Opened profiles from 10 different countries.", false, false, 10],
    ["baby-steps", "Baby Steps", "Exactly one Steam achievement a day, 7 days in a row. Baby steps.", false, false],
    ["achievement-diet", "Achievement Diet", "Exactly one Steam achievement a day, 30 days in a row. Portion control.", false, true],
    ["snowball", "Snowball", "More Steam achievements every month than the month before, 3 months in a row.", false, false],
    ["speedrun", "Speedrun Any%", "Perfected a game on the same day you got its first achievement.", false, false],
    ["zero-to-hero", "Zero to Hero", "Took a game of 10+ achievements from 0% to 100% in 7 days or less.", false, false],
    ["overkill", "Overkill", "500+ hours in a game you've perfected, and you kept playing after the last achievement.", false, false],
    ["not-quite-my-tempo", "Not Quite My Tempo", "Perfected one game within a day, and another over more than 5 years. Rushing or dragging?", false, false],
    ["balanced-diet", "Balanced Diet", "Unlocked achievements in 10 different games in a single month.", false, false],
    ["night-shift", "Night Shift", "100 Steam achievements unlocked between midnight and 6 in the morning.", false, false],
    ["fight-club", "Fight Club", "Perfected a fighting game. First rule: you do talk about it.", false, false],
    ["jack-of-all-trades", "Jack of All Trades I", "Unlocked achievements in 100 different games.", false, false],
    ["jack-of-all-trades-2", "Jack of All Trades II", "Unlocked achievements in 250 different games.", false, false],
    ["jack-of-all-trades-3", "Jack of All Trades III", "Unlocked achievements in 500 different games.", false, true],
    ["commitment-issues", "Commitment Issues", "50 games started, each still under 10%. It's not them, it's you.", true, false],
    ["tutorial-expert", "Tutorial Expert", "20 games with exactly one achievement unlocked.", true, false],
    ["alpha-omega", "Alpha and Omega", "Perfect games starting with every letter from A to Z.", false, true],
    ["sequel-hunter", "Sequel Hunter", "Perfected a game and its sequel.", false, false],
    ["mastered-remaster", "Mastered the Remaster", "Perfected a remaster or a definitive edition.", false, false],
    ["deja-vu", "Déjà Vu", "Unlocked achievements with the same name in two different games. A glitch in the Matrix.", true, false],
    ["all-year-round", "All Year Round", "Unlocked something in every month of one year.", false, false],
    ["combo-breaker", "Combo Breaker", "A streak of 30 or more days in a row with an unlock, broken.", true, false],
    ["library-card", "Library Card", "500 games in your library.", false, false],
    ["main-character", "Main Character Energy", "5 games with 100 or more hours each.", false, false],
    ["two-weeks-notice", "Two Weeks' Notice", "336 hours (two whole weeks) in a single game.", false, false],
    ["free-trial", "Free Trial", "50 games played for less than an hour.", false, false],
    ["loyal", "Loyal", "Visited Cheevio on 30 different days.", false, false, 30],
    ["sixty-six-days", "Sixty-Six Days", "66 days since your first visit to Cheevio. The clock was always ticking.", false, false],
    ["press-f", "Press F to Pay Respects", "Paid your respects to a private profile.", true, false],
    ["precious", "My Precioussss", "Kept a profile pinned for 100 days. We wants it. We needs it.", true, false],
    ["fellowship", "The Fellowship of the Ring", "You and 8 of your Steam friends on Cheevio. Nine companions.", false, true],
    ["high-noon", "It's High Noon", "On Cheevio at exactly 12:00.", true, false],
    ["great-sportsmanship", "Great Sportsmanship", "Typed gg. Good game, well played.", true, false],
    ["those-who-come-after", "For Those Who Come After", "Left a challenge link for the next hunter to follow.", false, false],
    ["not-entertained", "Are You Not Entertained?", "Spent 30 minutes on the scoreboard.", true, false],
    ["this-is-the-way", "This Is the Way", "Visited Cheevio 30 days in a row.", false, true],
    ["float-down-here", "We All Float Down Here", "Perfected a horror game.", false, false],
    ["speed-freak", "Speed Freak", "Perfected a racing game.", false, false],
    ["one-more-run", "One More Run", "Perfected a roguelike.", false, false],
    ["shift-tab", "Shift+Tab", "Opened Cheevio in the Steam overlay, in the middle of a game.", true, false],
    ["nemesis", "Nemesis", "Compared yourself with the same hunter on 5 different days.", false, false],
    ["far-lands", "Far Lands", "Compared yourself with a hunter from another continent.", false, false],
    ["kindred-spirits", "Kindred Spirits", "Compared yourself with a hunter who has 5 of your perfect games perfect too.", false, false],
    ["great-minds", "Great Minds Think Alike", "Compared yourself with a hunter whose most played game right now is yours too.", false, false],
    ["generation-gap", "Generation Gap", "Compared yourself with a hunter whose Steam account is 10+ years older or younger than yours.", false, false],
    ["summer-sale", "Summer Sale Survivor", "On Cheevio during the Steam Summer Sale. Your wallet survived. Probably.", false, false],
    ["squad-goals", "Squad Goals", "You and 3 of your Steam friends, all in Cheevio's Steam group.", false, false],
    ["nice-try", "Nice Try", "Typed rm -rf. Cheevio is still here.", true, false],
    ["blind", "Blind", "Zoomed in to 300%. Need glasses?", true, false],
    ["insomniac", "Insomniac", "Steam achievements unlocked at every hour of the day, all 24 of them.", false, false],
    ["keyboard-warrior", "Keyboard Warrior", "Got around Cheevio with the Tab key. Who needs a mouse?", true, false],
    ["group-effort", "Group Effort", "Cheevio's Steam group gained 5,000 Hunt Score in one week, and you helped.", false, false],
    ["absolute-cinema", "Absolute Cinema", "Perfected one of the greats. Both hands up.", false, true],
    ["photographic-memory", "Photographic Memory", "Typed 10 different Steam custom URLs from memory. No copy, no paste.", true, false],
    ["trusted-dealer", "Trusted Dealer", "Perfected 3 games from the same developer.", false, false],
    ["patient-gamer", "Patient Gamer", "Perfected a game released at least 10 years ago.", false, false],
    ["short-king", "Short King", "Perfected a game whose name is 4 characters or fewer.", false, false],
    ["simulation-theory", "Simulation Theory", "10 games with “Simulator” in the name. Are we sure any of this is real?", false, false],
    ["bundle-victim", "Bundle Victim", "500 or more games never launched. The bundles got you.", false, false],
    ["big-spender", "Big Spender", "A library worth €5,000 or more at full price.", false, true],
    ["biome-hopper", "Biome Hopper", "Perfect games in 10 different genres.", false, false],
    ["old-faithful", "Old Faithful", "The same game was your most played on 30 different days you visited.", false, false],
    ["second-chance", "Second Chance", "Perfected a game you'd played but left at 0%.", false, false],
    ["the-purge", "The Purge", "Unpinned 5 profiles within a minute.", true, false],
    ["full-house", "Full House", "5 profiles pinned and your own marked with the ♡, every one of them with a perfect game.", false, false],
    // The Outlast Trials.
    ["psychosis", "Psychosis", "Typed murkoff. Don't trust what you see.", true, false],
    ["prime-asset", "Prime Asset", "Made the top 50 of your country's scoreboard. Murkoff is very pleased.", false, false],
    // Five Nights at Freddy's; a meme.
    ["five-nights", "Five Nights", "On Cheevio between midnight and 6 in the morning on 5 different nights. Survive till 6 AM.", false, false, 5],
    ["aura-farming", "Aura Farming", "Made a share image of your own profile while number one among your Steam friends. Effortless.", false, false],
    // 18+: a game Steam marks for adults (worker/cheevio.js, /store).
    ["for-the-plot", "For the Plot", "Perfected an 18+ game. You were only there for the story, right?", true, false],
    ["franchise-fan", "Franchise Fan", "3 perfect games from the same series.", false, false, 3],
    ["moving-target", "Moving Target", "Your Hunt Score went up 10 visits in a row. (A visit: a day you open your ♡ profile.)", false, false, 10],
    // Cheevio profiles (?p=): all but Doomscroller, Ghost Mode and Caught You are worked out by the helper (worker/social.js: earnedBy, react).
    ["companionship", "Companionship", "You and another hunter follow each other.", false, false],
    ["dear-hunter", "Dear Hunter", "Wrote in another hunter's guestbook for the first time.", false, false],
    ["pen-pals", "Pen Pals", "You and another hunter wrote in each other's guestbooks.", false, false],
    ["good-sport", "Good Sport", "Gave a GG to a hunter with a higher Hunt Score than yours. (Both with Steam linked.)", false, false],
    ["first-gg", "First!", "Gave the very first GG on someone's unlock.", true, false],
    ["thx-u2", "thx u2", "You and another hunter gave each other a GG.", false, false],
    ["conversation-starter", "Conversation Starter", "3 other hunters reacted to one of your guestbook messages.", false, false],
    ["hall-of-fame", "Hall of Fame", "Your message in another hunter's guestbook got pinned.", false, false],
    ["mixed-feelings", "Mixed Feelings", "One of your guestbook messages got 5 different emojis from other hunters.", false, false],
    ["next-door", "Next Door", "Followed the hunter whose number is right next to yours.", false, false],
    ["return-address", "Return Address", "Replied to every message in your guestbook, at least 5 of them.", false, false],
    ["ghost-mode", "Ghost Mode", "Hid your online status. You were never here.", true, false],
    ["caught-you", "Caught You", "Opened a friend's profile while they were online.", true, false],
    ["doomscroller", "Doomscroller", "Scrolled to the very end of your Activity feed. Nothing left to see here.", true, false],
    // (Better Together: worker/accounts.js. The rest of these: worker/social.js, or here: Identity Crisis, I Like This, Emoji Movie.)
    ["i-got-you", "I Got You, Fam", "Offered to help a friend with a game.", false, false],
    ["player-2", "Player 2", "A friend offered to help you with a game.", false, false],
    ["better-together", "Better Together", "One of you asked for help, the other offered, and now you've both perfected the game.", false, true],
    ["identity-crisis", "Identity Crisis", "Changed your banner colours 5 times in a single day. Who are you, really?", true, false],
    ["top-5", "I Like This", "Filled all 12 favorite games.", false, false],
    ["left-on-read", "Left on Read", "Answered a friend request that had been waiting for 30 days or more.", true, false],
    ["emoji-movie", "Emoji Movie", "Wrote a guestbook message with nothing but emojis.", true, false],
    ["full-set", "Full Set", "Used every Cheevoticon on your profile, in guestbooks or as a reaction.", false, false],
    // (Fan Mail and Trophy Cabinet: worker/social.js, earnedBy. The others here: syncAccount, noteAccount, the Overview's layout, unlockSite.)
    ["new-phone", "New Phone, Who Dis?", "Signed in on another device, and your cheevos were there waiting.", false, false],
    ["its-really-me", "It's Really Me", "Linked and verified your Steam profile.", false, false],
    ["fan-mail", "Fan Mail", "Messages in your guestbook from 5 different hunters.", false, false, 5],
    ["witness-protection", "Witness Protection", "Hid yourself from the scoreboard. New name, new life.", true, false],
    ["rebrand", "Rebrand", "Changed your Cheevio name.", false, false],
    ["three-am-thoughts", "3 AM Thoughts", "Wrote a guestbook message between 3 and 4 in the morning.", true, false],
    ["wheel-of-fortune", "Wheel of Fortune", "Spun the wheel in Hunt next for the first time.", false, false],
    ["spin-doctor", "Spin Doctor", "Spun the wheel 25 times.", false, false, 25],
    ["fate-accepted", "Fate Accepted", "Perfected a game the wheel picked for you, after accepting the challenge.", false, true],
    ["gambler", "Gambler", "Re-spun the wheel 5 times in a row without accepting a pick.", true, false],
    ["iron-will", "Iron Will", "Perfected a game you accepted from the wheel in Hardcore.", false, true],
    ["window-shopping", "Window Shopping", "Accepted a wheel pick from your wishlist on sale.", false, false],
    ["peer-pressure", "Peer Pressure", "Accepted a friend's game from the wheel, then got it.", false, false],
    ["blind-date", "Blind Date", "Accepted a random store game from the wheel and unlocked an achievement in it.", false, false],
    ["last-mile", "Last Mile", "Accepted a \"Close to perfect\" pick from the wheel and finished it.", false, false],
    ["dj", "DJ", "Spun the wheel with the sound on 10 times.", true, false, 10],
    ["trophy-cabinet", "Trophy Cabinet", "Filled every spot in your cheevo showcase.", false, false],
    ["just-right", "Just Right", "Rearranged the cards on your profile's Overview. Everything in its place.", false, false],
    ["set-complete", "Set Complete", "Unlocked every cheevo in one group.", false, false],
    ["alt-f4", "Alt+F4", "Typed alt f4. It did exactly what it says.", true, false],
    // Playing and hours (checkOwnProfile, checkStoreCheevos); Snake and the coin flip (openArcade).
    ["snake", "Snake? Snaaake!", "Typed snake, and ate 20 trophies without biting yourself.", true, false],
    ["tails", "Tails Never Fails", "Typed flip, and got tails 3 times in a row.", true, false],
    ["peaceful-life", "It's a Peaceful Life", "Played a cozy game, like Stardew Valley.", false, false],
    ["five-more-minutes", "Just Five More Minutes", "10 hours in one game within two weeks.", false, false],
    ["half-a-day", "Half a Day Gone", "12 hours in a single game. Where did the time go?", false, false],
    ["nice-run", "Nice Run", "A game with exactly 69 hours on it.", true, false],
    ["welcome-back", "Welcome Back", "Played a game again after a year or more without it.", false, false],
    ["one-more-turn", "Just One More Turn", "50 hours in a turn-based game.", false, false],
    ["triple-digits", "Triple Digits", "100 hours in a single game.", false, false],
    ["honest-work", "Honest Work", "40 hours played within two weeks. It ain't much.", false, false],
    ["year-of-my-life", "A Year of My Life", "8,760 hours across your whole library. That's a full year.", false, false],
    ["wrong-button", "Wrong Button", "A game with less than 5 minutes on it.", true, false],
    ["no-thoughts", "No Thoughts, Just Vibes", "10 hours in a game without unlocking a single one of its achievements.", true, false],
    ["hunted", "The HUNTED", "Typed sylent, and something started looking for you. You are now being hunted.", true, true],
  ];
  // The level's milestones (js/xp.js): 5, 10, 25, 50, 75, 100, then every 25 up to the cap. Their cheevos are
  // generated here (the id-listing command above doesn't see them) and in worker/feat-ids.js: keep the two in
  // step. Never rename an id (that would lose it), only add.
  const LEVEL_MILESTONE_CAP = 500;
  const LEVEL_MILESTONES = [5, 10, 25, 50, 75, 100];
  for (let n = 125; n <= LEVEL_MILESTONE_CAP; n += 25) LEVEL_MILESTONES.push(n);
  for (const n of LEVEL_MILESTONES) {
    SITE_ACHIEVEMENTS.push([`level-${n}`, `Level ${n}`, `Reached Cheevio level ${n}.`, false, false]);
  }
  // The level's count of the site cheevos (js/xp.js): their hidden and rare marks live here.
  window.cheevio.xp.defineFeats(SITE_ACHIEVEMENTS);
  // Hidden ones with a word to type: a clue on their "???" card.
  const CLUES = {
    "hunted": "Meet your maker.",
    "snake": "Sssssssay my name.",
    "night-vision": "A knight who lost his K.",
    "coral": "Say it like Rick does.",
    "tails": "Heads, you lose.",
    "pong": "It takes two to play. You start.",
    "gravity": "What goes up…",
    "rock-and-stone": "Every dwarf knows the answer.",
    "hello-there": "How a Jedi says hi.",
    "is-anyone-there": "Nobody's here. Say hi anyway.",
    "thats-what-she-said": "Nice number. Search it.",
    "alt-f4": "Oldest trick on the internet.",
    "great-sportsmanship": "Be a good sport. Two letters.",
    "nice-try": "Clean up everything. Everything.",
    "psychosis": "They're hiring test subjects.",
    "say-my-name": "You're goddamn right.",
    "gta": "San Andreas. You still know it by heart.",
    "you-spin-me-round": "One letter in the logo is still loading.",
  };
  // The cheevos page's groups, in order (one with no group of its own shows under "Other").
  const FEAT_GROUPS = [
    ["Getting around", "first-hunt know-thyself lurker look-back explorer scholar fine-print detective credits better-call-saul lost redacted "
      + "show-off business-card those-who-come-after desire wheel-of-fortune spin-doctor fate-accepted gambler iron-will window-shopping peer-pressure blind-date last-mile dj spoiler dark-passenger time-traveller patience speedy-delivery videotapes thank-you mentalist "
      + "set-complete"],
    ["Profiles and pins", "collector collector-2 collector-3 blood-slides globetrotter north-remembers speedrunner eeny-meeny picking-favorites "
      + "shelby full-house precious mayhem-vote the-purge surprise imposter second-opinion press-f echo"],
    ["Comparing", "rival self-love matchmaker underdog one-batch fist-my-bump preem-choom nemesis far-lands kindred-spirits great-minds generation-gap"],
    ["Cheevio profiles", "companionship dear-hunter pen-pals good-sport first-gg thx-u2 conversation-starter hall-of-fame mixed-feelings next-door return-address ghost-mode caught-you doomscroller "
      + "i-got-you player-2 better-together identity-crisis top-5 left-on-read emoji-movie full-set new-phone its-really-me fan-mail "
      + "trophy-cabinet just-right witness-protection rebrand three-am-thoughts"],
    ["Friends and scoreboards", "among-friends together one-who-knocks dethroned samcro fellowship friend-of-a-friend place-of-power one-of-us "
      + "squad-goals among-the-best very-best prime-asset champion podium group-effort not-entertained ghost-town tourist aura-farming paul-allen"],
    ["Your Steam profile", "perfectionist perfectionist-2 full-stack perfectionist-3 needle addict fresh-unlock weekend-warrior on-fire grand-collector "
      + "saving-people over-9000 bay-harbor pure quality-time necromancer pile-of-shame bundle-victim window-shopper valve-time new-game-plus "
      + "pixel-perfect early-bird instant-classic birthday-gift free-spirit castaway butterfly-effect glass-half-full im-back-baby friday-hunter "
      + "day-one frank-castle fight-club float-down-here speed-freak one-more-run absolute-cinema coin carl long-haul so-close baby-steps "
      + "achievement-diet snowball speedrun zero-to-hero overkill not-quite-my-tempo balanced-diet night-shift insomniac jack-of-all-trades jack-of-all-trades-2 jack-of-all-trades-3 "
      + "commitment-issues tutorial-expert alpha-omega sequel-hunter mastered-remaster deja-vu all-year-round combo-breaker library-card "
      + "main-character two-weeks-notice free-trial trusted-dealer patient-gamer short-king simulation-theory big-spender biome-hopper "
      + "old-faithful second-chance for-the-plot franchise-fan moving-target "
      + "peaceful-life five-more-minutes half-a-day nice-run welcome-back one-more-turn "
      + "triple-digits honest-work year-of-my-life wrong-button no-thoughts"],
    ["Visits and time", "regular loyal carry-on this-is-the-way sixty-six-days ithaca touch-grass weekend-off morning-coffee night-owl devils-hour "
      + "samurai high-noon patient-zero five-nights friday-13 ho-ho-ho new-year summer-sale early-adopter anniversary home-alone group-activity "
      + "blake tread-lightly offline-mode shift-tab"],
    ["Secrets", "curious grinder nice cookie-clicker you-spin-me-round meow dont-press gta say-my-name thats-what-she-said patrick-jane photographic-memory pong night-vision "
      + "gravity quick-draw hello-there is-anyone-there coral rock-and-stone netrunner great-sportsmanship nice-try alt-f4 hunted blind "
      + "keyboard-warrior flowers psychosis amaze snake tails you-bored"],
    ["Sylent's other sites", "ball-knower tanker best-user wishful-thinking deal-hunter"],
    ["The Cheevio level", LEVEL_MILESTONES.map((n) => `level-${n}`).join(" ")],
  ].map(([name, ids]) => [name, ids.split(" ")]);
  /** Text, with any "HUNTED" or "The HUNTED" in it glitching (css: .glitch). */
  function makeGlitchText(tag, className, text) {
    const element = make(tag, className);
    text.split(/((?:The )?HUNTED)/).forEach((part, i) => {
      if (i % 2 === 0) return element.append(part);
      const glitch = make("span", "glitch", part);
      glitch.dataset.text = part;
      element.append(glitch);
    });
    return element;
  }
  /** Identity Crisis: the banner's colours changed, the 5th time today. */
  function noteBannerChange() {
    const today = new Date().toDateString();
    const was = memory.get("cheevio.bannerChanges", null);
    const changes = was?.day === today ? was.changes + 1 : 1;
    memory.set("cheevio.bannerChanges", { day: today, changes });
    if (changes >= 5) unlockSite("identity-crisis");
  }
  /** Emoji Movie: nothing but emojis (our own ":name:" ones too) in this text. */
  const onlyEmojis = (text) => Boolean(text.trim()) && !text.replace(new RegExp(`:(${OWN_EMOJIS.join("|")}):`, "g"), "")
    .replace(/[\p{Extended_Pictographic}\p{Regional_Indicator}\p{Emoji_Modifier}\u200d\ufe0f]/gu, "").trim();
  const featGroupOf = (id) => FEAT_GROUPS.find(([, ids]) => ids.includes(id))?.[0] ?? "Other";
  // Cheevos earned from the ♡ profile's Steam stats or its place on the boards. Anyone can ♡ anyone's
  // profile, so these unlock only once the ♡ is proven yours: signed in, with that same Steam profile
  // linked to the account (the code in its summary, steam-verify). worker/accounts.js keeps the same
  // list (PROVEN_FEATS) and drops new ones an account without a linked Steam profile sends.
  const PROVEN_FEATS = new Set([...FEAT_GROUPS.find(([name]) => name === "Your Steam profile")[1],
    ..."among-friends together one-who-knocks dethroned samcro fellowship friend-of-a-friend place-of-power one-of-us squad-goals "
      .concat("among-the-best very-best prime-asset champion podium group-effort aura-farming paul-allen ")
      .concat("fate-accepted iron-will window-shopping peer-pressure blind-date last-mile").split(" ")]);
  /** Whether the ♡ profile is proven the visitor's own (see PROVEN_FEATS). */
  const steamProven = () => api.signedIn() && Boolean(myProfile()?.steamid) && memory.get("cheevio.accountSteam") === myProfile().steamid;
  // Added in the last batch: "New" on the cheevos page even for a browser that never had a list of the known ones.
  const FEATS_RECENT = ["snake", "tails", "peaceful-life", "five-more-minutes", "half-a-day", "nice-run", "welcome-back",
    "one-more-turn", "triple-digits", "honest-work", "year-of-my-life", "wrong-button", "no-thoughts", "you-spin-me-round"];
  const DRG_APPID = 548430;   // Deep Rock Galactic (Found Carl!)
  const OWNER_STEAMID = "76561198236452270";   // Sylent ([REDACTED])
  const recentOpens = [];   // [steamid, when] of the profiles opened in the last minute (Speedrunner)
  const CHEATS = ["baguvix", "aezakmi", "hesoyam"];   // Ah Shit, Here We Go Again: typed anywhere
  // Perfecting one of these: Frank Castle. Well-known shooters on Steam, by app id.
  const SHOOTERS = new Set([70, 220, 380, 420, 500, 550, 440, 546560, 379720, 782330, 49520, 729040, 397540, 261640, 8870,
    409710, 409720, 1237970, 201810, 612880, 220240, 298110, 552520, 7940, 10180, 42700, 311210, 218620, 548430, 1085660,
    976730, 1240440, 1238840, 1238810, 41070, 359550, 286690, 287390, 412020, 581320, 594650, 1229490, 519860, 322500,
    204100, 50300]);
  // Perfecting one of these: Fight Club. Well-known fighting games on Steam, by app id.
  const FIGHTERS = new Set([237110, 307780, 976310, 1971870, 45760, 310950, 586200, 1364780, 389730, 1778820, 520440, 1384160,
    678950, 544750, 627270, 291550, 245170, 586140, 838380, 1498570, 383980, 574980, 2157560, 2076010, 1818750]);
  // Perfecting one of these: We All Float Down Here (horror), Speed Freak (racing), One More Run (roguelikes).
  const HORROR = new Set([883710, 952060, 418370, 1196590, 2050650, 238320, 414700, 57300, 282140, 214490, 1693980, 17470,
    739630, 391720, 424840, 860510, 268050, 601430, 2172010, 2124490, 1966720, 381210, 594330, 319510, 274520, 1262350,
    1944430, 1544020, 108710]);
  const RACING = new Set([1293830, 1551360, 1222680, 1846380, 1328660, 690790, 310560, 1692250, 2108330, 2488620, 244210,
    805550, 378860, 228380, 1238080, 646910, 2698940, 1271700, 1307710, 389140, 550320]);
  const ROGUELIKES = new Set([1145360, 1145350, 646570, 250900, 588650, 632360, 311690, 212680, 418530, 239350, 262060,
    2379780, 1794680, 881100, 1649240, 1253920, 241600, 1102190, 1092790, 1282730, 590380, 1313140, 1942280, 1296610,
    248820, 1147560, 445980, 242680, 1217060]);
  // Absolute Cinema: perfecting any of these. Edit freely: a game's Steam app id (the number in its store
  // page's address, store.steampowered.com/app/<id>/), then its name, only for reading here.
  const CINEMA_GAMES = new Map([
    [292030, "The Witcher 3: Wild Hunt"],
    [1174180, "Red Dead Redemption 2"],
    [1903340, "Clair Obscur: Expedition 33"],
    [2215430, "Ghost of Tsushima"],
    [1091500, "Cyberpunk 2077"],
  ]);
  const recentUnpins = [];   // when profiles were unpinned this visit (The Purge)
  const storeFacts = new Map();     // appid → { developers, released, price }: from the Steam store (/store), this visit
  const libraryValues = new Map();  // steamid → the library's full price in euro cents (null while counting, -1 when it failed)
  const BIG_SPENDER_CENTS = 500000; // €5,000
  // Biome Hopper: the store tags that count as a genre (several tags can be one genre: FPS is a shooter).
  const GENRES = new Map([[19,"Action"],[21,"Adventure"],[122,"RPG"],[9,"Strategy"],[599,"Simulation"],[597,"Casual"],[699,"Racing"],[701,"Sports"],[1664,"Puzzle"],[1625,"Platformer"],[1774,"Shooter"],[1663,"Shooter"],[1667,"Horror"],[1743,"Fighting"],[1662,"Survival"],[1716,"Roguelike"],[3959,"Roguelike"],[1695,"Open World"],[3810,"Sandbox"],[3799,"Visual Novel"],[1752,"Rhythm"],[1666,"Card Game"],[32322,"Card Game"],[1628,"Metroidvania"],[1687,"Stealth"],[1645,"Tower Defense"],[29482,"Souls-like"],[4328,"City Builder"],[220585,"Colony Sim"],[1676,"RTS"],[1754,"MMO"],[1718,"MOBA"],[176981,"Battle Royale"],[1698,"Point & Click"],[5900,"Walking Simulator"],[7178,"Party Game"],[4158,"Beat 'em up"],[1646,"Hack and Slash"],[4255,"Shoot 'em up"],[4885,"Shoot 'em up"],[10235,"Life Sim"],[87918,"Farming Sim"],[255534,"Automation"],[1720,"Dungeon Crawler"],[1738,"Hidden Object"],[9551,"Dating Sim"]]);
  // Far Lands: each country's continent (ISO codes, as Steam gives them).
  const CONTINENT = new Map(Object.entries({"EU":"AD AL AT AX BA BE BG BY CH CY CZ DE DK EE ES FI FO FR GB GG GI GR HR HU IE IM IS IT JE LI LT LU LV MC MD ME MK MT NL NO PL PT RO RS RU SE SI SJ SK SM UA VA XK","AS":"AE AF AM AZ BD BH BN BT CN GE HK ID IL IN IQ IR JO JP KG KH KP KR KW KZ LA LB LK MM MN MO MV MY NP OM PH PK PS QA SA SG SY TH TJ TL TM TR TW UZ VN YE","AF":"AO BF BI BJ BW CD CF CG CI CM CV DJ DZ EG EH ER ET GA GH GM GN GQ GW KE KM LR LS LY MA MG ML MR MU MW MZ NA NE NG RE RW SC SD SL SN SO SS ST SZ TD TG TN TZ UG YT ZA ZM ZW","NA":"AG AI AW BB BL BM BQ BS BZ CA CR CU CW DM DO GD GL GP GT HN HT JM KN KY LC MF MQ MS MX NI PA PM PR SV SX TC TT US VC VG VI","SA":"AR BO BR CL CO EC FK GF GY PE PY SR UY VE","OC":"AS AU CK FJ FM GU KI MH MP NC NF NR NU NZ PF PG PN PW SB TK TO TV VU WF WS"})
    .flatMap(([continent, codes]) => codes.split(" ").map((code) => [code, continent])));
  const DORMANT_KEY = "cheevio.dormant";   // { steamid, games: [appid] }: your games not played for a year or more (Welcome Back)
  const ZEROES_KEY = "cheevio.zeroes";   // [appid]: your games once played but at 0% (Second Chance)
  const recentUnlocks = [];   // when Cheevio achievements were unlocked this visit (Amaze! Amaze! Amaze!)
  let ownerFriends = null;    // Sylent's friends on Cheevio (a Set, once asked): A Friend of a Friend
  let fromBoard = false;      // the profile being opened was picked on the scoreboard (Eeny, Meeny, Miny, Moe)
  let boardRun = 0;           // profiles opened from the scoreboard in a row
  let sawHigherScore = false; // a profile with a higher Hunt Score than yours, this visit (Let's See Paul Allen's Card)
  let typed = "";
  let typedProfile = "";     // the profile just asked for in the search box (profileKey): opened without "Open this profile?"
  let profileOpenedAt = 0;   // when the profile page was asked for (showProfile, Date.now()): Speedy Delivery
  let awaySeconds = 0;   // how long since the visit before this one (noteSiteVisit): Touch Grass, Quality Time
  const FEATS_FILTER_KEY = "cheevio.featsFilter";   // the ?achievements page's filter: all, unlocked, locked, rare, hidden, new
  const FEATS_SORT_KEY = "cheevio.featsSort";       // and its order: groups, newest, closest, rarest, az
  const RARITY_MIN_HUNTERS = 10;   // fewer browsers than this have told (reportFeats): no "…% of hunters" yet
  const SITE_KEY = "cheevio.feats";   // { unlocked: { id: Unix seconds }, profiles: [steamid], days: ["2026-12-12"] }
  // (profiles: up to SITE_LIST_MAX; seen: steamid → when last opened; reveals: hidden Steam achievements revealed;
  // streak: { day, run }: days in a row with a visit.)
  const siteState = () => ({ unlocked: {}, profiles: [], days: [], games: [], countries: [], seen: {}, reveals: 0, streak: { day: 0, run: 0 },
    ...memory.get(SITE_KEY, {}) });
  const SITE_LIST_MAX = 50;
  // A personal note on an unlocked card, under what it's for.
  const SITE_NOTES = {
    "thank-you": "Fifty cheevos in. Thank you for hunting on Cheevio: it started as a little side project, "
      + "and people like you make it worth every late night. ♥ Sylent",
  };
  /** "Read the note": opens it in a small popup under the link. */
  function makeNoteLink(text) {
    const link = make("button", "feat-note-toggle", "✉ Read the note");
    link.type = "button";
    link.setAttribute("aria-haspopup", "dialog");
    link.setAttribute("aria-expanded", "false");
    let close = null;
    link.addEventListener("click", () => {
      if (close) return close();
      const box = make("div", "feat-note", text);
      box.setAttribute("role", "dialog");
      box.setAttribute("aria-label", "A note");
      box.tabIndex = -1;
      close = dropUnder(link, box, () => { close = null; });
      box.focus({ preventScroll: true });
    });
    return link;
  }
  const siteUnlocked = (id) => Boolean(siteState().unlocked[id]);

  /** Unlock a site achievement (once): saved, the top bar's count updated, and its toast shown. */
  /** An achievement's own picture (js/feat-icons.js); the trophy if that file didn't load. secret: hidden still, a "?". */
  function featIcon(id, secret = false) {
    return window.cheevioFeatIcon?.(id, secret) ?? trophySvg("");
  }

  function unlockSite(id) {
    const state = siteState();
    const item = SITE_ACHIEVEMENTS.find(([key]) => key === id);
    if (!item || state.unlocked[id]) return;
    if (PROVEN_FEATS.has(id) && !steamProven()) return;   // someone else's ♡ profile earns you nothing
    state.unlocked[id] = Math.floor(Date.now() / 1000);
    // (Only the cheevos there still are: a removed one may still be in a browser's list.)
    if (SITE_ACHIEVEMENTS.filter(([key]) => state.unlocked[key]).length === 50) state.fiftyDay = new Date().toDateString();   // Thank You for Hunting
    memory.set(SITE_KEY, state);
    // Set Complete: this one finished its group (after the rest, so it's counted as it's shown).
    const group = FEAT_GROUPS.find(([, ids]) => ids.includes(id));
    if (group && groupFinished(group[1], state.unlocked)) setTimeout(() => unlockSite("set-complete"));
    showUnlockToast(item[1], item[2], item[4], id);
    recentUnlocks.push(Date.now());
    while (recentUnlocks.length && Date.now() - recentUnlocks[0] > 60000) recentUnlocks.shift();
    if (recentUnlocks.length >= 3) setTimeout(() => unlockSite("amaze"), 0);
    // Three hidden ones, and the achievements page never opened: The Mentalist.
    if (!state.lookedAtPage && SITE_ACHIEVEMENTS.filter(([key, , , hidden]) => hidden && state.unlocked[key]).length >= 3) unlockSite("mentalist");
    clearTimeout(reportTimer);
    reportTimer = setTimeout(reportFeats, 5000);   // for the rarity (a few unlocks at once: told together)
    syncSoon();
    renderSiteCount();
  }

  /** Count towards one with a goal (`list`: "profiles" or "days"), unlocking it when reached. */
  function countSite(list, value, id, goal) {
    const state = siteState();
    if (state[list].includes(value)) return;
    state[list] = [...state[list], value].slice(-Math.max(goal, SITE_LIST_MAX));
    memory.set(SITE_KEY, state);
    if (state[list].length >= goal) unlockSite(id);
  }

  /** A profile opened: towards Collector I, II and III (10, 50, 151 different profiles). */
  function countProfile(steamid) {
    countSite("profiles", steamid, "collector-3", 151);
    const opened = siteState().profiles.length;
    if (opened >= 10) unlockSite("collector");
    if (opened >= 50) unlockSite("collector-2");
  }

  /** How far towards a goal: [done, goal], for the achievements page. */
  function siteProgress(id, state = siteState()) {
    const [have, goal] = progressOf(id, state) ?? [];
    if (!(goal > 1) || !Number.isFinite(have)) return null;
    return [Math.max(0, Math.min(goal, Math.floor(have))), goal];
  }

  /** [have, goal] as kept, unclamped; null when there's nothing to count (or it isn't known yet). */
  function progressOf(id, state) {
    const now = Date.now() / 1000;
    const dayNumber = (at) => Math.round(Date.UTC(at.getFullYear(), at.getMonth(), at.getDate()) / 86400000);
    const today = dayNumber(new Date());
    // Your own profile's numbers (noteOwnStats), only while it's still the ♡ one.
    const own = state.ownStats?.steamid && state.ownStats.steamid === myProfile()?.steamid ? state.ownStats : {};
    const mine = (key, goal) => (Number.isFinite(own[key]) ? [own[key], goal] : null);
    const pins = memory.get(SAVED_KEY, []).map((item) => item?.steamid).filter(Boolean);
    switch (id) {
      // Kept in this browser.
      case "collector": return [state.profiles.length, 10];
      case "collector-2": return [state.profiles.length, 50];
      case "collector-3": return [state.profiles.length, 151];
      case "regular": return [state.days.length, 7];
      case "loyal": return [state.days.length, 30];
      case "photographic-memory": return [(state.typedNameList ?? []).length, 10];
      case "detective": return [state.games.length, 25];
      case "dark-passenger": return [state.reveals || 0, 25];
      case "business-card": return [state.shares || 0, 5];
      case "spin-doctor": return [state.wheelSpins || 0, 25];
      case "dj": return [state.wheelSoundSpins || 0, 10];
      case "globetrotter": return [state.countries.length, 10];
      case "preem-choom": return [(state.comparedFriends ?? []).length, 3];
      case "five-nights": return [(state.nights ?? []).length, 5];
      case "picking-favorites": return [pins.length, 3];
      case "samcro": return [(state.friends ?? []).length, 5];
      case "fellowship": return [(state.friends ?? []).length, 8];
      case "nemesis": return [Math.max(0, ...Object.values(state.rivals ?? {}).map((days) => days.length)), 5];
      case "old-faithful": return [state.faithful?.days?.length ?? 0, 30];
      case "sixty-six-days": return state.firstVisit ? [(now - state.firstVisit) / 86400, 66] : null;
      case "anniversary": {
        const first = Math.min(...Object.values(state.unlocked).map(Number).filter((at) => at > 0));
        return Number.isFinite(first) ? [(now - first) / 86400, 365] : null;
      }
      case "thank-you": {
        const count = SITE_ACHIEVEMENTS.filter(([key]) => state.unlocked[key]).length;
        return count < 50 ? [count, 50] : null;
      }
      case "precious": {
        const since = pins.map((steamid) => state.pinned?.[steamid]).filter((at) => at > 0);
        return since.length ? [(now - Math.min(...since)) / 86400, 100] : [0, 100];
      }
      // Days in a row: still running only if the last was today or yesterday.
      case "carry-on": case "this-is-the-way": {
        const run = state.streak?.day >= today - 1 ? state.streak.run : 0;
        return [run, id === "carry-on" ? 7 : 30];
      }
      case "morning-coffee": {
        const kept = new Set(state.mornings ?? []);
        const key = (n) => { const at = new Date(); at.setDate(at.getDate() - n); return `${at.getFullYear()}-${at.getMonth() + 1}-${at.getDate()}`; };
        let n = kept.has(key(0)) ? 0 : 1, run = 0;
        while (kept.has(key(n))) { run++; n++; }
        return [run, 5];
      }
      // Your own profile (the ♡): as it was when last opened here.
      case "perfectionist-2": return mine("perfect", 25);
      case "full-stack": return mine("perfect", 64);
      case "perfectionist-3": return mine("perfect", 100);
      case "saving-people": return mine("achievements", 1000);
      case "over-9000": return mine("achievements", 9001);
      case "jack-of-all-trades": return mine("games", 100);
      case "jack-of-all-trades-2": return mine("games", 250);
      case "jack-of-all-trades-3": return mine("games", 500);
      case "weekend-warrior": return mine("longest", 7);
      case "on-fire": return mine("longest", 30);
      case "day-one": return mine("dayMax", 25);
      case "night-shift": return mine("nightShift", 100);
      case "friday-hunter": return mine("friday", 100);
      case "insomniac": return mine("hours", 24);
      case "balanced-diet": return mine("monthGames", 10);
      case "all-year-round": return mine("yearMonths", 12);
      case "library-card": return mine("library", 500);
      case "pile-of-shame": return mine("neverLaunched", 100);
      case "bundle-victim": return mine("neverLaunched", 500);
      case "main-character": return mine("hundredHours", 5);
      case "half-a-day": return mine("maxHours", 12);
      case "triple-digits": return mine("maxHours", 100);
      case "year-of-my-life": return mine("allHours", 8760);
      case "five-more-minutes": return mine("recentMax", 10);
      case "honest-work": return mine("recentAll", 40);
      case "one-more-turn": return mine("turnHours", 50);
      case "two-weeks-notice": return mine("maxHours", 336);
      case "addict": return mine("maxHours", 1000);
      case "free-trial": return mine("underHour", 50);
      case "alpha-omega": return mine("letters", 26);
      case "baby-steps": return mine("bestSingles", 7);
      case "achievement-diet": return mine("bestSingles", 30);
      case "simulation-theory": return mine("simulators", 10);
      case "valve-time": return mine("valve", 3);
      case "window-shopper": return mine("wishlist", 50);
      case "big-spender": return mine("valueEuros", 5000);
      case "biome-hopper": return mine("biomes", 10);
      case "pixel-perfect": return mine("pixel", 10);
      case "castaway": return mine("survival", 5);
      case "butterfly-effect": return mine("choices", 5);
      case "free-spirit": return mine("freePerfect", 5);
      case "trusted-dealer": return mine("byDeveloper", 3);
      case "franchise-fan": return mine("bySeries", 3);
      case "moving-target": return mine("moving", 10);
      default: return null;
    }
  }

  /**
   * Rarity: this browser tells the helper which cheevos it has (only the ones not told yet), under a random
   * id it makes for itself (HUNTER_KEY: no Steam ID, nothing about the person), and gets back how many
   * browsers have each: { hunters, counts }, or null. Once a visit, a few seconds after an unlock, and by the cheevos page.
   */
  const HUNTER_KEY = "cheevio.hunter";
  let featCounts = null;   // the last answer, this visit
  let reportTimer = 0;
  function reportFeats(was = "") {
    if (!api.enabled) return Promise.resolve(null);
    let hunter = memory.get(HUNTER_KEY);
    if (!/^[a-z0-9]{16,40}$/.test(String(hunter ?? ""))) {
      hunter = [...crypto.getRandomValues(new Uint8Array(12))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
      memory.set(HUNTER_KEY, hunter);
    }
    const state = siteState();
    const told = new Set(state.toldFeats ?? []);
    const fresh = SITE_ACHIEVEMENTS.map(([id]) => id).filter((id) => state.unlocked[id] && !told.has(id));
    return api.feats(fresh.length || was ? hunter : "", fresh, was).then((answer) => {
      if (fresh.length) memory.set(SITE_KEY, { ...siteState(), toldFeats: [...told, ...fresh] });
      featCounts = answer;
      return answer;
    }).catch(() => null);
  }

  // --- Cheevio accounts: what syncs, and how two devices' copies come together -----------------------
  // Signed in (worker/accounts.js), this browser's cheevos (SITE_KEY), its ♡ profile and its pins, the profiles
  // and games it opened lately, and its settings (SYNC_SETTINGS) are kept with the account. Each device merges
  // what's kept with its own, then saves the merge: nothing is lost, whichever device was used. The ♡ and the pins
  // go by which device changed them last (PREFS_AT_KEY), the settings too (SETTINGS_AT_KEY); the recent ones by when
  // each was opened.
  const PREFS_AT_KEY = "cheevio.prefsAt";   // when the ♡ or the pins were last changed here (Unix seconds)
  const SETTINGS_AT_KEY = "cheevio.settingsAt";   // when a setting was last changed here (Unix seconds)
  // The settings that follow the account: the lists' filters and orders.
  const TOASTS_KEY = "cheevio.toasts";   // "off": no pop-up when a cheevo unlocks (the switch on the cheevos page)
  const SYNC_SETTINGS = { list: LIST_KEY, gameSort: GAME_SORT_KEY, featsFilter: "cheevio.featsFilter", featsSort: "cheevio.featsSort",
    toasts: TOASTS_KEY, wheelSources: "cheevio.wheelSources", wheelPrefs: "cheevio.wheelPrefs", wheelSkip: "cheevio.wheelSkip" };
  // And two "once done, done everywhere" notes: the Steam group joined, the bookmark tip seen.
  const SYNC_FLAGS = { group: ["cheevio.group", "joined"], bookmark: ["cheevio.bookmark", "shown"] };
  let accountInfo = null;   // the signed-in account ({ name, created, hunter, passkeys, synced, steam, showcase }), once known
  const ACCOUNT_NAME_KEY = "cheevio.accountName";       // its name: what it signs in with, and its profile's
  const ACCOUNT_STEAM_KEY = "cheevio.accountSteam";     // its proven Steam profile's steamid (the ♡ chip opens the profile then)
  /** The signed-in account (null: signed out), here and in the top bar. */
  function noteAccount(info) {
    accountInfo = info;
    if (info?.name) {
      memory.set(ACCOUNT_NAME_KEY, info.name);
      memory.set(ACCOUNT_STEAM_KEY, info.steam?.steamid ?? "");
      if (info.steam?.steamid) unlockSite("its-really-me");   // (a verified link only: a pending one is steamPending)
    } else if (!info && !api.signedIn()) {
      memory.remove(ACCOUNT_NAME_KEY);
      memory.remove(ACCOUNT_STEAM_KEY);
    }
    renderProfileNav();
  }
  let alertCount = 0;   // new notifications, as the helper last counted them (sayHere, once a minute)

  /** The bell beside the profile pill (signed in only), and how many new notifications on it. */
  function renderAlertDot() {
    const bell = document.querySelector("[data-bell]");
    if (!bell) return;
    bell.hidden = !api.enabled || !api.signedIn() || !memory.get(ACCOUNT_NAME_KEY);
    const label = alertCount ? `Notifications: ${format.number(alertCount)} new` : "Notifications";
    bell.title = label;
    bell.setAttribute("aria-label", label);
    const count = bell.querySelector("[data-bell-count]");
    count.hidden = !alertCount;
    count.textContent = alertCount > 99 ? "99+" : String(alertCount);
  }

  /** The top bar's profile pill: your name (your profile), or Sign in (?account). */
  function renderProfileNav() {
    const pill = document.querySelector("[data-profile-pill]");
    if (!pill) return;
    if (!api.signedIn()) { alertCount = 0; memory.remove(ALERTS_KEY); }
    renderAlertDot();
    pill.hidden = !api.enabled;
    const key = api.signedIn() ? myHunter() : "";
    if (pill.dataset.drawn === key && pill.childNodes.length) return;
    pill.dataset.drawn = key;
    if (key) {
      pill.href = `?${new URLSearchParams(hunterTo(key))}`;
      pill.title = "Your profile and stats";
      pill.setAttribute("aria-haspopup", "menu");
      pill.setAttribute("aria-expanded", "false");
      pill.replaceChildren(makeHunter({ name: key }, "profile-pill-name"));
    } else {
      pill.href = "?account";
      pill.title = "Make a Cheevio profile, or sign in";
      pill.removeAttribute("aria-haspopup");
      pill.removeAttribute("aria-expanded");
      const icon = make("span", "profile-pill-icon");
      icon.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/></svg>';   // our own SVG
      pill.replaceChildren(icon, make("span", "profile-pill-name", "Sign in"));
    }
  }

  /**
   * `box`, opened under a button of the top bar: closed by a click outside it, Escape, scrolling or resizing
   * the page, or following a link in it. Returns what closes it; `closed` is called then.
   */
  function dropUnder(button, box, closed) {
    const outside = (event) => { if (!box.contains(event.target) && !button.contains(event.target)) close(); };
    const key = (event) => { if (event.key === "Escape") { close(); button.focus(); } };
    const close = () => {
      box.remove();
      button.setAttribute("aria-expanded", "false");
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("keydown", key);
      removeEventListener("scroll", close);
      removeEventListener("resize", close);
      closed();
    };
    box.addEventListener("click", (event) => { if (event.target.closest("a")) setTimeout(close, 0); });   // (after the link has done its work)
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("keydown", key);
    addEventListener("scroll", close, { passive: true });
    addEventListener("resize", close);
    button.setAttribute("aria-expanded", "true");
    document.body.appendChild(box);
    // Its right edge under the button's, or further right when that puts its left edge off a narrow screen.
    const at = button.getBoundingClientRect(), wide = document.documentElement.clientWidth;
    // (Over the button instead, with little room under it.)
    const under = innerHeight - at.bottom;
    if (under < 260 && at.top > under) box.style.bottom = `${innerHeight - at.top + 8}px`; else box.style.top = `${at.bottom + 8}px`;
    box.style.right = `${Math.max(8, Math.min(wide - at.right, wide - box.offsetWidth - 8))}px`;
    return close;
  }

  /** The menu under the pill (signed in): your Cheevio profile, your Steam stats, your account. A second click closes it. */
  let closeProfileMenu = null;
  // The profile menu's icons (our own SVG paths, 24×24, stroked).
  const MENU_ICONS = {
    profile: '<circle cx="12" cy="8" r="4"/><path d="M4.5 20.5c.8-4 3.7-6 7.5-6s6.7 2 7.5 6"/>',
    stats: '<path d="M4 20V10M10 20V4M16 20v-7M21 20H3"/>',
    account: '<rect x="4" y="10.5" width="16" height="10" rx="2"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3M12 14.5v2"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/>',
    sync: '<path d="M20 11a8 8 0 0 0-14.3-4.7L4 8M4 4v4h4M4 13a8 8 0 0 0 14.3 4.7L20 16M20 20v-4h-4"/>',
  };
  const makeMenuIcon = (name) => {
    const icon = make("i", "profile-menu-icon");
    icon.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${MENU_ICONS[name]}</svg>`;   // our own SVG
    return icon;
  };
  function openProfileMenu(pill) {
    // (The Steam profile linked to the account, or else the ♡ one.)
    const steam = memory.get(ACCOUNT_STEAM_KEY) || myProfile()?.steamid || myProfile()?.input || "";
    const menu = make("div", "profile-menu");
    menu.setAttribute("role", "menu");
    for (const [icon, label, note, to] of [["profile", "Cheevio profile", "Cheevos, guestbook, friends", hunterTo(myHunter())],
      ...(steam ? [["stats", "Stats", "Your Steam games and achievements", { u: steam }]] : []), ["account", "Account", "Sign-in and sync", { account: "" }],
      ["settings", "Settings", "Pop-ups, lists, what's kept", { settings: "" }]]) {
      const item = makeNavLink("profile-menu-item", to);
      item.setAttribute("role", "menuitem");
      item.append(makeMenuIcon(icon), make("strong", "", label), make("span", "", note));
      menu.appendChild(item);
    }
    // Last: how up to date this device is with the account, and Sync now.
    const sync = make("button", "profile-menu-item profile-menu-sync");
    sync.type = "button";
    sync.setAttribute("role", "menuitem");
    const syncNote = make("span", "");
    const drawSync = (failed = false) => {
      syncNote.textContent = syncing ? "Syncing…" : failed ? "Couldn't sync: try again"
        : lastSyncAt ? `Synced ${Date.now() - lastSyncAt < 60000 ? "just now" : format.ago(Math.floor(lastSyncAt / 1000))}` : "Not synced yet on this device";
    };
    sync.append(makeMenuIcon("sync"), make("strong", "", "Sync now"), syncNote);
    drawSync();
    sync.addEventListener("click", async () => {
      const before = lastSyncAt;
      const run = syncAccount();
      drawSync();
      sync.disabled = true;
      await run;
      sync.disabled = false;
      drawSync(lastSyncAt === before);
    });
    menu.appendChild(sync);
    const arrows = (event) => {
      if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
      event.preventDefault();
      const items = [...menu.children], i = items.indexOf(document.activeElement);
      items[(i + (event.key === "ArrowDown" ? 1 : i < 0 ? 0 : -1) + items.length) % items.length].focus();
    };
    document.addEventListener("keydown", arrows);
    closeProfileMenu = dropUnder(pill, menu, () => { document.removeEventListener("keydown", arrows); closeProfileMenu = null; });
  }
  // The bell's list as last asked for, on this device: shown at once while the new one is on its way. { me, items }
  const ALERTS_KEY = "cheevio.alerts";
  /** Your notifications, asked for anew. (That marks them all seen.) */
  async function loadAlerts() {
    const answer = noteEarned(await api.account("alerts"));
    alertCount = 0;
    renderAlertDot();
    memory.set(ALERTS_KEY, { me: myHunter(), items: answer.items, watch: answer.watch });
    return answer;
  }
  /** The bell's list: what others did about you, the new ones (after `seen`) marked. */
  function makeAlerts(answer) {
    const me = myHunter();
    const list = make("ul", "social-events");
    if (answer.watch) list.appendChild(makeWatchRow(answer.watch));
    for (const alert of answer.items) {
      const row = make("li", `social-event alert${alert.at > answer.seen ? " is-new" : ""}`);
      const words = make("div", "social-event-words");
      const what = make("span", "social-event-text");
      const toBook = (name, label) => { const link = makeNavLink("alert-link", hunterTo(name, { tab: "guestbook" })); link.textContent = label; return link; };
      if (alert.kind === "owner") {   // a note from Cheevio's owner: no one to open, only its words
        row.classList.add("alert--owner");
        words.append(make("strong", "", "Message from Cheevio"), make("span", "social-event-when", format.ago(alert.at)), make("p", "alert-message", alert.text));
        row.appendChild(words);
        list.appendChild(row);
        continue;
      }
      if (alert.kind === "follow") what.append("followed you");
      else if (alert.kind === "request") what.append("wants to be friends");
      else if (alert.kind === "friend") what.append("accepted your friend request");
      else if (alert.kind === "comment") what.append("wrote in ", toBook(me, "your guestbook"));
      else if (alert.kind === "reply") what.append("replied ", ...(alert.item === "mine" ? ["to ", toBook(alert.place || me, "your message")] : ["in ", toBook(me, "your guestbook")]));
      else if (alert.kind === "ach-reply") {
        // place is the thread key "ach:<appid>:<ach id>": link to that achievement on your own game page.
        const parts = String(alert.place || "").split(":");
        const appid = parts[1] || "";
        const achId = parts.slice(2).join(":");
        const mine = myProfile();
        what.append("replied to your achievement comment");
        if (mine && appid) {
          const link = makeNavLink("alert-link", { u: mine.input || mine.steamid, app: appid, ...(achId ? { ach: achId } : {}) });
          link.textContent = "View →";
          what.append(" ", link);
        }
      }
      else if (alert.kind === "mention") {
        // place: the thread key "ach:<appid>:<ach id>", or the guestbook owner's name.
        const place = String(alert.place || "");
        what.append("mentioned you in a comment");
        if (place.startsWith("ach:")) {
          const parts = place.split(":");
          const appid = parts[1] || "";
          const achId = parts.slice(2).join(":");
          const mine = myProfile();
          if (mine && appid) {
            const link = makeNavLink("alert-link", { u: mine.input || mine.steamid, app: appid, ...(achId ? { ach: achId } : {}) });
            link.textContent = "View →";
            what.append(" ", link);
          }
        } else if (place) {
          what.append(" ", toBook(place, "View →"));
        }
      }
      else if (alert.kind === "offer") what.append("can help you with ", make("strong", "", alert.text));
      else if (alert.kind === "emoji") {
        const glyph = COMMENT_EMOJIS.find(([id]) => id === alert.item)?.[1];
        if (!glyph) continue;
        what.append("reacted ", makeEmojiText("span", "", glyph), " to ", toBook(alert.place || me, "your message"));
      } else if (alert.kind === "gg") {
        const name = alert.item.startsWith("feat:") ? featShown(alert.item.slice(5))?.name : alert.text || "a perfect game";
        if (!name) continue;
        what.append("gave you a GG for ", make("strong", "", name));
      } else continue;
      words.append(makePersonLink(alert.who, "social-person social-person--inline"), what, make("span", "social-event-when", format.ago(alert.at)));
      if (["comment", "reply", "emoji", "ach-reply", "mention"].includes(alert.kind)) words.appendChild(makeCommentText(alert.text, "alert-quote"));
      row.appendChild(words);
      if (alert.kind === "request") {
        const buttons = make("div", "account-actions");
        for (const [label, action, primary] of [["Accept", "friend-add", true], ["Decline", "friend-remove", false]]) {
          const button = make("button", `button button--small${primary ? " button--primary" : ""}`, label);
          button.type = "button";
          button.addEventListener("click", async () => {
            for (const other of buttons.querySelectorAll("button")) other.disabled = true;
            buttons.querySelector(".social-error")?.remove();
            try {
              noteEarned(await api.account(action, { name: alert.who.name }));
              buttons.replaceChildren(make("span", "social-event-when", primary ? "Friends ✓" : "Declined"));
            } catch (error) {
              for (const other of buttons.querySelectorAll("button")) other.disabled = false;
              buttons.appendChild(make("span", "social-error", error.message));
            }
          });
          buttons.appendChild(button);
        }
        row.appendChild(buttons);
      }
      list.appendChild(row);
    }
    return list.children.length ? list
      : make("p", "social-empty", "Nothing yet. Follows, friend requests, GGs, guestbook messages and offers to help show up here.");
  }

  /** The owner's own row, first in the bell while something waits: { reports, flagged, help } (worker/social.js: watchOf). */
  function makeWatchRow({ reports = 0, flagged = 0, help = 0, problems = 0 }) {
    const row = make("li", "social-event alert alert--watch");
    const words = make("div", "social-event-words");
    const facts = [reports ? `${format.number(reports)} reported by people` : "", flagged ? `${format.number(flagged)} flagged by the word filter` : "",
      help ? `${format.number(help)} help ${help === 1 ? "note" : "notes"} flagged` : ""].filter(Boolean);
    const n = reports + flagged + help;
    const link = (params) => { const go = makeNavLink("alert-link", params); go.textContent = "Take a look →"; return go; };
    if (n) {
      words.append(make("strong", "", `${counted(n, "message", "messages")} ${n === 1 ? "needs" : "need"} a look`),
        link({ admin: "comments", show: reports || flagged ? "flagged" : "help" }), make("span", "alert-quote", facts.join(" · ")));
    }
    if (problems) words.append(make("strong", "", `${counted(problems, "server problem", "server problems")}`), link({ admin: "problems" }));
    row.appendChild(words);
    return row;
  }

  // The bell: your notifications, in a panel under it. A second click closes it.
  let closeAlerts = null;
  document.addEventListener("click", async (event) => {
    const bell = event.target.closest?.("[data-bell]");
    if (!bell) return;
    if (closeAlerts) return closeAlerts();
    const box = make("div", "bell-panel");
    box.setAttribute("role", "dialog");
    box.setAttribute("aria-label", "Notifications");
    box.tabIndex = -1;
    const body = make("div", "bell-panel-list");
    const kept = memory.get(ALERTS_KEY, null);
    if (kept?.items && kept.me === myHunter()) {
      body.appendChild(makeAlerts({ items: kept.items, watch: kept.watch, seen: Infinity }));
      // (Not to answer a friend request that may be answered already: in a moment, from the new list.)
      for (const button of body.querySelectorAll("button")) button.disabled = true;
    } else body.appendChild(makeLoading());
    const choose = makeNavLink("bell-settings", { settings: "" });
    choose.textContent = "Choose";
    choose.title = "Choose which notifications you get";
    const top = make("div", "bell-panel-top");
    top.append(make("h2", "social-card-title", "Notifications"), choose);
    box.append(top, body);
    closeAlerts = dropUnder(bell, box, () => { closeAlerts = null; });
    box.focus({ preventScroll: true });
    try { body.replaceChildren(makeAlerts(await loadAlerts())); } catch (error) { body.replaceChildren(make("p", "social-empty", error.message)); }
  });
  // Keyboard shortcuts: "/" jumps to the profile search, Escape closes the open panels (the top menu
  // closes itself; the bell and the profile menu are closed here). Never while typing in a field.
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      if (closeAlerts) closeAlerts();
      if (closeProfileMenu) closeProfileMenu();
      return;
    }
    if (event.key !== "/" || event.ctrlKey || event.metaKey || event.altKey) return;
    const active = document.activeElement;
    if (active && (/^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName) || active.isContentEditable)) return;
    const search = document.getElementById("top-profile");
    if (!search) return;
    event.preventDefault();
    search.focus();
    search.select();
  });
  // A plain click on the pill opens the menu; with Ctrl, Shift or the middle button it's a link to your profile.
  document.addEventListener("click", (event) => {
    const pill = event.target.closest?.("[data-profile-pill]");
    if (!pill || !api.signedIn() || !memory.get(ACCOUNT_NAME_KEY) || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    event.stopPropagation();
    if (closeProfileMenu) closeProfileMenu(); else openProfileMenu(pill);
  }, true);
  let syncTimer = 0;
  let syncing = null;
  let lastSyncAt = 0;   // when this page last synced (ms): the cheevos page doesn't again right after
  // This device's own: never synced (the rarity's told list goes with the hunter id; the last search and
  // the screen's pixel ratio are this device's).
  const SYNC_LOCAL_ONLY = ["toldFeats", "lastSearch", "baseDpr"];
  // Lists kept to a length (as the code that fills them keeps them).
  const SYNC_LIST_CAPS = { profiles: 151, days: 50, games: 50, countries: 50, nights: 50, typedNameList: 50, comparedFriends: 50,
    mornings: 10, contracts: 50, friends: 500 };

  /** A setting changed here (one of SYNC_SETTINGS): kept, and it wins over other devices' until one changes it again. */
  function setSetting(key, value) {
    memory.set(key, value);
    memory.set(SETTINGS_AT_KEY, Math.floor(Date.now() / 1000));
    syncSoon();
  }

  /** The profiles or games opened lately, from two devices, as one: each once (`key`), the latest first, at most `max`. */
  function mergeRecent(a, b, key, max) {
    const seen = new Map();
    for (const item of [...(Array.isArray(a) ? a : []), ...(Array.isArray(b) ? b : [])]) {
      const id = item && typeof item === "object" ? key(item) : "";
      if (!id) continue;
      const before = seen.get(id);
      if (!before || (Number(item.at) || 0) > (Number(before.at) || 0)) seen.set(id, item);
    }
    // (By when each was opened; ones from before that was kept: in their order, after.)
    return [...seen.values()].map((item, i) => [item, i]).sort(([x, i], [y, j]) => (Number(y.at) || 0) - (Number(x.at) || 0) || i - j)
      .map(([item]) => item).slice(0, max);
  }
  // Taken out of Recent (forgetRecent): { key: when }, so another device's copy doesn't bring it back. Opened again since: back it is.
  const RECENT_GONE_KEY = "cheevio.recentGone";
  const trimGone = (gone) => Object.fromEntries(Object.entries(gone).sort((a, b) => b[1] - a[1]).slice(0, 50));
  const mergeGone = (a, b) => {
    const out = { ...a };
    for (const [key, at] of Object.entries(b && typeof b === "object" ? b : {})) out[key] = Math.max(Number(out[key]) || 0, Number(at) || 0);
    return trimGone(out);
  };
  const recentProfileKey = (item) => String(item.steamid || item.input || "");
  const recentGameKey = (item) => (Number(item.appid) > 0 ? `${item.appid}|${item.input ?? ""}` : "");

  /** A change to the ♡ or the pins, made here: it wins over other devices' until one changes them again. */
  function notePrefsChanged() {
    memory.set(PREFS_AT_KEY, Math.floor(Date.now() / 1000));
    syncSoon();
  }

  /** What this device has to sync. */
  function localSync() {
    const feats = { ...memory.get(SITE_KEY, {}) };
    for (const key of SYNC_LOCAL_ONLY) delete feats[key];
    const settings = Object.fromEntries(Object.entries(SYNC_SETTINGS).map(([name, key]) => [name, memory.get(key) ?? null]).filter(([, value]) => value !== null));
    const flags = Object.fromEntries(Object.entries(SYNC_FLAGS).filter(([, [key, done]]) => memory.get(key) === done).map(([name]) => [name, true]));
    return { feats, mine: memory.get(MINE_KEY) ?? null, saved: memory.get(SAVED_KEY, []), prefsAt: Number(memory.get(PREFS_AT_KEY, 0)) || 0,
      recent: memory.get(RECENT_KEY, []), recentGames: memory.get(RECENT_GAMES_KEY, []),
      recentGone: memory.get(RECENT_GONE_KEY, {}), settings, settingsAt: Number(memory.get(SETTINGS_AT_KEY, 0)) || 0, flags, wheel: localWheel() };
  }

  // The wheel (Hunt next): its accepted pick, the picks taken before (its cheevos), the day's Hardcore spins and the
  // last spins follow the account, for its linked Steam profile only (the only one a pick can be accepted on).
  let redrawHunt = null;   // Hunt next on screen: drawn again when another device's wheel data comes in

  /** The linked Steam profile's wheel data, to sync: { steamid, accepted, acceptedAt, taken, spins, history }; null: none. */
  function localWheel() {
    const steamid = String(memory.get(ACCOUNT_STEAM_KEY) ?? "");
    const data = steamid ? (memory.get(WHEEL_DATA_KEY, {}) ?? {})[steamid] : null;
    if (!data) return null;
    return { steamid, accepted: data.accepted ?? null, acceptedAt: Number(data.acceptedAt ?? data.accepted?.at) || 0,
      taken: data.taken ?? [], spins: data.spins ?? null, history: data.history ?? [] };
  }

  /**
   * Two devices' wheel data as one: the pick accepted (or dropped) last wins; the picks taken and the last spins
   * from both (each once, the latest first, an accepted mark kept); today's Hardcore spins, the most either counted.
   */
  function mergeWheel(a, b) {
    const valid = (copy) => (copy && typeof copy === "object" && /^7656\d{13}$/.test(String(copy.steamid)) ? copy : null);
    a = valid(a);
    b = valid(b);
    if (!a || !b || a.steamid !== b.steamid) {
      const linked = String(memory.get(ACCOUNT_STEAM_KEY) ?? "");
      return [a, b].find((copy) => copy?.steamid === linked) ?? a ?? b;
    }
    const latest = (Number(b.acceptedAt) || 0) > (Number(a.acceptedAt) || 0) ? b : a;
    const both = (key, max) => {
      const seen = new Map();
      for (const item of [...(Array.isArray(a[key]) ? a[key] : []), ...(Array.isArray(b[key]) ? b[key] : [])]) {
        if (!item || typeof item !== "object") continue;
        const id = `${item.appid ?? item.game?.appid}|${item.at}`;
        const before = seen.get(id);
        seen.set(id, before ? { ...before, ...(item.accepted || before.accepted ? { accepted: true } : {}) } : item);
      }
      return [...seen.values()].sort((x, y) => (Number(y.at) || 0) - (Number(x.at) || 0)).slice(0, max);
    };
    const day = (spins) => Date.parse(spins?.day ?? "") || 0;
    const spins = !a.spins ? b.spins : !b.spins ? a.spins : day(a.spins) !== day(b.spins) ? (day(b.spins) > day(a.spins) ? b.spins : a.spins)
      : { day: a.spins.day, count: Math.max(Number(a.spins.count) || 0, Number(b.spins.count) || 0) };
    return { steamid: a.steamid, accepted: latest.accepted ?? null, acceptedAt: Number(latest.acceptedAt) || 0,
      taken: both("taken", WHEEL_TAKEN), spins: spins ?? null, history: both("history", WHEEL_HISTORY) };
  }

  /** The merged wheel data, kept here (and Hunt next drawn again when it changed). */
  function applyWheel(wheel) {
    if (!wheel?.steamid) return;
    const { steamid, ...copy } = wheel;
    const all = memory.get(WHEEL_DATA_KEY, {}) ?? {};
    const before = all[steamid] ?? {};
    const after = { ...before, ...copy, spins: copy.spins ?? before.spins ?? { day: "", count: 0 }, touched: before.touched ?? Date.now() };
    if (JSON.stringify(after) === JSON.stringify(before)) return;
    memory.set(WHEEL_DATA_KEY, { ...all, [steamid]: after });
    setTimeout(() => redrawHunt?.());
  }

  /** Two copies of the cheevos' state as one (`mine`: this device's; `theirs`: the account's). Keys in order, so equal copies compare equal. */
  function mergeFeats(mine = {}, theirs = {}) {
    const times = (a, b, pick) => {
      const out = { ...a };
      for (const [key, at] of Object.entries(b ?? {})) out[key] = key in out ? pick(out[key], at) : at;
      return Object.fromEntries(Object.entries(out).sort(([x], [y]) => x.localeCompare(y)));
    };
    const field = (key, a, b) => {
      switch (key) {
        case "unlocked": return times(a, b, Math.min);   // the first time, on any device
        case "pinned": return a;   // goes with the saved profiles (mergeSync)
        case "seen": return times(a, b, Math.max);
        case "firstVisit": return Math.min(a, b);
        case "lastVisit": case "reveals": case "shares": case "typedNames": case "wheelSpins": case "wheelSoundSpins": return Math.max(Number(a) || 0, Number(b) || 0);
        case "streak": return b.day > a.day || (b.day === a.day && b.run > a.run) ? b : a;
        case "scoreRun": return Date.parse(b.day) > Date.parse(a.day) ? b : a;
        case "faithful": return (b.days?.length ?? 0) > (a.days?.length ?? 0) ? b : a;
        case "lookedAtPage": return Boolean(a || b);
        case "fiftyDay": return a || b;
        case "rivals": {
          const out = { ...a };
          for (const [id, days] of Object.entries(b ?? {})) out[id] = [...new Set([...(out[id] ?? []), ...days])].slice(-5);
          return out;
        }
      }
      if (Array.isArray(a) && Array.isArray(b)) {
        const all = [...new Set([...b, ...a])];
        return SYNC_LIST_CAPS[key] ? all.slice(-SYNC_LIST_CAPS[key]) : all;
      }
      return a;   // anything else: this device's (what it saw last)
    };
    const out = {};
    for (const key of [...new Set([...Object.keys(mine), ...Object.keys(theirs ?? {})])].sort()) {
      if (SYNC_LOCAL_ONLY.includes(key)) continue;
      const a = mine[key], b = theirs?.[key];
      out[key] = a === undefined ? b : b === undefined ? a : field(key, a, b);
    }
    return out;
  }

  /** This device's copy and the account's, as one. */
  function mergeSync(local, remote) {
    const theirs = remote && typeof remote === "object" ? remote : {};
    const prefs = (theirs.prefsAt ?? 0) > local.prefsAt ? theirs : local;
    const feats = mergeFeats(local.feats, theirs.feats ?? {});
    // (When each saved profile was pinned goes with the pins: one unpinned elsewhere isn't brought back.)
    const pinned = prefs === local ? local.feats.pinned : theirs.feats?.pinned;
    if (pinned) feats.pinned = pinned; else delete feats.pinned;
    const settings = (theirs.settingsAt ?? 0) > local.settingsAt ? theirs : local;
    const recentGone = mergeGone(local.recentGone, theirs.recentGone);
    const stays = (key) => (item) => (Number(item.at) || 0) > (recentGone[key(item)] ?? -1);
    const flags = { ...local.flags };
    for (const name of Object.keys(SYNC_FLAGS)) if (theirs.flags?.[name] === true) flags[name] = true;
    return { feats, mine: prefs.mine ?? null, saved: Array.isArray(prefs.saved) ? prefs.saved : [],
      prefsAt: prefs.prefsAt || Math.floor(Date.now() / 1000),
      recent: mergeRecent(local.recent, theirs.recent, recentProfileKey, RECENT_MAX).filter(stays(recentProfileKey)),
      recentGames: mergeRecent(local.recentGames, theirs.recentGames, recentGameKey, RECENT_GAMES_MAX).filter(stays(recentGameKey)),
      recentGone,
      settings: settings.settings && typeof settings.settings === "object" ? settings.settings : {}, settingsAt: settings.settingsAt || 0, flags,
      wheel: mergeWheel(local.wheel, theirs.wheel) };
  }

  /** The merge, here: kept in this browser (this device's own fields stay as they are). */
  function applySync(merged) {
    const here = memory.get(SITE_KEY, {});
    const own = Object.fromEntries(SYNC_LOCAL_ONLY.filter((key) => key in here).map((key) => [key, here[key]]));
    memory.set(SITE_KEY, { ...merged.feats, ...own });
    memory.set(MINE_KEY, merged.mine);
    memory.set(SAVED_KEY, merged.saved);
    memory.set(PREFS_AT_KEY, merged.prefsAt);
    memory.set(RECENT_KEY, merged.recent);
    memory.set(RECENT_GAMES_KEY, merged.recentGames);
    memory.set(RECENT_GONE_KEY, merged.recentGone);
    for (const [name, key] of Object.entries(SYNC_SETTINGS)) if (name in merged.settings) memory.set(key, merged.settings[name]);
    memory.set(SETTINGS_AT_KEY, merged.settingsAt);
    for (const [name, [key, done]] of Object.entries(SYNC_FLAGS)) if (merged.flags[name]) memory.set(key, done);
    applyWheel(merged.wheel);
    setTimeout(checkSetComplete);   // (a group's last cheevo may have come from another device)
  }

  /** The same, whatever the order of keys: for "nothing changed". */
  const sameJson = (a, b) => {
    const order = (value) => (Array.isArray(value) ? value.map(order) : value && typeof value === "object"
      ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, order(value[key])])) : value);
    return JSON.stringify(order(a)) === JSON.stringify(order(b));
  };

  /** Sync a few seconds from now (changes made together are saved together). */
  function syncSoon() {
    if (!api.signedIn()) return;
    clearTimeout(syncTimer);
    syncTimer = setTimeout(syncAccount, 4000);
  }

  /**
   * Sync now: the account's copy, merged with this device's, kept here and saved there (again, if another
   * device saved in between). Also makes the rarity count this browser under the account. Resolves to
   * whether anything came in from the account.
   */
  function syncAccount() {
    if (!api.enabled || !api.signedIn()) return Promise.resolve(false);
    if (syncing) return syncing;
    syncing = (async () => {
      const before = localSync();
      let done = false;   // saved, or nothing to save: only then is this device in sync
      for (let tries = 0; tries < 3; tries++) {
        const kept = await api.account("me");
        noteAccount(kept.account);
        useAccountHunter(kept.account?.hunter);
        // New Phone, Who Dis?: the account brought cheevos this device didn't have (earned on another one).
        const mineHere = siteState().unlocked;
        const fromAccount = Object.keys(kept.data?.feats?.unlocked ?? {}).filter((key) => featById.has(key) && !mineHere[key]);
        const merged = mergeSync(localSync(), kept.data);
        applySync(merged);
        if (fromAccount.length) unlockSite("new-phone");
        if (sameJson(merged, kept.data)) { done = true; break; }
        try {
          await api.account("save", { data: merged, version: kept.version });
          noteAccount({ ...accountInfo, synced: Math.floor(Date.now() / 1000) });
          done = true;
          break;
        } catch (error) {
          if (error.status !== 409) throw error;   // saved meanwhile on another device: merge with that, and again
        }
      }
      // (Every try met another device's save: not in sync, so lastSyncAt stays, and "Sign out and clear" won't clear.)
      if (!done) throw new Error("other devices kept saving: try again");
      lastSyncAt = Date.now();
      renderSiteCount();
      return !sameJson(before, localSync());
    })().catch((error) => {
      if (error.signedOut) noteAccount(null);   // (the sign-in ended: nothing to warn about)
      else console.warn("Cheevio: sync", error);
      return false;
    }).finally(() => { syncing = null; });
    return syncing;
  }

  /** Rarity counts the account once (not each device): this browser reports under the account's id from now on. */
  function useAccountHunter(hunter) {
    if (!/^[a-z0-9]{16,40}$/.test(String(hunter ?? "")) || memory.get(HUNTER_KEY) === hunter) return;
    const was = String(memory.get(HUNTER_KEY) ?? "");
    memory.set(HUNTER_KEY, hunter);
    memory.set(SITE_KEY, { ...siteState(), toldFeats: [] });   // all of them again, under the account
    reportFeats(/^[a-z0-9]{16,40}$/.test(was) ? was : "");
  }

  // Sylent's other sites leave what was done there in a cookie for every sylent.eu site ("sylent_feats":
  // ids, comma-separated; see cheevioFeat in Dealium's js/helpers.js, Spotted's js/app.js and sylent.eu).
  const SITE_COOKIE_FEATS = ["ball-knower", "tanker", "best-user", "wishful-thinking", "deal-hunter"];
  function readSiteCookie() {
    const value = document.cookie.match(/(?:^|;\s*)sylent_feats=([^;]*)/)?.[1];
    if (!value) return;
    let ids = [];
    try { ids = decodeURIComponent(value).split(","); } catch { return; }
    for (const id of ids) if (SITE_COOKIE_FEATS.includes(id)) unlockSite(id);
  }

  /** Waiting to be unlocked from a page without the app (404.html: Lost), kept in this browser by js/link.js. */
  function readPendingSite() {
    const pending = memory.get("cheevio.featsPending", []);
    if (!Array.isArray(pending) || !pending.length) return;
    memory.set("cheevio.featsPending", []);
    for (const id of pending) if (id === "lost") unlockSite(id);
  }

  /**
   * Your own profile (the ♡), as it loads: the Steam achievements about it. `summaries`: its games' summaries.
   * Cheap: it runs with every redraw, but each one unlocks only once.
   */
  function checkOwnProfile(profile, summaries) {
    if (!profile?.steamid || myProfile()?.steamid !== profile.steamid) return;
    const perfect = summaries.filter((game) => game.perfect).length;
    if (perfect >= 1) unlockSite("perfectionist");
    if (perfect >= 25) unlockSite("perfectionist-2");
    if (perfect >= 64) unlockSite("full-stack");
    if (perfect >= 100) unlockSite("perfectionist-3");
    if (profile.games.some((game) => (Number(game.playtime) || 0) >= 60000)) unlockSite("addict");
    const all = unlockedAchievements(profile);
    if (all.some((item) => Number.isFinite(item.percent) && item.percent < 1)) unlockSite("needle");
    const today = new Date().toDateString();
    if (all.some((item) => item.time && new Date(item.time * 1000).toDateString() === today)) unlockSite("fresh-unlock");
    // The longest run of days in a row with an unlock (by this device's days, as the Hunting calendar).
    const days = [...new Set(all.filter((item) => item.time).map((item) => {
      const at = new Date(item.time * 1000);
      return Math.round(Date.UTC(at.getFullYear(), at.getMonth(), at.getDate()) / 86400000);
    }))].sort((a, b) => a - b);
    let run = 0, longest = 0;
    days.forEach((day, i) => { run = i && day === days[i - 1] + 1 ? run + 1 : 1; longest = Math.max(longest, run); });
    if (longest >= 7) unlockSite("weekend-warrior");
    // Day One: 25 or more unlocks on a single day (this device's days).
    const perDay = new Map();
    for (const item of all) if (item.time) { const day = new Date(item.time * 1000).toDateString(); perDay.set(day, (perDay.get(day) ?? 0) + 1); }
    if ([...perDay.values()].some((count) => count >= 25)) unlockSite("day-one");
    if (longest >= 30) unlockSite("on-fire");
    if (expeditionDone(player, profile) && player.expedition?.tripped) unlockSite("grand-collector");
    if (all.length >= 1000) unlockSite("saving-people");
    if (all.length > 9000) unlockSite("over-9000");
    if (all.filter((item) => item.time && new Date(item.time * 1000).getHours() < 6).length >= 100) unlockSite("night-shift");
    if (new Set(all.filter((item) => item.time).map((item) => new Date(item.time * 1000).getHours())).size >= 24) unlockSite("insomniac");
    // Balanced Diet: unlocks in 5 different games within one calendar month (this device's months).
    const perMonth = new Map();
    for (const item of all) {
      if (!item.time) continue;
      const at = new Date(item.time * 1000), month = at.getFullYear() * 12 + at.getMonth();
      if (!perMonth.has(month)) perMonth.set(month, new Set());
      perMonth.get(month).add(item.game.appid);
    }
    if ([...perMonth.values()].some((games) => games.size >= 10)) unlockSite("balanced-diet");
    // All Year Round: an unlock in each of the 12 months of one year.
    const monthsOf = new Map();
    for (const month of perMonth.keys()) {
      const year = Math.floor(month / 12);
      monthsOf.set(year, (monthsOf.get(year) ?? 0) + 1);
    }
    if ([...monthsOf.values()].some((count) => count >= 12)) unlockSite("all-year-round");
    {
      const games = new Set(all.map((item) => item.game.appid)).size;
      if (games >= 100) unlockSite("jack-of-all-trades");
      if (games >= 250) unlockSite("jack-of-all-trades-2");
      if (games >= 500) unlockSite("jack-of-all-trades-3");
    }
    // Déjà Vu: two unlocks with the same name, in different games.
    {
      const named = new Map();
      for (const item of all) {
        const name = String(item.name ?? "").trim().toLowerCase();
        if (!name) continue;
        const other = named.get(name);
        if (other != null && other !== item.game.appid) { unlockSite("deja-vu"); break; }
        named.set(name, item.game.appid);
      }
    }
    // Combo Breaker: a run of 30+ days in a row with an unlock, which ended before yesterday.
    {
      const now = new Date();
      const todayNumber = Math.round(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86400000);
      let length = 0;
      days.forEach((day, i) => {
        length = i && day === days[i - 1] + 1 ? length + 1 : 1;
        const ends = i === days.length - 1 || days[i + 1] !== day + 1;
        if (ends && length >= 30 && day < todayNumber - 1) unlockSite("combo-breaker");
      });
    }
    // The library: its size, and the hours in it.
    const hours = profile.games.map((game) => (Number(game.playtime) || 0) / 60);
    if (profile.games.length >= 500) unlockSite("library-card");
    // Valve Time: Half-Life 2, Portal 2, Left 4 Dead 2 (and still no third).
    {
      const owned = new Set(profile.games.map((game) => game.appid));
      if ([220, 620, 550].every((appid) => owned.has(appid))) unlockSite("valve-time");
    }
    // Birthday Gift: an unlock on the day and month your Steam account was made (a later year).
    if (profile.created > 0) {
      const born = new Date(profile.created * 1000);
      if (all.some((item) => {
        if (!item.time) return false;
        const at = new Date(item.time * 1000);
        return at.getFullYear() > born.getFullYear() && at.getMonth() === born.getMonth() && at.getDate() === born.getDate();
      })) unlockSite("birthday-gift");
    }
    if (all.some((item) => /new\s*game\s*(\+|plus)|\bng\s*\+/i.test(`${item.name ?? ""} ${item.description ?? ""}`))) unlockSite("new-game-plus");
    if (hours.filter((h) => h >= 100).length >= 5) unlockSite("main-character");
    if (hours.some((h) => h >= 336)) unlockSite("two-weeks-notice");
    if (hours.some((h) => h >= 12)) unlockSite("half-a-day");
    if (hours.some((h) => h >= 100)) unlockSite("triple-digits");
    if (hours.some((h) => Math.round(h) === 69)) unlockSite("nice-run");   // (rounded, as the hours are shown)
    if (hours.some((h) => h > 0 && h < 5 / 60)) unlockSite("wrong-button");
    const allHours = hours.reduce((sum, h) => sum + h, 0);
    if (allHours >= 8760) unlockSite("year-of-my-life");
    // The last two weeks: the most in one game, and in all of them.
    const recentHours = profile.games.map((game) => (Number(game.recent) || 0) / 60);
    const recentMax = Math.max(0, ...recentHours), recentAll = recentHours.reduce((sum, h) => sum + h, 0);
    if (recentMax >= 10) unlockSite("five-more-minutes");
    if (recentAll >= 40) unlockSite("honest-work");
    // Welcome Back: a game this browser remembers as not played for a year or more, played since. (Steam only says when last.)
    if (!siteUnlocked("welcome-back")) {
      const yearAgo = Date.now() / 1000 - 365 * 86400;
      const kept = memory.get(DORMANT_KEY, null);
      const was = new Set(kept?.steamid === profile.steamid ? kept.games : []);
      if (profile.games.some((game) => was.has(game.appid) && game.lastPlayed > yearAgo)) {
        unlockSite("welcome-back");
        memory.set(DORMANT_KEY, null);
      } else {
        const games = profile.games.filter((game) => game.lastPlayed > 0 && game.lastPlayed <= yearAgo).map((game) => game.appid).slice(0, 5000);
        if (games.length !== was.size || games.some((appid) => !was.has(appid))) memory.set(DORMANT_KEY, { steamid: profile.steamid, games });
      }
    }
    if (hours.filter((h) => h > 0 && h < 1).length >= 50) unlockSite("free-trial");
    // How far each started game got.
    if (summaries.filter((game) => game.unlocked > 0 && game.completion < 10).length >= 50) unlockSite("commitment-issues");
    if (summaries.filter((game) => game.unlocked === 1 && game.total > 1).length >= 20) unlockSite("tutorial-expert");
    // The perfect games' names: Alpha and Omega, Sequel Hunter, Mastered the Remaster.
    {
      const nameOf = new Map(profile.games.map((game) => [game.appid, String(game.name ?? "").trim()]));
      const perfectNames = summaries.filter((game) => game.perfect).map((game) => nameOf.get(game.appid) ?? "").filter(Boolean);
      const letters = new Set(perfectNames.map((name) => name.toUpperCase().replace(/^THE\s+/, "").match(/[A-Z]/)?.[0]).filter(Boolean));
      if (letters.size >= 26) unlockSite("alpha-omega");
      if (perfectNames.some((name) => /remaster|definitive edition/i.test(name))) unlockSite("mastered-remaster");
      if (perfectNames.some((name) => name.replace(/[™®©]/g, "").trim().length <= 4)) unlockSite("short-king");
      // A sequel: "Name 2" next to "Name" (or "Name 3" next to "Name 2"), both perfect. Roman numerals count as numbers;
      // the first game may have an edition after its name ("The Witcher: Enhanced Edition").
      if (perfectNames.some((name) => isSequelOf(name, perfectNames))) unlockSite("sequel-hunter");
    }
    // Baby Steps: days with exactly one unlock, 7 of them in a row.
    const perDayNumber = new Map();
    for (const item of all) {
      if (!item.time) continue;
      const at = new Date(item.time * 1000), day = Math.round(Date.UTC(at.getFullYear(), at.getMonth(), at.getDate()) / 86400000);
      perDayNumber.set(day, (perDayNumber.get(day) ?? 0) + 1);
    }
    const singles = [...perDayNumber].filter(([, count]) => count === 1).map(([day]) => day).sort((a, b) => a - b);
    let singleRun = 0;
    if (singles.some((day, i) => (singleRun = i && day === singles[i - 1] + 1 ? singleRun + 1 : 1) >= 7)) unlockSite("baby-steps");
    singleRun = 0;
    if (singles.some((day, i) => (singleRun = i && day === singles[i - 1] + 1 ? singleRun + 1 : 1) >= 30)) unlockSite("achievement-diet");
    {
      // Unlocks per calendar month (year * 12 + month); 3 months in a row, each with more than the one before.
      const perMonth = new Map();
      for (const item of all) {
        if (!item.time) continue;
        const at = new Date(item.time * 1000), month = at.getFullYear() * 12 + at.getMonth();
        perMonth.set(month, (perMonth.get(month) ?? 0) + 1);
      }
      if ([...perMonth.keys()].some((month) => {
        const [a, b, c] = [month, month + 1, month + 2].map((m) => perMonth.get(m) ?? 0);
        return a > 0 && b > a && c > b;
      })) unlockSite("snowball");
    }
    if (summaries.some((game) => game.perfect && game.total >= 100)) unlockSite("long-haul");
    if (summaries.filter((game) => game.total - game.unlocked === 1).length >= 5) unlockSite("so-close");
    const neverLaunched = profile.games.filter((game) => !(Number(game.playtime) > 0)).length;
    if (neverLaunched >= 100) unlockSite("pile-of-shame");
    if (neverLaunched >= 500) unlockSite("bundle-victim");
    if (profile.games.filter((game) => /simulator/i.test(String(game.name ?? ""))).length >= 10) unlockSite("simulation-theory");
    if (all.filter((item) => item.time && new Date(item.time * 1000).getDay() === 5).length >= 100) unlockSite("friday-hunter");
    if (profile.country && siteState().myCountry !== profile.country) memory.set(SITE_KEY, { ...siteState(), myCountry: profile.country });   // for Tourist
    // Per game, the unlock times: Necromancer (today's unlock after a year's gap), I'm Back, Baby (perfect, 3+ years from first to last),
    // Speedrun Any% (perfect, first to last on one day), Not Quite My Tempo (one perfect within 24 hours, at least 5
    // achievements; another over more than 5 years, first to last).
    let rushed = false;
    let dragged = false;
    for (const game of summaries) {
      const times = (player.progress.get(game.appid) ?? []).filter((item) => item.achieved && item.time).map((item) => item.time).sort((a, b) => b - a);
      // (Against the last unlock before today: coming back usually brings more than one unlock that day.)
      const before = times.find((time) => new Date(time * 1000).toDateString() !== today);
      if (before && new Date(times[0] * 1000).toDateString() === today && times[0] - before >= 365 * 86400) unlockSite("necromancer");
      if (game.perfect && times.length && times[0] - times[times.length - 1] >= 3 * 365 * 86400) unlockSite("im-back-baby");
      if (game.perfect && game.total >= 2 && times.length >= 2
        && new Date(times[0] * 1000).toDateString() === new Date(times[times.length - 1] * 1000).toDateString()) unlockSite("speedrun");
      // Overkill: perfect, 500+ hours, and played again at least a day after its last unlock.
      if (game.perfect && times.length) {
        const owned = profile.games.find((each) => each.appid === game.appid);
        if ((Number(owned?.playtime) || 0) >= 500 * 60 && (Number(owned?.lastPlayed) || 0) > times[0] + 86400) unlockSite("overkill");
      }
      // Zero to Hero: perfect (10+ achievements), the first unlock to the last within 7 days.
      if (game.perfect && game.total >= 10 && times.length >= 10 && times[0] - times[times.length - 1] <= 7 * 86400) unlockSite("zero-to-hero");
      if (game.perfect && game.total >= 5 && times.length >= 5 && times[0] - times[times.length - 1] < 86400) rushed = true;
      if (game.perfect && times.length >= 2 && times[0] - times[times.length - 1] > 5 * 365 * 86400) dragged = true;
    }
    if (rushed && dragged) unlockSite("not-quite-my-tempo");
    // The average completion of the games started (at least 10 of them, so a handful can't do it).
    const started = summaries.filter((game) => game.unlocked > 0);
    const average = started.length >= 10 ? started.reduce((sum, game) => sum + game.completion, 0) / started.length : 0;
    if (average > 50) unlockSite("glass-half-full");
    if (average >= 99.1) unlockSite("pure");
    // A perfect game (10+ achievements) whose every unlock was on one day.
    for (const game of summaries) {
      if (!game.perfect || game.total < 10) continue;
      const times = (player.progress.get(game.appid) ?? []).filter((item) => item.achieved && item.time).map((item) => new Date(item.time * 1000).toDateString());
      if (times.length >= 10 && times.every((day) => day === times[0])) { unlockSite("bay-harbor"); break; }
    }
    if (fuel != null && 100 - fuel > 90) unlockSite("tread-lightly");
    if (summaries.some((game) => game.perfect && SHOOTERS.has(game.appid))) unlockSite("frank-castle");
    if (summaries.some((game) => game.perfect && FIGHTERS.has(game.appid))) unlockSite("fight-club");
    if (summaries.some((game) => game.perfect && CINEMA_GAMES.has(game.appid))) unlockSite("absolute-cinema");
    if (summaries.some((game) => game.perfect && HORROR.has(game.appid))) unlockSite("float-down-here");
    if (summaries.some((game) => game.perfect && RACING.has(game.appid))) unlockSite("speed-freak");
    if (summaries.some((game) => game.perfect && ROGUELIKES.has(game.appid))) unlockSite("one-more-run");
    // Coin for the Witcher: a game that was on your Closest to perfect list (the contracts) is perfect now.
    if (player.checked >= profile.games.length) {
      const state = siteState();
      const contracts = new Set(state.contracts ?? []);
      if (summaries.some((game) => game.perfect && contracts.has(game.appid))) unlockSite("coin");
      const now = nearlyPerfect(summaries).map((game) => game.appid);
      memory.set(SITE_KEY, { ...siteState(), contracts: [...new Set([...now, ...contracts])].filter((appid) =>
        !summaries.find((game) => game.appid === appid)?.perfect).slice(-SITE_LIST_MAX) });
    }
    // Quality Time: more perfect games than last time every game was in, on a visit after 3+ days away.
    if (player.checked >= profile.games.length) {
      const state = siteState();
      if (state.myPerfect != null && perfect > state.myPerfect && awaySeconds >= 3 * 86400) unlockSite("quality-time");
      if (state.myPerfect !== perfect) memory.set(SITE_KEY, { ...siteState(), myPerfect: perfect });
    }
    if (player.checked >= profile.games.length) {
      const perfectIds = new Set(summaries.filter((game) => game.perfect).map((game) => game.appid));
      // Second Chance: a game remembered at 0% (played, nothing unlocked) is perfect now.
      const zeroes = memory.get(ZEROES_KEY, []);
      if (zeroes.some((appid) => perfectIds.has(appid))) unlockSite("second-chance");
      const played = new Map(profile.games.map((game) => [game.appid, Number(game.playtime) || 0]));
      const atZero = summaries.filter((game) => game.loaded && game.total > 0 && game.unlocked === 0 && played.get(game.appid) > 0)
        .map((game) => game.appid);
      // No Thoughts, Just Vibes: 10 hours in a game, and none of its achievements.
      if (atZero.some((appid) => played.get(appid) >= 600)) unlockSite("no-thoughts");
      const nextZeroes = [...new Set([...zeroes, ...atZero])].filter((appid) => !perfectIds.has(appid)).slice(-3000);
      if (nextZeroes.length !== zeroes.length || nextZeroes.some((appid, i) => appid !== zeroes[i])) memory.set(ZEROES_KEY, nextZeroes);
      // Old Faithful: the game with the most playtime in the last two weeks, the same on 30 days.
      const top = profile.games.filter((game) => Number(game.recent) > 0).sort((a, b) => b.recent - a.recent)[0];
      if (top) {
        const today = new Date().toDateString();
        const was = siteState().faithful ?? { appid: 0, days: [] };
        const faithful = was.appid === top.appid
          ? { appid: top.appid, days: was.days.includes(today) ? was.days : [...was.days, today].slice(-30) }
          : { appid: top.appid, days: [today] };
        if (faithful.days.length !== was.days.length || faithful.appid !== was.appid) memory.set(SITE_KEY, { ...siteState(), faithful });
        if (faithful.days.length >= 30) unlockSite("old-faithful");
      }
      checkStoreCheevos(profile.steamid, [...perfectIds], profile.games);
    }
    // Your Hunt Score, once every game is in: for Let's See Paul Allen's Card.
    if (player.checked >= profile.games.length) {
      const state = siteState();
      const mine = scoreOf(profile, player.progress);
      if (state.myScore !== mine) { state.myScore = mine; memory.set(SITE_KEY, state); }
      // Moving Target: the score higher than on the visit before (a visit: a day the ♡ profile was fully in),
      // 10 visits in a row. scoreRun: { steamid, day, score (that day's, latest), prev (the visit before's), run (done) }.
      const today = new Date().toDateString();
      let run = siteState().scoreRun;
      if (run?.steamid !== profile.steamid) run = { steamid: profile.steamid, day: today, score: mine, prev: null, run: 0 };
      else if (run.day !== today) run = { ...run, day: today, score: mine, prev: run.score,
        run: run.prev != null && run.score > run.prev ? run.run + 1 : 0 };
      else run = { ...run, score: mine };
      if (JSON.stringify(run) !== JSON.stringify(siteState().scoreRun)) memory.set(SITE_KEY, { ...siteState(), scoreRun: run });
      const moving = run.run + (run.prev != null && run.score > run.prev ? 1 : 0);
      if (moving >= 10) unlockSite("moving-target");
      noteOwnStats(profile.steamid, { moving });
    }
    // For the cheevos page's progress bars (it can't see the profile).
    let singlesRun = 0, bestSingles = 0;
    singles.forEach((day, i) => { singlesRun = i && day === singles[i - 1] + 1 ? singlesRun + 1 : 1; bestSingles = Math.max(bestSingles, singlesRun); });
    const owned = new Set(profile.games.map((game) => game.appid));
    const nameOf = new Map(profile.games.map((game) => [game.appid, String(game.name ?? "").trim()]));
    noteOwnStats(profile.steamid, {
      perfect, achievements: all.length, longest, bestSingles,
      games: new Set(all.map((item) => item.game.appid)).size,
      dayMax: Math.max(0, ...perDay.values()),
      nightShift: all.filter((item) => item.time && new Date(item.time * 1000).getHours() < 6).length,
      friday: all.filter((item) => item.time && new Date(item.time * 1000).getDay() === 5).length,
      hours: new Set(all.filter((item) => item.time).map((item) => new Date(item.time * 1000).getHours())).size,
      monthGames: Math.max(0, ...[...perMonth.values()].map((games) => games.size)),
      yearMonths: Math.max(0, ...monthsOf.values()),
      library: profile.games.length, neverLaunched,
      hundredHours: hours.filter((h) => h >= 100).length, maxHours: Math.floor(Math.max(0, ...hours)),
      allHours: Math.floor(allHours), recentMax: Math.floor(recentMax), recentAll: Math.floor(recentAll),
      underHour: hours.filter((h) => h > 0 && h < 1).length,
      letters: new Set(summaries.filter((game) => game.perfect).map((game) => (nameOf.get(game.appid) ?? "").toUpperCase()
        .replace(/^THE\s+/, "").match(/[A-Z]/)?.[0]).filter(Boolean)).size,
      simulators: profile.games.filter((game) => /simulator/i.test(String(game.name ?? ""))).length,
      valve: [220, 620, 550].filter((appid) => owned.has(appid)).length,
    });
  }

  /** Someone else's profile, once every game is in: a higher Hunt Score than yours? */
  function checkOtherProfile(profile) {
    if (!profile?.steamid || myProfile()?.steamid === profile.steamid || player.checked < profile.games.length) return;
    const mine = siteState().myScore;
    if (Number.isFinite(mine) && scoreOf(profile, player.progress) > mine) sawHigherScore = true;
  }

  /** Sequel Hunter: is `name` a sequel (2, 3, II, III...) of another of `names`? */
  function isSequelOf(name, names) {
    const roman = { ii: "2", iii: "3", iv: "4", v: "5", vi: "6", vii: "7", viii: "8" };
    const plain = (text) => String(text).toLowerCase().replace(/[™®©:\-–—]/g, " ").replace(/\s+/g, " ").trim()
      .split(" ").map((word) => roman[word] ?? word).join(" ");
    const match = plain(name).match(/^(.+) (\d{1,2})\b/);
    if (!match || Number(match[2]) < 2) return false;
    const [, base, number] = match;
    const editions = /^(remastered|redux|classic|goty|game of the year|enhanced|definitive|complete|anniversary|prepare to die)\b/;
    return names.some((raw) => {
      const other = plain(raw);
      if (other === plain(name)) return false;
      if (Number(number) === 2) return other === base || (other.startsWith(base + " ") && editions.test(other.slice(base.length + 1)));
      const before = `${base} ${Number(number) - 1}`;
      return other === before || other.startsWith(before + " ");
    });
  }

  /**
   * Second Opinion: the open tabs tell each other which profile they show (BroadcastChannel, this browser only);
   * two showing the same one unlock it, in both.
   */
  const tabsChannel = "BroadcastChannel" in window ? new BroadcastChannel("cheevio-tabs") : null;
  let announced = "";
  function announceProfile(steamid) {
    if (!tabsChannel || announced === steamid) return;
    announced = steamid;
    tabsChannel.postMessage({ steamid });
  }
  tabsChannel?.addEventListener("message", ({ data }) => {
    if (!data?.steamid || data.steamid !== announced || !onPlayerPage()) return;
    unlockSite("second-opinion");
    if (!data.reply) tabsChannel.postMessage({ steamid: announced, reply: true });
  });

  /** Pong: "ping" typed: how long the Worker takes to answer, shown for a moment. */
  function pong() {
    if (!api.enabled) return;
    const start = performance.now();
    api.pulse().then(() => {
      const note = make("div", "pong-note", `pong · ${Math.round(performance.now() - start)} ms`);
      document.body.appendChild(note);
      setTimeout(() => note.remove(), 2600);
      unlockSite("pong");
    }).catch(() => {});
  }

  /** Night Vision: "night" typed: the page turns green and grainy for 3 seconds. */
  function nightVision() {
    unlockSite("night-vision");
    const root = document.documentElement;
    if (root.classList.contains("night-vision")) return;
    const veil = make("div", "night-veil");
    root.classList.add("night-vision");
    document.body.appendChild(veil);
    setTimeout(() => { root.classList.remove("night-vision"); veil.remove(); }, 3000);
  }

  /** Psychosis: "murkoff" typed: the page's colours turn, it jitters and torn lines drift past, for 3 seconds. */
  function psychosis() {
    unlockSite("psychosis");
    const root = document.documentElement;
    if (root.classList.contains("psychosis") || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const veil = make("div", "psychosis-veil");
    root.classList.add("psychosis");
    document.body.appendChild(veil);
    setTimeout(() => { root.classList.remove("psychosis"); veil.remove(); }, 3000);
  }

  /**
   * The HUNTED: "sylent" typed: every word on screen turns into HUNTED, it goes dark, and a crosshair searches the
   * page until it finds the pointer, and stays on it. About 8 seconds; a click or Escape ends it.
   */
  function beHunted() {
    unlockSite("hunted");
    const root = document.documentElement;
    if (root.classList.contains("hunted")) return;
    root.classList.add("hunted");
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const timers = [];
    const later = (ms, run) => timers.push(setTimeout(run, ms));
    // The words, a few at a time (each keeps its length), and what they were.
    const changed = [];
    if (!still) {
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      const words = [];
      while (walker.nextNode() && words.length < 300) {
        const node = walker.currentNode, parent = node.parentElement;
        if (!node.data.trim() || !parent || parent.closest("script, style, noscript, svg, input, textarea, select, .unlock-toast")) continue;
        const box = parent.getBoundingClientRect();
        if (box.width && box.bottom > 0 && box.top < innerHeight) words.push(node);
      }
      words.sort(() => Math.random() - 0.5);
      words.forEach((node, i) => later(600 + (i / words.length) * 2200, () => {
        const was = node.data;
        let at = 0;
        node.data = was.replace(/\S/g, () => "HUNTED"[at++ % 6]);
        changed.push([node, was, node.data]);
      }));
    }
    const veil = make("div", "hunt-veil");
    veil.setAttribute("aria-hidden", "true");
    const scope = make("div", "hunt-scope");
    scope.innerHTML = '<svg viewBox="0 0 100 100" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><circle cx="50" cy="50" r="34"/><circle cx="50" cy="50" r="20" stroke-dasharray="6 8"/><path d="M50 4v26M50 70v26M4 50h26M70 50h26"/><circle cx="50" cy="50" r="2" fill="currentColor"/></svg>';   // our own SVG
    const words = make("div", "hunt-words");
    words.append(make("p", "hunt-lead", "You are now being"), makeGlitchText("p", "hunt-big", "HUNTED"));
    veil.append(scope, words);
    document.body.appendChild(veil);
    // Where the pointer is (until it moves: above the words), and the crosshair on its way there.
    let target = [innerWidth / 2, innerHeight * 0.24], found = still;
    const aim = ([x, y]) => { scope.style.left = `${x}px`; scope.style.top = `${y}px`; };
    const follow = (event) => { target = [event.clientX, event.clientY]; if (found) aim(target); };
    const lock = () => {
      found = true;
      aim(target);
      scope.classList.add("hunt-scope--locked");
      veil.classList.add("hunt-veil--found");
    };
    if (still) lock(); else {
      aim([innerWidth * 0.12, innerHeight * 0.2]);
      [[0.8, 0.3], [0.3, 0.75], [0.72, 0.82], [0.2, 0.4]].forEach(([x, y], i) => later(100 + i * 750, () => aim([innerWidth * x, innerHeight * y])));
      later(3100, () => aim(target));
      later(3800, lock);
    }
    const end = () => {
      for (const timer of timers) clearTimeout(timer);
      removeEventListener("pointermove", follow, true);
      removeEventListener("pointerdown", end, true);
      removeEventListener("keydown", key, true);
      // (Only where nothing else was written meanwhile.)
      for (const [node, was, now] of changed) if (node.data === now) node.data = was;
      root.classList.remove("hunted");
      veil.classList.add("hunt-veil--out");
      setTimeout(() => veil.remove(), 400);
    };
    const key = (event) => { if (event.key === "Escape") end(); };
    addEventListener("pointermove", follow, true);
    addEventListener("pointerdown", end, true);
    addEventListener("keydown", key, true);
    later(8000, end);
  }

  /** Gravity: "gravity" typed: what's on screen drops to the bottom, bounces, and floats back up. */
  let falling = false;
  function gravity() {
    unlockSite("gravity");
    if (falling || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    falling = true;
    setTimeout(() => { falling = false; }, 4200);
    const floor = innerHeight;
    const seen = [...document.querySelectorAll("img, svg, .stat, .section-title, button, h1, h2")]
      .filter((element) => {
        const box = element.getBoundingClientRect();
        return box.width > 0 && box.bottom > 0 && box.top < floor && box.height < floor / 2;
      }).slice(0, 150);
    const outermost = seen.filter((element) => !seen.some((other) => other !== element && other.contains(element)));
    for (const element of outermost) {
      const drop = Math.max(0, floor - element.getBoundingClientRect().bottom - 2);
      const turn = `rotate(${((Math.random() - 0.5) * 24).toFixed(1)}deg)`;
      element.animate([
        { transform: "none", easing: "ease-in" },
        { transform: `translateY(${drop}px) ${turn}`, offset: 0.3, easing: "ease-out" },
        { transform: `translateY(${drop * 0.82}px) ${turn}`, offset: 0.4, easing: "ease-in" },
        { transform: `translateY(${drop}px) ${turn}`, offset: 0.5 },
        { transform: `translateY(${drop}px) ${turn}`, offset: 0.78, easing: "ease-in-out" },
        { transform: "none" },
      ], { duration: 3800, delay: Math.random() * 250 });
    }
  }

  /**
   * What the Steam store says about every game in a library (/store: no API key calls, 200 games a request),
   * kept for this visit; then the library's value at full price. Once per profile a visit; the page is drawn again when it's in.
   */
  function countLibraryValue(profile) {
    if (!api.enabled || libraryValues.has(profile.steamid)) return;
    libraryValues.set(profile.steamid, null);
    (async () => {
      const appids = profile.games.map((game) => game.appid);
      const ask = appids.filter((appid) => !storeFacts.has(appid));
      for (let i = 0; i < ask.length; i += 200) {
        const chunk = ask.slice(i, i + 200);
        let found;
        try { found = await api.store(chunk); } catch { libraryValues.set(profile.steamid, -1); return; }
        for (const appid of chunk) {
          if (!(appid in found.developers)) continue;   // not answered: asked again next visit
          storeFacts.set(appid, { developers: found.developers[appid] ?? [], released: Number(found.released[appid]) || 0,
            price: Number(found.prices[appid]) || 0, tags: found.tags[appid] ?? [], early: found.early.has(appid), free: found.free.has(appid),
            adult: found.adult.has(appid), franchises: found.franchises[appid] ?? [] });
        }
      }
      libraryValues.set(profile.steamid, appids.reduce((sum, appid) => sum + (storeFacts.get(appid)?.price ?? 0), 0));
      if (onPlayerPage()) onProgress?.();
    })();
  }

  /**
   * Your library, once the store's facts are in: Big Spender, Patient Gamer (a perfect game 10+ years old), Biome Hopper
   * (perfect games in 10 genres: each game's genres are the GENRES among its top store tags), Trusted Dealer (3 perfect by one developer).
   */
  function checkStoreCheevos(steamid, perfect, games) {
    const value = libraryValues.get(steamid);
    if (typeof value !== "number" || value < 0) return;
    if (value >= BIG_SPENDER_CENTS) unlockSite("big-spender");
    const decadeAgo = Date.now() / 1000 - 10 * 365.25 * 86400;
    if (perfect.some((appid) => { const when = storeFacts.get(appid)?.released; return when > 0 && when <= decadeAgo; })) unlockSite("patient-gamer");
    const biomes = new Set(perfect.flatMap((appid) => (storeFacts.get(appid)?.tags ?? []).map((tag) => GENRES.get(tag)).filter(Boolean)));
    if (biomes.size >= 10) unlockSite("biome-hopper");
    // Perfect games by store tag: Pixel Graphics (3964), Survival (1662), Choices Matter (6426).
    const tagged = (tag) => perfect.filter((appid) => (storeFacts.get(appid)?.tags ?? []).includes(tag)).length;
    if (tagged(3964) >= 10) unlockSite("pixel-perfect");
    if (tagged(1662) >= 5) unlockSite("castaway");
    if (tagged(6426) >= 5) unlockSite("butterfly-effect");
    if (perfect.some((appid) => storeFacts.get(appid)?.early)) unlockSite("early-bird");
    // It's a Peaceful Life: a game played that's Cozy (97376), Wholesome (552282), a Farming Sim (87918: Stardew Valley's
    // top tags don't have Cozy), or both Relaxing (1654) and Cute (4726).
    const tagsOf = (game) => storeFacts.get(game.appid)?.tags ?? [];
    if (games.some((game) => {
      const tags = game.playtime > 0 ? tagsOf(game) : [];
      return [97376, 552282, 87918].some((tag) => tags.includes(tag)) || (tags.includes(1654) && tags.includes(4726));
    })) unlockSite("peaceful-life");
    // Just One More Turn: Turn-Based (1677), its Strategy (1741), Tactics (14139) or Combat (4325).
    const turnHours = Math.max(0, ...games.filter((game) => [1677, 1741, 14139, 4325].some((tag) => tagsOf(game).includes(tag)))
      .map((game) => (Number(game.playtime) || 0) / 60));
    if (turnHours >= 50) unlockSite("one-more-turn");
    // Instant Classic: the last achievement within a week of the game coming out.
    const lastUnlock = (appid) => Math.max(0, ...(player.progress.get(appid) ?? []).map((item) => Number(item.time) || 0));
    if (perfect.some((appid) => {
      const out = storeFacts.get(appid)?.released, done = lastUnlock(appid);
      return out > 0 && done > 0 && done - out <= 7 * 86400;
    })) unlockSite("instant-classic");
    if (perfect.filter((appid) => storeFacts.get(appid)?.free).length >= 5) unlockSite("free-spirit");
    if (perfect.some((appid) => storeFacts.get(appid)?.adult)) unlockSite("for-the-plot");
    const count = new Map();
    for (const appid of perfect) {
      for (const name of storeFacts.get(appid)?.developers ?? []) {
        const key = name.trim().toLowerCase();
        if (key) count.set(key, (count.get(key) ?? 0) + 1);
      }
    }
    if ([...count.values()].some((n) => n >= 3)) unlockSite("trusted-dealer");
    // Franchise Fan: 3 perfect games of one series (as the store names it).
    const series = new Map();
    for (const appid of perfect) {
      for (const name of storeFacts.get(appid)?.franchises ?? []) {
        const key = name.trim().toLowerCase();
        if (key) series.set(key, (series.get(key) ?? 0) + 1);
      }
    }
    const most = (map) => Math.max(0, ...map.values());
    if (most(series) >= 3) unlockSite("franchise-fan");
    // For the cheevos page's progress bars.
    noteOwnStats(steamid, { turnHours: Math.floor(turnHours), valueEuros: Math.floor(value / 100), biomes: biomes.size, pixel: tagged(3964), survival: tagged(1662),
      choices: tagged(6426), freePerfect: perfect.filter((appid) => storeFacts.get(appid)?.free).length,
      byDeveloper: most(count), bySeries: most(series) });
  }

  /**
   * Numbers about your own profile (the ♡) for the cheevos page's progress bars, which can't see the profile:
   * kept in this browser (siteState().ownStats, with whose they are), saved only when they change.
   */
  function noteOwnStats(steamid, values) {
    const state = siteState();
    const was = state.ownStats?.steamid === steamid ? state.ownStats : { steamid };
    const next = { ...was, ...values };
    if (JSON.stringify(next) !== JSON.stringify(state.ownStats)) memory.set(SITE_KEY, { ...state, ownStats: next });
  }

  /** Nice Try: rm -rf "deletes" the page: it falls apart, a refusal shows, and it all comes back. */
  function niceTry() {
    unlockSite("nice-try");
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.classList.contains("rmrf")) return;
    const note = make("div", "rmrf-note");
    note.append(make("p", "rmrf-cmd", "$ rm -rf cheevio"), make("p", "rmrf-err", "rm: cannot remove 'cheevio': Permission denied"),
      make("p", "rmrf-nice", "Nice try."));
    document.body.appendChild(note);
    document.documentElement.classList.add("rmrf");
    setTimeout(() => {
      document.documentElement.classList.remove("rmrf");
      note.classList.add("rmrf-note--out");
      setTimeout(() => note.remove(), 500);
    }, 2600);
  }

  /**
   * Alt+F4, typed: the page switches off like an old TV and the tab closes. A browser may not let a page close a tab
   * it didn't open: then it stays dark, until a click or a key turns it back on.
   */
  function altF4() {
    const root = document.documentElement;
    if (root.classList.contains("switched-off")) return;
    const fresh = !siteUnlocked("alt-f4");
    unlockSite("alt-f4");
    // (A new unlock: its popup is seen first, and it's in the account before the tab goes.)
    const saved = fresh ? Promise.race([syncAccount().catch(() => {}), new Promise((done) => setTimeout(done, 4000))]) : null;
    setTimeout(async () => {
      await saved;
      root.classList.add("switched-off");
      setTimeout(() => {
        window.close();
        setTimeout(() => {   // (still here)
          const note = make("div", "off-note");
          note.append(make("p", "off-note-text", "It's now safe to close this tab."), make("p", "off-note-small", "Your browser wouldn't let Cheevio do it. Press any key to come back."));
          document.body.appendChild(note);
          const back = () => {
            root.classList.remove("switched-off");
            note.remove();
            removeEventListener("keydown", back, true);
            removeEventListener("pointerdown", back, true);
          };
          addEventListener("keydown", back, true);
          addEventListener("pointerdown", back, true);
        }, 400);
      }, 600);
    }, fresh ? 2600 : 100);
  }

  /** A small game in a popup: "snake" or "flip", typed. */
  function openArcade(game) {
    if (document.querySelector("dialog[open]")) return;
    const dialog = make("dialog", `arcade arcade--${game}`);
    dialog.setAttribute("aria-label", game === "snake" ? "Snake" : "Coin flip");
    const shut = make("button", "arcade-close", "×");
    shut.type = "button";
    shut.setAttribute("aria-label", "Close");
    shut.addEventListener("click", () => dialog.close());
    const top = make("div", "arcade-top");
    const { title, note, body, first, stop } = game === "snake" ? makeSnake() : makeCoinFlip();
    top.append(make("strong", "", title), note, shut);
    dialog.append(top, ...body);
    let downOutside = false;
    dialog.addEventListener("pointerdown", (event) => { downOutside = event.target === dialog; });
    dialog.addEventListener("click", (event) => { if (event.target === dialog && downOutside) dialog.close(); });
    dialog.addEventListener("close", () => {
      stop?.();
      const toast = dialog.querySelector(".unlock-toast");
      if (toast) document.body.appendChild(toast);   // (it stays its time)
      dialog.remove();
    });
    document.body.appendChild(dialog);
    dialog.showModal();
    first.focus();
  }

  /** Snake: trophies to eat on a board of 17 by 17, 20 of them for the cheevo (and on from there). */
  function makeSnake() {
    const SIZE = 17, GOAL = 20;
    const note = make("span", "arcade-score");
    const count = make("b", "", "0");
    note.append("Score ", count, ` / ${GOAL}`);
    const box = make("div", "snake-board");
    const board = make("canvas");
    board.tabIndex = 0;
    board.setAttribute("aria-label", "Snake. Steer with the arrow keys.");
    const over = make("div", "snake-over");
    const says = make("strong", "", "Ready?");
    const how = make("p", "", `Eat ${GOAL} trophies.`);
    const start = make("button", "button button--primary", "Play");
    start.type = "button";
    over.append(says, how, start);
    box.append(board, over);
    const cup = new Path2D("M7 4h10v5a5 5 0 0 1-10 0z");
    const stand = new Path2D("M7 5.5H4v1a3.5 3.5 0 0 0 3.5 3.5M17 5.5h3v1a3.5 3.5 0 0 1-3.5 3.5M12 14v5M8 20h8");
    let snake, heading, turns, food, score = 0, live = false, timer = 0;
    const on = (cell, x, y) => cell[0] === x && cell[1] === y;
    const reset = () => {
      snake = [[8, 8], [7, 8], [6, 8]];
      heading = [1, 0];
      turns = [];
      food = [12, 8];
      score = 0;
      count.textContent = "0";
    };
    const draw = () => {
      const width = Math.round(board.clientWidth * (devicePixelRatio || 1));
      if (!width) return;
      if (board.width !== width) board.width = board.height = width;
      const ink = board.getContext("2d"), cell = width / SIZE;
      const dot = (x, y, r, colour) => { ink.fillStyle = colour; ink.beginPath(); ink.arc(x * cell, y * cell, r * cell, 0, 7); ink.fill(); };
      ink.fillStyle = "#050505";
      ink.fillRect(0, 0, width, width);
      for (let x = 1; x < SIZE; x++) for (let y = 1; y < SIZE; y++) dot(x, y, 0.04, "#262626");
      ink.save();
      ink.translate(food[0] * cell, food[1] * cell);
      ink.scale(cell / 24, cell / 24);
      ink.strokeStyle = ink.fillStyle = "#ffcf5c";
      ink.lineWidth = 2;
      ink.fill(cup);
      ink.stroke(stand);
      ink.restore();
      ink.lineCap = ink.lineJoin = "round";
      ink.strokeStyle = "#e0284f";
      ink.lineWidth = cell * 0.72;
      ink.beginPath();
      snake.forEach(([x, y], i) => ink[i ? "lineTo" : "moveTo"]((x + 0.5) * cell, (y + 0.5) * cell));
      ink.stroke();
      const x = snake[0][0] + 0.5, y = snake[0][1] + 0.5;
      dot(x, y, 0.42, "#ff5c86");
      for (const side of [-0.18, 0.18]) dot(x + heading[0] * 0.12 + heading[1] * side, y + heading[1] * 0.12 + heading[0] * side, 0.085, "#fff");
    };
    const end = () => {
      live = false;
      says.textContent = score >= GOAL ? "Well hunted" : "Snake? Snaaaake!";
      how.textContent = `${score} ${score === 1 ? "trophy" : "trophies"}${score >= GOAL ? "." : `, ${GOAL - score} short.`}`;
      start.textContent = "Play again";
      over.hidden = false;
      start.focus();
    };
    const step = () => {
      if (document.hidden) { timer = setTimeout(step, 500); return; }   // (another tab: it waits)
      if (turns.length) heading = turns.shift();
      const x = snake[0][0] + heading[0], y = snake[0][1] + heading[1];
      const eats = on(food, x, y);
      const rest = eats ? snake : snake.slice(0, -1);   // (the tail's end moves out of the way)
      if (x < 0 || y < 0 || x >= SIZE || y >= SIZE || rest.some((cell) => on(cell, x, y))) return end();
      snake = [[x, y], ...rest];
      if (eats) {
        count.textContent = String(++score);
        if (score === GOAL) unlockSite("snake");
        const free = [];
        for (let i = 0; i < SIZE * SIZE; i++) if (!snake.some((cell) => on(cell, i % SIZE, Math.floor(i / SIZE)))) free.push([i % SIZE, Math.floor(i / SIZE)]);
        if (!free.length) return end();
        food = free[Math.floor(Math.random() * free.length)];
      }
      draw();
      timer = setTimeout(step, Math.max(75, 140 - score * 3));
    };
    const turn = (next) => {
      const last = turns.at(-1) ?? heading;
      if (live && turns.length < 2 && (next[0] === 0) !== (last[0] === 0)) turns.push(next);   // (only to a side)
    };
    start.addEventListener("click", () => {
      reset();
      over.hidden = true;
      live = true;
      board.focus({ preventScroll: true });
      draw();
      clearTimeout(timer);
      timer = setTimeout(step, 300);
    });
    const WAYS = { arrowup: [0, -1], w: [0, -1], arrowdown: [0, 1], s: [0, 1], arrowleft: [-1, 0], a: [-1, 0], arrowright: [1, 0], d: [1, 0] };
    const key = (event) => {
      const way = live && !event.ctrlKey && !event.metaKey && !event.altKey && WAYS[event.key.toLowerCase()];
      if (!way) return;
      event.preventDefault();
      turn(way);
    };
    document.addEventListener("keydown", key);
    // Or a finger: each swipe, also without letting go.
    let from = null;
    board.addEventListener("pointerdown", (event) => { from = [event.clientX, event.clientY]; board.setPointerCapture(event.pointerId); });
    board.addEventListener("pointermove", (event) => {
      if (!from) return;
      const x = event.clientX - from[0], y = event.clientY - from[1];
      if (Math.max(Math.abs(x), Math.abs(y)) < 24) return;
      turn(Math.abs(x) > Math.abs(y) ? [Math.sign(x), 0] : [0, Math.sign(y)]);
      from = [event.clientX, event.clientY];
    });
    for (const done of ["pointerup", "pointercancel"]) board.addEventListener(done, () => { from = null; });
    reset();
    const sized = new ResizeObserver(draw);
    sized.observe(board);
    return { title: "Snake", note, first: start,
      body: [box, make("p", "arcade-note", "Arrow keys, WASD or swipe. Walls and your own tail end it.")],
      stop: () => { live = false; clearTimeout(timer); sized.disconnect(); document.removeEventListener("keydown", key); } };
  }

  /** A fair coin: heads is a trophy, tails a cat's tail. Tails 3 times in a row for the cheevo. */
  function makeCoinFlip() {
    const space = make("div", "coin-space");
    const coin = make("div", "coin");
    const face = (picture, className = "") => {
      const side = make("div", `coin-face ${className}`.trim());
      side.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${picture}</svg>`;   // our own SVG
      coin.appendChild(side);
    };
    face('<path d="M7 4h10v5a5 5 0 0 1-10 0zM7 5.500H4v1a3.500 3.500 0 0 0 3.500 3.500M17 5.500h3v1a3.500 3.500 0 0 1-3.500 3.500M12 14v4M8.500 20h7M10 18h4"/>');
    face('<path d="M6 21c7 0 10.500-2.500 10.500-7.500 0-3-1.800-4.200-1.800-6.500A3 3 0 0 1 20 5.500"/><path d="M6 21c-1.500 0-2.500-.8-2.500-2s1-2 2.500-2c4.500 0 6.500-1.200 6.500-4 0-2-1.500-3.400-1.500-6A6 6 0 0 1 20 2.700v2.800"/>', "coin-face--tails");
    space.appendChild(coin);
    const pips = make("div", "coin-pips");
    pips.setAttribute("aria-hidden", "true");
    pips.append(make("i"), make("i"), make("i"));
    const result = make("p", "coin-result", "Tails never fails.");
    result.setAttribute("role", "status");
    const flip = make("button", "button button--primary", "Flip");
    flip.type = "button";
    let angle = 0, run = 0;
    flip.addEventListener("click", async () => {
      if (flip.getAttribute("aria-disabled")) return;
      flip.setAttribute("aria-disabled", "true");   // (not disabled: the keyboard stays on it)
      const tails = Math.random() < 0.5;
      const to = Math.ceil(angle / 360) * 360 + 1440 + (tails ? 180 : 0);
      const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
      result.textContent = "…";
      try {
        await coin.animate([{ transform: `translateY(0) rotateX(${angle}deg)` },
          { transform: `translateY(-3.2rem) rotateX(${(angle + to) / 2}deg)`, offset: 0.5, easing: "ease-in" },
          { transform: `translateY(0) rotateX(${to}deg)` }], { duration: still ? 1 : 900, easing: "ease-out" }).finished;
      } catch { return; }   // (closed meanwhile)
      if (!coin.isConnected) return;
      angle = to;
      coin.style.transform = `rotateX(${to}deg)`;
      run = tails ? run + 1 : 0;
      [...pips.children].forEach((pip, i) => pip.classList.toggle("is-on", i < run));
      result.textContent = !tails ? "Heads." : run >= 3 ? `Tails, ${run} in a row!` : "Tails!";
      if (run === 3) unlockSite("tails");
      flip.removeAttribute("aria-disabled");
    });
    return { title: "Coin flip", note: make("span", "arcade-score", "Tails in a row"), body: [space, pips, result, flip], first: flip };
  }

  /** Press F to Pay Respects: an F rises over the page, which goes grey for a moment. Every press, another F. */
  function payRespects() {
    unlockSite("press-f");
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const f = make("span", "respect-f", "F");
    f.style.left = `${8 + Math.random() * 78}vw`;
    f.style.setProperty("--tilt", `${Math.round(Math.random() * 24 - 12)}deg`);
    f.addEventListener("animationend", () => f.remove());
    let veil = document.querySelector(".respect-veil");
    if (!veil) { veil = make("div", "respect-veil"); document.body.appendChild(veil); }
    veil.classList.add("respect-veil--on");
    document.body.appendChild(f);
    clearTimeout(payRespects.timer);
    payRespects.timer = setTimeout(() => veil.classList.remove("respect-veil--on"), 2400);
  }

  /** The weekly challenge's honours of your own profile (from /history): Champion and Podium. */
  function checkOwnHonours(profile, data) {
    if (!profile?.steamid || myProfile()?.steamid !== profile.steamid || !data) return;
    const [gold = 0, silver = 0, bronze = 0] = Array.isArray(data.medals) ? data.medals : [];
    if (gold > 0 || data.champion) unlockSite("champion");
    if (gold + silver + bronze > 0 || data.champion) unlockSite("podium");
  }

  /**
   * Full House: 5 pins and the ♡, each of those profiles with a perfect game. Whether a profile has one is noted
   * when it's fully loaded here (PERFECT_KEY: { steamid: true|false }, for the ♡ and pinned profiles only).
   */
  const PERFECT_KEY = "cheevio.hasPerfect";
  function noteFullHouse(steamid, hasPerfect) {
    const mine = myProfile()?.steamid;
    const pinned = memory.get(SAVED_KEY, []).map((item) => item?.steamid).filter(Boolean);
    const keep = new Set([mine, ...pinned].filter(Boolean));
    const known = Object.fromEntries(Object.entries(memory.get(PERFECT_KEY, {}) || {}).filter(([id]) => keep.has(id)));
    if (steamid && keep.has(steamid)) known[steamid] = Boolean(hasPerfect);
    memory.set(PERFECT_KEY, known);
    if (mine && pinned.length >= 5 && [mine, ...pinned].every((id) => known[id] === true)) unlockSite("full-house");
  }

  /** Your own ♡ set and 3 profiles pinned: Shelby Company Limited (on every visit, ♡ and pin). */
  function checkShelby() {
    const saved = memory.get(SAVED_KEY, []).filter((item) => item?.steamid);
    if (myProfile()?.steamid && saved.length >= 3) unlockSite("shelby");
    noteFullHouse("", false);   // (checks only)
    // My Precioussss: a profile still pinned 100 days after it was pinned.
    const pinned = siteState().pinned ?? {};
    if (saved.some((item) => pinned[item.steamid] && Date.now() / 1000 - pinned[item.steamid] >= 100 * 86400)) unlockSite("precious");
  }

  /** The clock's achievements: The Devil's Hour (3:33), Patient Zero (alone just after midnight). On every visit and pulse. */
  function checkClock() {
    const now = new Date();
    if (now.getHours() === 3 && now.getMinutes() === 33) unlockSite("devils-hour");
    if (now.getHours() === 4) unlockSite("samurai");
    if (now.getHours() === 12 && now.getMinutes() === 0) unlockSite("high-noon");
    if (now.getHours() === 0 && now.getMinutes() < 10 && online === 1) unlockSite("patient-zero");
    // Five Nights: here between midnight and 6 on 5 different nights (each night is the day it's in after midnight).
    if (now.getHours() < 6) {
      const night = `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`;
      const nights = siteState().nights ?? [];
      if (!nights.includes(night)) {
        const kept = [...nights, night].slice(-SITE_LIST_MAX);
        memory.set(SITE_KEY, { ...siteState(), nights: kept });
        if (kept.length >= 5) unlockSite("five-nights");
      }
    }
  }

  // Netrunner: a message in the browser's console, for those who open it. cheevio.jackIn() unlocks it.
  function greetNetrunner() {
    window.cheevio.jackIn = () => {
      unlockSite("netrunner");
      return "Connection established. Welcome to the net, choom. ♥";
    };
    console.log("%c  CHEEVIO  ", "background:#c1123f;color:#fff;font:700 20px system-ui;padding:6px 12px;border-radius:6px");
    console.log("%cWake up, Netrunner. Type %ccheevio.jackIn()%c to connect.",
      "color:#ff5c86;font:14px monospace", "color:#ffcf5c;font:700 14px monospace", "color:#ff5c86;font:14px monospace");
  }

  /** Whether a group's cheevos are all unlocked (Set Complete itself, in "Getting around", doesn't count). */
  function groupFinished(ids, unlocked) {
    return ids.every((key) => key === "set-complete" || unlocked[key]);
  }
  /** Set Complete for a group finished some other way: before it existed, or with cheevos synced from another device. */
  function checkSetComplete() {
    const { unlocked = {} } = siteState();
    if (!unlocked["set-complete"] && FEAT_GROUPS.some(([, ids]) => groupFinished(ids, unlocked))) unlockSite("set-complete");
  }

  /** On every visit: the day counts towards Regular, the hour may be Night Owl's, a marked ♡ is Know Thyself. */
  function noteSiteVisit() {
    setTimeout(checkSetComplete);   // (after this visit's own changes below, the old Hundred Club's move included)
    const now = new Date();
    {
      const state = siteState();
      const club = state.unlocked["hundred-club"];
      if (club) {
        state.unlocked["perfectionist-2"] ??= club;
        state.unlocked["perfectionist-3"] ??= club;
        delete state.unlocked["hundred-club"];
        memory.set(SITE_KEY, state);
      }
    }
    const dayKey = (at) => `${at.getFullYear()}-${at.getMonth() + 1}-${at.getDate()}`;
    // Weekend Off: a Monday, with a visit on the Friday before and none on the Saturday or Sunday (checked before today counts).
    if (now.getDay() === 1) {
      const daysAgo = (n) => dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - n));
      const seen = siteState().days;
      if (seen.includes(daysAgo(3)) && !seen.includes(daysAgo(2)) && !seen.includes(daysAgo(1))) unlockSite("weekend-off");
    }
    countSite("days", dayKey(now), "regular", 7);
    if (siteState().days.length >= 30) unlockSite("loyal");
    // Sixty-Six Days: your first visit, remembered (for those from before this was kept: the oldest day or unlock this browser knows).
    {
      const state = siteState();
      if (!state.firstVisit) {
        const [y, m, d] = String(state.days[0] ?? "").split("-").map(Number);
        const known = [now.getTime() / 1000, y ? new Date(y, m - 1, d).getTime() / 1000 : Infinity,
          ...Object.values(state.unlocked).map(Number).filter((at) => at > 0)];
        memory.set(SITE_KEY, { ...state, firstVisit: Math.floor(Math.min(...known)) });
      }
      if (now.getTime() / 1000 - siteState().firstVisit >= 66 * 86400) unlockSite("sixty-six-days");
    }
    // Morning Coffee: a visit before 8am on each of the last 5 days (today one of them).
    if (now.getHours() < 8) {
      const state = siteState();
      const mornings = state.mornings ?? [];
      if (!mornings.includes(dayKey(now))) memory.set(SITE_KEY, { ...state, mornings: [...mornings, dayKey(now)].slice(-10) });
      const kept = siteState().mornings;
      if ([0, 1, 2, 3, 4].every((n) => kept.includes(dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - n))))) unlockSite("morning-coffee");
    }
    if (now.getHours() >= 2 && now.getHours() < 5) unlockSite("night-owl");
    if (memory.get(MINE_KEY)) unlockSite("know-thyself");
    readSiteCookie();
    readPendingSite();
    if (document.documentElement.classList.contains("christmas")) unlockSite("ho-ho-ho");   // js/season.js
    {
      const state = siteState();
      awaySeconds = state.lastVisit ? Date.now() / 1000 - state.lastVisit : 0;
      if (awaySeconds >= 7 * 86400) unlockSite("touch-grass");
      if (awaySeconds >= 20 * 86400) unlockSite("ithaca");
      memory.set(SITE_KEY, { ...siteState(), lastVisit: Math.floor(Date.now() / 1000) });
    }
    checkClock();
    checkShelby();
    {
      // Blind: zoomed to 300%. Two ways to see it, as browsers differ: the window's outer width against its
      // inner one (Chrome, Edge, Safari: the outer one ignores zoom), or the pixel ratio against the lowest
      // this browser has had (Firefox, Chrome: it grows with zoom; baseDpr, kept, as zoom is on from the start).
      const zoomed = () => {
        if (siteUnlocked("blind") || !window.matchMedia("(pointer: fine)").matches) return;
        const ratio = window.devicePixelRatio || 1;
        const state = siteState();
        const base = Math.min(state.baseDpr ?? ratio, ratio);
        if (base !== state.baseDpr) memory.set(SITE_KEY, { ...state, baseDpr: base });
        const widths = window.innerWidth && window.outerWidth ? window.outerWidth / window.innerWidth : 1;
        if (widths >= 2.85 || ratio / base >= 2.85) unlockSite("blind");
      };
      zoomed();
      window.addEventListener("resize", zoomed);
    }
    {
      let boardMinutes = 0;
      setInterval(() => {
        const onBoard = new URLSearchParams(location.search).has("board") && !document.hidden;
        boardMinutes = onBoard ? boardMinutes + 1 : 0;
        if (boardMinutes >= 30) unlockSite("not-entertained");
      }, 60000);
    }
    if (now.getMonth() === 0 && now.getDate() === 1) unlockSite("new-year");
    if (/Valve Steam GameOverlay/i.test(navigator.userAgent)) unlockSite("shift-tab");
    // Summer Sale Survivor: Steam's Summer Sale starts on the last Thursday of June and runs two weeks.
    {
      const lastThursday = new Date(now.getFullYear(), 5, 30);
      lastThursday.setDate(30 - ((lastThursday.getDay() + 3) % 7));
      const end = new Date(lastThursday);
      end.setDate(end.getDate() + 14);
      if (now >= lastThursday && now < end) unlockSite("summer-sale");
    }
    if (now.getDay() === 5 && now.getDate() === 13) unlockSite("friday-13");
    if (document.querySelector(".beta-tag")) unlockSite("early-adopter");   // only while the Beta tag is up
    const first = Math.min(...Object.values(siteState().unlocked));
    if (Number.isFinite(first) && Date.now() / 1000 - first >= 365 * 86400) unlockSite("anniversary");
    {
      let wentOffline = false;
      addEventListener("offline", () => { wentOffline = true; });
      addEventListener("online", () => { if (wentOffline) unlockSite("offline-mode"); });
    }
    {
      let tabs = 0;
      document.addEventListener("keydown", (event) => {
        if (event.key === "Tab" && ++tabs >= 25) unlockSite("keyboard-warrior");
      });
    }
    // What was typed, the last 20 characters, for the words below. In a box: what's in it up to the cursor, on every
    // change (so Backspace, autocorrect and phone keyboards count: those send keydowns without the letter, key
    // "Unidentified"). Anywhere else: the keys pressed.
    let arcade = 0;
    const EDITABLE = "input, textarea, select, [contenteditable]";
    document.addEventListener("keydown", (event) => {
      if (event.target.closest?.(EDITABLE)) return;   // (the box's own input event counts it)
      if (event.key === "Backspace") { typed = typed.slice(0, -1); return; }
      if (event.key.length !== 1) return;
      clearTimeout(arcade);
      // Press F to Pay Respects: F on a private profile's page (not while typing in a box).
      if (event.key.toLowerCase() === "f" && !event.ctrlKey && !event.metaKey && !event.altKey
        && document.querySelector(".message--private")) payRespects();
      typed = (typed + event.key.toLowerCase()).slice(-20);
      checkTyped(event.target);
    });
    document.addEventListener("input", (event) => {
      const box = event.target;
      if (!box.closest?.("input, textarea, [contenteditable]") || box.type === "password") return;
      const text = box.isContentEditable ? box.textContent : String(box.value ?? "");
      const caret = Number.isInteger(box.selectionStart) ? box.selectionStart : text.length;
      typed = text.slice(0, caret).toLowerCase().slice(-20);
      clearTimeout(arcade);
      checkTyped(box);
    }, true);
    function checkTyped(target) {
      if (CHEATS.some((cheat) => typed.endsWith(cheat))) unlockSite("gta");
      if (typed.endsWith("coral")) unlockSite("coral");
      if (typed.endsWith("rock and stone")) unlockSite("rock-and-stone");
      if (typed.endsWith("hello there")) unlockSite("hello-there");
      if (/(^|[^a-z])gg$/.test(typed)) unlockSite("great-sportsmanship");
      if (typed.endsWith("rm -rf")) niceTry();
      // While writing something: the cheevo, without the show (Alt+F4 would close the tab, and the text with it).
      const writing = target.closest?.("textarea, [contenteditable], .social input, .account-box input, .account-dialog input");
      if (/alt ?\+? ?f4$/.test(typed)) { if (writing) unlockSite("alt-f4"); else altF4(); }
      if (typed.endsWith("sylent")) { if (writing) unlockSite("hunted"); else beHunted(); }
      // "snake", "flip": a moment later, if that was the whole word. Anywhere but in a box that isn't the profile search.
      const game = typed.match(/(?:^|[^a-z])(snake|flip)$/)?.[1];
      if (game && (target.closest?.(".search") || !target.closest?.(EDITABLE))) {
        arcade = setTimeout(() => openArcade(game), 600);
      }
      if (typed.endsWith("ping")) pong();
      if (typed.endsWith("gravity")) gravity();
      if (typed.endsWith("night")) nightVision();
      if (typed.endsWith("murkoff")) psychosis();
      if (typed.endsWith("hello") && online === 1) unlockSite("is-anyone-there");
    }
    // Back from another sylent.eu site's tab: what was done there unlocks at once.
    document.addEventListener("visibilitychange", () => { if (!document.hidden) readSiteCookie(); });
    document.querySelector(".footer-credit")?.addEventListener("click", () => unlockSite("credits"));
    // "Report an issue" takes the page you're on along (sylent.eu's form puts it in the message), so nobody has to paste it.
    document.querySelector(".footer-report")?.addEventListener("click", (event) => {
      unlockSite("better-call-saul");
      const report = new URL(event.currentTarget.href);
      report.searchParams.set("page", location.href);
      event.currentTarget.href = report.href;
    });
    // Days in a row with a visit (this device's days): Carry On Wayward Son.
    {
      const state = siteState();
      const day = Math.round(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86400000);
      if (state.streak.day !== day) {
        state.streak = { day, run: state.streak.day === day - 1 ? state.streak.run + 1 : 1 };
        memory.set(SITE_KEY, state);
      }
      if (state.streak.run >= 7) unlockSite("carry-on");
      if (state.streak.run >= 30) unlockSite("this-is-the-way");
    }
    // What this browser did before site achievements existed: the profiles it remembers count too.
    const seen = [...memory.get(RECENT_KEY, []), ...memory.get(SAVED_KEY, []), memory.get(MINE_KEY)]
      .map((item) => item?.steamid).filter(Boolean);
    if (seen.length) unlockSite("first-hunt");
    for (const steamid of new Set(seen)) countProfile(steamid);
    // The cheevos known in this browser (the page marks any other "New"): from the first visit with this list,
    // every one but the latest batch.
    if (!Array.isArray(siteState().knownFeats)) {
      // (Brand new here, with nothing but this visit's own unlocks: nothing is "new" to them.)
      const before = Object.values(siteState().unlocked).some((at) => at < Date.now() / 1000 - 600);
      memory.set(SITE_KEY, { ...siteState(), knownFeats: SITE_ACHIEVEMENTS.map(([id]) => id)
        .filter((id) => !before || !FEATS_RECENT.includes(id)) });
    }
    reportFeats();
    renderSiteCount();
  }

  /** The top bar's trophy pill: "4/16", a link to the achievements page. */
  function renderSiteCount() {
    const box = document.querySelector("[data-feats]");
    if (!box) return;
    const done = Object.keys(siteState().unlocked).filter((id) => SITE_ACHIEVEMENTS.some(([key]) => key === id)).length;
    if (!box.querySelector(".feats-count")) {
      const icon = make("span", "feats-icon");
      icon.innerHTML = trophySvg("");   // our own SVG
      box.replaceChildren(icon, make("span", "feats-count"));
    }
    box.querySelector(".feats-count").textContent = `${done}/${SITE_ACHIEVEMENTS.length}`;
    // A dot while there are cheevos this browser hasn't seen on the page yet.
    const known = siteState().knownFeats;
    const fresh = Array.isArray(known) ? SITE_ACHIEVEMENTS.filter(([id]) => !known.includes(id)).length : 0;
    box.classList.toggle("feats-pill--new", fresh > 0);
    box.title = `Cheevos: ${done} of ${SITE_ACHIEVEMENTS.length} unlocked${fresh ? ` · ${fresh} new` : ""}`;
    box.hidden = false;
  }

  // Suggest a password (makeAccountBox): four plain words and a number, picked by the browser's own
  // cryptographic randomness (crypto.getRandomValues, what password managers and generators use), here,
  // never sent anywhere until it's saved as your password. 256 words: 8 bits each, about 38 bits in all,
  // plenty against guessing with the helper's lockout, and easy to type on a phone or a console.
  const PASSPHRASE_WORDS = ("acorn amber anchor apple arcade arrow atlas aurora autumn badger bamboo banjo barrel basil beacon beaver "
    + "berry bison blaze bloom bobcat bolt bonsai boulder bramble breeze brick bridge brook bubble buffalo cactus "
    + "camel candle canyon canvas carrot castle cedar cello cherry chess cinder citrus clover cobalt comet compass "
    + "copper coral cosmos cotton coyote crane crater cricket crimson crow crystal cuckoo daisy dawn delta denim "
    + "desert dingo dolphin domino dragon drift drum dune eagle echo ember emerald falcon feather fennel fern "
    + "ferret fiddle finch fjord flame flint forest fossil fox frost galaxy garden garnet gecko geyser ginger "
    + "glacier glider goblin granite grape gravel griffin grove gull harbor harp hawk hazel heron hickory hollow "
    + "honey horizon hornet husky iceberg igloo indigo iris island ivory jackal jade jaguar jasper jelly jungle "
    + "kayak kelp kettle kiwi koala lagoon lantern lark lava lemon lilac lily lime lion lizard llama lobster lotus "
    + "lunar lynx magma magnet mango maple marble marsh meadow melon meteor mint mirror mole monsoon moose moss "
    + "moth mule nebula nectar nickel nova oak oasis ocean olive onyx opal orbit orca otter owl oyster panda "
    + "panther papaya parrot peach pebble pelican pepper petal pine pixel planet plum polar pony poppy prairie "
    + "prism puffin pumpkin python quartz quest quill rabbit radar raven reef ripple river robin rocket ruby "
    + "saffron sage salmon sapphire saturn scarab shadow shark shell sierra silver sparrow spruce squid star storm "
    + "summit sunset swan tango thistle thunder tiger timber toucan tulip tundra turtle valley velvet violet viper "
    + "volcano walnut walrus wasp willow wizard wolf yak zebra zephyr zinc ").trim().split(" ");
  /** A random whole number below `below`, without the bias of a plain modulo (draws again past the last full round). */
  function randomBelow(below) {
    const limit = Math.floor(0x100000000 / below) * below;
    const draw = new Uint32Array(1);
    do crypto.getRandomValues(draw); while (draw[0] >= limit);
    return draw[0] % below;
  }
  /** e.g. "otter-lantern-comet-quest-42": four words and two digits. */
  function suggestPassword() {
    const words = Array.from({ length: 4 }, () => PASSPHRASE_WORDS[randomBelow(PASSPHRASE_WORDS.length)]);
    return `${words.join("-")}-${10 + randomBelow(90)}`;
  }

  /**
   * The account box on the cheevos page: make an account or sign in (a passkey: no password, no email,
   * nothing from Steam), and once signed in, sync, another passkey, a new recovery code, sign out, delete.
   * `redraw`: the whole page again (after a sign-in brings the account's cheevos in).
   */
  function makeAccountBox(redraw, toProfile = redraw, { popup = false, onName = () => {} } = {}) {
    const box = make("section", "account-box");
    box.setAttribute("aria-label", "Cheevio account");
    const when = (at) => new Date(at * 1000).toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
    const action = (label, primary, run) => {
      const button = make("button", `button button--small${primary ? " button--primary" : ""}`, label);
      button.type = "button";
      button.addEventListener("click", async () => {
        for (const other of box.querySelectorAll("button, input")) other.disabled = true;
        status.textContent = "";
        status.classList.remove("account-status--error");
        try { await run(); } catch (error) {
          status.textContent = error.message || "That didn't work. Try again.";
          status.classList.add("account-status--error");
          for (const other of box.querySelectorAll("button, input")) other.disabled = false;
          return;
        }
      });
      return button;
    };
    let status = make("p", "account-status");
    const show = (...parts) => {
      status = make("p", "account-status");
      status.setAttribute("role", "status");
      box.replaceChildren(...parts, status);
    };
    const field = (label, placeholder, extra = {}) => {
      const wrap = make("label", "account-field");
      const input = make("input", "account-input");
      Object.assign(input, { placeholder, spellcheck: false, autocomplete: "off", ...extra });
      wrap.append(make("span", "account-field-label", label), input);
      return [wrap, input];
    };
    // A password box, with Show (password managers fill and save it: `autocomplete` says which it is).
    // A new one ("new-password") also gets Suggest one under it: a passphrase (suggestPassword), shown.
    const passwordField = (label, autocomplete, hint = "") => {
      const [wrap, input] = field(label, hint, { type: "password", autocomplete, maxLength: 128 });
      const peek = make("button", "account-peek", "Show");
      peek.type = "button";
      const reveal = (on) => {
        input.type = on ? "text" : "password";
        peek.textContent = on ? "Hide" : "Show";
      };
      peek.addEventListener("click", () => reveal(input.type === "password"));
      const line = make("span", "account-password");
      line.append(input, peek);
      wrap.appendChild(line);
      if (autocomplete !== "new-password") return [wrap, input];
      const out = make("div", "account-password-new");
      const suggest = make("button", "social-link-button account-suggest", "Suggest one for me");
      suggest.type = "button";
      const note = make("p", "account-suggest-note");
      note.hidden = true;
      suggest.addEventListener("click", () => {
        input.value = suggestPassword();
        input.dispatchEvent(new Event("input", { bubbles: true }));
        reveal(true);
        suggest.textContent = "Another one";
        note.hidden = false;
        note.textContent = "Made in your browser, never seen by anyone else. Your browser or password manager can save it when you go on, or write it down.";
      });
      out.append(wrap, suggest, note);
      return [out, input];
    };
    // A form (Enter sends it; password managers see the name and password together): `primary` sends it.
    const form = (primary, ...parts) => {
      const out = make("form", "account-form");
      primary.type = "submit";
      out.addEventListener("submit", (event) => {
        event.preventDefault();
        if (!event.submitter && !primary.disabled) primary.click();   // (sent without the button: Enter does click it)
      });
      out.append(...parts);
      return out;
    };
    // (One password box, no "again": Show and Suggest one let you see what you typed.)
    const checkNew = (password, name = "") => {
      if ([...password.normalize("NFKC")].length < 6) throw new Error("Use at least 6 characters, with at least one number.");
      if (!/\p{Nd}/u.test(password.normalize("NFKC"))) throw new Error("Put at least one number in your password.");
      if (name && password.toLowerCase().includes(name.toLowerCase())) throw new Error("Don't put your account name in your password.");
    };
    const title = (text) => make("h2", "account-title", text);
    const words = (text) => make("p", "account-words", text);
    const row = (...buttons) => { const out = make("div", "account-actions"); out.append(...buttons); return out; };

    // Signed in: from here on, the account's cheevos and this browser's are one.
    // `created`: a new account, so its profile is opened with a little celebration first (showCreated).
    const afterSignIn = async (answer, created = false) => {
      noteAccount(answer.account);
      takePulse();   // a member now, not a guest
      await syncAccount();
      if (answer.recovery) return showRecovery(answer.recovery, true, created);
      if (created) return showCreated();
      toProfile();
    };

    // The recovery code, shown once: the way back in without a passkey.
    function showRecovery(code, isNew, created = false) {
      const shown = make("code", "account-code", code);
      const copy = action("Copy", false, async () => {
        await navigator.clipboard.writeText(code).catch(() => {});
        copy.textContent = "Copied!";
        for (const other of box.querySelectorAll("button")) other.disabled = false;
      });
      show(title(isNew ? "Your recovery code" : "A new recovery code"),
        words("Keep it somewhere safe. With your name and this code you can sign in if you forget your password or lose your passkey. "
          + "There's no email, so there's no reset link: this code is your way back in. It's shown only this once."
          + (isNew ? "" : " The old code no longer works.")),
        shown, row(copy, action("I've saved it", true, async () => (created ? showCreated() : isNew ? toProfile() : redraw()))));
    }

    // A new account: the ring of the quick check (showPuzzleCheck) fills up, turns green with its tick,
    // then the new profile opens.
    function showCreated() {
      const name = accountInfo?.name ?? memory.get(ACCOUNT_NAME_KEY) ?? "";
      const hunter = name;
      const done = make("div", "pow account-made");
      const ring = make("div", "pow-ring");
      ring.innerHTML = ICONS.shield;
      const heading = make("p", "pow-title", "Making your profile…");
      const text = make("p", "pow-text", `You are ${hunter}`);
      done.append(ring, heading, text);
      show(done);
      onName(name);   // (the popup's card: the new name)
      const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const start = performance.now(), fill = calm ? 0 : 900;
      const step = (now) => {
        if (!done.isConnected) return;
        const share = fill ? Math.min(1, (now - start) / fill) : 1;
        done.style.setProperty("--pow", (100 * (1 - (1 - share) ** 3)).toFixed(1));   // (eases out)
        if (share < 1) return requestAnimationFrame(step);
        done.classList.add("pow--done");
        heading.textContent = `Welcome, ${hunter}!`;
        text.textContent = "Opening your profile…";
        setTimeout(() => { if (done.isConnected) toProfile(); }, calm ? 400 : 900);
      };
      requestAnimationFrame(step);
    }

    function showSignedOut() {
      if (!api.enabled) return box.remove();
      onName("");
      const intro = popup ? [title("Claim your profile"), makePerks()]
        : [title("Your Cheevio profile"), words("Your own hunter page for your cheevos, friends and followers, and your progress on every device. You choose who sees your Steam stats. Sign in with a password or a passkey: no email, no Steam login. You get a recovery code instead."), makeTrustLine()];
      show(...intro,
        row(action("Create account", true, async () => showCreate()),
          action("Sign in", false, async () => showSignIn())));
    }

    // The popup's reasons, each with its icon (our own SVGs), and the passkey line under them.
    function makePerks() {
      const PERKS = [
        ["M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0zM7 6H4a3 3 0 0 0 3 4M17 6h3a3 3 0 0 1-3 4", "Show off", "Your cheevos and a showcase on your own hunter page. You choose who sees your Steam stats."],
        ["M16 19v-1a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v1M9 10a3 3 0 1 0 0-6 3 3 0 0 0 0 6M22 19v-1a4 4 0 0 0-3-3.9M16 4.1a3 3 0 0 1 0 5.8", "Hunt together", "Follow hunters, add friends, say GG, sign guestbooks."],
        ["M4 5h12v9H4zM2 18h16M19 9h3v10h-3z", "Everywhere", `${ACCOUNT_SYNCS[0].toUpperCase()}${ACCOUNT_SYNCS.slice(1)}, on every device.`],
      ];
      const list = make("ul", "account-perks");
      for (const [path, name, text] of PERKS) {
        const item = make("li", "account-perk");
        const icon = make("span", "account-perk-icon");
        icon.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"/></svg>`;
        const words = make("span", "account-perk-words");
        words.append(make("strong", "", name), make("span", "", text));
        item.append(icon, words);
        list.appendChild(item);
      }
      const key = make("p", "account-passkey");
      const lock = make("span", "account-passkey-icon");
      lock.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 11c0 3-1 6-3 8M8 7.5A5 5 0 0 1 17 10c0 2-.3 4-1 6M5 10a7 7 0 0 1 1-3.5M12 15c0 2-.5 3.5-1.5 5M19 13c0 1.5-.2 3-.6 4.5"/></svg>';
      key.append(lock, "Sign in with a password or a passkey. No email, no Steam login: you get a recovery code instead.");
      const out = make("div", "account-perks-wrap");
      out.append(list, key, makeTrustLine());
      return out;
    }

    // Why it's safe to try, in one line (each part true: worker/passwords.js, ?privacy), the Privacy page in a new tab
    // (a form half filled in stays as it was).
    function makeTrustLine() {
      const line = make("p", "account-trust");
      const link = make("a", "", "Privacy");
      Object.assign(link, { href: "?privacy", target: "_blank", rel: "noopener" });
      line.append("Your password is scrambled, even we can't read it · No trackers · Export or delete anytime · ", link);
      return line;
    }

    function showCreate() {
      const [nameField, name] = field("Account name", "3–20 letters, numbers, - or _", { maxLength: 20, autocomplete: "username" });
      const [passwordBox, password] = passwordField("Password", "new-password", "A new one, never your Steam password");
      const wantedName = () => {
        const wanted = name.value.trim();
        if (!/^[A-Za-z0-9_-]{3,20}$/.test(wanted)) throw new Error("A name is 3 to 20 letters, numbers, - or _.");
        return wanted;
      };
      const create = action("Create account", true, async () => {
        const wanted = wantedName();
        checkNew(password.value, wanted);
        await afterSignIn(await api.account("register-password", { name: wanted, password: password.value }), true);
      });
      const buttons = [create];
      // Or no password at all: a passkey (the device's fingerprint, face or PIN).
      if (api.passkeysSupported()) {
        buttons.push(action("Use a passkey instead", false, async () => {
          const wanted = wantedName();
          const { challengeId, options } = await api.account("register-options", { name: wanted });
          const response = await api.makePasskey(options);
          await afterSignIn(await api.account("register-verify", { challengeId, response }), true);
        }));
      }
      buttons.push(action("Back", false, async () => showSignedOut()));
      show(title("Create an account"),
        words("Your name is what everyone sees on your profile, and what you sign in with. You can change it later. Pick a password (at least 6 characters and a number), or use a passkey instead: your device's fingerprint, face or PIN, no password to remember."),
        form(create, nameField, passwordBox,
          make("p", "account-steam-warning", "Cheevio never asks for your Steam login. Make a new password just for Cheevio. A site that asks for your Steam password isn't us."),
          row(...buttons)),
        make("p", "account-calm", "Nothing to lose by trying: your cheevos stay in this browser either way, and you can download or delete the account anytime."),
        makeTrustLine());
      // The popup's card shows the name as it's typed, and a name someone already has is said at once.
      const taken = make("p", "account-name-taken");
      taken.hidden = true;
      nameField.after(taken);
      let checking = 0;
      name.addEventListener("input", () => {
        const wanted = name.value.trim();
        onName(wanted);
        taken.hidden = true;
        clearTimeout(checking);
        if (!/^[A-Za-z0-9_-]{3,20}$/.test(wanted)) return;
        checking = setTimeout(() => nameTaken(wanted).then((yes) => {
          if (!yes || name.value.trim() !== wanted) return;
          taken.textContent = `${wanted} is taken. Pick another name.`;
          taken.hidden = false;
        }), 400);
      });
      name.focus();
    }

    function showSignIn() {
      const [nameField, name] = field("Account name", "Your account name", { maxLength: 32, autocomplete: "username" });
      const [passwordBox, password] = passwordField("Password", "current-password");
      const go = action("Sign in", true, async () => {
        if (!name.value.trim() || !password.value) throw new Error("Your account name and password, please.");
        await afterSignIn(await api.account("login-password", { name: name.value.trim(), password: password.value }));
      });
      const buttons = [go];
      if (api.passkeysSupported()) {
        buttons.push(action("Use a passkey", false, async () => {
          const { challengeId, options } = await api.account("login-options");
          const response = await api.usePasskey(options);
          await afterSignIn(await api.account("login-verify", { challengeId, response }));
        }));
      }
      buttons.push(action("Back", false, async () => showSignedOut()));
      const forgot = make("button", "social-link-button account-forgot", "Forgot your password? Use your recovery code");
      forgot.type = "button";
      forgot.addEventListener("click", showRecover);
      show(title("Sign in"), form(go, nameField, passwordBox, row(...buttons)), forgot);
      name.focus();
    }

    // A new password (signed in): with the current one; a first one, soon after signing in (the helper checks).
    function showPassword() {
      const has = Boolean(accountInfo?.password);
      const parts = [];
      let current = null;
      if (has) {
        const [box, input] = passwordField("Current password", "current-password");
        parts.push(box);
        current = input;
      }
      const [newBox, password] = passwordField(has ? "New password" : "Password", "new-password", "At least 6 characters and a number");
      const hidden = make("input");   // (for password managers: whose password this is)
      Object.assign(hidden, { type: "text", autocomplete: "username", value: accountInfo?.name ?? "", hidden: true, tabIndex: -1 });
      const save = action("Save password", true, async () => {
        checkNew(password.value, accountInfo?.name ?? "");
        const answer = await api.account("password-set", { password: password.value, current: current?.value ?? "" });
        noteAccount({ ...accountInfo, ...answer.account });
        showSignedIn();
        status.textContent = "Password saved. Your other devices were signed out: they sign in with the new one.";
      });
      show(title(has ? "Change your password" : "Add a password"),
        words(has ? "Your other devices are signed out once it's changed." : "Then you can sign in with your name and this password too, on any device."),
        form(save, hidden, ...parts, newBox, row(save, action("Back", false, async () => showSignedIn()))));
      (current ?? password).focus();
    }

    // A new name (signed in): what you sign in with, and what your friends see on your profile. Once a week.
    function showRename() {
      const [nameField, name] = field("New name", "3–20 letters, numbers, - or _", { maxLength: 20, autocomplete: "username", value: accountInfo?.name ?? "" });
      const save = action("Save name", true, async () => {
        const wanted = name.value.trim();
        if (!/^[A-Za-z0-9_-]{3,20}$/.test(wanted)) throw new Error("A name is 3 to 20 letters, numbers, - or _.");
        const was = accountInfo?.name;
        noteAccount({ ...accountInfo, ...(await api.account("rename", { name: wanted })).account });
        if (wanted !== was) unlockSite("rebrand");
        showSignedIn();
        status.textContent = `You're ${wanted} now. Sign in with it from here on (a password manager may need it too).`;
      });
      show(title("Change your name"),
        words("Everyone sees it on your profile, and you sign in with it. Your friends, password, passkeys and recovery code all stay. Links to your profile with your old name stop working. You can change it once a week."),
        form(save, nameField, row(save, action("Back", false, async () => showSignedIn()))));
      name.focus();
      name.select();
    }

    function showRecover() {
      const [nameField, name] = field("Account name", "Your account name", { maxLength: 32 });
      const [codeField, code] = field("Recovery code", "XXXX-XXXX-XXXX-XXXX-XXXX", { maxLength: 40 });
      show(title("Sign in with a recovery code"),
        words("The code works once: you'll get a new one. Then you can set a new password (or add a passkey) in your account."),
        nameField, codeField,
        row(action("Sign in", true, async () => {
          await afterSignIn(await api.account("recover", { name: name.value.trim(), code: code.value }));
        }), action("Back", false, async () => showSignedOut())));
      name.focus();
    }

    function showSignedIn() {
      const info = accountInfo;
      const line = make("p", "account-words");
      line.append("Signed in as ", make("strong", "account-name", info?.name ?? "…"),
        info?.synced ? `. Synced ${when(info.synced)}.` : ". Syncing…");
      if (info) line.append(` ${info.password ? "Password set" : "No password"}, ${info.passkeys} passkey${info.passkeys === 1 ? "" : "s"}.`);
      const remove = action("Delete account", false, async () => {
        if (!remove.dataset.sure) {
          remove.dataset.sure = "1";
          remove.textContent = "Delete it? Click again";
          for (const other of box.querySelectorAll("button")) other.disabled = false;
          return;
        }
        await api.account("delete");
        noteAccount(null);
        // The rarity counted this browser under the account, and that's gone: a new id, and its cheevos again.
        memory.remove(HUNTER_KEY);
        memory.set(SITE_KEY, { ...siteState(), toldFeats: [] });
        reportFeats();
        redraw();
      });
      remove.classList.add("account-danger");
      const view = makeNavLink("button button--small button--primary", hunterTo(myHunter()));
      view.textContent = "View my profile";
      // Everything the account keeps, as a file (worker/accounts.js: export).
      const download = action("Download my data", false, async () => {
        const { export: data } = await api.account("export");
        const file = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
        const link = make("a");
        link.href = URL.createObjectURL(file);
        link.download = `cheevio-${info?.name ?? "account"}-${new Date().toISOString().slice(0, 10)}.json`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(link.href), 60000);
        showSignedIn();
        status.textContent = "Downloaded: everything your account keeps, as a JSON file.";
      });
      // Where it's signed in: each device, when last used, and a sign-out for the others (worker/accounts.js: devices).
      const devices = make("div", "account-devices");
      const devicesTitle = make("h3", "account-subtitle", "Signed in on");
      devices.append(devicesTitle, makeLoading("Loading your devices…"));
      const drawDevices = (list) => {
        const items = make("ul", "account-device-list");
        for (const device of list) {
          const item = make("li", `account-device${device.current ? " is-current" : ""}`);
          const words = make("div", "account-device-words");
          const used = device.current ? "This device" : Date.now() / 1000 - device.seen < 3600 ? "Used in the last hour" : `Last used ${format.ago(device.seen)}`;
          words.append(make("strong", "", device.device), make("span", "", `${used} · signed in ${format.date(device.created)}`));
          item.appendChild(words);
          if (!device.current) {
            const end = make("button", "button button--small", "Sign out");
            end.type = "button";
            end.addEventListener("click", async () => {
              end.disabled = true;
              try { drawDevices((await api.account("device-end", { id: device.id })).devices); } catch (error) {
                end.disabled = false;
                status.textContent = error.message;
                status.classList.add("account-status--error");
              }
            });
            item.appendChild(end);
          }
          items.appendChild(item);
        }
        devices.replaceChildren(devicesTitle, items);
      };
      // The passkeys, each with a Remove (a lost or stolen device's). Asked twice: the first click only changes the button.
      const passkeys = make("div", "account-devices");
      const passkeysTitle = make("h3", "account-subtitle", "Your passkeys");
      const drawPasskeys = (list) => {
        passkeys.hidden = !list.length;
        const items = make("ul", "account-device-list");
        for (const passkey of list) {
          const item = make("li", "account-device");
          const words = make("div", "account-device-words");
          words.append(make("strong", "", passkey.device ? `Made with ${passkey.device}` : "Passkey"),
            make("span", "", `Added ${format.date(passkey.created)} · last used ${format.ago(passkey.used)}`));
          const remove = make("button", "button button--small", "Remove");
          remove.type = "button";
          let sure = false;
          remove.addEventListener("click", async () => {
            if (!sure) { sure = true; remove.textContent = "Really remove?"; return; }
            remove.disabled = true;
            try {
              const answer = await api.account("passkey-remove", { id: passkey.id });
              noteAccount(answer.account ?? accountInfo);
              drawPasskeys(answer.passkeys);
              status.classList.remove("account-status--error");
              status.textContent = "Passkey removed: it can't sign in to your account any more.";
            } catch (error) {
              remove.disabled = false;
              sure = false;
              remove.textContent = "Remove";
              status.textContent = error.message;
              status.classList.add("account-status--error");
            }
          });
          item.append(words, remove);
          items.appendChild(item);
        }
        passkeys.replaceChildren(passkeysTitle, items);
      };
      drawPasskeys([]);
      api.account("passkeys").then((answer) => drawPasskeys(answer.passkeys ?? [])).catch(() => {});
      api.account("devices").then((answer) => drawDevices(answer.devices ?? []))
        .catch(() => devices.replaceChildren(devicesTitle, make("p", "account-words", "Couldn't load your devices. Try again in a minute.")));
      // In groups, each under its own heading: what you came for, sign-in, devices, your data, then leaving.
      const section = (heading, ...parts) => {
        const box = make("div", "account-section");
        box.append(make("h3", "account-subtitle", heading), ...parts);
        return box;
      };
      show(title("Your Cheevio account"), line,
        row(view, action("Sync now", false, async () => { await syncAccount(); redraw(); })),
        section("Sign-in and security", row(
          action("Change name", false, async () => showRename()),
          action(info?.password ? "Change password" : "Add a password", false, async () => showPassword()),
          ...(api.passkeysSupported() ? [action("Add a passkey here", false, async () => {
            const { challengeId, options } = await api.account("passkey-options");
            const response = await api.makePasskey(options);
            const answer = await api.account("passkey-verify", { challengeId, response });
            noteAccount(answer.account ?? accountInfo);
            showSignedIn();
            status.textContent = "Passkey added: this device can sign in with it now.";
          })] : []),
          action("New recovery code", false, async () => showRecovery((await api.account("recovery-new")).recovery, false)))),
        passkeys,
        devices,
        section("Your data", row(download, remove),
          words("Deleting the account deletes what it kept, not what's in this browser.")),
        section("Sign out", row(
          action("Sign out", false, async () => {
            await api.account("logout").catch(() => api.forgetSession());
            noteAccount(null);
            redraw();
          }),
          // On a shared computer: nothing of yours left behind. Synced first, so the account has it all.
          action("Sign out and clear this browser", false, async () => {
            if (!confirm("Sign out and clear your cheevos, ♡, pins, Recent and settings from this browser? Your account keeps them.")) {
              showSignedIn();   // (the box's buttons, back as they were: action() turned them off)
              return;
            }
            await syncAccount();   // (one already under way: let it finish, then sync again from now)
            const syncedBefore = lastSyncAt;
            await syncAccount();
            // (Not synced: clearing would lose what only this browser has. Nothing changes; the box says why.)
            if (lastSyncAt === syncedBefore) throw new Error("Couldn't save to your account just now, so nothing was cleared. Try again in a minute.");
            await api.account("logout").catch(() => api.forgetSession());
            noteAccount(null);
            await clearBrowser();
            location.href = location.pathname;   // the home page, as on a first visit
          })),
          words("Signing out keeps your cheevos in this browser. On a shared computer, sign out and clear it.")));
    }

    if (api.signedIn() && accountInfo && Date.now() - lastSyncAt < 30000) showSignedIn();   // (just synced)
    else if (api.signedIn()) {
      showSignedIn();
      // Who's signed in, and the latest from other devices (the page again if anything came in).
      syncAccount().then((changed) => {
        if (!box.isConnected) return;
        if (!api.signedIn()) return showSignedOut();
        if (changed) redraw(); else showSignedIn();
      });
    } else showSignedOut();
    return box;
  }

  // --- Cheevio profiles (?p=<name>): an account's public page (worker/social.js) ----------------------------

  const SHOWCASE_MAX = 6;
  const featById = new Map(SITE_ACHIEVEMENTS.map((item) => [item[0], item]));

  /** The address of an account's profile: ?p=<name> (or, for "Hunter #42", from when profiles went by number: ?hunter=42). */
  function hunterTo(name, extra = {}) {
    const number = /#(\d+)$/.exec(String(name ?? ""))?.[1];
    return { ...(number ? { hunter: number } : { p: name ?? "" }), ...extra };
  }
  /** Who an account is, as a label: their name. */
  function makeHunter(person, className = "") {
    const name = make("span", `hunter ${className}`.trim(), person?.name ?? "");
    if (person?.name) name.dataset.person = person.name;   // its green dot while they're online (refreshOnlineDots)
    return name;
  }
  /** Your own name ("": signed out). */
  function myHunter() {
    return accountInfo?.name ?? memory.get(ACCOUNT_NAME_KEY) ?? "";
  }

  // A profile banner's colours, picked by its owner (worker/social.js: BANNERS). Dark, so the name and the
  // facts on it stay easy to read. "" (the default): black. [id, name, its two colours, the number's two]
  const BANNERS = [
    ["", "Black", "#161618", "#030304", "#aa0030", "#ff5c86"],
    ["crimson", "Crimson", "#4a0618", "#14040a", "#ff2f63", "#ffb0c4"], ["ember", "Ember", "#4a1d06", "#160904", "#ff6a13", "#ffc48f"],
    ["gold", "Gold", "#3f3006", "#141004", "#e3a008", "#ffe391"], ["forest", "Forest", "#0a3a22", "#04120b", "#1fae5c", "#93f0b8"],
    ["teal", "Teal", "#063a40", "#041316", "#0fb5c4", "#95f1f8"], ["ocean", "Ocean", "#0c2558", "#050b1c", "#3d7dff", "#aecbff"],
    ["violet", "Violet", "#2c1460", "#0c0720", "#8b5cff", "#d0bcff"], ["plum", "Plum", "#47123f", "#140512", "#e04fc4", "#ffb8ef"],
    ["slate", "Slate", "#232c3a", "#0a0d12", "#8195b5", "#dbe5f5"], ["midnight", "Midnight", "#12123a", "#040410", "#6a6cff", "#c0c1ff"],
    ["aurora", "Aurora", "#063a36", "#2a0e4e", "#19d3b0", "#b794ff"], ["dusk", "Dusk", "#4a0d2a", "#3a2408", "#ff4f8b", "#ffb96f"],
    ["rose", "Rose", "#4a1a24", "#16080b", "#ff7a93", "#ffd0da"], ["copper", "Copper", "#3d1f12", "#120806", "#d9774a", "#ffc9ab"],
    ["lime", "Lime", "#25360a", "#0b1104", "#9bd61e", "#e2ff9f"], ["ice", "Ice", "#16384a", "#060f15", "#7fd4ff", "#dcf4ff"],
    ["blood-moon", "Blood moon", "#3a0606", "#0a0202", "#e0261f", "#ff9b8f"], ["toxic", "Toxic", "#123d14", "#2a3304", "#3dff6a", "#e7ff5c"],
    ["sunset", "Sunset", "#4a1a10", "#2a0a2e", "#ff7a3d", "#ff9fe0"], ["steel", "Steel", "#2a2f36", "#0b0c0e", "#a9b3c2", "#f1f4f8"],
    ["sakura", "Sakura", "#3e1a2e", "#120810", "#ff8cc6", "#ffe0f0"], ["deep-sea", "Deep sea", "#04283a", "#01060d", "#1aa0c8", "#9ff0ff"],
    ["mint", "Mint", "#0d3a2e", "#04110d", "#3ee6b0", "#c8ffee"], ["mono", "Mono", "#1d1d1f", "#050506", "#d8d8d8", "#ffffff"],
  ];

  /** Colour a banner with one of BANNERS (black when it's none of them). */
  function paintBanner(banner, id) {
    const found = BANNERS.find(([key]) => key === (id || "")) ?? BANNERS[0];
    banner.classList.add("social-banner--colour");
    banner.style.setProperty("--banner-a", found[2]);   // (our own colours)
    banner.style.setProperty("--banner-b", found[3]);
    banner.style.setProperty("--number-a", found[4]);
    banner.style.setProperty("--number-b", found[5]);
  }

  /** The banner colours to pick from (each as its banner looks, ringed in its number's colour): see it at once, kept with your account. */
  function makeBannerSwatches(banner, profile) {
    const row = make("div", "banner-swatches");
    const status = make("span", "banner-swatches-status");
    const swatch = ([id, label, from, to, accent]) => {
      const button = make("button", `banner-swatch${(profile.banner || "") === id ? " is-current" : ""}`);
      button.type = "button";
      button.title = label;
      button.setAttribute("aria-label", label);
      button.style.setProperty("--banner-a", from);   // (the banner's own colours, ringed in its number's)
      button.style.setProperty("--banner-b", to);
      button.style.setProperty("--ring", accent);
      button.addEventListener("click", async () => {
        const before = profile.banner || "";
        paintBanner(banner, id);
        for (const other of row.querySelectorAll(".banner-swatch")) other.classList.toggle("is-current", other === button);
        status.textContent = "";
        try {
          profile.banner = (await api.account("banner", { id })).banner;
          if (profile.banner !== before) noteBannerChange();
        } catch (error) {
          paintBanner(banner, before);
          status.textContent = error.message;
        }
      });
      return button;
    };
    row.append(...BANNERS.map(swatch), status);
    return row;
  }

  // Our own emojis (assets/emojis/<name>.svg: 15×15 pixel art), written as ":name:".
  const OWN_EMOJIS = ["smile", "grin", "laugh", "lol", "wink", "tongue", "cool", "love", "blush", "cry", "sad", "angry",
    "surprised", "sleepy", "think", "dead", "skull", "party", "zip", "gg", "fire", "trophy", "medal", "diamond", "perfect",
    "levelup", "unlocked", "locked", "gamepad", "hourglass", "broken",
    "sweat", "facepalm", "sus", "ghost", "heart", "crown", "gem", "coin", "dice", "sword", "bug", "popcorn", "coffee", "check", "progress", "f"];
  // The old set's (until 2026-12-16), in what was written before: drawn as the new one nearest (worker/social.js too).
  const OLD_EMOJIS = { rage: "angry", shock: "surprised", champ: "trophy" };
  // Their address with this build's id (index.html's cheevio-build, stamped by the deploy): a changed emoji keeps
  // its file name, and browsers keep files a while, so without it the old one could still show.
  const BUILD_ID = document.querySelector('meta[name="cheevio-build"]')?.content ?? "dev";
  const emojiSrc = (name) => `assets/emojis/${name}.svg${/^\d+$/.test(BUILD_ID) ? `?v=${BUILD_ID}` : ""}`;
  // Emojis on guestbook entries (worker/social.js: COMMENT_EMOJIS), each once per person.
  const COMMENT_EMOJIS = [["gg", "GG"], ["heart", "❤️"], ["fire", "🔥"], ["laugh", "😂"], ["party", "🎉"], ["wow", "😮"],
    ["trophy", "🏆"], ["clap", "👏"], ["thumbsup", "👍"], ["hundred", "💯"], ["skull", "💀"], ["eyes", "👀"], ["sob", "😭"],
    ["sunglasses", "😎"], ["salute", "🫡"], ["rocket", "🚀"],
    ...["gg", "lol", "laugh", "grin", "love", "cool", "surprised", "cry", "angry",
      "sad", "think", "blush", "dead", "skull", "party", "fire",
      "trophy", "medal", "diamond", "perfect", "levelup", "unlocked", "locked", "gamepad", "hourglass", "broken",
      "sleepy", "tongue", "heart", "sweat", "facepalm", "sus", "ghost", "crown", "gem", "coin", "dice", "sword", "bug", "popcorn", "coffee",
      "check", "progress", "f"].map((name) => [`own-${name}`, `:${name}:`])];
  // Emojis to put in what you write.
  const WRITE_EMOJIS = [...OWN_EMOJIS.map((name) => `:${name}:`),
    "😀", "😂", "🤣", "😊", "😍", "😎", "🤔", "😮", "😢", "😭", "😡", "💀", "👀", "👍", "👏", "🙌",
    "🔥", "🎉", "🏆", "🥇", "💯", "⭐", "✨", "❤️", "🎮", "🕹️", "👾", "🤝", "🫡", "😤",
    "😅", "😉", "😇", "🥰", "😜", "🥳", "🤩", "🤯", "😱", "🥶", "😴", "🙄", "😬", "🥲", "😈", "🤡",
    "👻", "🤖", "💪", "🙏", "👋", "🤞", "🫶", "💔", "🚀", "🎯", "👑", "💎", "⚔️", "🎲"];

  /** An element with this text, our own emojis (":name:") drawn as pictures. */
  function makeEmojiText(tag, className, text) {
    const element = make(tag, className);
    // Split on a captured name: every odd part is one.
    String(text ?? "").split(new RegExp(`:(${[...OWN_EMOJIS, ...Object.keys(OLD_EMOJIS)].join("|")}):`)).forEach((part, i) => {
      if (i % 2 === 0) return element.append(part);
      const name = OLD_EMOJIS[part] ?? part;
      const image = make("img", "own-emoji");
      image.src = emojiSrc(name);
      image.alt = image.title = `:${name}:`;
      element.append(image);
    });
    return element;
  }

  /** Fills a picker in two named parts: our own (and "GG"), then the standard ones. makePick draws one item of the list. */
  function fillEmojiPop(pop, list, glyphOf, makePick) {
    const isOwn = (item) => glyphOf(item) === "GG" || OWN_EMOJIS.includes(glyphOf(item).slice(1, -1));
    for (const [title, items] of [["Cheevoticons", list.filter(isOwn)], ["Emojis", list.filter((item) => !isOwn(item))]]) {
      if (items.length) pop.append(make("div", "emoji-pop-title", title), ...items.map(makePick));
    }
  }

  /** A guestbook entry's emojis: one chip per emoji it has (yours lit), and "+" for the rest (signed in). */
  function makeCommentReactions(comment, canReact, action = "comment-react") {
    const row = make("div", "comment-reactions");
    const draw = () => {
      const chips = COMMENT_EMOJIS.filter(([id]) => comment.reactions?.[id]?.count).map(([id, glyph]) => {
        const { count, mine } = comment.reactions[id];
        const chip = make(canReact ? "button" : "span", `comment-reaction${mine ? " is-mine" : ""}${id === "gg" ? " comment-reaction--gg" : ""}`);
        if (canReact) {
          chip.type = "button";
          chip.title = mine ? "Take yours back" : "Add yours";
          chip.addEventListener("click", () => toggle(id, !mine));
        }
        chip.append(makeEmojiText("span", "comment-reaction-glyph", glyph), make("span", "comment-reaction-count", format.number(count)));
        return chip;
      });
      row.replaceChildren(...chips);
      if (!canReact) return;
      const add = make("div", "comment-react-add");
      const open = make("button", "comment-react-open");
      open.type = "button";
      open.setAttribute("aria-label", "React with an emoji");   // (no hover title: it would sit over the picker's heading)
      open.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="12" r="8"/><path d="M8 14.5c1.6 1.6 4.4 1.6 6 0"/><path d="M8.5 9.5h.01M13.5 9.5h.01"/><path d="M20 3v5M17.5 5.5h5"/></svg>';   // our own SVG
      const pop = make("div", "emoji-pop");
      // (Not the old text "GG": the pixel one is there. Entries that have it still show it, and yours can be taken back.)
      fillEmojiPop(pop, COMMENT_EMOJIS.filter(([id]) => id !== "gg"), ([, glyph]) => glyph, ([id, glyph]) => {
        const pick = makeEmojiText("button", `emoji-pick${id === "gg" ? " emoji-pick--gg" : ""}`, glyph);
        pick.type = "button";
        pick.addEventListener("click", () => { add.classList.remove("is-open"); toggle(id, !comment.reactions?.[id]?.mine); });
        return pick;
      });
      // The picker opens below the button, or above it when the window has more room there; either way no taller than
      // that room (it scrolls), so no row of it is ever off-screen.
      const place = () => {
        const box = open.getBoundingClientRect();
        const gap = 12;
        const below = window.innerHeight - box.bottom - gap;
        const above = box.top - gap;
        const up = pop.scrollHeight > below && above > below;
        add.classList.toggle("opens-up", up);
        pop.style.maxHeight = `${Math.max(120, Math.floor(up ? above : below))}px`;
      };
      add.addEventListener("mouseenter", place);
      add.addEventListener("focusin", place);
      open.addEventListener("click", () => { place(); add.classList.toggle("is-open"); });
      add.addEventListener("mouseleave", () => add.classList.remove("is-open"));
      add.append(open, pop);
      row.appendChild(add);
    };
    async function toggle(id, on) {
      const before = comment.reactions ?? {};
      // At once here, then as the helper counts it.
      const now = before[id] ?? { count: 0, mine: false };
      comment.reactions = { ...before, [id]: { count: Math.max(0, now.count + (on ? 1 : -1) * (now.mine === on ? 0 : 1)), mine: on } };
      draw();
      try {
        comment.reactions = noteEarned(await api.account(action, { id: comment.id, emoji: id, on })).reactions ?? {};
      } catch {
        comment.reactions = before;
      }
      draw();
    }
    draw();
    return row;
  }

  /** An emoji button for a text box: a small picker that puts the emoji where the cursor is. */
  function makeEmojiInsert(box) {
    const wrap = make("div", "emoji-insert");
    const open = make("button", "emoji-insert-open");
    open.type = "button";
    open.title = "Add an emoji";
    open.setAttribute("aria-label", "Add an emoji");
    open.textContent = "😊";
    const pop = make("div", "emoji-pop emoji-pop--write");
    fillEmojiPop(pop, WRITE_EMOJIS, (glyph) => glyph, (glyph) => {
      const pick = makeEmojiText("button", "emoji-pick", glyph);
      pick.type = "button";
      pick.addEventListener("click", () => {
        if (box.value.length + glyph.length > box.maxLength) return;
        const start = box.selectionStart ?? box.value.length, end = box.selectionEnd ?? start;
        box.setRangeText(glyph, start, end, "end");
        box.focus();
      });
      return pick;
    });
    open.addEventListener("click", () => wrap.classList.toggle("is-open"));
    wrap.addEventListener("mouseleave", () => wrap.classList.remove("is-open"));
    wrap.append(open, pop);
    return wrap;
  }

  /** Someone in a People list, as a card in their banner's colours. */
  function makePersonTile(person) {
    const item = make("li", "person-tile");
    const strip = make("div", "person-tile-strip");
    paintBanner(strip, person.banner);
    item.appendChild(strip);
    const face = make("span", "person-face");
    face.appendChild(makeAvatar(person, "person-photo"));
    if (person.online?.now) face.appendChild(make("span", "person-dot"));
    const words = make("div", "person-words");
    const name = makePersonLink(person, "person-name");
    name.append(make("span", "comment-number", `#${format.number(person.number)}`));
    const facts = make("p", "person-facts");
    const seen = person.online?.now ? make("span", "is-online", "Online") : person.online?.last ? make("span", "", format.ago(person.online.last)) : null;
    facts.append(make("span", "", counted(person.cheevos ?? 0, "cheevo")), ...(seen ? [seen] : []));
    words.append(name, facts);
    item.append(face, words);
    if (person.followsYou) item.appendChild(make("span", "person-chip", "Follows you"));
    if (!person.self && api.signedIn()) {
      const button = make("button", "button button--small person-follow");
      button.type = "button";
      const draw = () => {
        button.textContent = person.following ? "Following" : person.followsYou ? "Follow back" : "Follow";
        button.classList.toggle("button--primary", !person.following);
        button.setAttribute("aria-pressed", String(Boolean(person.following)));
      };
      draw();
      button.addEventListener("click", async () => {
        button.disabled = true;
        try {
          noteEarned(await api.account(person.following ? "unfollow" : "follow", { name: person.name }));
          person.following = !person.following;
          draw();
        } catch (error) { button.textContent = error.message; }
        button.disabled = false;
      });
      item.appendChild(button);
    } else if (person.self) item.appendChild(make("span", "person-chip person-you", "You"));
    return item;
  }

  /** A link to someone's Cheevio profile. */
  function makePersonLink(person, className = "social-person") {
    const link = makeNavLink(className, hunterTo(person.name));
    link.appendChild(makeHunter(person, "social-person-name"));
    if (person.name) addPersonCard(link, person.name);
    return link;
  }

  // A hunter's card on hover (or keyboard focus) of their name: who they are without opening their profile. Asked
  // once per name per visit (the profile, then their Steam side's Hunt Score and rosettes, if they show it).
  const PERSON_CARD_DELAY = 450;   // ms over a name before the card comes (a pointer passing by asks nothing)
  const personCards = new Map();   // name → the promise of { profile, history } (null: no such hunter)
  let personCard = null;           // the one card element, moved from name to name
  let personCardFor = null;        // the link it's showing for
  let personCardTimer = 0;
  function personCardData(name) {
    const key = name.toLowerCase();
    if (!personCards.has(key)) {
      personCards.set(key, api.account("profile", { name }).then(async ({ profile }) => {
        const steamid = profile.steam?.steamid;
        // (A failure as the header has it, { failed: true }: its Retry shows. The card shows no Steam part for it.)
        if (steamid && !climbs.has(steamid)) climbs.set(steamid, api.history(steamid).catch(() => { climbs.delete(steamid); return { failed: true }; }));
        return { profile, history: steamid ? await climbs.get(steamid) : null };
      }, (error) => {
        if (error.status !== 404) personCards.delete(key);   // (a failure is asked again next time)
        return null;
      }));
    }
    return personCards.get(key);
  }
  function closePersonCard() {
    personCard?.remove();
    personCardFor?.removeAttribute("aria-describedby");
    personCardFor = null;
  }
  function hidePersonCard() {
    clearTimeout(personCardTimer);
    personCardTimer = setTimeout(closePersonCard, 150);   // (time to move onto the card itself)
  }
  function addPersonCard(link, name) {
    const show = () => {
      clearTimeout(personCardTimer);
      if (personCardFor === link) return;
      if (personCardFor) closePersonCard();   // (another name's card: gone now, not when this one's ready)
      personCardTimer = setTimeout(async () => {
        const data = await personCardData(name);
        if (!data || !link.isConnected || !(link.matches(":hover") || link === document.activeElement)) return;
        drawPersonCard(link, data);
      }, PERSON_CARD_DELAY);
    };
    link.addEventListener("pointerenter", (event) => { if (event.pointerType === "mouse") show(); });
    link.addEventListener("pointerleave", hidePersonCard);
    link.addEventListener("focus", () => { if (link.matches(":focus-visible")) show(); });
    link.addEventListener("blur", hidePersonCard);
    link.addEventListener("click", () => { clearTimeout(personCardTimer); closePersonCard(); });
  }
  function drawPersonCard(link, { profile, history }) {
    if (!personCard) {
      personCard = make("div", "person-card");
      personCard.setAttribute("role", "tooltip");
      personCard.id = "person-card";
      personCard.addEventListener("pointerenter", () => clearTimeout(personCardTimer));
      personCard.addEventListener("pointerleave", hidePersonCard);
      // (It's placed on the window: a scroll would leave it behind, so it goes.)
      addEventListener("scroll", () => { if (personCardFor) closePersonCard(); }, { passive: true, capture: true });
    }
    personCardFor = link;
    link.setAttribute("aria-describedby", "person-card");
    const top = make("div", "person-card-top");
    const avatar = profile.steam?.avatar ? makeImage("person-card-avatar", profile.steam.avatar) : make("span", "person-card-avatar person-card-avatar--none");
    const who = make("div", "person-card-who");
    who.append(make("strong", "person-card-name", profile.name));
    const online = profile.online;
    if (online && !online.hidden) {
      who.append(make("span", `person-card-online${online.now ? " is-online" : ""}`,
        online.now ? "Online" : online.last ? `Last online ${format.ago(online.last)}` : "Offline"));
    }
    top.append(avatar, who);
    const facts = make("ul", "person-card-facts");
    const fact = (value, label) => { const item = make("li"); item.append(make("b", "", value), ` ${label}`); facts.appendChild(item); };
    const cheevos = Object.keys(profile.unlocked ?? {}).filter((id) => featById.has(id)).length;
    fact(format.number(cheevos), cheevos === 1 ? "cheevo" : "cheevos");
    if (profile.counts) {
      fact(format.number(profile.counts.followers), profile.counts.followers === 1 ? "follower" : "followers");
      fact(format.number(profile.counts.friends), profile.counts.friends === 1 ? "friend" : "friends");
    }
    personCard.replaceChildren(top, facts);
    // Their Steam side, when they show it: the Hunt Score, their place, and their rosettes.
    if (history?.now) {
      const steam = make("div", "person-card-steam");
      steam.append(make("span", "person-card-score", format.number(history.now.score)), make("span", "score-label", "Hunt Score"),
        make("span", "person-card-rank", `#${format.number(history.now.rank)}`));
      const rosettes = makeMedals(history.medals);
      if (rosettes) steam.appendChild(rosettes);
      personCard.appendChild(steam);
    }
    if (!personCard.isConnected) document.body.appendChild(personCard);
    // Under the name, or over it when there's no room; kept inside the window.
    const at = link.getBoundingClientRect();
    const box = personCard.getBoundingClientRect();
    const below = innerHeight - at.bottom >= box.height + 12 || at.top < box.height + 12;
    personCard.style.top = `${below ? at.bottom + 8 : at.top - box.height - 8}px`;
    personCard.style.left = `${Math.max(8, Math.min(at.left, innerWidth - box.width - 8))}px`;
  }

  /** A profile's online status: "Online", or when they were last here. Yours: a button that hides it, or shows it again. */
  function makeOnlineBadge(online, self) {
    const badge = make(self ? "button" : "span", "social-badge");
    const draw = () => {
      const on = Boolean(online.now);
      badge.className = `social-badge social-badge--online${on ? " is-online" : ""}`;
      badge.replaceChildren(make("i", on ? "online-dot" : "offline-dot"),
        online.hidden ? "Online status hidden" : on ? "Online" : online.last ? `Last online ${format.ago(online.last)}` : "Offline");
      badge.title = self ? (online.hidden ? "Only you see this. Click to show when you're online." : "Everyone sees this on your profile. Click to hide it.")
        : on ? "On Cheevio right now" : online.last ? format.dateTime(online.last) : "";
    };
    if (self) {
      badge.type = "button";
      badge.addEventListener("click", async () => {
        badge.disabled = true;
        try { ({ online } = await api.account("online", { show: Boolean(online.hidden) })); if (online.hidden) unlockSite("ghost-mode"); } catch { /* as it was */ }
        badge.disabled = false;
        draw();
      });
    }
    draw();
    return badge;
  }

  /** What a cheevo shows to this visitor: a hidden one they haven't found themselves stays a secret. */
  function featShown(id) {
    const item = featById.get(id);
    if (!item) return null;
    const [, name, text, hidden, rare] = item;
    const secret = hidden && !siteUnlocked(id);
    return { id, name: secret ? "A hidden cheevo" : name, text: secret ? "Find it yourself to see what it is." : text, secret, rare };
  }

  /** The cheevos an answer from the helper says you've earned (worker/social.js: earned), unlocked. Gives the answer back. */
  function noteEarned(answer) {
    for (const id of answer?.earned ?? []) unlockSite(id);
    return answer;
  }

  /**
   * The GG button on one of `target`'s unlocks. Clickable when signed in, on someone else's profile; signed out, it
   * opens the sign-in popup. `reactions[key]`: its GGs, kept up to date (the same unlock can show on another tab).
   */
  function makeGg(target, item, reactions, key, canReact) {
    const guest = !api.signedIn();
    const wrap = make("span", "gg-split");
    const gg = make("button", "social-gg", "GG");
    gg.type = "button";
    // How many, on its own: opens who they were.
    const who = make("button", "social-gg gg-count");
    who.type = "button";
    who.title = "See who";
    who.setAttribute("aria-haspopup", "dialog");
    who.setAttribute("aria-expanded", "false");
    let { count = 0, mine = false } = reactions[key] ?? {};
    const draw = () => {
      gg.setAttribute("aria-pressed", String(mine));
      gg.title = guest ? "Sign in to say GG" : canReact ? (mine ? "Take back your GG" : "Say GG") : "";
      who.textContent = format.number(count);
      who.hidden = !count;
      who.setAttribute("aria-label", `${format.number(count)} GG: see who`);
      wrap.hidden = !canReact && !guest && !count;
    };
    gg.disabled = !canReact && !guest;
    gg.addEventListener("click", async () => {
      if (!api.signedIn()) return openSignIn();
      gg.disabled = true;
      try { ({ count, mine } = noteEarned(await api.account("react", { name: target, item, on: !mine }))); reactions[key] = { count, mine }; } catch { /* as it was */ }
      gg.disabled = false;
      draw();
    });
    let close = null;
    who.addEventListener("click", async () => {
      if (close) return close();
      const box = make("div", "gg-pop");
      box.setAttribute("role", "dialog");
      box.setAttribute("aria-label", "Who gave a GG");
      box.tabIndex = -1;
      const list = make("ul", "gg-pop-list");
      list.appendChild(showLoading(make("li", "gg-pop-note")));
      box.append(make("h3", "social-card-title", `${format.number(count)} GG`), list);
      close = dropUnder(who, box, () => { close = null; });
      box.focus({ preventScroll: true });
      try {
        const { people } = await api.account("gg-list", { name: target, item });
        list.replaceChildren(...people.map((person) => {
          const row = make("li", "gg-pop-row");
          row.append(makePersonLink(person), make("span", "social-event-when", format.ago(person.at)));
          return row;
        }));
      } catch (error) { list.replaceChildren(make("li", "gg-pop-note", error.message)); }
    });
    draw();
    wrap.append(gg, who);
    return wrap;
  }

  /** One line of activity: a cheevo unlocked or a game perfected, when, and its GGs. */
  function makeActivityRow(entry, { who, steamid = "", reactions, canReact }) {
    const row = make("li", "social-event");
    let what;
    if (entry.item.startsWith("feat:")) {
      const feat = featShown(entry.item.slice(5));
      if (!feat) return null;
      const icon = make("span", `social-event-icon${feat.rare && !feat.secret ? " social-event-icon--rare" : ""}`);
      icon.innerHTML = featIcon(feat.id, feat.secret);   // our own SVG (js/feat-icons.js)
      row.appendChild(icon);
      what = make("span", "social-event-text");
      what.append("Unlocked ", makeGlitchText("strong", "", feat.name));
      what.title = feat.text;
    } else {
      const game = entry.game ?? {};
      const art = make("span", "social-event-art");
      if (game.header) art.appendChild(makeImage("social-event-header", game.header));
      row.appendChild(art);
      what = make("span", "social-event-text");
      // (The game on their Steam profile, on Cheevio.)
      const link = makeNavLink("social-event-game", { u: entry.steamid ?? steamid, app: entry.item.slice(8) });
      link.textContent = game.name || `App ${entry.item.slice(8)}`;
      what.append("Perfected ", link);
    }
    const words = make("div", "social-event-words");
    if (entry.who) words.appendChild(makePersonLink(entry.person ?? { name: entry.who }, "social-person social-person--inline"));
    words.append(what, make("span", "social-event-when", format.ago(entry.at)));
    words.lastChild.title = format.dateTime(entry.at);
    row.append(words, makeGg(entry.who ?? who, entry.item, reactions, entry.who ? `${entry.who}|${entry.item}` : entry.item, canReact));
    return row;
  }

  const FAVORITES = 12;   // favorite games on a profile, at most (worker/social.js: FAVORITES is the same)
  const HUNTS = 4;        // games pinned as "Hunting right now", at most (worker/social.js: HUNTS is the same)
  const HUNT_WANTS = 4;   // achievements picked under one of them, at most (worker/social.js: HUNT_WANTS is the same)
  const PERFECT_PICKS = 7;   // perfect games picked for a profile's wall, at most (worker/social.js: PERFECT_PICKS is the same)
  // The pictures beside some of a profile's card titles: our own SVG.
  const CARD_ICONS = {
    favorites: '<path d="M12 20.5 4.2 12.800a4.900 4.900 0 0 1 0-7 4.900 4.900 0 0 1 7 0l.8.8.8-.8a4.900 4.900 0 0 1 7 7Z"/>',
    showcase: '<path d="M7 4h10v5a5 5 0 0 1-10 0Z"/><path d="M7 5.500H4V7a3 3 0 0 0 3 3M17 5.500h3V7a3 3 0 0 1-3 3M12 14v3.500M8.500 20.500h7M10 17.500h4v3h-4Z"/>',
    help: '<path d="M7.600 13.200V6.300a1.550 1.550 0 0 1 3.100 0v4.900M10.700 10.800V4a1.550 1.550 0 0 1 3.100 0v6.800M13.800 11V5.400a1.550 1.550 0 0 1 3.100 0V12"/><path d="M16.900 9a1.550 1.550 0 0 1 3.100 0v6a6.500 6.500 0 0 1-6.500 6.500c-2.500 0-4.200-.9-5.500-2.800l-3.700-5.200a1.600 1.600 0 0 1 2.500-2l1.800 2.100"/>',
    hunting: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="2.500"/><path d="M12 2v4.500M12 17.500V22M2 12h4.500M17.500 12H22"/>',
    perfects: '<circle cx="12" cy="9" r="6"/><path d="m12 6 .95 1.950 2.150.3-1.550 1.500.37 2.150L12 10.900l-1.920 1 .37-2.150L8.900 8.250l2.150-.3z"/><path d="M8.600 13.900 7 21.500l5-2.600 5 2.600-1.600-7.600"/>',
  };
  // What kind of hunter a profile's Steam numbers say they are (showSocialProfile: makeHunterType): the first that
  // fits. `rare`: their unlocks under 10% of players, of those rated (`rated`); `perfected`: perfect games, of those started.
  const HUNTER_TYPES = [
    { name: "The Completionist", about: "Finishes what they start", fits: (n) => n.perfect >= 10 && n.perfected >= 0.5,
      icon: '<path d="M7 4h10v5a5 5 0 0 1-10 0Z"/><path d="M7 5.500H4V7a3 3 0 0 0 3 3M17 5.500h3V7a3 3 0 0 1-3 3M12 14v3.500M8.500 20.500h7M10 17.500h4v3h-4Z"/>' },
    { name: "The Sniper", about: "Goes after the rare ones", fits: (n) => n.rated >= 50 && n.rare >= 0.35,
      icon: '<circle cx="12" cy="12" r="7.500"/><circle cx="12" cy="12" r="2"/><path d="M12 1.500v5M12 17.500v5M1.500 12h5M17.500 12h5"/>' },
    { name: "The Collector", about: "A library to get lost in", fits: (n) => n.owned >= 1000,
      icon: '<rect x="3" y="4" width="4" height="16" rx="1"/><rect x="9" y="4" width="4" height="16" rx="1"/><path d="m15.300 5.300 3.900-1 4 15.400-3.900 1z"/>' },
    { name: "The Explorer", about: "Always onto the next game", fits: (n) => n.started >= 100 && n.completion < 35,
      icon: '<circle cx="12" cy="12" r="9"/><path d="m15.500 8.500-2 5-5 2 2-5z"/>' },
    { name: "The All-Rounder", about: "Steady across the board", fits: () => true,
      icon: '<path d="M5 21V4M5 4h12l-2.500 4L17 12H5"/>' },
  ];
  // The ones on a profile's tabs.
  const TAB_ICONS = {
    overview: '<rect x="4" y="4" width="7" height="9" rx="1.500"/><rect x="14" y="4" width="6" height="5" rx="1.500"/><rect x="14" y="12" width="6" height="8" rx="1.500"/><rect x="4" y="16" width="7" height="4" rx="1.500"/>',
    activity: '<path d="M3 12h4l3-8 4.500 16 3-8H21"/>',
    cheevos: CARD_ICONS.showcase,
    steam: '<path d="M7.500 7h9a5 5 0 0 1 4.900 4l.7 4.200a2.600 2.600 0 0 1-4.600 2L15.500 15h-7l-2 2.200a2.600 2.600 0 0 1-4.600-2l.7-4.200a5 5 0 0 1 4.900-4Z"/><path d="M8 9.800v2.800M6.600 11.200h2.800M15.500 11.200h.01"/>',
    guestbook: '<path d="M20 5H4v11h4v4l5-4h7Z"/><path d="M8 9h8M8 12h5"/>',
    people: '<circle cx="9" cy="8" r="3.500"/><path d="M2.500 20c.6-3.600 3.200-5.500 6.500-5.500s5.900 1.900 6.500 5.500M16 4.900a3.500 3.500 0 0 1 0 6.200M18.500 15.100c1.700.8 2.700 2.500 3 4.900"/>',
  };
  /** One line of activity between people: someone followed, befriended or wrote to someone else. */
  function makeSocialRow(entry) {
    const row = make("li", "social-event");
    const icon = make("span", "social-event-icon social-event-icon--people");
    icon.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.800" stroke-linecap="round" stroke-linejoin="round">${entry.kind === "comment" ? TAB_ICONS.guestbook : TAB_ICONS.people}</svg>`;
    const whom = makeNavLink("alert-link", hunterTo(entry.whom, entry.kind === "comment" ? { tab: "guestbook" } : {}));
    whom.textContent = entry.kind === "comment" ? `${entry.whom}'s guestbook` : entry.whom;
    const what = make("span", "social-event-text");
    what.append({ follow: "followed ", friend: "became friends with ", comment: "wrote in " }[entry.kind] ?? "", whom);
    const words = make("div", "social-event-words");
    words.append(makePersonLink(entry.who, "social-person social-person--inline"), what, make("span", "social-event-when", format.ago(entry.at)));
    words.lastChild.title = format.dateTime(entry.at);
    if (entry.text) words.appendChild(makeCommentText(entry.text, "alert-quote"));
    row.append(icon, words);
    return row;
  }
  /** A card's title with its picture (one of CARD_ICONS). */
  function makeCardTitle(icon, text) {
    const title = make("h2", "social-card-title social-card-title--icon");
    title.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${CARD_ICONS[icon]}</svg>`;
    title.append(text);
    return title;
  }

  /** A game's picture and name, as a link: its page on their Steam stats (`steamid`, when it's a game loaded there), or the Steam store. */
  function makeGameTile(game, steamid = "") {
    const tile = steamid ? makeNavLink("game-tile", { u: steamid, app: game.appid }) : makeLink("game-tile", `https://store.steampowered.com/app/${game.appid}/`, "");
    const art = make("span", "game-tile-art");
    if (game.header) art.appendChild(makeImage("game-tile-header", game.header));
    tile.replaceChildren(art, make("span", "game-tile-name", game.name || `App ${game.appid}`));
    return tile;
  }

  /** Every game on the Steam account linked to yours: { linked, games: [{ appid, name }] or null (private, or Steam didn't answer) }. Asked once. */
  let myGames = { key: "", answer: null };
  function loadMyGames() {
    const key = `${memory.get(ACCOUNT_NAME_KEY)}|${memory.get(ACCOUNT_STEAM_KEY)}`;
    if (myGames.key === key && myGames.answer) return myGames.answer;
    const answer = api.account("my-games").then((it) => {
      if (!it.games && myGames.answer === answer) myGames.answer = null;   // (asked again next time)
      return it;
    }, (error) => {
      if (myGames.answer === answer) myGames.answer = null;
      throw error;
    });
    myGames = { key, answer };
    return answer;
  }

  /**
   * A box to pick a game: any on your Steam account by name (`recent`, the ones hunted lately, first; not those
   * in `taken`), or any at all by its Steam store link or app ID. onPick(appid) may throw: shown under it.
   */
  function makeGamePicker(recent, onPick, taken = [], only = null) {
    const skip = new Set(taken.map((game) => game.appid));
    const allowed = (appid) => !only || only.has(appid);   // (only: just these games, say your perfect ones; no store links)
    let games = recent.filter((game) => game.name && !skip.has(game.appid) && allowed(game.appid));
    let missing = "Looking through your Steam games…";   // said when nothing matches
    let picking = false;
    const box = make("div", "game-picker");
    const input = make("input", "account-input");
    Object.assign(input, { type: "text", maxLength: 200, spellcheck: false, autocomplete: "off",
      placeholder: "Game name, or Steam store link" });
    input.setAttribute("aria-label", input.placeholder);
    const list = make("div", "game-picker-list");
    const error = make("p", "social-error game-picker-error");
    const pick = async (appid) => {
      picking = true;
      error.textContent = "";
      for (const button of list.children) button.disabled = true;
      try { await onPick(appid); } catch (problem) {
        error.textContent = problem.message;
        for (const button of list.children) button.disabled = false;
      }
      picking = false;
    };
    const draw = () => {
      const text = input.value.trim();
      const appid = Number(/\/app\/(\d{1,9})/.exec(text)?.[1] ?? (/^\d{1,9}$/.test(text) ? text : 0));
      const find = text.toLowerCase();
      const matches = games.filter((game) => game.name.toLowerCase().includes(find));
      // (Names that start with it first.)
      const found = [...matches.filter((game) => game.name.toLowerCase().startsWith(find)), ...matches.filter((game) => !game.name.toLowerCase().startsWith(find))]
        .slice(0, 40).map((game) => [game.appid, game.name]);
      if (appid && allowed(appid) && !found.some(([id]) => id === appid)) found.unshift([appid, games.find((game) => game.appid === appid)?.name ?? `Steam app ${appid}`]);
      list.replaceChildren(...found.map(([id, name]) => {
        const button = make("button", "social-pick-chip", name);
        button.type = "button";
        button.addEventListener("click", () => pick(id));
        return button;
      }));
      if (!found.length) list.appendChild(make("p", "social-empty", missing));
    };
    input.addEventListener("input", draw);
    input.addEventListener("keydown", (event) => {
      if (event.key !== "Enter") return;
      event.preventDefault();
      list.querySelector("button:not(:disabled)")?.click();
    });
    draw();
    loadMyGames().then(({ linked, games: all }) => {
      if (all?.length) {
        const first = new Set(games.map((game) => game.appid));
        games = [...games, ...all.filter((game) => !first.has(game.appid) && !skip.has(game.appid) && allowed(game.appid))];
        input.placeholder = only ? `Search your ${format.number(only.size)} perfect games` : `Search your ${format.number(all.length)} games, or paste a Steam store link`;
        missing = only ? "None of your perfect games has that name." : "No game with that name on your Steam account. Any other: paste its Steam store link.";
      } else missing = linked ? "Couldn't read your Steam games (are your game details private?). Paste the game's Steam store link instead."
        : "Link your Steam profile to pick from your games, or paste a Steam store link.";
    }, () => { missing = "Couldn't read your Steam games right now. Paste the game's Steam store link instead."; })
      .finally(() => { if (!picking) draw(); });
    box.append(input, list, error);
    return box;
  }

  /** A hunter's profile. `rawName`: their name, or "Hunter #42" (their number: old links). */
  async function showSocialProfile(rawName) {
    const name = String(rawName ?? "").trim();
    const whoInAddress = () => { const params = new URLSearchParams(location.search); return params.get("p") ?? params.get("hunter"); };
    const cameFor = whoInAddress();
    const turn = routeTurn;
    setTitle(name || "Profile");
    app.replaceChildren(makeLoading());
    if (!api.enabled) return app.replaceChildren(make("p", "games-empty", "Cheevio's helper isn't set up here."));
    let answer;
    try {
      answer = noteEarned(await api.account("profile", { name }));
    } catch (error) {
      if (turn !== routeTurn) return;   // moved on meanwhile
      const page = make("section", "social");
      page.append(make("h1", "social-missing-title", "No such hunter"),
        make("p", "games-empty", error.status !== 404 ? error.message : /#\d*$/.test(name) ? "Nobody has this number (yet)."
          : "Nobody goes by that name. They may have changed it."));
      return app.replaceChildren(page);
    }
    if (whoInAddress() !== cameFor) return;   // moved on meanwhile
    const { profile, viewer } = answer;
    // (Opened by number, an old link, or by a name in other letters: its name's own address from now on.)
    const params = new URLSearchParams(location.search);
    if (params.has("hunter") || (params.has("p") && params.get("p") !== profile.name)) {
      params.delete("hunter");
      params.delete("p");
      history.replaceState(history.state, "", `?${new URLSearchParams([["p", profile.name], ...params])}`);
    }
    if (profile.steam?.steamid === OWNER_STEAMID) profile.badge = "owner";   // the owner's own Steam profile linked
    setTitle(profile.name);
    const self = Boolean(viewer?.self);
    if (self && profile.favorites?.length >= FAVORITES) unlockSite("top-5");
    if (viewer?.friend === "friends" && profile.online?.now) unlockSite("caught-you");
    const canReact = Boolean(viewer && !self && !viewer.blockedBy);
    const redraw = () => showSocialProfile(profile.name);

    const steam = profile.steam ?? null;
    const library = steam?.library ?? null;
    const totals = library?.totals ?? null;
    const owned = Object.keys(profile.unlocked).filter((id) => featById.has(id));
    const page = make("section", "social");
    const hours = (minutes) => `${format.number(Math.round((minutes || 0) / 60))} h`;
    const card = (title, ...parts) => {
      const box = make("section", "social-card");
      if (title) box.appendChild(make("h2", "social-card-title", title));
      box.append(...parts);
      return box;
    };

    // --- The banner: their name and online status, when they joined and their people, their badges; what you can do at
    // the top right; behind it all their number (the order they joined in), huge and outlined, like on a jersey's back.
    const banner = make("header", "social-banner");
    paintBanner(banner, profile.banner);
    const digits = String(profile.number).length;
    const watermark = make("span", `hunter-watermark${digits === 1 ? " hunter-watermark--one" : ""}`, String(profile.number));
    watermark.setAttribute("aria-hidden", "true");
    // (A lone digit smaller and off the edge, so all of it shows: cropped, a 1 is just two lines.)
    watermark.style.setProperty("--mark", `${[11, 17, 14, 11.5, 9.5][digits - 1] ?? 8}rem`);
    const inner = make("div", "hunter-head");
    const about = make("div", "hunter-about");
    const badges = make("div", "social-badges");   // (under the name and the buttons, the banner's whole width: one line)
    const drawAbout = () => {
      badges.replaceChildren();
      if (steam) {
        const link = makeNavLink("social-badge social-badge--steam", { u: steam.steamid });
        link.append("✓ Steam: ", make("strong", "", steam.name || "profile"));
        link.title = "Verified Steam profile: open its Stats";
        badges.appendChild(link);
      }
      // The Cheevio level (js/xp.js): a mini ring and the level, the parts on hover or tap. Only where
      // their Steam side shows (the worker sends `xp` only then).
      if (profile.xp) {
        const summed = window.cheevio.xp.sum(profile.xp);
        if (summed) {
          const seen = window.cheevio.xp.level(summed.total);
          const badge = make("span", "social-badge xp-badge");
          badge.appendChild(window.cheevio.xp.ring(seen.fraction, 18, 10));
          badge.append("Cheevio level ", make("strong", "", String(seen.level)));
          badge.title = `Cheevio level ${seen.level} · ${format.number(summed.total)} XP`;
          window.cheevio.xp.tip(badge, summed, seen);
          badges.appendChild(badge);
          if (self) noteOwnLevel(profile.xp, profile.name, null);   // (own level: the moment it goes up)
        }
      }
      if (isOgHunter(profile.number)) {
        const og = make("span", "social-badge social-badge--og", "OG Hunter");
        og.title = `One of Cheevio's first ${format.number(OG_LAST)} hunters`;
        badges.appendChild(og);
      }
      if (profile.badge === "vip") {
        const vip = make("span", "social-badge social-badge--vip", "★ Friend of Cheevio");
        vip.title = "A VIP: made with a personal Friend of Cheevio link";
        badges.appendChild(vip);
      }
      if (steam?.country) {
        const where = make("span", "social-badge");
        where.append(makeFlag(steam.country), steam.country);
        badges.appendChild(where);
      }
      if (steam?.level != null) badges.appendChild(make("span", "social-badge", `Level ${steam.level}`));
      if (viewer?.followsYou && !self) badges.appendChild(make("span", "social-badge social-badge--soft", "Follows you"));
      // Under the name, one line: their number ("Hunter #7", the order they joined in), how long they've been hunting
      // here, then their friends, followers and following (each on to its list).
      const meta = make("p", "social-meta");
      const joined = make("span", "", `Hunting since ${new Date(profile.created * 1000).toLocaleDateString(undefined, { month: "short", year: "numeric" })}`);
      joined.title = `On Cheevio since ${format.date(profile.created)}`;
      const peopleLink = (kind, one, many) => {
        const value = profile.counts[kind] ?? 0;
        const button = make("button", "social-number");
        button.type = "button";
        button.append(make("strong", "", format.number(value)), ` ${value === 1 ? one : many}`);
        button.addEventListener("click", () => openTab("people", kind));
        return button;
      };
      const number = make("span", "social-meta-number");
      number.append("Hunter ", make("strong", "", `#${format.number(profile.number)}`));
      number.title = `The ${ordinal(profile.number)} hunter to join Cheevio`;
      meta.append(number, make("span", "social-dot", "·"), joined, make("span", "social-dot", "·"),
        peopleLink("friends", "friend", "friends"), make("span", "social-dot", "·"),
        peopleLink("followers", "follower", "followers"), make("span", "social-dot", "·"), peopleLink("following", "following", "following"));
      // (Their online status right after the name.)
      const nameRow = make("div", "social-name-row");
      nameRow.appendChild(make("h1", "social-name", profile.name));
      if (profile.online) nameRow.appendChild(makeOnlineBadge(profile.online, self));
      about.replaceChildren(nameRow, meta);
      badges.hidden = !badges.childElementCount;
    };
    drawAbout();

    const side = make("div", "hunter-side");
    const actions = make("div", "social-actions");
    const act = (label, primary, run) => {
      const button = make("button", `button button--small${primary ? " button--primary" : ""}`, label);
      button.type = "button";
      button.addEventListener("click", async () => {
        for (const other of actions.querySelectorAll("button")) other.disabled = true;
        try { await run(); redraw(); } catch (error) {
          actions.querySelector(".social-error")?.remove();
          if (error.message) actions.appendChild(make("span", "social-error", error.message));
          for (const other of actions.querySelectorAll("button")) other.disabled = false;
        }
      });
      return button;
    };
    const on = (action) => () => api.account(action, { name: profile.name }).then(noteEarned);
    // What you can do about them comes first.
    if (viewer && !self && !viewer.blockedBy && !viewer.blocked) {
      actions.appendChild(viewer.following ? act("Following ✓", false, on("unfollow")) : act("Follow", true, on("follow")));
      actions.appendChild({
        none: () => act("Add friend", false, on("friend-add")),
        sent: () => act("Request sent · Cancel", false, on("friend-remove")),
        received: () => act("Accept friend request", true, on("friend-add")),
        friends: () => act("Friends ✓", false, async () => {
          if (!confirm(`Remove ${profile.name} from your friends?`)) throw new Error("");
          await on("friend-remove")();
        }),
      }[viewer.friend]());
      if (viewer.friend === "received") actions.appendChild(act("Decline", false, on("friend-remove")));
    } else if (!viewer) {
      const join = makeNavLink("button button--small button--primary", { account: "" });
      join.textContent = "Sign in to follow";
      actions.appendChild(join);
    }
    // (Their Steam stats: the full page, every game. Only for those they show it to: profile.steam is null for the rest.)
    if (steam) {
      const stats = makeNavLink("button button--small social-stats-button", { u: steam.steamid });
      stats.textContent = "Full stats →";
      stats.title = `${steam.name || profile.name}'s Steam stats on Cheevio`;
      actions.appendChild(stats);
    }
    const share = make("button", "button button--small", "Copy link");
    share.type = "button";
    share.addEventListener("click", async () => {
      await navigator.clipboard.writeText(`${location.origin}${location.pathname}?${new URLSearchParams({ p: profile.name })}`).catch(() => {});
      share.textContent = "Copied!";
    });
    actions.appendChild(share);
    if (self) {
      const edit = make("button", "button button--small", "Edit");
      edit.type = "button";
      edit.setAttribute("aria-expanded", "false");
      let panel = null;
      edit.addEventListener("click", () => {
        if (panel) { panel.remove(); panel = null; } else { panel = makeEditPanel(); banner.after(panel); }
        edit.textContent = panel ? "Done" : "Edit";
        edit.setAttribute("aria-expanded", String(Boolean(panel)));
      });
      actions.appendChild(edit);
    } else if (viewer?.blocked) {
      actions.appendChild(act("Unblock", false, on("unblock")));
      actions.lastChild.classList.add("account-danger");
    } else if (viewer && !viewer.blockedBy) {
      // Blocking: rarely needed, so behind "⋯".
      const more = make("button", "button button--small hunter-more", "⋯");
      more.type = "button";
      more.title = "More";
      more.setAttribute("aria-label", "More");
      more.setAttribute("aria-expanded", "false");
      let close = null;
      more.addEventListener("click", () => {
        if (close) return close();
        const block = act("Block this hunter", false, async () => {
          if (!confirm(`Block ${profile.name}? They won't be able to follow you, add you, write on your profile or GG your unlocks, and their comments here go.`)) throw new Error("");
          await on("block")();
        });
        block.classList.add("account-danger");
        const box = make("div", "profile-menu hunter-menu");
        box.appendChild(block);
        block.addEventListener("click", () => close?.());
        close = dropUnder(more, box, () => { close = null; });
        block.focus({ preventScroll: true });
      });
      actions.appendChild(more);
    }
    side.appendChild(actions);
    inner.append(about, side, badges);
    banner.append(watermark, inner);

    /**
     * Your linked (verified) Steam profile on the scoreboards, or left off them (worker/social.js: board-hide). Nothing
     * is lost: it's still counted (score, history, challenge weeks, rosettes), only not shown. One Cheevio took off stays off.
     */
    function makeBoardHide() {
      const box = make("div", "hunter-edit-board");
      const button = make("button", "button button--small", "…");
      button.type = "button";
      button.disabled = true;
      const line = showLoading(make("span", "hunter-edit-status"), "Checking…");
      line.setAttribute("role", "status");
      let hidden = false;
      const draw = (answer) => {
        hidden = Boolean(answer.hidden);
        button.hidden = answer.by === "owner";
        button.textContent = hidden ? "Put me back on it" : "Hide me from it";
        line.textContent = answer.by === "owner" ? "Cheevio took your profile off the scoreboard. Send a message to have it back."
          : hidden ? "You're hidden from the scoreboards and the weekly challenge. You're still counted and keep your rosettes, so you come back right where you'd be. (The boards catch up within a minute.)"
          : "You're on the scoreboard. Only verified profiles like yours can take themselves off.";
      };
      const ask = async (body) => {
        button.disabled = true;
        try {
          const answer = await api.account("board-hide", body);
          draw(answer);
          if (body.hide === true && answer.hidden && answer.by === "self") unlockSite("witness-protection");
        } catch (error) { line.textContent = error.message; }
        button.disabled = false;
      };
      button.addEventListener("click", () => {
        ask({ hide: !hidden });
      });
      ask({});
      box.append(button, line);
      return box;
    }

    /** Yours, behind Edit: your name, banner colour, who sees your full stats, and on to your account. Each kept as you change it. */
    function makeEditPanel() {
      const panel = make("section", "social-card hunter-edit");
      panel.setAttribute("aria-label", "Edit your profile");
      const part = (label, tag, ...content) => {
        const box = make(tag, "hunter-edit-part");
        box.append(make("span", "account-field-label", label), ...content);
        panel.appendChild(box);
      };
      const status = () => { const line = make("span", "hunter-edit-status"); line.setAttribute("role", "status"); return line; };

      // Your name (what you sign in with too): once a week (worker/accounts.js: rename).
      const nameForm = make("form", "hunter-edit-name");
      const nameInput = make("input", "account-input");
      Object.assign(nameInput, { type: "text", maxLength: 20, value: profile.name, autocomplete: "off", spellcheck: false });
      nameInput.setAttribute("aria-label", "Your name");
      const nameSave = make("button", "button button--small", "Save");
      nameSave.type = "submit";
      nameSave.hidden = true;
      const nameStatus = status();
      const again = Number(accountInfo?.renameAfter) || 0;
      if (again * 1000 > Date.now()) {
        nameInput.disabled = true;
        nameStatus.textContent = `You can change it again on ${format.date(again)}.`;
      } else nameStatus.textContent = "Once a week. Links with your old name stop working.";
      nameInput.addEventListener("input", () => { nameSave.hidden = nameInput.value.trim() === profile.name; });
      nameForm.append(nameInput, nameSave);
      nameForm.addEventListener("submit", async (event) => {
        event.preventDefault();
        const wanted = nameInput.value.trim();
        if (!/^[A-Za-z0-9_-]{3,20}$/.test(wanted)) { nameStatus.textContent = "A name is 3 to 20 letters, numbers, - or _."; return; }
        nameSave.disabled = true;
        try {
          const answer = await api.account("rename", { name: wanted });
          noteAccount({ ...accountInfo, ...answer.account });
          unlockSite("rebrand");
          profile.name = answer.account.name;
          const params = new URLSearchParams(location.search);
          params.set("p", profile.name);
          history.replaceState(history.state, "", `?${params}`);
          setTitle(profile.name);
          drawAbout();
          nameInput.value = profile.name;
          nameSave.hidden = true;
          nameStatus.textContent = "Saved. Sign in with it from now on (a password manager may need it too).";
          if (Number(answer.account.renameAfter) * 1000 > Date.now()) nameInput.disabled = true;
        } catch (error) { nameStatus.textContent = error.message; }
        nameSave.disabled = false;
      });
      part("Name", "div", nameForm, nameStatus);

      part("Banner", "div", makeBannerSwatches(banner, profile));

      if (steam) {
        const row = make("div", "hunter-edit-choices");
        const showStatus = status();
        const NOTES = { everyone: "Everyone sees your Steam profile, Hunt Score and games.", friends: "Only your friends see your Steam profile, Hunt Score and games.",
          nobody: "Nobody but you sees your Steam profile, Hunt Score and games." };
        const draw = () => {
          for (const button of row.children) button.setAttribute("aria-pressed", String(button.dataset.who === profile.steamShow));
          showStatus.textContent = NOTES[profile.steamShow] ?? "";
        };
        for (const [who, label] of [["everyone", "Everyone"], ["friends", "Friends"], ["nobody", "Only me"]]) {
          const button = make("button", "social-pick-chip", label);
          button.type = "button";
          button.dataset.who = who;
          button.addEventListener("click", async () => {
            for (const other of row.children) other.disabled = true;
            try { profile.steamShow = (await api.account("steam-show", { who })).steamShow; draw(); } catch (error) { showStatus.textContent = error.message; }
            for (const other of row.children) other.disabled = false;
          });
          row.appendChild(button);
        }
        draw();
        part("Who sees your full stats", "div", row, showStatus);
        part("Scoreboard", "div", makeBoardHide());
      } else {
        part("Full stats", "div", makeMore("Link your Steam profile →", "steam"));
        part("Scoreboard", "div", make("span", "hunter-edit-status", "Link your Steam profile to take it off the scoreboard (or put it back) yourself."));
      }
      const settings = makeNavLink("hunter-edit-account", { account: "" });
      settings.textContent = "Account settings →";
      panel.appendChild(settings);
      return panel;
    }

    // --- The scores: big boxes under the banner, Cheevio's own numbers (Steam's are on the Steam tab).
    const makeScore = (value, label, sub = "", accent = "") => {
      const box = make("div", `social-score${accent ? ` social-score--${accent}` : ""}`);
      box.append(make("strong", "social-score-value", value), make("span", "social-score-label", label));
      if (sub) box.appendChild(make("span", "social-score-sub", sub));
      return box;
    };
    const rares = owned.filter((id) => featById.get(id)[4]).length;
    const ggs = Object.values(profile.reactions ?? {}).reduce((all, { count }) => all + (Number(count) || 0), 0);
    const scores = make("div", "social-scores");
    scores.append(
      makeScore(format.number(owned.length), "Cheevos", `of ${format.number(SITE_ACHIEVEMENTS.length)} · ${Math.floor(owned.length / SITE_ACHIEVEMENTS.length * 100)}%`, "brand"),
      makeScore(format.number(rares), "Rare cheevos", `of ${format.number(SITE_ACHIEVEMENTS.filter((item) => item[4]).length)}`, "gold"),
      makeScore(format.number(ggs), "GGs received", self ? "on your unlocks" : "on their unlocks"));
    if (steam?.score != null) scores.appendChild(makeScore(format.number(steam.score), "Hunt Score", steam.rank ? `${ordinal(steam.rank)} on the scoreboard` : ""));

    // --- The tabs.
    const tabs = make("div", "social-tabs");
    tabs.setAttribute("role", "tablist");
    const panel = make("div", "social-panel");
    // [key, name, how many (when it says)]
    const TABS = [["overview", "Overview"], ...(self ? [["activity", "Activity"]] : []), ["cheevos", "Cheevos"],
      ...(steam || self ? [["steam", "Steam"]] : []), ["guestbook", "Guestbook", profile.commentsTotal ?? profile.comments.length], ["people", "People", profile.counts.followers]];
    function openTab(key, sub) {
      for (const button of tabs.children) button.setAttribute("aria-pressed", String(button.dataset.tab === key));
      // In the address too: a link to this tab, and the same tab after a change or a reload.
      const params = new URLSearchParams(location.search);
      if (key === "overview") params.delete("tab"); else params.set("tab", key);
      history.replaceState(history.state, "", `?${params}`);
      ({ overview: drawOverview, steam: drawSteam, cheevos: drawCheevos, activity: drawActivity, guestbook: drawGuestbook,
        people: () => drawPeople(sub) })[key]();
      if (sub) tabs.scrollIntoView({ behavior: "smooth", block: "start" });
    }
    for (const [key, label, count] of TABS) {
      const button = make("button", "social-tab");
      button.type = "button";
      button.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${TAB_ICONS[key]}</svg>`;
      button.appendChild(make("span", "social-tab-name", label));
      if (count) button.appendChild(make("span", "social-tab-count", format.number(count)));
      button.dataset.tab = key;
      button.addEventListener("click", () => openTab(key));
      tabs.appendChild(button);
    }

    // A game as a row: its art, name, achievements and bar, playtime and its last unlock.
    const gameRow = (game) => {
      const done = game.got >= game.total;
      const share = game.total ? game.got / game.total : 0;
      const row = makeNavLink(`social-game${done ? " social-game--perfect" : ""}`, { u: steam.steamid, app: game.appid });
      const art = make("span", "social-game-art");
      if (game.header) art.appendChild(makeImage("social-game-header", game.header));
      const body = make("span", "social-game-body");
      const top = make("span", "social-game-top");
      top.append(make("span", "social-game-name", game.name || `App ${game.appid}`),
        make("span", "social-game-count", `${format.number(game.got)} / ${format.number(game.total)}`));
      const bar = make("span", "social-game-bar");
      const fill = make("span", "social-game-fill");
      fill.style.width = `${(share * 100).toFixed(1)}%`;
      bar.appendChild(fill);
      const meta = make("span", "social-game-meta");
      meta.append(make("span", "social-game-pct", done ? "★ Perfect" : `${Math.floor(share * 100)}%`));
      if (game.playtime) meta.append(make("span", "", hours(game.playtime)));
      if (game.last) meta.append(make("span", "", `last unlock ${format.ago(game.last)}`));
      body.append(top, bar, meta);
      row.append(art, body);
      return row;
    };

    // Overview: Cheevio's own side of them. (Steam: one small card at the end, the rest on its tab.)
    function drawOverview() {
      const parts = { main: new Map(), side: new Map() };   // each card by its name (worker/social.js: LAYOUT), as far as there is one

      // Main: their latest perfect games (Steam), their favorite games, the showcase, the cheevos they unlocked
      // lately, and the guestbook's latest.
      if (library?.perfects?.length) parts.main.set("perfects", makePerfectWall());
      if (self || profile.hunts?.length) parts.main.set("hunting", makeHunting());
      if (self || profile.favorites?.length) parts.main.set("favorites", makeFavorites());
      if (self || picked.length) parts.main.set("showcase", makeShowcase(true));
      const latest = owned.map((id) => ({ item: `feat:${id}`, at: Number(profile.unlocked[id]) || 0 }))
        .filter((entry) => entry.at > 0).sort((a, b) => b.at - a.at).slice(0, 10);
      const unlocks = card("Latest cheevos", latest.length ? makeEvents(latest) : make("p", "social-empty", "Nothing yet."));
      if (owned.length > latest.length) unlocks.appendChild(makeMore(`All ${format.number(owned.length)} cheevos →`, "cheevos"));
      parts.main.set("latest", unlocks);
      const messages = make("ul", "social-comments");
      for (const comment of sortedComments().slice(0, 3)) messages.appendChild(makeComment(comment));
      parts.main.set("guestbook", card("Guestbook", profile.comments.length ? messages : make("p", "social-empty", "No messages yet."),
        makeMore(canReact && !viewer.blocked ? "Write something →" : "Open the guestbook →", "guestbook")));

      // Side: what kind of hunter they are (Steam), who joined the same week, the friends you have in common, how
      // far they are in each group of cheevos, friends, and Steam in short.
      if (totals) parts.side.set("type", makeHunterType());
      if (profile.neighbours?.count) parts.side.set("neighbours", makeFaces("Joined the same week", profile.neighbours,
        `Class of ${new Date(profile.created * 1000).toLocaleDateString(undefined, { month: "short", year: "numeric" })}`));
      if (profile.mutual?.count) parts.side.set("mutual", makeFaces(`${format.number(profile.mutual.count)} ${profile.mutual.count === 1 ? "friend" : "friends"} in common`, profile.mutual));
      else if (self) {
        // (Yours only while customizing: visitors see it, you never do, and you can still move or hide it.)
        const mutual = card("Friends in common", make("p", "social-empty", "Signed-in visitors see the friends they have in common with you here."));
        mutual.dataset.editOnly = "true";
        parts.side.set("mutual", mutual);
      }
      const groups = make("ul", "social-groups");
      const has = new Set(owned);
      for (const [name, ids] of FEAT_GROUPS) {
        const all = ids.filter((id) => featById.has(id));
        const done = all.filter((id) => has.has(id)).length;
        const row = make("li", `social-group${done === all.length ? " social-group--done" : ""}`);
        row.append(make("span", "social-group-name", name), make("span", "social-group-count", `${done} / ${all.length}`),
          makeProgressBar(done / all.length * 100, "social-group-bar", done === all.length));
        groups.appendChild(row);
      }
      if (profile.help && (self || profile.help.length)) parts.side.set("help", makeHelp());
      parts.side.set("progress", card("Cheevo progress", groups));
      if (profile.counts.friends) {
        const faces = make("div", "social-faces");
        faces.appendChild(makeLoading());
        const box = card(`Friends · ${format.number(profile.counts.friends)}`, faces);
        parts.side.set("friends", box);
        api.account("people", { name: profile.name, kind: "friends" }).then(({ people: list }) => {
          faces.replaceChildren(...list.slice(0, 12).map(makeFace));
        }).catch(() => box.remove());
      }
      if (steam) {
        const facts = make("ul", "social-legend");
        for (const [label, value] of totals ? [["Achievements", totals.achievements], ["Perfect games", totals.perfect]] : []) {
          const item = make("li", "social-legend-item");
          item.append(make("span", "", label), make("strong", "", format.number(value)));
          facts.appendChild(item);
        }
        parts.side.set("steam", card("Steam", ...(totals ? [facts] : []), makeMore("Games and library →", "steam")));
      } else if (self) {
        parts.side.set("steam", card("Steam", make("p", "social-empty", "Link your Steam profile to show your Hunt Score and games too."), makeMore("Link Steam →", "steam")));
      }
      panel.replaceChildren(...arrangeOverview(parts));
    }

    /**
     * The Overview's cards as their owner arranged them (profile.layout: { main, side, off }); yours with Customize:
     * every card then has buttons to move it up or down its column, or hide it. Kept as you go.
     */
    function arrangeOverview(parts) {
      const usual = { main: ["perfects", "hunting", "favorites", "showcase", "latest", "guestbook"],
        side: ["type", "neighbours", "mutual", "help", "progress", "friends", "steam"], off: [] };
      const names = { perfects: "Perfect games", hunting: "Hunting right now", favorites: "Favorite games", showcase: "Cheevo showcase",
        latest: "Latest cheevos", guestbook: "Guestbook", type: "Hunter type", neighbours: "Joined the same week", mutual: "Friends in common",
        help: "Needs help with", progress: "Cheevo progress", friends: "Friends", steam: "Steam" };
      const copy = (from) => ({ main: [...from.main], side: [...from.side], off: [...from.off] });
      let layout = copy(profile.layout ?? usual);
      let editing = false;
      const grid = make("div", "social-overview");
      const columns = { main: make("div", "social-main"), side: make("aside", "social-side") };
      grid.append(columns.main, columns.side);
      const bar = make("div", "overview-bar");
      const hint = make("p", "overview-hint");
      hint.setAttribute("role", "status");
      const reset = make("button", "button button--small", "Reset");
      const edit = make("button", "button button--small", "Customize");
      reset.type = edit.type = "button";
      // Sent one after the other, so the last one stays.
      let saving = Promise.resolve(), timer = 0;
      const save = () => {
        profile.layout = copy(layout);
        clearTimeout(timer);
        timer = setTimeout(() => {
          const now = copy(layout);
          saving = saving.then(() => api.account("layout", now)).then(() => { hint.textContent = "Saved. Visitors see it like this."; unlockSite("just-right"); },
            (error) => { hint.textContent = `Couldn't save it: ${error.message}`; });
        }, 500);
      };
      const draw = () => {
        for (const column of ["main", "side"]) {
          const there = layout[column].filter((id) => parts[column].has(id) && (editing || (!layout.off.includes(id) && !parts[column].get(id).dataset.editOnly)));
          columns[column].replaceChildren(...there.map((id, i) => {
            const box = parts[column].get(id);
            box.inert = editing;
            if (!editing) return box;
            const off = layout.off.includes(id);
            const part = make("div", `overview-part${off ? " is-off" : ""}`);
            const tools = make("div", "overview-tools");
            const tool = (what, label, path, run, disabled) => {
              const button = make("button", "overview-tool");
              button.type = "button";
              button.disabled = disabled;
              button.dataset.tool = `${id} ${what}`;
              button.title = label;
              button.setAttribute("aria-label", `${label}: ${names[id]}`);
              button.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${path}</svg>`;   // our own SVG
              button.addEventListener("click", () => {
                run();
                save();
                draw();
                const again = grid.querySelector(`[data-tool="${id} ${what}"]`);   // (the keyboard stays where it was)
                (again?.disabled ? again.parentElement.querySelector("button:not(:disabled)") : again)?.focus();
              });
              tools.appendChild(button);
            };
            const swap = (other) => () => {
              const list = layout[column], x = list.indexOf(id), y = list.indexOf(other);
              [list[x], list[y]] = [list[y], list[x]];
            };
            tool("up", "Move up", '<path d="M12 19V5M6 11l6-6 6 6"/>', swap(there[i - 1]), i === 0);
            tool("down", "Move down", '<path d="M12 5v14M6 13l6 6 6-6"/>', swap(there[i + 1]), i === there.length - 1);
            tool("eye", off ? "Show" : "Hide", `<path d="M2.500 12S6 5.500 12 5.500 21.500 12 21.500 12 18 18.500 12 18.500 2.500 12 2.500 12z"/><circle cx="12" cy="12" r="3"/>${off ? '<path d="M4 4l16 16"/>' : ""}`,
              () => { layout.off = off ? layout.off.filter((other) => other !== id) : [...layout.off, id]; }, false);
            part.append(box, tools);
            return part;
          }));
        }
        edit.textContent = editing ? "Done" : "Customize";
        edit.classList.toggle("button--primary", editing);
        reset.hidden = hint.hidden = !editing;
      };
      edit.addEventListener("click", () => { editing = !editing; hint.textContent = "Arrows move a card, the eye hides it from your Overview."; draw(); });
      reset.addEventListener("click", () => { layout = copy(usual); save(); draw(); });
      draw();
      if (!self) return [grid];
      bar.append(hint, reset, edit);
      return [bar, grid];
    }

    /** A card's last line: on to another tab. */
    function makeMore(label, tab) {
      const more = make("button", "social-more", label);
      more.type = "button";
      more.addEventListener("click", () => { openTab(tab); tabs.scrollIntoView({ behavior: "smooth", block: "nearest" }); });
      return more;
    }

    /** Unlocks or perfect games as a list, each with its GGs. */
    function makeEvents(entries) {
      const events = make("ul", "social-events");
      for (const entry of entries) {
        const row = makeActivityRow(entry, { who: profile.name, steamid: steam?.steamid, reactions: profile.reactions, canReact });
        if (row) events.appendChild(row);
      }
      return events;
    }

    // Steam: their numbers, their library at a glance, the latest perfect games, and the games hunted lately (sorted as you like).
    function drawSteam(sort = "recent") {
      if (!steam) return panel.replaceChildren(makeSteamLink(redraw));   // (yours, none linked yet)
      const blocks = [];
      if (totals) {
        const numbers = make("div", "social-scores");
        numbers.append(makeScore(format.number(totals.achievements), "Achievements", `in ${counted(totals.started, "game")}`),
          makeScore(format.number(totals.perfect), totals.perfect === 1 ? "Perfect game" : "Perfect games", totals.started ? `${Math.round(totals.perfect / totals.started * 100)}% of games started` : "", "gold"));
        if (totals.completion != null) numbers.appendChild(makeScore(`${totals.completion}%`, "Avg. completion", "of games started"));
        if (totals.playtime) numbers.appendChild(makeScore(hours(totals.playtime), "Playtime", `${counted(totals.owned, "game")} owned`));
        blocks.push(numbers);
      }
      // Always there: until Cheevio has loaded their Steam library, an empty bar and how to fill it.
      const untouched = totals ? Math.max(0, totals.owned - totals.started) : 0;
      const parts = [["perfect", totals?.perfect ?? 0, "Perfect"], ["started", totals ? totals.started - totals.perfect : 0, "In progress"], ["untouched", untouched, "Not started"]];
      const sum = parts.reduce((all, [, n]) => all + n, 0) || 1;
      const stack = make("div", "social-stack");
      const legend = make("ul", "social-legend");
      for (const [key, n, label] of parts) {
        const piece = make("span", `social-stack-part social-stack-part--${key}`);
        piece.style.width = `${(n / sum * 100).toFixed(2)}%`;
        stack.appendChild(piece);
        const item = make("li", `social-legend-item social-legend-item--${key}`);
        item.append(make("span", "social-legend-dot"), make("span", "", label), make("strong", "", totals ? format.number(n) : "–"));
        legend.appendChild(item);
      }
      const box = card("Library", stack, legend);
      if (!totals) {
        stack.classList.add("social-stack--empty");
        const note = make("p", "social-stack-note");
        note.append(self ? "Open your Steam stats once to fill this in. " : "Fills in once their Steam stats are opened on Cheevio. ");
        const open = makeNavLink("social-stack-link", { u: steam.steamid });
        open.textContent = self ? "Open my stats →" : "Open their stats →";
        note.appendChild(open);
        box.appendChild(note);
      }
      blocks.push(box);
      if (steam.perfects?.length) {
        blocks.push(card("Latest perfect games", makeEvents(steam.perfects.map((game) => ({ item: `perfect:${game.appid}`, at: game.at, game })))));
      }
      if (library?.games?.length) {
        const switcher = make("div", "feats-sort");
        for (const [key, label] of [["recent", "Recent"], ["completion", "Completion"], ["name", "A–Z"]]) {
          const button = make("button", "feats-sort-button", label);
          button.type = "button";
          button.setAttribute("aria-pressed", String(key === sort));
          button.addEventListener("click", () => drawSteam(key));
          switcher.appendChild(button);
        }
        const games = [...library.games].sort({
          recent: (a, b) => b.last - a.last,
          completion: (a, b) => b.got / b.total - a.got / a.total || b.got - a.got,
          name: (a, b) => String(a.name).localeCompare(String(b.name)),
        }[sort]);
        const list = make("div", "social-games");
        for (const game of games) list.appendChild(gameRow(game));
        blocks.push(card("Recently hunted", switcher, list, make("p", "social-note", totals.started > games.length
          ? `The ${format.number(games.length)} games hunted most recently, of ${format.number(totals.started)} with an unlock. As Cheevio last loaded the profile.`
          : "As Cheevio last loaded the profile.")));
      }
      if (self) {
        const unlink = make("button", "social-link-button", "Unlink Steam profile");
        unlink.type = "button";
        unlink.addEventListener("click", async () => { await api.account("steam-unlink").catch(() => {}); redraw(); });
        blocks.push(unlink);
      }
      const page = make("div", "social-main");
      page.append(...blocks);
      panel.replaceChildren(page);
    }

    // The showcase (picked cheevos), yours with Edit: on the overview and the Cheevos tab.
    const picked = profile.showcase.filter((id) => profile.unlocked[id] && featById.has(id));
    function makeShowcase(editable) {
      const box = card("");
      box.classList.add("social-showcase");
      const draw = () => {
        box.replaceChildren(makeCardTitle("showcase", "Cheevo showcase"));
        if (!picked.length) box.appendChild(make("p", "social-empty", self ? `Pick up to ${SHOWCASE_MAX} cheevos to show off.` : "Nothing picked yet."));
        else {
          const grid = make("ul", "social-showcase-grid");
          for (const id of picked) {
            const feat = featShown(id);
            const item = make("li", `social-feat${feat.rare && !feat.secret ? " social-feat--rare" : ""}`);
            const icon = make("span", "social-feat-icon");
            icon.innerHTML = featIcon(id, feat.secret);   // our own SVG
            item.append(icon, makeGlitchText("strong", "social-feat-name", feat.name), make("span", "social-feat-text", feat.text));
            grid.appendChild(item);
          }
          box.appendChild(grid);
        }
        if (editable && self) {
          const edit = make("button", "button button--small", "Edit showcase");
          edit.type = "button";
          edit.addEventListener("click", editShowcase);
          box.appendChild(edit);
        }
      };
      function editShowcase() {
        const chosen = new Set(picked);
        box.replaceChildren(makeCardTitle("showcase", `Cheevo showcase: pick up to ${SHOWCASE_MAX}, in the order to show them`));
        const grid = make("div", "social-pick");
        const mineIds = SITE_ACHIEVEMENTS.map(([id]) => id).filter((id) => siteUnlocked(id));
        if (!mineIds.length) grid.appendChild(make("p", "social-empty", "Unlock some cheevos first."));
        for (const id of mineIds) {
          const chip = make("button", "social-pick-chip", featById.get(id)[1]);
          chip.type = "button";
          chip.setAttribute("aria-pressed", String(chosen.has(id)));
          chip.addEventListener("click", () => {
            if (chosen.has(id)) chosen.delete(id); else if (chosen.size < SHOWCASE_MAX) chosen.add(id);
            chip.setAttribute("aria-pressed", String(chosen.has(id)));
          });
          grid.appendChild(chip);
        }
        const save = make("button", "button button--small button--primary", "Save showcase");
        save.type = "button";
        save.addEventListener("click", async () => {
          save.disabled = true;
          buttons.querySelector(".social-error")?.remove();
          try {
            const { showcase: saved } = await api.account("showcase", { ids: [...chosen].filter((id) => mineIds.includes(id)) });   // (a Set keeps the order picked)
            if ((saved?.length ?? 0) >= SHOWCASE_MAX) unlockSite("trophy-cabinet");
          } catch (error) {
            save.disabled = false;
            buttons.appendChild(make("span", "social-error", error.message || "Couldn't save it. Try again."));
            return;
          }
          syncSoon();
          redraw();
        });
        const cancel = make("button", "button button--small", "Cancel");
        cancel.type = "button";
        cancel.addEventListener("click", draw);
        const buttons = make("div", "account-actions");
        buttons.append(save, cancel);
        box.append(grid, buttons);
      }
      draw();
      return box;
    }

    // Cheevos: the showcase (yours with Edit), then every cheevo they have, newest first, each with its GGs.
    function drawCheevos() {
      const grid = make("ul", "social-showcase-grid social-showcase-grid--all");
      for (const id of [...owned].sort((a, b) => (profile.unlocked[b] || 0) - (profile.unlocked[a] || 0))) {
        const feat = featShown(id);
        const item = make("li", `social-feat${feat.rare && !feat.secret ? " social-feat--rare" : ""}`);
        const icon = make("span", "social-feat-icon");
        icon.innerHTML = featIcon(id, feat.secret);   // our own SVG
        item.append(icon, makeGlitchText("strong", "social-feat-name", feat.name), make("span", "social-feat-text", feat.text));
        item.classList.add("social-feat--gg");
        item.appendChild(makeGg(profile.name, `feat:${id}`, profile.reactions, `feat:${id}`, canReact));
        if (profile.unlocked[id]) item.title = `Unlocked ${format.date(profile.unlocked[id])}`;
        grid.appendChild(item);
      }
      panel.replaceChildren(makeShowcase(true),
        card(`Every cheevo · ${format.number(owned.length)} of ${format.number(SITE_ACHIEVEMENTS.length)}`,
          owned.length ? grid : make("p", "social-empty", "None yet.")));
    }

    // Their games: a link to Cheevio's own page for the ones loaded there, to the Steam store for the rest.
    // (library.games: only the ones hunted lately; library.known: the older ones among the games shown here.)
    const isLoaded = (game) => Boolean(library && (game.total > 0 || library.known?.includes(game.appid) || library.games?.some((other) => other.appid === game.appid)));
    const tileFor = (game) => makeGameTile(game, isLoaded(game) ? steam.steamid : "");
    /** A small "take out" button on a game of yours. */
    const makeTakeOut = (game, action, done) => {
      const button = make("button", "social-link-button", "Remove");
      button.type = "button";
      button.setAttribute("aria-label", `Remove ${game.name}`);
      button.addEventListener("click", async () => {
        button.disabled = true;
        try { done(await api.account(action, { appid: game.appid })); } catch (error) {
          button.disabled = false;
          button.textContent = "Try again";
          button.title = error.message;
        }
      });
      return button;
    };

    /** A hunter as a small chip: their name. */
    function makeFace(person) {
      const link = makeNavLink("social-face", hunterTo(person.name));
      link.textContent = person.name;
      link.dataset.person = person.name;
      return link;
    }
    /** A card of hunters' chips ({ count, list }), "+N" for the ones not shown, and a note under them. */
    function makeFaces(title, { count, list }, note = "") {
      const faces = make("div", "social-faces");
      faces.append(...list.map(makeFace));
      if (count > list.length) faces.appendChild(make("span", "social-face social-face--more", `+${format.number(count - list.length)}`));
      return card(title, faces, ...(note ? [make("p", "social-note", note)] : []));
    }

    /**
     * Their perfect games, as a wall of tiles: the latest, the oldest, or ones they picked (library.perfectsMode;
     * worker/social.js: perfects-show); past the wall, the rest on their Steam stats. Yours: Edit to choose which.
     */
    function makePerfectWall() {
      const box = card("");
      box.classList.add("social-card--perfects");
      let editing = false;
      let mode = library.perfectsMode ?? "recent";
      let games = library.perfects ?? [];
      const hint = make("p", "social-error perfect-wall-error");
      // Saved one after the other, so the last choice stays. A new order ("recent", "oldest"): its games from the profile again.
      let saving = Promise.resolve();
      const save = (appids = []) => {
        hint.textContent = "";
        const asked = { mode, appids };
        saving = saving.then(() => api.account("perfects-show", asked)).then(async () => {
          if (asked.mode === "chosen") return;
          const answer = await api.account("profile", { name: profile.name });
          if (mode !== asked.mode) return;   // changed again meanwhile
          games = answer?.profile?.steam?.library?.perfects ?? games;
          draw();
        }).catch((error) => { hint.textContent = `Couldn't save it: ${error.message}`; });
      };
      const draw = () => {
        const all = Math.max(totals.perfect, games.length);
        const chosen = mode === "chosen";
        const shown = !chosen && all > games.length ? games.slice(0, -1) : games;   // (the last place for "+N more")
        const grid = make("div", "game-tiles perfect-wall");
        for (const game of shown) {
          const tile = makeGameTile(game, steam.steamid);
          if (game.at) tile.title = `Perfect since ${format.date(game.at)}`;
          if (!(editing && chosen)) { grid.appendChild(tile); continue; }
          const cell = make("div", "game-tile-cell");
          const remove = make("button", "social-link-button", "Remove");
          remove.type = "button";
          remove.setAttribute("aria-label", `Remove ${game.name}`);
          remove.addEventListener("click", () => { games = games.filter((other) => other.appid !== game.appid); save(games.map((it) => it.appid)); draw(); });
          cell.append(tile, remove);
          grid.appendChild(cell);
        }
        if (all > shown.length && !editing) {
          const more = makeNavLink("perfect-wall-more", { u: steam.steamid });
          more.textContent = `+${format.number(all - shown.length)} more`;
          more.title = `All ${self ? "your" : "their"} games, on ${self ? "your" : "their"} Steam stats`;
          grid.appendChild(more);
        }
        const title = makeCardTitle("perfects", "Perfect games");
        title.appendChild(make("span", "social-card-count", format.number(all)));
        const head = make("div", "social-card-head");
        head.appendChild(title);
        if (self) {
          const edit = make("button", "button button--small", editing ? "Done" : "Edit");
          edit.type = "button";
          edit.addEventListener("click", () => { editing = !editing; draw(); });
          head.appendChild(edit);
        }
        const parts = [head];
        if (editing) {
          const choices = make("div", "segmented perfect-wall-modes");
          for (const [id, label] of [["recent", "Most recent"], ["oldest", "Oldest"], ["chosen", "Pick my own"]]) {
            const button = make("button", "segmented-button", label);
            button.type = "button";
            button.setAttribute("aria-pressed", String(mode === id));
            button.addEventListener("click", () => {
              if (mode === id) return;
              mode = id;
              // Picking starts from what's on the wall now (at most PERFECT_PICKS); the others: their games come with the save.
              if (id === "chosen") games = games.slice(0, PERFECT_PICKS);
              save(id === "chosen" ? games.map((game) => game.appid) : []);
              draw();
            });
            choices.appendChild(button);
          }
          parts.push(choices);
        }
        parts.push(games.length ? grid : make("p", "social-empty", `Pick up to ${PERFECT_PICKS} of your perfect games.`));
        if (editing && chosen && games.length < PERFECT_PICKS) {
          const mine = new Set(library.perfectIds ?? games.map((game) => game.appid));
          parts.push(makeGamePicker(library.games ?? [], async (appid) => {
            const known = [...(library.games ?? []), ...games].find((game) => game.appid === appid);
            const name = known?.name ?? (await loadMyGames().catch(() => null))?.games?.find((game) => game.appid === appid)?.name ?? "";
            games = [...games, { appid, name, header: known?.header || headerImage(appid) }];
            save(games.map((game) => game.appid));
            draw();
          }, games, mine));
        }
        parts.push(hint);
        box.replaceChildren(...parts);
      };
      draw();
      return box;
    }

    /**
     * The achievements under a pinned game: the ones they picked (a tick on those they have), or else the next ones
     * (the most common they don't have), "+N" for the rest. Their icons, ringed in their rarity's colour.
     */
    function makeHuntCheevos(game) {
      const row = make("div", "hunting-cheevos");
      for (const cheevo of game.cheevos) {
        const level = cheevo.percent != null ? rarity(Number(cheevo.percent))?.id ?? "common" : "common";
        const item = make("span", `hunting-cheevo${cheevo.achieved ? " is-got" : ""}`);
        item.style.setProperty("--ring", `var(--${level})`);
        if (cheevo.icon) item.appendChild(makeImage("hunting-cheevo-icon", cheevo.icon, ""));
        const share = cheevo.percent != null ? ` · ${cheevo.percent < 10 ? Number(cheevo.percent).toFixed(1) : Math.round(cheevo.percent)}% of players` : "";
        item.title = `${cheevo.name}${share}${cheevo.achieved ? " · unlocked" : ""}`;
        item.setAttribute("role", "img");
        item.setAttribute("aria-label", item.title);
        row.appendChild(item);
      }
      const rest = !game.picked && game.left > game.cheevos.length ? game.left - game.cheevos.length : 0;
      if (rest) row.appendChild(make("span", "hunting-cheevos-more", `+${format.number(rest)}`));
      return row;
    }

    /** "Hunting right now": up to HUNTS games they pinned, each with how far they are in it (as Cheevio last loaded it). */
    function makeHunting() {
      const box = card("");
      box.classList.add("social-card--hunting");
      let editing = false;
      let picking = 0;   // the game whose achievements are being picked
      const draw = () => {
        const games = profile.hunts ?? [];
        const grid = make("div", "game-tiles hunting-tiles");
        for (const game of games) {
          const cell = make("div", "game-tile-cell");
          cell.appendChild(tileFor(game));
          if (game.total > 0) {
            const share = Math.min(1, game.got / game.total);
            const bar = make("span", "hunting-bar");
            const fill = make("i");
            fill.style.width = `${(share * 100).toFixed(1)}%`;
            bar.appendChild(fill);
            const meta = make("span", "hunting-meta");
            meta.append(make("span", "", `${format.number(game.got)} / ${format.number(game.total)}`), make("strong", "", `${Math.floor(share * 100)}%`));
            cell.append(bar, meta);
          }
          if (game.cheevos?.length) cell.appendChild(makeHuntCheevos(game));
          if (editing) {
            const actions = make("div", "hunting-edit");
            const pick = make("button", "social-link-button", game.picked ? "Change achievements" : "Pick achievements");
            pick.type = "button";
            pick.addEventListener("click", () => { picking = picking === game.appid ? 0 : game.appid; draw(); });
            actions.append(pick, makeTakeOut(game, "hunt-remove", (answer) => { profile.hunts = answer.hunts; picking = 0; draw(); }));
            cell.appendChild(actions);
          }
          grid.appendChild(cell);
        }
        const head = make("div", "social-card-head");
        head.appendChild(makeCardTitle("hunting", "Hunting right now"));
        if (self) {
          const edit = make("button", "button button--small", editing ? "Done" : games.length ? "Edit" : "Pin games");
          edit.type = "button";
          edit.addEventListener("click", () => { editing = !editing; picking = 0; draw(); });
          head.appendChild(edit);
        }
        box.replaceChildren(head, games.length ? grid : make("p", "social-empty", `Pin up to ${HUNTS} games you're going for right now.`));
        // Picking the achievements under one of them (none: the next ones, as Cheevio picks them).
        const chosen = editing && games.find((game) => game.appid === picking);
        if (chosen) {
          box.appendChild(makeWantPicker({ appid: chosen.appid, name: chosen.name, ids: (chosen.wants ?? []).map((want) => want.id) }, async () => {
            // (Shown as the profile shows them: whether you have each, or the next ones again.)
            const answer = await api.account("profile", { name: profile.name }).catch(() => null);
            if (answer?.profile?.hunts) profile.hunts = answer.profile.hunts;
            picking = 0;
            draw();
          }, () => { picking = 0; draw(); }, { max: HUNT_WANTS, action: "hunt-wants", note: false, send: "Save",
            none: "None picked: the next ones show by themselves.", take: (answer) => answer }));
          return;
        }
        if (self && editing && games.length < HUNTS) {
          box.appendChild(makeGamePicker(library?.games?.filter((game) => game.got < game.total) ?? [], async (appid) => {
            const answer = await api.account("hunt-add", { appid });
            profile.hunts = answer.hunts;
            // (Its progress and achievements, as the profile shows them: asked again; failing that, just the game.)
            const fresh = await api.account("profile", { name: profile.name }).catch(() => null);
            if (fresh?.profile?.hunts) profile.hunts = fresh.profile.hunts;
            draw();
          }, games));
        }
      };
      draw();
      return box;
    }

    /** What kind of hunter their Steam numbers say they are (HUNTER_TYPES), and the three numbers it goes by. */
    function makeHunterType() {
      const rated = library.rarity?.got ?? 0;
      const numbers = { ...totals, completion: totals.completion ?? 0, rated, perfected: totals.started ? totals.perfect / totals.started : 0,
        rare: rated ? (library.rarity.rare ?? 0) / rated : 0 };
      const type = HUNTER_TYPES.find((each) => each.fits(numbers));
      const head = make("div", "hunter-type");
      const icon = make("span", "hunter-type-icon");
      icon.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${type.icon}</svg>`;   // our own SVG
      const words = make("div", "hunter-type-words");
      words.append(make("strong", "hunter-type-name", type.name), make("span", "hunter-type-about", type.about));
      head.append(icon, words);
      const bars = make("ul", "hunter-type-bars");
      const bar = (label, share, about) => {
        const item = make("li", "hunter-type-bar");
        item.title = about;
        const top = make("span", "hunter-type-bar-top");
        top.append(make("span", "", label), make("strong", "", `${Math.round(share * 100)}%`));
        const track = make("span", "hunter-type-track");
        const fill = make("span", "hunter-type-fill");
        fill.style.width = `${Math.min(100, share * 100).toFixed(1)}%`;
        track.appendChild(fill);
        item.append(top, track);
        bars.appendChild(item);
      };
      if (rated) bar("Unlocks under 10%", numbers.rare, `${format.number(library.rarity.rare)} of ${format.number(rated)} unlocks are had by under 10% of players`);
      bar("Games perfected", numbers.perfected, `${format.number(totals.perfect)} of ${counted(totals.started, "game")} started`);
      if (totals.completion != null) bar("Average completion", totals.completion / 100, "Over the games started");
      return card("Hunter type", head, bars);
    }

    // Favorite games: up to FAVORITES, yours with a way to change them.
    function makeFavorites() {
      const box = card("");
      box.classList.add("social-card--favorites");
      let editing = false;
      const draw = () => {
        const games = profile.favorites ?? [];
        const grid = make("div", "game-tiles");
        for (const game of games) {
          const cell = make("div", "game-tile-cell");
          cell.appendChild(tileFor(game));
          if (editing) cell.appendChild(makeTakeOut(game, "favorite-remove", (answer) => { profile.favorites = answer.favorites; draw(); }));
          grid.appendChild(cell);
        }
        box.replaceChildren(makeCardTitle("favorites", "Favorite games"), games.length ? grid : make("p", "social-empty", `Pick up to ${FAVORITES} games you love.`));
        if (!self) return;
        if (editing && games.length < FAVORITES) {
          box.appendChild(makeGamePicker(library?.games ?? [], async (appid) => {
            profile.favorites = (await api.account("favorite-add", { appid })).favorites;
            if (profile.favorites.length >= FAVORITES) unlockSite("top-5");
            draw();
          }, games));
        }
        const edit = make("button", "button button--small", editing ? "Done" : games.length ? "Edit favorites" : "Add favorites");
        edit.type = "button";
        edit.addEventListener("click", () => { editing = !editing; draw(); });
        box.appendChild(edit);
      };
      draw();
      return box;
    }

    /** "I can help", on a friend's game: on, or taken back. */
    function makeOffer(name, game) {
      const button = make("button", "button button--small");
      button.type = "button";
      const draw = () => {
        button.textContent = game.mine ? "Offered ✓" : "I can help";
        button.setAttribute("aria-pressed", String(Boolean(game.mine)));
        button.title = game.mine ? "Take it back" : `Let ${name} know`;
      };
      button.addEventListener("click", async () => {
        button.disabled = true;
        try { game.mine = noteEarned(await api.account("help-offer", { name, appid: game.appid, on: !game.mine })).mine; draw(); } catch (error) { button.title = button.textContent = error.message; }
        button.disabled = false;
      });
      draw();
      return button;
    }

    // Hunting buddies: the games they want help with, and which achievements there. Only friends see them.
    function makeHelp() {
      const box = card("");
      box.classList.add("social-card--help");
      let step = null;   // what's open: "game" (pick one), or { appid, name, note, ids, changing } (its achievements)
      const draw = () => {
        const list = make("ul", "help-list");
        for (const game of profile.help) {
          const item = make("li", "help-item");
          item.append(tileFor(game), ...makeWants(game));
          if (game.note) item.appendChild(makeEmojiText("p", "help-note", game.note));
          if (self) {
            const offers = make("p", "help-offers", game.offers.length ? "Can help: " : "No offers yet.");
            game.offers.forEach((person, i) => {
              if (i) offers.append(", ");
              const link = makeNavLink("", hunterTo(person.name));
              link.appendChild(makeHunter(person));
              offers.appendChild(link);
            });
            const change = make("button", "social-link-button", game.wants?.length ? "Change achievements" : "Choose achievements");
            change.type = "button";
            change.addEventListener("click", () => {
              step = { appid: game.appid, name: game.name, note: game.note, ids: (game.wants ?? []).map((want) => want.id), changing: true };
              draw();
            });
            const tools = make("div", "help-tools");
            tools.append(change, makeTakeOut(game, "help-remove", (answer) => { profile.help = answer.help; if (step?.appid === game.appid) step = null; draw(); }));
            item.append(offers, tools);
          } else item.appendChild(makeOffer(profile.name, game));
          if (step?.changing && step.appid === game.appid) item.appendChild(makeWantPicker(step, done, close));
          list.appendChild(item);
        }
        box.replaceChildren(makeCardTitle("help", "Needs help with"));
        if (profile.help.length) box.appendChild(list);
        if (!self) return;
        if (!profile.help.length && !step) box.appendChild(make("p", "social-empty", "Stuck on an achievement? Ask here: your friends who own the game see it."));
        if (step === "game") {
          box.appendChild(makeGamePicker(library?.games ?? [], async (appid) => { step = { appid, name: "", note: "", ids: [] }; draw(); }, profile.help));
        } else if (step && !step.changing) return box.appendChild(makeWantPicker(step, done, close));
        if (step === "game" || (!step && profile.help.length < 5)) {
          const add = make("button", "button button--small", step ? "Cancel" : "Ask for help");
          add.type = "button";
          add.addEventListener("click", () => { step = step ? null : "game"; draw(); });
          box.appendChild(add);
        }
      };
      const close = () => { step = null; draw(); };
      const done = (help) => { profile.help = help; close(); };
      draw();
      return box;
    }

    /** One achievement in a help request: its picture, name, what it takes, and how many players have it. */
    function makeWant(want, tag = "div") {
      const row = make(tag, "want");
      if (want.icon) row.appendChild(makeImage("want-icon", want.icon)); else row.appendChild(make("span", "want-icon"));
      const words = make("span", "want-words");
      words.appendChild(make("strong", "", want.name));
      if (want.text) words.appendChild(make("span", "", want.text));
      row.appendChild(words);
      if (want.percent != null) {
        const level = rarity(Number(want.percent))?.id ?? "common";
        const share = make("span", "want-share", `${want.percent < 10 ? Number(want.percent).toFixed(1) : Math.round(want.percent)}%`);
        share.style.color = `var(--${level})`;
        share.title = "of players have it";
        row.appendChild(share);
      }
      return row;
    }
    /** The achievements a help request is about (none picked: the whole game, so nothing). */
    function makeWants(game) {
      if (!game.wants?.length) return [];
      const list = make("div", "wants");
      list.append(...game.wants.map((want) => makeWant(want)));
      return [list];
    }

    /**
     * Which achievements of a game you need help with (up to HELP_WANTS of the ones you don't have; none: the whole
     * game), and a note. `asked`: { appid, name, note, ids, changing }. done(help): your help list, as kept now.
     * `as`: the same picker for something else: { max, action, note (false: no note), send, none, take(answer) }
     * ("Hunting right now": the achievements under a pinned game).
     */
    function makeWantPicker(asked, done, cancel, as = {}) {
      const HELP_WANTS = as.max ?? 3, SHOWN = 60;
      const picker = make("div", "want-picker");
      const title = make("strong", "want-picker-title", "Which achievements?");
      const find = make("input", "account-input");
      Object.assign(find, { type: "search", placeholder: "Search achievements…", autocomplete: "off", spellcheck: false, hidden: true });
      find.setAttribute("aria-label", "Search achievements");
      const list = make("div", "want-list");
      list.appendChild(makeLoading());
      const count = make("p", "social-empty");
      count.setAttribute("role", "status");
      const note = make("input", "account-input");
      Object.assign(note, { type: "text", maxLength: 140, value: asked.note ?? "", placeholder: "Anything to add? (optional)", autocomplete: "off" });
      note.setAttribute("aria-label", "A note for your friends");
      const problem = make("p", "social-error game-picker-error");
      const send = make("button", "button button--small button--primary", as.send ?? (asked.changing ? "Save" : "Ask for help"));
      const back = make("button", "button button--small", "Cancel");
      send.type = back.type = "button";
      const buttons = make("div", "account-actions");
      buttons.append(send, back);
      const picked = new Set(asked.ids);
      let items = [];
      const tell = () => { count.textContent = picked.size ? `${picked.size} of ${HELP_WANTS} picked` : as.none ?? "None picked: you need help with the whole game."; };
      const draw = () => {
        const text = find.value.trim().toLowerCase();
        const found = items.filter((item) => `${item.name} ${item.text}`.toLowerCase().includes(text));
        list.replaceChildren(...found.slice(0, SHOWN).map((item) => {
          const row = makeWant(item, "button");
          row.type = "button";
          row.dataset.id = item.id;
          const on = picked.has(item.id);
          row.setAttribute("aria-pressed", String(on));
          row.disabled = !on && picked.size >= HELP_WANTS;
          row.addEventListener("click", () => {
            if (on) picked.delete(item.id); else picked.add(item.id);
            const at = list.scrollTop;
            draw();
            list.scrollTop = at;
            [...list.children].find((other) => other.dataset.id === item.id)?.focus({ preventScroll: true });   // (the keyboard stays where it was)
          });
          return row;
        }));
        if (!found.length) list.appendChild(make("p", "social-empty", "No achievement like that."));
        else if (found.length > SHOWN) list.appendChild(make("p", "social-empty", `${format.number(found.length - SHOWN)} more: search to find yours.`));
        tell();
      };
      find.addEventListener("input", draw);
      back.addEventListener("click", cancel);
      send.addEventListener("click", async () => {
        send.disabled = true;
        problem.textContent = "";
        try {
          const answer = await api.account(as.action ?? "help-add", { appid: asked.appid, ...(as.note === false ? {} : { note: note.value }), achievements: [...picked] });
          done(as.take ? as.take(answer) : answer.help);
        } catch (error) { problem.textContent = error.message; send.disabled = false; }
      });
      picker.append(...[title, find, list, count, ...(as.note === false ? [] : [note]), problem, buttons]);
      tell();
      // Its achievements, the most common first, without the ones you have (when Cheevio can see which).
      Promise.all([api.game(asked.appid),
        steam ? api.progress(steam.steamid, [asked.appid]).catch(() => null) : null]).then(([game, mine]) => {
        if (asked.name || game.name) title.textContent = `Which achievements in ${asked.name || game.name}?`;
        const have = new Set((mine?.games?.[0]?.achievements ?? []).filter((item) => item.achieved).map((item) => item.id));
        items = game.achievements.filter((item) => !have.has(item.id) || picked.has(item.id))
          .map((item) => ({ id: item.id, name: item.name, text: item.description || (item.hidden ? "A hidden achievement" : ""), icon: item.icon, percent: item.percent }))
          .sort((a, b) => (b.percent ?? 0) - (a.percent ?? 0));
        if (!items.length) {
          list.replaceChildren(make("p", "social-empty", game.achievements.length ? "You have every achievement here." : "This game has no achievements."));
          return;
        }
        find.hidden = items.length < 8;
        draw();
      }).catch(() => { list.replaceChildren(make("p", "social-empty", "Couldn't get this game's achievements right now. You can still ask for help with the game.")); });
      return picker;
    }

    /** On your Activity tab: friends' games that need help, and that you own. */
    async function makeBuddies() {
      const { items, linked, listed } = await api.account("buddies");
      const list = make("ul", "help-list help-list--wide");
      for (const game of items) {
        const item = make("li", "help-item");
        const top = make("div", "social-comment-top");
        top.append(makePersonLink(game.who), make("span", "social-event-when", format.ago(game.at)));
        item.append(top, makeGameTile(game, game.loaded ? steam?.steamid : ""), ...makeWants(game));
        if (game.note) item.appendChild(makeEmojiText("p", "help-note", game.note));
        item.appendChild(makeOffer(game.who.name, game));
        list.appendChild(item);
      }
      return card("Friends looking for help", items.length ? list : make("p", "social-empty",
        !linked ? "Link your Steam profile to see friends who need help with games you own."
          : !listed ? "Open your Steam stats once, so Cheevio knows which games you own."
            : "No friend needs help with a game you own right now."));
    }

    // Activity (yours): what your friends and the people you follow unlocked, perfected and did with others.
    async function drawActivity() {
      const waiting = makeLoading();
      panel.replaceChildren(waiting);
      try {
        const feed = await api.account("feed");
        if (!waiting.isConnected) return;   // (another tab, or another page, opened meanwhile)
        const list = make("ul", "social-events");
        for (const entry of feed.items) entry.person = feed.people.find((person) => person.name === entry.who);   // (with a friend's name)
        for (const entry of [...feed.items, ...(feed.social ?? [])].sort((a, b) => b.at - a.at)) {
          const row = entry.kind ? makeSocialRow(entry) : makeActivityRow(entry, { reactions: feed.reactions, canReact: true });
          if (row) list.appendChild(row);
        }
        panel.replaceChildren(card("Friends and people you follow", list.children.length ? list : make("p", "social-empty",
          feed.people.length ? "Nothing new in the last 30 days." : "Add friends or follow hunters: what they unlock, perfect and write shows up here.")));
        // (On its own: the feed doesn't wait for it, or go without it when it fails.)
        const feedCard = panel.firstChild;
        makeBuddies().then((box) => { if (feedCard.isConnected) feedCard[box.querySelector(".help-item") ? "before" : "after"](box); }).catch(() => {});
        // Doomscroller: the last of 15 or more, out of sight at first, then scrolled to.
        if (list.children.length >= 15 && !siteUnlocked("doomscroller")) {
          let below = false;
          new IntersectionObserver(([entry], observer) => {
            if (!list.isConnected) return observer.disconnect();   // another tab, or another page, opened meanwhile
            if (!entry.isIntersecting) { below = true; return; }
            observer.disconnect();
            if (below) unlockSite("doomscroller");
          }).observe(list.lastElementChild);
        }
      } catch (error) {
        if (waiting.isConnected) panel.replaceChildren(make("p", "social-empty", error.message));
      }
    }

    /** The guestbook's entries, the pinned one first. */
    const sortedComments = () => [...profile.comments].sort((x, y) => Number(y.pinned ?? false) - Number(x.pinned ?? false));

    /**
     * A guestbook entry with its emojis and replies. With `redraw` (on the Guestbook tab: it draws the list again) also
     * what can be done with it: reply, pin (on your own guestbook) and delete.
     */
    const isMine = (entry) => Boolean(entry.author?.name) && entry.author.name === (myHunter() || (viewer?.self ? profile.name : ""));
    function makeComment(comment, redraw = null) {
      const item = make("li", `social-comment${comment.pinned ? " is-pinned" : ""}`);
      const replies = comment.replies ??= [];
      if (comment.pinned) {
        const mark = make("p", "pin-mark");
        mark.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 3h6l-1 6 4 4H6l4-4zM12 13v8"/></svg>';   // our own SVG
        mark.append("Pinned");
        item.appendChild(mark);
      }
      const makeTop = makeCommentTop;
      const makeText = (entry) => makeCommentText(entry.text);
      // One row under the entry: its emojis on the left, what can be done with it (icons) on the right.
      const foot = make("div", "comment-foot");
      foot.appendChild(makeCommentReactions(comment, Boolean(viewer && !viewer.blockedBy)));
      const words = makeText(comment);
      item.append(makeTop(comment), words, foot);
      if (!redraw) {
        if (replies.length) {
          const more = makeMore(`${format.number(replies.length)} ${replies.length === 1 ? "reply" : "replies"}`, "guestbook");
          more.classList.add("comment-more");
          item.appendChild(more);
        }
        return item;
      }
      const actions = make("div", "comment-actions");
      const error = make("p", "social-error comment-error");
      // An icon button, its label for screen readers and on hover. (our own SVGs)
      const ICONS = {
        Reply: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 6 6v5"/>',
        Pin: '<path d="M9 3h6l-1 6 4 4H6l4-4zM12 13v8"/>',
        Unpin: '<path d="M9 3h6l-1 6 4 4H6l4-4zM12 13v8"/><path d="M3 3l18 18"/>',
        Delete: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
      };
      const act = (parent, label, run) => {
        const button = make("button", `comment-tool${label === "Delete" ? " comment-tool--danger" : ""}`);
        button.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICONS[label]}</svg>`;
        button.title = label;
        button.setAttribute("aria-label", label);
        button.type = "button";
        button.addEventListener("click", async () => {
          button.disabled = true;
          error.textContent = "";
          try { await run(); } catch (problem) { error.textContent = problem.message || "That didn't work. Try again."; }
          button.disabled = false;
        });
        parent.appendChild(button);
      };
      const remove = async (id) => {
        try { await api.account("comment-delete", { id }); } catch (problem) { if (problem.status !== 404) throw problem; }   // (404: already gone)
      };
      const list = make("ul", "comment-replies");
      const drawReplies = () => list.replaceChildren(...replies.map((reply) => {
        const row = make("li", "comment-reply");
        const top = makeTop(reply);
        if (reply.canDelete) {
          act(top, "Delete", async () => {
            await remove(reply.id);
            replies.splice(replies.indexOf(reply), 1);
            drawReplies();
          });
        }
        const said = makeText(reply);
        if (viewer && isMine(reply)) top.querySelector(".comment-tool").before(makeEdit(reply, "comment-edit", said, drawReplies));
        row.append(top, said);
        if (viewer && !isMine(reply)) top.appendChild(makeReport(reply, row));
        return row;
      }));
      drawReplies();
      comment.drawReplies = drawReplies;   // (this row's: a box kept from the row before draws here)
      const closeReply = () => { comment.replyForm?.remove(); comment.replyForm = null; };
      if (viewer && !viewer.blockedBy && !viewer.blocked) {
        act(actions, "Reply", () => {
          if (comment.replyForm) return closeReply();
          comment.replyForm = makeComposer({ label: `Reply to ${comment.author.name}`, placeholder: `Reply to ${comment.author.name}…`, send: "Reply",
            onCancel: closeReply,
            onSend: async (text) => {
              const { comment: reply } = noteEarned(await api.account("comment", { name: profile.name, text, reply: comment.id }));
              if (onlyEmojis(reply.text)) unlockSite("emoji-movie");
              if (new Date().getHours() === 3) unlockSite("three-am-thoughts");
              replies.push(reply);
              closeReply();
              comment.drawReplies();
            } });
          item.appendChild(comment.replyForm);
          comment.replyForm.querySelector("textarea").focus();
        });
      }
      if (self) {
        act(actions, comment.pinned ? "Unpin" : "Pin", async () => {
          const { pinned } = await api.account("comment-pin", { id: comment.id, on: !comment.pinned });
          for (const other of profile.comments) other.pinned = other.id === pinned;
          redraw();
        });
      }
      if (viewer && isMine(comment)) actions.appendChild(makeEdit(comment, "comment-edit", words, redraw));
      if (comment.canDelete) {
        act(actions, "Delete", async () => {
          await remove(comment.id);
          profile.comments = profile.comments.filter((other) => other.id !== comment.id);
          if (profile.commentsTotal) profile.commentsTotal -= 1;
          redraw(item);
        });
      }
      if (viewer && !isMine(comment)) actions.appendChild(makeReport(comment, item));
      foot.appendChild(actions);
      item.append(error, list);
      if (comment.replyForm) item.appendChild(comment.replyForm);
      return item;
    }

    function drawGuestbook() {
      const parts = [];
      if (viewer && !viewer.blockedBy && !viewer.blocked) {
        const placeholder = self ? "Write on your own guestbook…" : `Write something to ${profile.name}…`;
        parts.push(makeComposer({ label: placeholder, placeholder, onSend: async (text) => {
          const { comment } = noteEarned(await api.account("comment", { name: profile.name, text }));
          if (onlyEmojis(comment.text)) unlockSite("emoji-movie");
          if (new Date().getHours() === 3) unlockSite("three-am-thoughts");
          profile.comments.unshift(comment);
          if (profile.commentsTotal) profile.commentsTotal += 1;
          drawGuestbook();
        } }));
      } else if (!viewer) {
        const note = make("p", "social-empty", "");
        const link = makeNavLink("", { account: "" });
        link.textContent = "Sign in";
        note.append(link, " to write here.");
        parts.push(note);
      }
      const list = make("ul", "social-comments");
      const empty = make("p", "social-empty", "No messages yet.");
      // (`gone`: only that one taken out, so a reply being written under another stays.)
      const drawList = (gone = null) => {
        if (gone) gone.remove(); else list.replaceChildren(...sortedComments().map((comment) => makeComment(comment, drawList)));
        empty.hidden = profile.comments.length > 0;
      };
      drawList();
      parts.push(list, empty);
      // Only the newest come with the profile: the rest a page at a time (worker/social.js: comments-older).
      // (From the oldest one here on: the pinned one can be older, so it doesn't count.)
      profile.commentsBefore ??= Math.min(...profile.comments.filter((comment) => !comment.pinned).map((comment) => comment.id));
      let left = Math.max(0, (profile.commentsTotal ?? 0) - profile.comments.length);
      if (left) {
        const older = make("button", "button comments-older");
        older.type = "button";
        const label = () => { older.textContent = `Show older messages (${format.number(left)} more)`; };
        label();
        older.addEventListener("click", async () => {
          older.disabled = true;
          try {
            const answer = await api.account("comments-older", { name: profile.name, before: profile.commentsBefore });
            const have = new Set(profile.comments.map((comment) => comment.id));
            for (const comment of answer.comments) {
              if (have.has(comment.id)) continue;
              profile.comments.push(comment);
              list.appendChild(makeComment(comment, drawList));
            }
            profile.commentsBefore = answer.before;
            left = answer.left;
            profile.commentsTotal = profile.comments.length + left;
            if (left) label(); else older.remove();
          } catch (error) { older.textContent = error.message; }
          older.disabled = false;
        });
        parts.push(older);
      }
      panel.replaceChildren(card("Guestbook", ...parts));
    }

    async function drawPeople(kind = "followers") {
      const switcher = make("div", "people-tabs");
      // (How many of each: here, not on the banner.)
      for (const [key, label] of [["followers", "Followers"], ["following", "Following"], ["friends", "Friends"]]) {
        const button = make("button", "people-tab", label);
        button.appendChild(make("span", "people-tab-count", format.number(profile.counts[key] ?? 0)));
        button.type = "button";
        button.setAttribute("aria-pressed", String(key === kind));
        button.addEventListener("click", () => drawPeople(key));
        switcher.appendChild(button);
      }
      const body = make("div", "social-people-body");
      body.appendChild(makeLoading());
      panel.replaceChildren(switcher, card("", body));
      try {
        const parts = [];
        // Yours: the friend requests waiting on you, and the ones you sent.
        if (self && kind === "friends") {
          const lists = await api.account("friends");
          const requestRow = (person, buttons) => {
            const row = make("li", "social-people-row");
            row.appendChild(makePersonLink(person));
            for (const [label, action, primary] of buttons) {
              const button = make("button", `button button--small${primary ? " button--primary" : ""}`, label);
              button.type = "button";
              button.addEventListener("click", async () => {
                const all = row.querySelectorAll("button");
                for (const other of all) other.disabled = true;
                row.querySelector(".social-error")?.remove();
                try {
                  await api.account(action, { name: person.name });
                } catch (error) {
                  for (const other of all) other.disabled = false;
                  row.appendChild(make("span", "social-error", error.message || "That didn't work. Try again."));
                  return;
                }
                drawPeople("friends");
              });
              row.appendChild(button);
            }
            return row;
          };
          if (lists.incoming.length) {
            const list = make("ul", "social-people");
            for (const person of lists.incoming) list.appendChild(requestRow(person, [["Accept", "friend-add", true], ["Decline", "friend-remove"]]));
            parts.push(make("h3", "social-sub", "Friend requests"), list);
          }
          if (lists.outgoing.length) {
            const list = make("ul", "social-people");
            for (const person of lists.outgoing) list.appendChild(requestRow(person, [["Cancel", "friend-remove"]]));
            parts.push(make("h3", "social-sub", "Sent"), list);
          }
          if (parts.length) parts.push(make("h3", "social-sub", "Friends"));
        }
        const { people: list } = await api.account("people", { name: profile.name, kind });
        const grid = make("ul", "people-cards");
        for (const person of list) {
          grid.appendChild(makePersonTile(person));
        }
        if (list.length > 5) {
          const find = make("input", "account-input people-find");
          Object.assign(find, { type: "search", placeholder: "Find someone…", autocomplete: "off", spellcheck: false });
          find.setAttribute("aria-label", "Find someone in this list");
          find.addEventListener("input", () => {
            const typed = find.value.trim().toLowerCase();
            list.forEach((person, i) => { grid.children[i].hidden = !person.name.toLowerCase().includes(typed); });
          });
          parts.push(find);
        }
        parts.push(list.length ? grid : make("p", "social-empty", { followers: "No followers yet.", following: "Not following anyone yet.", friends: "No friends yet." }[kind]));
        body.replaceChildren(...parts);
      } catch (error) {
        body.replaceChildren(make("p", "social-empty", error.message));
      }
    }

    page.append(banner, scores, tabs, panel);
    app.replaceChildren(page);
    const inAddress = new URLSearchParams(location.search).get("tab");
    const asked = inAddress === "feed" ? "activity" : inAddress;   // (its old name)
    openTab(TABS.some(([key]) => key === asked) ? asked : "overview");
  }

  /** Your own profile, no Steam profile proven yet: link one (a code put in its Steam profile summary). */
  function makeSteamLink(redraw) {
    const card = make("section", "social-card social-steam-link");
    const status = make("p", "account-status");
    const fail = (error) => { status.textContent = error.message; status.classList.add("account-status--error"); };
    const showStart = () => {
      const [field, input] = (() => {
        const wrap = make("label", "account-field");
        const box = make("input", "account-input");
        Object.assign(box, { placeholder: "https://steamcommunity.com/id/you", spellcheck: false, autocomplete: "off" });
        wrap.append(make("span", "account-field-label", "Your Steam profile link"), box);
        return [wrap, box];
      })();
      const mine = memory.get(MINE_KEY);
      if (mine?.steamid) input.value = `https://steamcommunity.com/profiles/${mine.steamid}`;
      const go = make("button", "button button--small button--primary", "Get my code");
      go.type = "button";
      go.addEventListener("click", async () => {
        go.disabled = true;
        status.textContent = "";
        try { showCode(await api.account("steam-code", { profile: input.value.trim() })); } catch (error) { fail(error); go.disabled = false; }
      });
      card.replaceChildren(make("h2", "social-card-title", "Link your Steam profile"),
        make("p", "account-words", "Show your Hunt Score and the games you perfect on your profile: to your friends only, unless you choose otherwise under Edit. To prove the Steam profile is yours, you put a short code in its summary for a minute: no Steam sign-in."),
        field, go, status);
    };
    const showCode = ({ code, steamid }) => {
      const steps = make("ol", "social-steps");
      const one = make("li", "");
      one.append("Copy this code: ", make("code", "social-code", code));
      const copy = make("button", "social-link-button", "Copy");
      copy.type = "button";
      copy.addEventListener("click", async () => {
        copy.textContent = await navigator.clipboard.writeText(code).then(() => "Copied!", () => "Select it and copy");
      });
      one.appendChild(copy);
      const two = make("li", "");
      two.append("On Steam, open ");
      const edit = makeLink("", `https://steamcommunity.com/profiles/${steamid}/edit/info`, "Edit Profile");
      two.append(edit, ", paste it anywhere in the Summary, and Save.");
      steps.append(one, two, make("li", "", "Come back and press Verify. Afterwards, take the code out again."));
      const verify = make("button", "button button--small button--primary", "Verify");
      verify.type = "button";
      verify.addEventListener("click", async () => {
        verify.disabled = true;
        status.textContent = "";
        status.classList.remove("account-status--error");
        try {
          const { steam } = await api.account("steam-verify");
          noteAccount({ ...accountInfo, steam, steamPending: null });
          redraw();
        } catch (error) { fail(error); verify.disabled = false; }
      });
      const other = make("button", "button button--small", "Another profile");
      other.type = "button";
      other.addEventListener("click", showStart);
      const buttons = make("div", "account-actions");
      buttons.append(verify, other);
      card.replaceChildren(make("h2", "social-card-title", "Link your Steam profile"), steps, buttons, status);
    };
    if (accountInfo?.steamPending?.code) showCode(accountInfo.steamPending); else showStart();
    return card;
  }

  /** ?account: the signed-in account's settings (sync, passkeys, sign out). Signed out: the home page, and the sign-in popup. */
  function showAccountPage() {
    if (!api.signedIn()) {
      go({}, { replace: true });
      return openSignIn();
    }
    setTitle("Account");
    const page = make("section", "account-page");
    page.appendChild(makeAccountBox(showAccountPage, () => go(hunterTo(myHunter()))));
    app.replaceChildren(page);
  }

  /** Whether a Cheevio account already has this name (true/false; false when the helper can't say). */
  const takenNames = new Map();
  function nameTaken(name) {
    const key = String(name).toLowerCase();
    if (!takenNames.has(key)) {
      takenNames.set(key, api.account("profile", { name }).then((answer) => Boolean(answer?.profile), (error) => (error.status === 404 ? false : null)));
    }
    return takenNames.get(key).then((taken) => taken === true);
  }

  /**
   * The popup's top: what your profile would look like, from what this browser knows (the ♡ profile's Steam
   * name, your cheevos, the rarest first), its icons floating. `setName`: the name being typed.
   */
  function makeAccountHero() {
    const hero = make("div", "account-hero");
    const glow = make("div", "account-hero-glow");
    glow.setAttribute("aria-hidden", "true");
    const mine = memory.get(MINE_KEY);
    const state = siteState();
    const unlocked = SITE_ACHIEVEMENTS.filter(([id]) => state.unlocked[id]);
    // Your best: the rare ones, then the latest. None yet: a few to aim for (shown dim).
    const best = [...unlocked].sort((a, b) => Number(Boolean(b[4])) - Number(Boolean(a[4])) || state.unlocked[b[0]] - state.unlocked[a[0]]).slice(0, 5);
    const shown = best.length ? best : SITE_ACHIEVEMENTS.filter(([, , , hidden]) => !hidden).slice(0, 5);
    const card = make("div", "account-hero-card");
    // The ♡ profile's Steam name as the suggestion, while nobody has it (checked below: a taken one isn't offered).
    let fallbackName = mine?.name ? String(mine.name).replace(/[^A-Za-z0-9_-]/g, "").slice(0, 20) : "";
    if (fallbackName.length < 3) fallbackName = "";
    const label = make("strong", "account-hero-name", fallbackName || "you");
    const who = make("div", "account-hero-who");
    who.append(label, make("span", "account-hero-count", "Your name on your profile"), make("span", "account-hero-count", unlocked.length
      ? `${unlocked.length} of ${SITE_ACHIEVEMENTS.length} cheevos, ready to show`
      : `${SITE_ACHIEVEMENTS.length} cheevos to hunt`));
    const icons = make("div", `account-hero-icons${best.length ? "" : " account-hero-icons--goal"}`);
    shown.forEach(([id, name, , , rare], i) => {
      const icon = make("span", `account-hero-icon${rare && best.length ? " account-hero-icon--rare" : ""}`);
      icon.innerHTML = featIcon(id);   // our own SVG (js/feat-icons.js)
      icon.title = name;
      icon.style.animationDelay = `${-i * 0.7}s`;
      icons.appendChild(icon);
    });
    const url = make("span", "account-hero-url", "cheevio.sylent.eu/?p=");
    const urlNumber = make("span", "account-hero-url-name", fallbackName || "you");
    url.appendChild(urlNumber);
    card.append(who, icons);
    hero.append(glow, card, url);
    let typed = "";
    if (fallbackName) {
      nameTaken(fallbackName).then((taken) => {
        if (!taken) return;
        fallbackName = "";
        if (!typed) label.textContent = urlNumber.textContent = "you";
      });
    }
    return {
      element: hero,
      setName(name) {
        typed = name;
        label.textContent = name || fallbackName || "you";
        urlNumber.textContent = name || fallbackName || "you";
      },
    };
  }

  /**
   * The sign-in popup: make an account, sign in, or use a recovery code. Signed in: on to your profile.
   * While it's open the address is ?account (a history entry of its own on top of the page under it,
   * signInUnder), so it can be linked to and Back closes it.
   */
  let signInUnder = null;
  function openSignIn() {
    if (api.signedIn() || document.querySelector(".account-dialog")) return;
    const dialog = make("dialog", "account-dialog");
    dialog.setAttribute("aria-label", "Sign in to Cheevio");
    signInUnder = location.href;
    const titleUnder = document.title;
    setTitle("Sign in");
    const titleHere = document.title;
    history.replaceState({ ...history.state, scroll: window.scrollY }, "");
    history.pushState({ signIn: true }, "", "?account");
    const close = () => dialog.close();
    // (From someone's profile, e.g. "Sign in to follow": that profile again, now with its buttons.)
    const toProfile = () => {
      const under = new URL(signInUnder ?? location.href);
      if (under.searchParams.has("hunter") || under.searchParams.has("p")) {
        history.replaceState(null, "", under);   // the ?account entry becomes the profile again
        close();
        route();
      } else {
        go(hunterTo(myHunter()), { replace: true });
        close();
      }
    };
    const shut = make("button", "account-dialog-close", "×");
    shut.type = "button";
    shut.setAttribute("aria-label", "Close");
    shut.addEventListener("click", close);
    const hero = makeAccountHero();
    dialog.append(shut, hero.element, makeAccountBox(close, toProfile, { popup: true, onName: hero.setName }));
    // A click on the dimmed page around it closes it too (not one that started inside, e.g. selecting text).
    let downOutside = false;
    dialog.addEventListener("pointerdown", (event) => { downOutside = event.target === dialog; });
    dialog.addEventListener("click", (event) => { if (event.target === dialog && downOutside) close(); });
    dialog.addEventListener("close", () => {
      dialog.remove();
      signInUnder = null;
      if (document.title === titleHere) document.title = titleUnder;   // (not when it closed onto another page)
      if (history.state?.signIn) history.back();   // closed with ×, Esc or a click outside: off ?account
    });
    document.body.appendChild(dialog);
    dialog.showModal();
    dialog.querySelector(".account-box .button--primary")?.focus();   // (not the ×: Enter makes an account)
  }
  // Any link to ?account while signed out (the top bar's pill, "Sign in to follow"): the popup instead.
  document.addEventListener("click", (event) => {
    const link = event.target.closest('a[href="?account"], a[href="?account="]');
    if (!link || api.signedIn() || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    openSignIn();
  }, true);

  /**
   * Where the cheevos are kept, on the cheevos page. Signed out with some: only in this browser, so a
   * way to keep them (the sign-in popup).
   */
  function makeKeptNote(done) {
    const note = make("p", "feats-note", `Cheevos are Cheevio's own achievements, kept ${api.signedIn() ? "with your Cheevio account" : "in this browser"}. Your Steam achievements live on your profile.`);
    if (!api.enabled || api.signedIn() || !done) return note;
    const link = make("a", "", "Make an account");
    link.href = "?account";
    link.addEventListener("click", (event) => {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      openSignIn();
    });
    note.append(" Clearing this browser would erase your ", make("strong", "", `${done}`), ". ", link, " to keep them on every device.");
    return note;
  }

  // The cheevos page's open groups, while Cheevio stays open in this tab.
  const openFeatGroups = new Set(["Getting around"]);

  // Good first ones: [id, what to do, where].
  const FIRST_FEATS = [["first-hunt", "Open any profile", {}], ["lurker", "Open the scoreboard", { board: "" }],
    ["scholar", "Read how the Hunt Score works", { "hunt-score": "" }], ["explorer", "Read about expeditions", { expedition: "" }]];
  const FIRST_FEATS_UNTIL = 10;   // cheevos unlocked: no longer someone new

  /** "3 easy ones to start with": the next of FIRST_FEATS, each a link to where it unlocks; null once you're going. */
  function makeFirstFeats(state) {
    const left = FIRST_FEATS.filter(([id]) => !state.unlocked[id]).slice(0, 3);
    if (!left.length || SITE_ACHIEVEMENTS.filter(([id]) => state.unlocked[id]).length >= FIRST_FEATS_UNTIL) return null;
    const box = make("section", "first-feats");
    box.appendChild(make("h2", "first-feats-title", left.length === 1 ? "An easy one to start with" : `${left.length} easy ones to start with`));
    const list = make("div", "first-feats-list");
    for (const [id, todo, to] of left) {
      const link = makeNavLink("first-feat", to);
      const icon = make("span", "feat-icon");
      icon.innerHTML = featIcon(id, false);   // our own SVG (js/feat-icons.js)
      const words = make("span", "first-feat-words");
      words.append(make("strong", "", SITE_ACHIEVEMENTS.find(([key]) => key === id)[1]), make("span", "", `${todo} →`));
      link.append(icon, words);
      list.appendChild(link);
    }
    box.appendChild(list);
    return box;
  }

  /** ?achievements: every site achievement, unlocked ones lit, locked ones greyed, hidden ones "???". */
  function showAchievementsPage() {
    setTitle("Cheevos");
    { const state = siteState(); if (!state.lookedAtPage) { state.lookedAtPage = true; memory.set(SITE_KEY, state); } }   // no Mentalist after this
    // (Past 50 before this achievement existed, so no day was kept: today counts as that day.)
    const fifty = siteState();
    if (!fifty.fiftyDay && SITE_ACHIEVEMENTS.filter(([key]) => fifty.unlocked[key]).length >= 50) memory.set(SITE_KEY, { ...fifty, fiftyDay: new Date().toDateString() });
    if (siteState().fiftyDay === new Date().toDateString()) unlockSite("thank-you");
    const state = siteState();
    const done = SITE_ACHIEVEMENTS.filter(([id]) => state.unlocked[id]).length;
    const percent = Math.round((done / SITE_ACHIEVEMENTS.length) * 100);
    const page = make("section", "feats");
    const head = make("header", "feats-head");
    // "6 of 117 unlocked 5%": rounded down, so 100% only once every one is in.
    const title = make("h1", "feats-title", `${done} of ${SITE_ACHIEVEMENTS.length} unlocked `);
    title.appendChild(make("span", "feats-percent", `${done === SITE_ACHIEVEMENTS.length ? 100 : Math.floor((done / SITE_ACHIEVEMENTS.length) * 100)}%`));
    head.append(make("p", "why-kicker", "Your cheevos"),
      title,
      makeProgressBar(percent, "feats-bar"),
      makeKeptNote(done),
      make("p", "feats-note", "\u201c% of hunters\u201d counts everyone who has earned cheevos on Cheevio lately, not the Steam profiles on the scoreboard."),
      makeToastSwitch());
    // "New": cheevos this browser hadn't seen on this page (knownFeats, see noteSiteVisit). Seen from now on.
    const allIds = SITE_ACHIEVEMENTS.map(([id]) => id);
    // (No list yet: someone from before it marks the latest batch new; someone brand new, nothing.)
    const known = Array.isArray(state.knownFeats) ? state.knownFeats
      : Object.keys(state.unlocked).length ? allIds.filter((id) => !FEATS_RECENT.includes(id)) : allIds;
    memory.set(SITE_KEY, { ...siteState(), knownFeats: allIds });
    renderSiteCount();

    // One card per cheevo, made once: the sort only moves them around.
    const cards = new Map();
    const rarityOf = new Map();   // id → its "…% of hunters", filled in once the counts are in
    const progressOfCard = new Map();
    const hiddenIds = new Set(SITE_ACHIEVEMENTS.filter(([, , , hidden]) => hidden).map(([id]) => id));
    for (const [id, name, text, hidden, rare] of SITE_ACHIEVEMENTS) {
      const at = state.unlocked[id];
      const secret = hidden && !at;
      const fresh = !known.includes(id);
      const item = make("li", `feat${at ? " feat--on" : ""}${at && rare ? " feat--rare" : ""}${secret ? " feat--secret" : ""}${fresh ? " feat--new" : ""}`);
      const icon = make("span", "feat-icon");
      icon.innerHTML = featIcon(id, secret);   // our own SVG (js/feat-icons.js)
      const words = make("div", "feat-words");
      const title = makeGlitchText("strong", "feat-name", secret ? "???" : name);
      if (fresh) title.appendChild(make("span", "feat-new", "New"));
      const says = make("span", "feat-text", secret ? CLUES[id] ?? "Hidden cheevo. Keep exploring…" : text);
      if (secret && CLUES[id]) says.prepend(make("span", "feat-clue", "Clue"));
      words.append(title, says);
      if (at) {
        const when = make("span", "feat-when", `Unlocked ${new Date(at * 1000).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}`);
        // The note: a link on the same line, opened over the page, so its card is as big as any other.
        if (SITE_NOTES[id]) when.append(" · ", makeNoteLink(SITE_NOTES[id]));
        words.appendChild(when);
      } else if (!secret) {
        // (A hidden one still locked shows none: the count would give it away.)
        const progress = siteProgress(id, state);
        if (progress) {
          const [have, goal] = progress;
          progressOfCard.set(id, have / goal);
          words.appendChild(makeProgressBar((have / goal) * 100, "feat-bar"));
          item.appendChild(make("span", "feat-count", `${format.number(have)} / ${format.number(goal)}`));
        }
      }
      const rarity = make("span", "feat-rarity");
      rarity.hidden = true;
      words.appendChild(rarity);
      rarityOf.set(id, rarity);
      item.prepend(icon, words);
      // (Rare counts every rare one, secret ones as "???" too: the same total as the hunter page's "Rare cheevos of N".)
      item.dataset.kind = [at ? "unlocked" : "locked", rare ? "rare" : "", hidden ? "hidden" : "", fresh ? "new" : ""].join(" ");
      cards.set(id, item);
    }

    // The orders. Within a group (and for Newest): unlocked first, newest first; then the rest, hidden ones last.
    const byDefault = (a, b) => (state.unlocked[b] ?? 0) - (state.unlocked[a] ?? 0) || Number(hiddenIds.has(a)) - Number(hiddenIds.has(b));
    // (At least you, for one you have: the helper's count may be from before your unlock, or without this browser.)
    const holdersOf = (answer, id) => Math.max(answer.counts[id] ?? 0, siteUnlocked(id) ? 1 : 0);
    const shareOf = (id) => (featCounts?.hunters ? holdersOf(featCounts, id) / featCounts.hunters : Infinity);
    const closeness = (id) => (state.unlocked[id] ? -2 : progressOfCard.get(id) ?? -1);
    const nameOf = (id) => (hiddenIds.has(id) && !state.unlocked[id] ? "\uffff" : SITE_ACHIEVEMENTS.find(([key]) => key === id)[1]);
    const SORTS = [
      ["groups", "Groups", byDefault],
      ["newest", "Newest", byDefault],
      ["closest", "Closest", (a, b) => closeness(b) - closeness(a) || byDefault(a, b)],
      ["rarest", "Rarest", (a, b) => shareOf(a) - shareOf(b) || byDefault(a, b)],
      ["az", "A–Z", (a, b) => nameOf(a).localeCompare(nameOf(b))],
    ];

    // The filters: All, Unlocked, Locked, Rare (not counting hidden ones still locked), Hidden, New. Remembered in this browser.
    const items = [...cards.values()];
    const FEAT_FILTERS = [["all", "All"], ["unlocked", "Unlocked"], ["locked", "Locked"], ["rare", "Rare"], ["hidden", "Hidden"], ["new", "New"]];
    const countOf = (kind) => (kind === "all" ? items.length : items.filter((li) => li.dataset.kind.split(" ").includes(kind)).length);
    const filters = make("div", "segmented feats-filters");
    filters.setAttribute("role", "group");
    filters.setAttribute("aria-label", "Show");
    const body = make("div", "feats-body");
    const empty = make("p", "games-empty feats-empty", "Nothing here yet.");
    let filterNow = "all";
    // Groups fold away under their heading. With a filter on they're all open: what it found is what you asked for.
    const foldAll = make("button", "feats-sort-button feats-fold-all");
    foldAll.type = "button";
    const foldGroups = () => {
      const sections = [...body.querySelectorAll(".feats-group")];
      for (const section of sections) {
        const open = filterNow !== "all" || openFeatGroups.has(section.dataset.group);
        section.classList.toggle("feats-group--folded", !open);
        const fold = section.querySelector(".feats-group-fold");
        fold.setAttribute("aria-expanded", String(open));
        fold.disabled = filterNow !== "all";
      }
      foldAll.hidden = !sections.length || filterNow !== "all";
      foldAll.textContent = sections.every((section) => openFeatGroups.has(section.dataset.group)) ? "Close all" : "Open all";
    };
    foldAll.addEventListener("click", () => {
      const groups = [...body.querySelectorAll(".feats-group")].map((section) => section.dataset.group);
      const every = groups.every((group) => openFeatGroups.has(group));
      for (const group of groups) if (every) openFeatGroups.delete(group); else openFeatGroups.add(group);
      foldGroups();
    });
    const applyFilter = (kind) => {
      filterNow = kind;
      setSetting(FEATS_FILTER_KEY, kind);
      for (const li of items) li.hidden = kind !== "all" && !li.dataset.kind.split(" ").includes(kind);
      for (const button of filters.children) button.setAttribute("aria-pressed", String(button.dataset.filter === kind));
      // A group with nothing left to show goes too.
      for (const section of body.querySelectorAll(".feats-group")) section.hidden = ![...section.querySelectorAll(".feat")].some((li) => !li.hidden);
      empty.hidden = items.some((li) => !li.hidden);
      foldGroups();
    };
    for (const [kind, label] of FEAT_FILTERS) {
      if (kind === "new" && !countOf("new")) continue;   // only while there are new ones
      const button = make("button", "segmented-button", `${label} ${countOf(kind)}`);
      button.type = "button";
      button.dataset.filter = kind;
      button.addEventListener("click", () => applyFilter(kind));
      filters.appendChild(button);
    }

    // Sort: by group (with a heading each), or one list. Remembered in this browser.
    // (Words, not pills: it reads apart from the filters above it.)
    const sorter = make("div", "feats-sort");
    sorter.setAttribute("role", "group");
    sorter.setAttribute("aria-label", "Sort");
    sorter.appendChild(make("span", "feats-sort-label", "Sort by"));
    let sortNow = "groups";
    const layout = (sort) => {
      sortNow = sort;
      setSetting(FEATS_SORT_KEY, sort);
      for (const button of sorter.querySelectorAll("button")) button.setAttribute("aria-pressed", String(button.dataset.sort === sort));
      const compare = SORTS.find(([key]) => key === sort)[2];
      if (sort === "groups") {
        const sections = [...FEAT_GROUPS.map(([group]) => group), "Other"].map((group) => {
          const ids = allIds.filter((id) => featGroupOf(id) === group).sort(compare);
          if (!ids.length) return null;
          const section = make("section", "feats-group");
          section.dataset.group = group;
          const heading = make("h2", "feats-group-title");
          const fold = make("button", "feats-group-fold", group);
          fold.type = "button";
          fold.addEventListener("click", () => {
            const open = fold.getAttribute("aria-expanded") !== "true";
            if (open) openFeatGroups.add(group); else openFeatGroups.delete(group);
            foldGroups();
          });
          heading.append(fold);
          heading.appendChild(make("span", "feats-group-count", `${ids.filter((id) => state.unlocked[id]).length} / ${ids.length}`));
          const list = make("ul", "feats-grid");
          list.append(...ids.map((id) => cards.get(id)));
          section.append(heading);
          if (ids.some((id) => PROVEN_FEATS.has(id)) && !steamProven()) {
            const proven = ids.filter((id) => PROVEN_FEATS.has(id)).length;
            const from = proven === ids.length ? "These come from your ♡ profile's Steam stats."
              : `${proven > ids.length / 2 ? "Most" : "Some"} of these come from your ♡ profile's place on the scoreboards.`;
            section.appendChild(make("p", "feats-group-note", api.signedIn()
              ? `${from} Link that Steam profile to your account (the Steam tab of your hunter page) to earn them.`
              : `${from} Sign in and link that Steam profile to your account to earn them: anyone can ♡ anyone, so it has to be proven yours.`));
          }
          section.appendChild(list);
          return section;
        }).filter(Boolean);
        body.replaceChildren(...sections);
      } else {
        const list = make("ul", "feats-grid");
        list.append(...[...allIds].sort(compare).map((id) => cards.get(id)));
        body.replaceChildren(list);
      }
      applyFilter(filterNow);
    };
    for (const [key, label] of SORTS) {
      const button = make("button", "feats-sort-button", label);
      button.type = "button";
      button.dataset.sort = key;
      button.addEventListener("click", () => layout(key));
      sorter.appendChild(button);
    }
    sorter.appendChild(foldAll);

    const savedFilter = memory.get(FEATS_FILTER_KEY, "all");
    filterNow = [...filters.children].some((button) => button.dataset.filter === savedFilter) ? savedFilter : "all";
    const savedSort = memory.get(FEATS_SORT_KEY, "groups");
    layout(SORTS.some(([key]) => key === savedSort) ? savedSort : "groups");
    const controls = make("div", "feats-controls");
    controls.append(filters, sorter);
    page.append(head, ...[makeFirstFeats(state)].filter(Boolean), controls, body, empty);
    app.replaceChildren(page);

    // Rarity: how many of the browsers that told have each one (reportFeats), once there are enough of them.
    const showRarity = (answer) => {
      if (!page.isConnected || !(answer?.hunters >= RARITY_MIN_HUNTERS)) return;
      for (const [id, span] of rarityOf) {
        const holders = holdersOf(answer, id);
        const share = (holders / answer.hunters) * 100;
        span.textContent = `${share === 0 ? "0" : share < 10 ? share.toFixed(1) : Math.round(share)}% of hunters`;
        span.title = `${format.number(holders)} of ${format.number(answer.hunters)} hunters have it. Counted here: everyone who has earned cheevos `
          + "on Cheevio lately. The scoreboard counts Steam profiles looked up, so its number differs.";
        span.hidden = false;
      }
      if (sortNow === "rarest") layout("rarest");
    };
    showRarity(featCounts);
    reportFeats().then(showRarity);

    // Look at the Flowers: a whole minute on this page, its tab in view, no click and no key. Any of
    // those (or the tab in the background) starts the minute over.
    if (!siteUnlocked("flowers")) {
      let still = 0;
      const reset = () => { still = 0; };
      document.addEventListener("pointerdown", reset);
      document.addEventListener("keydown", reset);
      const stop = () => {
        clearInterval(watch);
        document.removeEventListener("pointerdown", reset);
        document.removeEventListener("keydown", reset);
      };
      const watch = setInterval(() => {
        if (!page.isConnected) return stop();   // left the page
        still = document.hidden ? 0 : still + 1;
        if (still >= 60) { stop(); unlockSite("flowers"); }
      }, 1000);
    }
  }

  // Meow!: now and then (CAT_CHANCE of the pages shown) a very small cat sits somewhere on the page, faint,
  // at a random place. Clicking it unlocks Meow! (and it says so). Gone on the next page.
  const CAT_CHANCE = 0.2;
  const CAT_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M4 3l4 4h8l4-4v9a8 8 0 0 1-16 0z"/>'
    + '<circle cx="9" cy="12" r="1.2" fill="#000"/><circle cx="15" cy="12" r="1.2" fill="#000"/></svg>';
  function placeCat() {
    document.querySelector(".hidden-cat")?.remove();
    if (siteUnlocked("meow") ? Math.random() > CAT_CHANCE / 4 : Math.random() > CAT_CHANCE) return;   // rarer once found
    // Once the page is drawn, so it can sit anywhere on it (not off its end).
    setTimeout(() => {
      const height = Math.max(document.documentElement.scrollHeight - 160, 400);
      const cat = make("button", "hidden-cat");
      cat.type = "button";
      cat.innerHTML = CAT_SVG;   // our own SVG
      cat.setAttribute("aria-label", "A cat");
      cat.style.left = `${4 + Math.random() * 90}%`;
      cat.style.top = `${140 + Math.random() * (height - 140)}px`;
      cat.addEventListener("click", () => {
        cat.classList.add("hidden-cat--found");
        unlockSite("meow");
        setTimeout(() => cat.remove(), 900);
      }, { once: true });
      document.body.appendChild(cat);
    }, 1500);
  }

  // What Did You Think Was Going to Happen?: like the cat, now and then (DONT_PRESS_CHANCE of the pages shown) a tiny
  // faint key with a "!" sits somewhere on the page. Hovered, it says "don't."; pressed, it sinks, and nothing happens.
  const DONT_PRESS_CHANCE = 0.12;
  function placeDontPress() {
    document.querySelector(".dont-press")?.remove();
    if (siteUnlocked("dont-press") ? Math.random() > DONT_PRESS_CHANCE / 4 : Math.random() > DONT_PRESS_CHANCE) return;   // rarer once found
    setTimeout(() => {
      const height = Math.max(document.documentElement.scrollHeight - 160, 400);
      const key = make("button", "dont-press");
      key.type = "button";
      key.dataset.say = "don't.";
      key.innerHTML = '<svg viewBox="0 0 13 11" aria-hidden="true"><rect class="dont-press-key" x="2" y="1" width="9" height="9" rx="2"/>'
        + '<rect class="dont-press-edge" x="2" y="8.3" width="9" height="1.7" rx=".8"/><path class="dont-press-mark" d="M6.5 3v3.2M6.5 7.9v.1"/></svg>';   // our own SVG
      key.setAttribute("aria-label", "A button. Don't press it.");
      key.style.left = `${4 + Math.random() * 90}%`;
      key.style.top = `${140 + Math.random() * (height - 140)}px`;
      key.addEventListener("click", () => {
        key.classList.add("is-pressed");
        key.dataset.say = "…nothing happened.";
        setTimeout(() => unlockSite("dont-press"), 900);
        setTimeout(() => key.remove(), 2600);
      }, { once: true });
      document.body.appendChild(key);
    }, 1700);
  }

  /**
   * A small "Achievement unlocked" toast that slides in at the bottom right, and leaves after a few seconds
   * (a click sends it away at once). Shown the moment the cheevo is earned; one earned while another shows joins
   * it, "2 cheevos unlocked". While the mouse is on it, it stays, and what's earned meanwhile waits until it's gone.
   * Not shown: with the pop-ups switched off (TOASTS_KEY), and for what a first visit earns by itself, before
   * the visitor has done anything (those are on the cheevos page all the same).
   */
  let toastNames = [];   // the cheevos on the toast showing now
  let toastRare = false;
  let toastTimer = 0;
  let toastHeld = null;       // the toast the mouse is on
  let toastsWaiting = [];     // earned meanwhile: showUnlockToast's arguments
  const firstVisit = !Object.keys(siteState().unlocked).length;
  let visitorActed = false;
  for (const type of ["pointerdown", "keydown"]) {
    document.addEventListener(type, () => { visitorActed = true; }, { capture: true, once: true });
  }
  function showUnlockToast(name, text, rare, id) {
    if (memory.get(TOASTS_KEY) === "off" || (firstVisit && !visitorActed)) return;
    if (toastHeld?.isConnected) return void toastsWaiting.push([name, text, rare, id]);
    const showing = document.querySelector(".unlock-toast:not(.unlock-toast--out)");
    toastNames = showing ? [...toastNames, name] : [name];
    toastRare = (showing && toastRare) || rare;
    clearTimeout(toastTimer);
    showing?.remove();
    const many = toastNames.length > 1;
    const toast = make("div", `unlock-toast${toastRare ? " unlock-toast--rare" : ""}${showing ? " unlock-toast--joined" : ""}`);
    toast.setAttribute("role", "status");
    toast.title = "Click to close";
    const icon = make("span", "unlock-toast-icon");
    icon.innerHTML = featIcon(id);   // our own SVG (js/feat-icons.js)
    const words = make("div", "unlock-toast-words");
    words.append(make("span", "unlock-toast-kicker", many ? `${toastNames.length} cheevos unlocked` : rare ? "Rare cheevo unlocked" : "Cheevo unlocked"),
      makeGlitchText("strong", "unlock-toast-name", name),
      make("span", "unlock-toast-text", !many ? text : toastNames.length <= 4 ? `And ${toastNames.slice(0, -1).join(", ")}`
        : `And ${toastNames.slice(-3, -1).join(", ")} and ${format.number(toastNames.length - 3)} more: see them on the cheevos page`));
    toast.append(icon, words);
    const shownAt = performance.now();
    const leave = () => {
      clearTimeout(toastTimer);
      if (toast.classList.contains("unlock-toast--out")) return;
      toast.classList.add("unlock-toast--out");
      setTimeout(() => toast.remove(), 600);
      toastHeld = null;
      for (const waiting of toastsWaiting.splice(0)) showUnlockToast(...waiting);
    };
    toast.addEventListener("click", () => {
      if (performance.now() - shownAt <= 1000) unlockSite("quick-draw");
      leave();
    });
    toast.addEventListener("pointerenter", (event) => {
      if (event.pointerType !== "mouse" || toast.classList.contains("unlock-toast--out")) return;
      toastHeld = toast;
      clearTimeout(toastTimer);
    });
    toast.addEventListener("pointerleave", () => {
      if (toastHeld !== toast) return;
      toastHeld = null;
      toastTimer = setTimeout(leave, 1200);
    });
    (document.querySelector(".arcade[open]") ?? document.body).appendChild(toast);   // (over an open Snake, not behind it)
    toastTimer = setTimeout(leave, many ? 3800 : 3000);
  }

  /** The cheevos page's switch for the pop-ups. */
  function makeToastSwitch() {
    const label = make("label", "feats-toasts");
    const box = make("input");
    box.type = "checkbox";
    box.checked = memory.get(TOASTS_KEY) !== "off";
    box.addEventListener("change", () => setSetting(TOASTS_KEY, box.checked ? "on" : "off"));
    label.append(box, " Show a pop-up when I unlock a cheevo");
    return label;
  }

  // --- The home page's extras -------------------------------------------------------------------------------

  // The search box's placeholder, a different example every few seconds while it's empty: the three ways in.
  const PLACEHOLDERS = ["Profile link, id/name or SteamID64", "steamcommunity.com/id/yourname", "76561198012345678",
    "steamcommunity.com/profiles/76561198…", "custom name"];
  function rotatePlaceholder(input) {
    let at = 0;
    const timer = setInterval(() => {
      if (!input.isConnected) return clearInterval(timer);
      if (input.value) return;
      at = (at + 1) % PLACEHOLDERS.length;
      input.placeholder = PLACEHOLDERS[at];
    }, 3500);
  }

  /** A Steam profile in some text: a profile link (id or profiles, or s.team), or a SteamID64. */
  const looksLikeProfile = (text) => /^(https?:\/\/)?(www\.)?(steamcommunity\.com\/(id|profiles)\/[^\s/]+|s\.team\/p\/\S+)/i.test(text)
    || /^7656119\d{10}$/.test(text);

  /**
   * Under the search box while it's in use and empty: "Paste a Steam link", which reads the clipboard (the browser
   * asks once, or shows its own Paste button) and, a profile there, opens it at once. null where there's no clipboard to read.
   */
  function makePasteHint(form) {
    if (!navigator.clipboard?.readText) return null;
    const input = form.elements.profile;
    const hint = make("button", "paste-hint", "📋 Paste a Steam link");
    hint.type = "button";
    hint.hidden = true;
    const show = () => { hint.hidden = Boolean(input.value); hint.textContent = "📋 Paste a Steam link"; };
    input.addEventListener("focus", show);
    input.addEventListener("input", show);
    input.addEventListener("blur", (event) => { if (event.relatedTarget !== hint) setTimeout(() => { if (document.activeElement !== hint) hint.hidden = true; }, 150); });
    hint.addEventListener("pointerdown", (event) => event.preventDefault());   // (the box keeps its focus)
    hint.addEventListener("click", async () => {
      const text = (await navigator.clipboard.readText().catch(() => "")).trim();
      if (!looksLikeProfile(text)) {
        hint.textContent = text ? "That isn't a Steam profile link" : "Nothing to paste (or not allowed)";
        return;
      }
      input.value = text;
      form.dataset.pasted = "1";   // (pasted, not typed: Patrick Jane)
      hint.hidden = true;
      form.requestSubmit();
    });
    return hint;
  }

  // Your ♡ profile's place, and who on the shelf climbed since you last looked (GET /home, once per home page).
  // SHELF_SEEN_KEY: { steamid: the Hunt Score when you last looked }, a profile opened since: none (its next is the one).
  const SHELF_SEEN_KEY = "cheevio.shelfSeen";
  const SHELF_SEEN_MAX = 60;
  let homeAnswer = null;
  const compactNumber = new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 });

  function forgetShelfSeen(steamid) {
    const seen = memory.get(SHELF_SEEN_KEY, {});
    if (seen && steamid in seen) { delete seen[steamid]; memory.set(SHELF_SEEN_KEY, seen); }
  }

  /** Put the answer on the shelf: "#212 · 48K" under You, a dot on everyone else who went up since. */
  function decorateShelf(shelf, answer) {
    const mine = shelf.querySelector(".shelf-person--mine");
    if (mine && answer.me && !mine.querySelector(".shelf-place")) {
      const place = make("span", "shelf-place", `#${format.number(answer.me.rank)} · ${compactNumber.format(answer.me.score)}`);
      place.title = `#${format.number(answer.me.rank)} on the scoreboard, with ${format.number(answer.me.score)} Hunt Score`;
      mine.querySelector(".shelf-link").appendChild(place);
    }
    const seen = memory.get(SHELF_SEEN_KEY, {}) || {};
    for (const cell of shelf.querySelectorAll(".shelf-person[data-steamid]:not(.shelf-person--mine)")) {
      const id = cell.dataset.steamid;
      const now = answer.scores?.[id];
      if (!Number.isFinite(now)) continue;
      if (!Number.isFinite(seen[id])) { seen[id] = now; continue; }   // the first look: nothing to compare with yet
      if (now <= seen[id] || cell.querySelector(".shelf-up")) continue;
      const up = make("span", "shelf-up");
      up.title = `Up ${format.number(now - seen[id])} Hunt Score since you last looked`;
      cell.querySelector(".shelf-ring").appendChild(up);
      const link = cell.querySelector(".shelf-link");
      link.title = `${link.title} · ${up.title}`;
    }
    memory.set(SHELF_SEEN_KEY, Object.fromEntries(Object.entries(seen).slice(-SHELF_SEEN_MAX)));
  }

  /** The home page's facts: the shelf's place and dots, "Live on Cheevio" (live), the totals. */
  async function fillHome(live, totals) {
    if (!api.enabled) return;
    const shelf = () => app.querySelector(".shelf");
    const ids = [...(shelf()?.querySelectorAll(".shelf-person[data-steamid]") ?? [])].map((cell) => cell.dataset.steamid);
    let answer;
    try { answer = await api.home(ids, myProfile()?.steamid ?? ""); } catch { return; }
    if (!live.isConnected) return;   // left the home page meanwhile
    homeAnswer = answer;
    if (shelf()) decorateShelf(shelf(), answer);
    fillLive(live, answer);
    if (Number.isFinite(answer.players) && answer.players > 0) {
      const board = makeNavLink("", { board: "" });
      board.textContent = `${format.number(answer.players)} ${answer.players === 1 ? "hunter" : "hunters"}`;
      totals.append(board);
      if (answer.games > 0) totals.append(` · ${format.number(answer.games)} games counted`);
      totals.title = "Steam profiles on Cheevio's scoreboard, and the games in their libraries";
    }
  }

  // --- Live on Cheevio: the home page's three lists (People, Hunts, Around Cheevio), from /home and the pulse ---------

  /**
   * One row: its picture (`icon`, a node), a small label, the main line and a quiet one under it. `to`: where it
   * goes (makeNavLink's params), or none (a plain row). The main line's text is the row's name for screen readers.
   */
  function liveRow({ to = null, href = "", icon, label, main, meta = "", extra = null }) {
    const row = to ? makeNavLink("live-row", to) : href ? makeLink("live-row", href) : make("div", "live-row");
    const box = make("span", "live-icon");
    box.appendChild(icon);
    const text = make("span", "live-text");
    const mainLine = make("span", "live-main");
    mainLine.append(...[].concat(main));
    text.append(make("span", "live-label", label), mainLine);
    if (meta) text.appendChild(make("span", "live-meta", meta));
    if (extra) text.appendChild(extra);
    row.append(box, text);
    return row;
  }
  const liveEmoji = (emoji) => make("span", "live-emoji", emoji);
  const liveAvatar = (src) => src ? makeImage("live-avatar", src) : liveEmoji("👤");
  /** A Cheevio account's picture: its first letter (accounts have no pictures). */
  const liveLetter = (name) => make("span", "live-letter", [...String(name)][0]?.toUpperCase() ?? "?");
  /** A game's picture and, once it's in, its name in `title` (from the app list; "a game" until then). */
  function liveGame(appid, title) {
    gameList(appid).then((info) => { if (info?.name) title.textContent = info.name; }).catch(() => {});
    return makeArt("live-art", appid);
  }

  /** About what share of players have an achievement worth `points` (js/score.js's points, turned back). */
  function shareOf(points) {
    const percent = 100 / 10 ** ((points - 10) / 20);
    return percent <= 0.1 ? "0.1% or fewer" : `${percent < 1 ? percent.toFixed(2).replace(/0$/, "") : percent < 10 ? percent.toFixed(1) : Math.round(percent)}%`;
  }

  /** The "Hunting right now" row's lines, from the pulse (renderOnline calls it too: it stays up to date). */
  const LIVE_ONLINE_MIN = 3;   // fewer than this: no row (it would only say it's quiet)
  function renderLiveOnline() {
    const row = document.querySelector("[data-live-online]");
    if (!row) return;
    const count = Number.isFinite(online) ? online : 0;
    row.querySelector(".live-big").textContent = format.number(count);
    row.querySelector(".live-main").textContent = `${format.number(count)} ${count === 1 ? "person" : "people"} on Cheevio`;
    const { members = 0, guests = 0 } = onlineNow ?? {};
    row.querySelector(".live-meta").textContent = onlineNow
      ? `${format.number(members)} ${members === 1 ? "member" : "members"} · ${format.number(guests)} ${guests === 1 ? "guest" : "guests"}`
      : "Right now";
    row.hidden = count < LIVE_ONLINE_MIN;
  }

  // (A row with nothing in it yet isn't shown, so the lists never say "nobody".)
  function fillLive(live, answer) {
    const facts = answer.live ?? {};
    const people = [], hunts = [], around = [];

    // People
    if (facts.account?.name) {
      const { name, number, created } = facts.account;
      const main = [name];
      if (isOgHunter(number)) main.push(make("b", "live-og", "OG"));
      people.push(liveRow({ to: { p: name }, icon: liveLetter(name), label: "Newest on Cheevio", main,
        meta: `Hunter #${format.number(number)}${created ? ` · joined ${format.ago(created)}` : ""}` }));
    }
    if (facts.group?.name) {
      const { steamid, name, avatar, at } = facts.group;
      people.push(liveRow({ to: { u: steamid }, icon: liveAvatar(avatar), label: "Newest group member", main: name,
        meta: `Joined the Steam group ${at ? format.ago(at) : "lately"}` }));
    }
    if (facts.newest?.steamid) {
      const { steamid, name, avatar, at } = facts.newest;
      people.push(liveRow({ to: { u: steamid }, icon: liveAvatar(avatar), label: "Newest on the scoreboard", main: name || "A hunter",
        meta: `First looked up ${format.ago(at)}` }));
    }
    if (facts.og && facts.og.left > 0) {
      const { left, total } = facts.og;
      const bar = make("span", "live-bar");
      const fill = make("i");
      fill.style.width = `${Math.max(2, Math.round(((total - 1 - left) / (total - 1)) * 100))}%`;   // (#1 isn't an OG spot)
      bar.appendChild(fill);
      const signedIn = api.signedIn?.();
      people.push(liveRow({ to: signedIn ? null : { account: "" }, icon: liveEmoji("🏅"), label: "OG spots left",
        main: `${format.number(left)} of ${format.number(total)}`, meta: signedIn ? "Hunters #2 to #1,000 get the OG tag" : "Make an account to grab one", extra: bar }));
    }

    // Hunts
    if (answer.latest?.appid) {
      const { steamid, appid, name, at } = answer.latest;
      const title = make("span", "", "a game");
      hunts.push(liveRow({ to: { u: steamid, app: appid }, icon: liveGame(appid, title), label: "★ Latest perfect", main: title,
        meta: `${name}${at ? ` · ${format.ago(at)}` : ""}` }));
    }
    if (facts.rarest?.appid) {
      const { steamid, name, appid, points } = facts.rarest;
      const title = make("span", "", "a game");
      hunts.push(liveRow({ to: { u: steamid, app: appid }, icon: liveGame(appid, title), label: "💎 Rarest unlock this week", main: title,
        meta: `${shareOf(points)} of players have it · by ${name}` }));
    }
    if (facts.hunted?.appid) {
      const { appid, hunters, unlocks } = facts.hunted;
      const title = make("span", "", "a game");
      hunts.push(liveRow({ href: `https://store.steampowered.com/app/${appid}/`, icon: liveGame(appid, title), label: "🔥 Most hunted this week", main: title,
        meta: `${format.number(unlocks)} ${unlocks === 1 ? "unlock" : "unlocks"} by ${format.number(hunters)} ${hunters === 1 ? "hunter" : "hunters"}` }));
    }
    if (facts.climber?.steamid) {
      const { steamid, name, avatar, gain } = facts.climber;
      hunts.push(liveRow({ to: { u: steamid }, icon: liveAvatar(avatar), label: "📈 Biggest climber today", main: name,
        meta: `+${format.number(gain)} Hunt Score` }));
    }

    // Around Cheevio
    if (answer.challenge?.name) {
      around.push(liveRow({ to: { board: "", among: "challenge" }, icon: liveEmoji(answer.challenge.emblem ?? "📈"),
        label: "This week's challenge", main: answer.challenge.name, meta: `Ends in ${shortUntil(answer.challenge.end)} · any game counts` }));
    }
    if (facts.winner?.steamid) {
      const { steamid, name, points, challenge } = facts.winner;
      const unit = challenge?.unit?.[points === 1 ? 0 : 1] ?? "points";
      around.push(liveRow({ to: { u: steamid }, icon: liveEmoji("🥇"), label: "Latest challenge winner", main: name,
        meta: `${challenge?.name ?? "Weekly challenge"} · ${challenge?.plus ? "+" : ""}${format.number(points)} ${unit}` }));
    }
    const pulseRow = liveRow({ icon: make("span", "live-big"), label: "Hunting right now", main: "", meta: " " });
    pulseRow.dataset.liveOnline = "";
    around.push(pulseRow);
    const feat = facts.feat?.id ? SITE_ACHIEVEMENTS.find(([id]) => id === facts.feat.id) : null;
    if (feat) {
      const [id, featName, , hidden] = feat;
      const secret = hidden && !siteUnlocked(id);   // a secret one you don't have: not spoiled here
      const icon = make("span", "live-feat");
      icon.innerHTML = featIcon(id, secret);   // our own SVG (js/feat-icons.js)
      around.push(liveRow({ to: { achievements: "" }, icon, label: "Latest cheevo", main: secret ? "A secret cheevo" : featName,
        meta: `Unlocked ${format.ago(facts.feat.at)}` }));
    }

    const column = (title, kind, rows) => {
      const box = make("div", `live-col live-col--${kind}`);
      box.append(make("h3", "live-col-title", title), ...rows);
      return box;
    };
    const cols = make("div", "live-cols");
    for (const [title, kind, rows] of [["People", "people", people], ["Hunts", "hunts", hunts], ["Around Cheevio", "around", around]]) {
      if (rows.length) cols.appendChild(column(title, kind, rows));
    }
    const head = make("div", "live-head");
    const heading = make("h2", "live-title");
    heading.append(make("i", "online-dot"), "Live on Cheevio");
    head.append(heading, make("span", "live-note", "Updates every few minutes"));
    live.replaceChildren(head, cols);
    live.hidden = !cols.childElementCount;
    renderLiveOnline();
  }

  function makeTagline() {
    const tagline = make("p", "hero-tagline");
    // The closing line on its own, centred, in the brand gradient.
    tagline.append(
      make("strong", "hero-tagline-lead", "Achievement hunting, on your own terms."),
      "No boundaries on how you play. No limits on what you pursue. Just games, achievements, and the freedom to make every completion your own.",
      make("span", "hero-tagline-rules", "Your library, your rules."),
    );
    return tagline;
  }

  function showHome() {
    setTitle("");
    const hero = make("section", "hero");
    hero.append(
      makeHeroTitle(),
      makeTagline(),
    );

    const form = make("form", "search search--big");
    form.setAttribute("role", "search");
    form.innerHTML = `
      <label class="sr-only" for="home-profile">Steam profile link or custom name</label>
      <input id="home-profile" name="profile" type="text" autocomplete="off" spellcheck="false"
             placeholder="Profile link, id/name or SteamID64">
      <button class="button button--hunt" type="submit" title="Show their achievements">
        <span class="hunt-go-text">Hunt!</span>
        <span class="hunt-go-spark hunt-go-spark--1" aria-hidden="true">✦</span>
        <span class="hunt-go-spark hunt-go-spark--2" aria-hidden="true">✦</span>
        <span class="hunt-go-spark hunt-go-spark--3" aria-hidden="true">✦</span>
      </button>`;
    wireSearch(form);
    // (The search in a row of its own.)
    const searchRow = make("div", "home-search");
    searchRow.appendChild(form);
    hero.appendChild(searchRow);
    const paste = makePasteHint(form);
    if (paste) hero.appendChild(paste);
    rotatePlaceholder(form.elements.profile);
    hero.appendChild(makeLookups("lookups--home"));

    const recent = makeRecent();
    hero.appendChild(recent);

    // Someone new: a profile to look at first (Sylent's own), no Steam link needed.
    if (!recent.childElementCount) {
      const example = makeNavLink("hero-example", { u: OWNER_STEAMID });
      example.textContent = "Just looking? See an example profile →";
      hero.appendChild(example);
    }

    const note = make("p", "hero-note");
    note.append("Your Steam profile and its game details need to be public: ");
    note.appendChild(makeLink("", STEAM_PRIVACY_URL, "privacy settings ↗"));
    hero.appendChild(note);
    const totals = make("p", "home-totals");
    hero.appendChild(totals);
    // Live on Cheevio (fillHome): under the hero, once /home answers.
    const live = make("section", "live");
    live.hidden = true;
    live.setAttribute("aria-label", "Live on Cheevio");
    fillHome(live, totals);

    if (!api.enabled) hero.appendChild(make("p", "hero-note hero-note--warn", "Cheevio's Steam helper is not set up yet (js/config.js)."));
    app.replaceChildren(hero, live);
    placeNotice(true);
    renderLookups();
    if (!recent.childElementCount) form.elements.profile.focus();
  }

  // --- Features (?features) ------------------------------------------------------------------------------------

  // What Cheevio does differently. What it says of Cheevio is what the code does; what it says of other
  // sites comes from their own pages, checked December 2026: if either changes, change this.
  const whyIcon = (body) => `<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" `
    + `stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;

  const WHY_PROMISES = [
    [whyIcon('<path d="M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6z"/><path d="M9 12l2 2 4-4"/>'),
      "Your 100% is yours", "Shut-down servers or broken triggers won't hold your perfect games back. Cheevio never flags or bans profiles."],
    [whyIcon('<path d="M12 4v16M8 20h8M4 7h16"/><path d="M7 7l-3 7a3 3 0 0 0 6 0zM17 7l-3 7a3 3 0 0 0 6 0z"/>'),
      "Same rules for everyone", "The Hunt Score is one formula for every player: how many achievements you have and how rare they are."],
    [whyIcon('<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M17 6l3 3M14 9l2 2"/>'),
      "No sign-in needed", "Paste a profile link and go. A Cheevio account is optional, and it never asks for your Steam login or an email."],
    [whyIcon('<rect x="3" y="8" width="18" height="4" rx="1"/><path d="M5 12v8h14v-8M12 8v12"/><path d="M12 8C10 4 6 4 6 6.5S12 8 12 8zM12 8c2-4 6-4 6-1.5S12 8 12 8z"/>'),
      "Free, without ads", "No paywall, no paid tier, no ads. If support ever comes, it'll be voluntary, any amount, and nothing gets locked."],
    [whyIcon('<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>'),
      "Your stats stay with you", `Loaded profiles are saved in your own browser. An account, if you make one, keeps ${ACCOUNT_SYNCS}: never your Steam login.`],
    [whyIcon('<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/><path d="M3 17.5l9 5 9-5" opacity=".5"/>'),
      "Big libraries welcome", "Thousands of games? Cheevio explores every one, the biggest libraries a stretch a day, and keeps what it has when Steam needs a break.",
      ["How expeditions work →", { expedition: "" }]],
  ];

  // Screenshots (assets/why/), from a demo profile: [picture, title, text].
  const WHY_SHOTS = [
    ["profile", "Your whole hunt at a glance", "Perfect games, completion, playtime, what your library is worth and your Hunt Score, with the games you perfected last up front."],
    ["closest", "Know what to hunt next", "The games you're closest to perfecting, with the achievements still missing and a guide for each one."],
    ["hidden", "No spoilers", "Hidden achievements stay blurred until you click them, so you only see the surprise when you want to."],
    ["wrapped", "Your year, wrapped", "Every year in achievements: your rarest unlock, game of the year, longest streak and more, ready to share."],
    ["hunt-score", "Hunt Score", "Every achievement is worth more the rarer it is, with a bonus for every perfect game. One number for your whole hunt."],
    ["share", "Share images", "Your profile or your Wrapped as a picture, in one click."],
    ["wishlist", "Wishlist deals", "Games on your wishlist that are on sale, and how hard they are to complete."],
    ["country", "Scoreboards", "Rank against everyone, your country, your Steam friends or Cheevio's Steam group, all by Hunt Score, and see who moved up or down this week."],
    ["challenge", "Weekly challenge", "A new goal every Monday, from perfect games to the rarest unlocks. Open to members of Cheevio's Steam group: play anything you like and climb the week's board."],
    ["social", "Your Cheevio profile", "A page at your own name with your cheevos, a showcase, your favorite and perfect games, laid out the way you like. "
      + "Link your Steam profile for the verified mark, and choose who sees your Steam stats: everyone, friends or nobody."],
    ["feed", "Hunt together", "Follow hunters, add friends and see what they unlock and perfect. Say GG, sign guestbooks, "
      + "and ask your friends for help with a tough game, or offer yours."],
    ["cheevos", "Cheevos", "Cheevio's own achievements, many of them hidden, from your first lookup to 100 perfect games. "
      + "Each shows how many hunters have it. The ones from your Steam stats count once your Steam profile is linked."],
    ["account", "One account, every device", `Sign in with a password or a passkey: no email, no Steam login. ${ACCOUNT_SYNCS[0].toUpperCase()}${ACCOUNT_SYNCS.slice(1)} follow you. `
      + "See where you're signed in, sign out a lost device, and download everything your account keeps."],
  ];
  // Each screenshot's size in pixels, so the page keeps its place before it loads: change it with the picture.
  const WHY_SHOT_SIZES = {
    profile: [2112, 1432], closest: [1422, 546], hidden: [2112, 1412], wrapped: [2112, 1318],
    "hunt-score": [2112, 710], share: [1200, 630], wishlist: [1034, 156], country: [1984, 1422],
    challenge: [1984, 1580], social: [1984, 1774], feed: [1984, 1210], cheevos: [1984, 1290], account: [1184, 1214],
  };

  // One row per site: [site, flags or bans players, rarity from, ads, paid tier, without an
  // account]. "–": their own pages don't say. Notes under it: WHY_NOTES.
  const WHY_COLUMNS = ["Can flag or ban you", "Rarity based on", "Ads", "Paid tier", "Use it without an account"];
  const WHY_COMPARE = [
    ["Cheevio", "No, never", "Every Steam player", "None", "None. Maybe voluntary support one day: any amount, nothing locked", "Yes"],
    ["Steam Hunters", "Yes", "Its own players (by default)", "–", "Supporter perks, from $1 a month", "Sign in once to add yourself"],
    ["Exophase", "Yes", "Its own players", "Yes, Premium removes them", "Premium, $12 a year", "Account needed"],
    ["MetaGamerScore", "Yes", "–", "Yes, Patreon removes them", "Patreon, from $3 a month", "Account needed"],
    ["AStats", "Yes", "–", "–", "–", "Most features"],
    ["TrueSteamAchievements", "–", "Its own players", "Yes, Pro removes them", "Pro subscription", "Account needed"],
    ["Completionist.me", "Not for now", "–", "–", "Patreon and donations", "Sign in for some stats"],
  ];
  // Under the table: [mark, text]. The mark is shown in a small badge.
  const WHY_NOTES = [
    ["i", "Rarity from a site's own players changes with who uses that site. Cheevio uses Steam's own numbers, from everyone who owns the game."],
    ["–", "Not stated on their own pages."],
  ];
  // Questions people have before pasting their profile: [question, answer]. An answer may end in a
  // link: [text, address]. Keep them true to what the site and worker/cheevio.js do.
  // The honest part: what Cheevio can't do (yet), or does slower than you might like. Keep it true:
  // when a limit changes (worker/cheevio.js), change it here too.
  const WHY_DOWNSIDES = [
    ["Still in development", "Cheevio is new and made by one person. Now and then something breaks, changes, or looks a little off."],
    ["Not live to the second", "To go easy on Steam, answers are kept for a while: Refresh waits a few minutes (10 for libraries of 1,000+ games), and those load every game fully once a day."],
    ["Huge libraries take a while", "2,500+ games are explored a stretch a day, and it keeps going overnight while you're away. "
      + "The full map takes a few days, about a week for the very biggest."],
    ["Busy days happen", "Everyone shares one daily allowance from Steam. On a busy day, some games wait until the next one."],
    ["Your saved stats live in one browser", `Loaded profiles are kept in the browser you used. An account carries ${ACCOUNT_SYNCS} to every device, `
      + "but a new device loads your Steam stats fresh. The scoreboard still remembers your score."],
    ["Only as good as Steam's data", "Rarity updates on Steam's schedule, and a few games never answer on Steam's side."],
  ];

  const WHY_FAQ = [
    ["Do you need my Steam login?",
      "No. Cheevio only reads what Steam shows to everyone and never asks for your Steam password. A Cheevio account is optional, "
      + "with its own name and password (or a passkey): no email, no Steam login."],
    ["Where does rarity come from?",
      "From Steam itself: the share of everyone who owns a game that has each achievement. Not just the players who use Cheevio."],
    ["Is my data stored anywhere?",
      "Your loaded stats are saved in your own browser, so your profile opens instantly next time. Cheevio's helper keeps Steam's answers for up to 30 days, so it doesn't ask Steam again for games you haven't played since. With an account, Cheevio also keeps its name (public: it's your hunter page's address, ?p=name), a password hash, the devices you're signed in on, "
      + `and ${ACCOUNT_SYNCS} (all of it on the Privacy page, ?privacy). `
      + "Public profiles looked up on Cheevio get a place on the scoreboard. Rather not be on it? Make a Cheevio account, link your Steam profile, "
      + "and hide yourself from your profile's Edit panel. Or ",
      ["send a message", "https://www.sylent.eu/?site=Cheevio#contact"]],
    ["What if my profile is private?",
      "Cheevio can only see what Steam shows publicly. Set your profile and game details to Public in your ",
      ["Steam privacy settings ↗", STEAM_PRIVACY_URL]],
  ];

  // --- Expedition: why a big library is explored a stretch a day ------------------------------------------
  // Keep it true to worker/cheevio.js: EXPEDITION_LIBRARY (2,500), EXPEDITION_DAILY_CALLS (1,000),
  // NIGHT_ACTIVE_DAYS (3), neverPlayed (no call) and UNPLAYED_AGAIN_DAYS (the slower check).

  const EXPEDITION_WHY = [
    [whyIcon('<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14M12 17.5v.01"/>'),
      "Every game is a question", "Cheevio asks Steam about your games one by one. A library of thousands means thousands of questions."],
    [whyIcon('<path d="M3 12a9 9 0 1 0 9-9"/><path d="M12 3v9l5 3"/>'),
      "Steam sets the limit", "Steam lets Cheevio ask about 100,000 questions a day, for every player together. That cap is Steam's: no bigger server can raise it."],
    [whyIcon('<path d="M12 4v16M8 20h8M4 7h16"/><path d="M7 7l-3 7a3 3 0 0 0 6 0zM17 7l-3 7a3 3 0 0 0 6 0z"/>'),
      "Fair for everyone", "One library of 10,000 games could take a tenth of the whole day in one go. A stretch a day leaves room for everyone else to load too."],
  ];

  const EXPEDITION_STEPS = [
    ["Day one starts right away", "Open your profile and the first stretch begins: the games you've played most recently come first, so what matters most to you shows up first."],
    ["Unplayed games go quickly", "A game with no play time usually has no unlocks, so Cheevio doesn't ask Steam about it right away. That's why one day's stretch often covers thousands of games. "
      + "The exceptions (offline play, Family Sharing, some older games) get a slower check later, some each night."],
    ["It keeps going overnight", "Opened your profile in the last 3 days? Cheevio carries on by itself in the quiet hours, so there's more on the map when you're back."],
    ["Away for a while? It waits", "After 3 days without a visit, the overnight runs pause. Nothing explored is lost: open your profile again and it picks up where it left off."],
    ["Your stats grow every day", "Everything explored so far counts straight away: your Hunt Score, perfect games and the scoreboard all grow with each stretch."],
    ["Most take a few days", "The expedition card on your profile shows which day it is and how many are left. The very biggest libraries take about a week."],
    ["Only the first time", "The days are only for the first load. Once every game is on the map, a refresh only asks about what changed, so it takes a few seconds, like any other profile."],
    ["A badge at the finish", "When every game is on the map, you earn the Grand Collector badge, on your profile and the scoreboard, for good."],
  ];

  function showExpeditionInfo() {
    setTitle("Expedition");
    unlockSite("explorer");
    const page = make("article", "why why--expedition");

    const intro = make("header", "why-intro");
    intro.append(
      make("p", "why-kicker", "Expedition"),
      make("h1", "why-title", "Big libraries, a stretch a day."),
      make("p", "why-lead", `A library of ${format.number(EXPEDITION_LIBRARY)} games or more isn't loaded in one go. `
        + "Cheevio explores it a stretch each day until every game is on the map. That's only the first load: "
        + "after that, a refresh takes a few seconds. Here's why, and what to expect."),
    );

    const reasons = make("ul", "why-promises");
    for (const [icon, title, text] of EXPEDITION_WHY) {
      const item = make("li", "why-promise");
      const mark = make("span", "why-promise-icon");
      mark.innerHTML = icon;   // our own SVG
      item.append(mark, make("h2", "why-promise-title", title), make("p", "why-promise-text", text));
      reasons.appendChild(item);
    }

    const how = make("section", "why-honest");
    how.append(make("h2", "why-heading", "How it works"),
      make("p", "why-honest-text", "Nothing to set up. Open your profile, and come back now and then to see the map fill in."));
    const steps = make("ol", "why-downsides exp-steps");
    for (const [title, text] of EXPEDITION_STEPS) {
      const item = make("li", "why-downside");
      item.append(make("h3", "why-downside-title", title), make("p", "why-downside-text", text));
      steps.appendChild(item);
    }
    how.appendChild(steps);

    const honest = make("p", "why-lead exp-info-honest", "To be honest: I'd love to load every library in seconds. "
      + "But Steam limits how many questions Cheevio can ask a day, for the whole site together, and no server changes that. "
      + "A stretch a day is the fairest way I've found to make room for the biggest collections without anyone else waiting. "
      + "Thanks for your patience.");

    page.append(intro, reasons, how, honest);
    app.replaceChildren(page);
  }

  // --- The owner's page (?admin, ?admin=friends, ?admin=accounts) ----------------------------------------
  // Not linked anywhere. Only the owner's address gets an answer (worker/cheevio.js: vipsAdmin); anyone
  // else sees "Page not found". Three tabs: loading a profile and its friends, the Friends of Cheevio (each
  // gets a personal link, ?vip=<code>: unlimited lookups, no expedition stretch, the flair), and Cheevio accounts.
  // ?admin=comments also takes &show=flagged or help, and &by=<name>: one person's comments.

  const ADMIN_TABS = [["load", "Load"], ["friends", "Friends"], ["accounts", "Accounts"], ["comments", "Comments"], ["hidden", "Hidden"],
    ["growth", "Growth"], ["steam", "Costs"], ["preload", "Preload"], ["site", "Site"], ["problems", "Problems"], ["log", "Log"]];

  const VIP_LINK = (code) => `https://cheevio.sylent.eu/?vip=${code}`;

  async function showAdmin() {
    setTitle("Admin");
    app.replaceChildren(makeLoading("Loading…"));
    let vips;
    try {
      ({ vips } = await api.vipList());
    } catch {
      if (new URLSearchParams(location.search).has("admin")) app.replaceChildren(makeMessage("Page not found", "There's nothing here."));
      return;
    }
    if (!new URLSearchParams(location.search).has("admin")) return;   // moved on meanwhile

    const page = make("section", "vip-panel admin-page");
    const head = make("div", "admin-head");
    head.append(make("h1", "admin-title", "Admin"), make("span", "admin-only", "Only you can see this page"));
    const tabBar = make("div", "admin-tabs");
    tabBar.setAttribute("role", "tablist");
    const holder = make("div", "admin-holder");
    page.append(head, tabBar, holder);

    // Friends of Cheevio: its tab's pane (the others are made when first opened).
    const friendsPane = make("section", "admin-friends");
    friendsPane.append(make("p", "vip-panel-text", "Each friend gets a personal link: unlimited profile lookups, no expedition stretch, "
      + "and the Friend of Cheevio flair."));

    const form = make("form", "search vip-panel-add");
    const input = make("input");
    input.type = "text";
    input.placeholder = "Their Steam profile link, id/name or SteamID64";
    input.autocomplete = "off";
    input.spellcheck = false;
    const add = make("button", "button button--primary", "Add friend");
    add.type = "submit";
    form.append(input, add);
    const status = make("p", "vip-panel-status");
    const list = make("ul", "vip-list");
    friendsPane.append(form, status, list);

    const copy = async (text, button) => {
      try {
        await navigator.clipboard.writeText(text);
        button.textContent = "Copied!";
        setTimeout(() => { button.textContent = "Copy link"; }, 1500);
      } catch {
        window.prompt("Copy their link:", text);
      }
    };

    const draw = (rows, fresh = "") => {
      vipIds = new Set(rows.map((row) => row.steamid));   // the flairs follow at once in this tab
      memory.set(VIPS_KEY, [...vipIds]);
      list.replaceChildren(...rows.map((row) => {
        const item = make("li", `vip-row${row.steamid === fresh ? " vip-row--new" : ""}`);
        const who = makeNavLink("vip-who", { u: row.steamid });
        if (row.avatar) who.appendChild(makeImage("vip-avatar", row.avatar));
        const words = make("span", "vip-words");
        words.append(make("strong", "", row.name || row.steamid),
          make("span", "vip-added", `Added ${new Date(row.added * 1000).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}`));
        who.appendChild(words);
        const link = make("button", "button vip-copy", "Copy link");
        link.type = "button";
        link.title = VIP_LINK(row.code);
        link.addEventListener("click", () => copy(VIP_LINK(row.code), link));
        const remove = make("button", "button vip-remove", "Revoke");
        remove.type = "button";
        remove.addEventListener("click", async () => {
          if (!window.confirm(`Take back ${row.name || row.steamid}'s Friend of Cheevio? Their link stops working.`)) return;
          remove.disabled = true;
          try {
            const answer = await api.vipRemove(row.steamid);
            draw(answer.vips ?? answer.friends ?? []);
            status.textContent = `${row.name || row.steamid} is no longer a Friend of Cheevio.`;
          } catch (error) {
            remove.disabled = false;
            status.textContent = error.message;
          }
        });
        item.append(who, link, remove);
        return item;
      }));
      if (!rows.length) list.appendChild(make("li", "vip-empty", "No friends yet. Add one above."));
    };
    draw(vips ?? []);

    // The tabs: each pane made once, when first opened (Accounts asks for its list then), kept as it was after.
    const makers = { load: makeFriendLoader, friends: () => friendsPane, accounts: makeAccountsAdmin, comments: makeCommentsAdmin,
      hidden: makeHiddenAdmin, growth: makeGrowthAdmin, steam: makeSteamAdmin, preload: makePreloadAdmin, site: makeSiteAdmin, problems: makeProblemsAdmin, log: makeLogAdmin };
    const panes = new Map();
    const buttons = new Map();
    const open = (id, focus = false) => {
      if (!panes.has(id)) panes.set(id, makers[id]());
      for (const [key, button] of buttons) {
        button.setAttribute("aria-selected", String(key === id));
        button.tabIndex = key === id ? 0 : -1;
      }
      holder.replaceChildren(panes.get(id));
      const params = new URLSearchParams(location.search);
      if ((params.get("admin") || "load") !== id) {
        params.set("admin", id === "load" ? "" : id);
        params.delete("show");
        params.delete("by");
        history.replaceState(history.state, "", `?${params}`.replace(/=(&|$)/, "$1"));
      }
      if (focus) holder.querySelector("input")?.focus();
    };
    for (const [id, label] of ADMIN_TABS) {
      const button = make("button", "admin-tab", label);
      button.type = "button";
      button.dataset.tab = id;
      button.setAttribute("role", "tab");
      button.addEventListener("click", () => open(id, true));
      button.addEventListener("keydown", (event) => {   // ← → between the tabs
        if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
        const ids = ADMIN_TABS.map(([key]) => key);
        const next = ids[(ids.indexOf(id) + (event.key === "ArrowRight" ? 1 : ids.length - 1)) % ids.length];
        open(next);
        buttons.get(next).focus();
      });
      buttons.set(id, button);
      tabBar.appendChild(button);
    }
    const asked = new URLSearchParams(location.search).get("admin");
    open(ADMIN_TABS.some(([id]) => id === asked) ? asked : "load", true);
    app.replaceChildren(page);   // (shown now: bringing in the earlier friends below can take a while)
    holder.querySelector("input")?.focus();
    // Flagged comments waiting: their count on the Comments tab, whichever tab is open.
    if (!panes.has("comments")) {
      api.adminComments(0, true).then((answer) => adminTabCount("comments", answer.flagged ?? 0, answer.serious > 0), () => {});
    }

    if (!panes.has("problems")) {
      api.adminProblems().then(({ problems = [] }) => { const bad = problems.filter((row) => row.bad).length; adminTabCount("problems", bad, true); }, () => {});
    }

    // Friends of Cheevio from before the panel (hand-written in FLAIRS, their links in the VIP_CODES
    // secrets): brought in once, so every friend is listed here. Their old links keep working too.
    const listed = new Set((vips ?? []).map((row) => row.steamid));
    const older = Object.entries(FLAIRS)
      .filter(([steamid, flairs]) => flairs.some((flair) => flair.kind === "friend") && !listed.has(steamid))
      .map(([steamid]) => steamid);
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const profile = input.value.trim();
      if (!profile) return;
      add.disabled = true;
      status.textContent = "Adding…";
      try {
        const answer = await api.vipAdd(profile);
        draw(answer.vips ?? answer.friends ?? [], answer.added?.steamid);   // (an older helper called the list "friends")
        input.value = "";
        status.replaceChildren(`${answer.added?.name || "They"} ${answer.added ? "is a Friend of Cheevio. " : ""}`);
        if (answer.added?.code) {
          const button = make("button", "button button--primary vip-copy", "Copy link");
          button.type = "button";
          button.addEventListener("click", () => copy(VIP_LINK(answer.added.code), button));
          status.append(make("code", "vip-link", VIP_LINK(answer.added.code)), button);
        }
      } catch (error) {
        status.textContent = error.message;
      } finally {
        add.disabled = false;
      }
    });

    if (older.length) {
      status.textContent = `Bringing in ${older.length} earlier ${older.length === 1 ? "friend" : "friends"}…`;
      let latest = null;
      for (const steamid of older) {
        if (!page.isConnected) return;   // moved on meanwhile
        try { latest = await api.vipAdd(steamid); } catch { /* one that fails stays out; the next visit tries again */ }
      }
      if (latest) draw(latest.vips ?? latest.friends ?? []);
      status.textContent = latest ? "Earlier friends brought in: each has a new link (their old one still works)." : "";
    }
  }

  /**
   * The owner's panel: a Steam profile and its friends (worker/cheevio.js: /vips/friends), to pick which to load.
   * Each loads here, as opening it would (two at a time): on the scoreboard once all its games are in.
   */
  function makeFriendLoader() {
    const LOAD_AT_ONCE = 2;
    const STATUS = { board: "On the scoreboard", counting: "Being counted", queued: "In tonight's preload", hidden: "Taken off (hidden)" };
    const section = make("section", "admin-loader");
    const form = make("form", "search vip-panel-add");
    const input = make("input");
    Object.assign(input, { type: "text", placeholder: "A Steam profile link, id/name or SteamID64", autocomplete: "off", spellcheck: false });
    const find = make("button", "button button--primary", "Find friends");
    find.type = "submit";
    form.append(input, find);
    const status = make("p", "vip-panel-status");
    status.setAttribute("role", "status");
    const tools = make("div", "loader-tools");
    tools.hidden = true;
    const pickNew = make("button", "button button--small", "Select all not on the scoreboard");
    const pickNone = make("button", "button button--small", "Select none");
    const load = make("button", "button button--primary button--small", "Load selected");
    const stop = make("button", "button button--small", "Stop");
    for (const button of [pickNew, pickNone, load, stop]) button.type = "button";
    stop.hidden = true;
    const count = make("span", "loader-count");
    const order = make("select", "account-input loader-order");
    order.setAttribute("aria-label", "Order");
    for (const [value, label] of [["suggested", "Not loaded first"], ["fewest", "Fewest games first"], ["most", "Most games first"], ["name", "By name"]]) {
      order.appendChild(Object.assign(make("option", "", label), { value }));
    }
    tools.append(order, pickNew, pickNone, load, stop, count);
    const list = make("ul", "vip-list loader-list");
    section.append(make("p", "vip-panel-text", "Paste a Steam profile: it's listed with its Steam friends. Tick the ones to load and they load here, "
        + "as if opened (keep this tab open), and go on the scoreboard once all their games are in. Private ones can't be loaded."),
      form, status, tools, list);

    let rows = [];   // { person, box, state, line }
    let running = false;
    let stopped = false;
    const picked = () => rows.filter((row) => row.box.checked && !row.box.disabled);
    const recount = () => {
      const chosen = picked();
      const games = chosen.reduce((sum, row) => sum + (row.person.games ?? 0), 0);
      const unknown = chosen.some((row) => row.person.games == null);
      count.textContent = `${chosen.length} selected${chosen.length ? ` · ${unknown ? "at least " : ""}${format.number(games)} games` : ""}`;
      load.disabled = running || !chosen.length;
    };
    // A row's game count: known, being asked, or private (0 from Steam: no games, or its game details are hidden).
    const gamesText = (person) => person.games == null ? (canLoad(person) ? "counting games…" : "") : person.games === 0 ? "no games visible"
      : `${format.number(person.games)} ${person.games === 1 ? "game" : "games"}`;
    const sortRows = () => {
      const [own, ...others] = rows;
      if (!own) return;
      const size = (row) => row.person.games ?? Infinity;
      const byName = (a, b) => (a.person.name || "").localeCompare(b.person.name || "");
      const ready = (row) => Number(canLoad(row.person)) * 2 - Number(row.person.status === "board");
      const compare = {
        suggested: (a, b) => ready(b) - ready(a) || byName(a, b),
        fewest: (a, b) => Number(canLoad(b.person)) - Number(canLoad(a.person)) || size(a) - size(b) || byName(a, b),
        most: (a, b) => Number(canLoad(b.person)) - Number(canLoad(a.person)) || (b.person.games ?? -1) - (a.person.games ?? -1) || byName(a, b),
        name: byName,
      }[order.value];
      rows = [own, ...others.sort(compare)];
      list.replaceChildren(...rows.map((row) => row.item));
    };
    order.addEventListener("change", sortRows);
    // The counts Cheevio doesn't know yet: asked from Steam, a few profiles at a time (one call each), for this list only.
    let sizeTurn = 0;
    const fillSizes = async () => {
      const turn = ++sizeTurn;
      const todo = rows.filter((row) => row.person.games == null && canLoad(row.person));
      for (let i = 0; i < todo.length; i += 10) {
        if (turn !== sizeTurn || !section.isConnected) return;
        const batch = todo.slice(i, i + 10);
        const answer = await api.vipSizes(batch.map((row) => row.person.steamid)).catch(() => null);
        if (turn !== sizeTurn) return;
        for (const row of batch) {
          const games = answer?.sizes?.[row.person.steamid];
          if (games == null) { row.games.textContent = "games unknown"; continue; }
          row.person.games = games;
          row.games.textContent = gamesText(row.person);
        }
        recount();
      }
      if (order.value === "fewest" || order.value === "most") sortRows();
    };
    const canLoad = (person) => person.public && person.status !== "hidden";

    const makeRow = (person, own) => {
      const item = make("li", `vip-row loader-row${own ? " loader-row--own" : ""}`);
      const pick = make("label", "loader-pick");
      const box = make("input");
      box.type = "checkbox";
      box.disabled = !canLoad(person);
      box.checked = own && canLoad(person) && person.status !== "board";
      box.addEventListener("change", recount);
      if (person.avatar) pick.appendChild(makeImage("vip-avatar", person.avatar));
      const words = make("span", "vip-words");
      const state = make("span", "vip-added loader-state");
      state.textContent = !person.public ? "Private" : STATUS[person.status] ?? "Not loaded yet";
      const games = make("span", "loader-games", gamesText(person));
      const name = make("strong", "", `${person.name || person.steamid}${own ? " (the profile you pasted)" : ""}`);
      name.append(" ", games);
      words.append(name, state);
      pick.prepend(box);
      pick.appendChild(words);
      const open = makeNavLink("button vip-copy", { u: person.steamid });
      open.textContent = "Open";
      // Recount: its count started again on the helper, then loaded fresh from Steam here (a stuck count, a wrong score).
      const recountButton = make("button", "button vip-copy", "Recount");
      recountButton.type = "button";
      recountButton.hidden = !canLoad(person);
      const row = { person, box, state, item, games };
      recountButton.addEventListener("click", async () => {
        if (running) return;
        recountButton.disabled = true;
        try {
          await api.adminRecount(person.steamid);
          item.classList.remove("is-on", "is-done", "is-stopped");
          await loadOne(row, true);
        } catch (error) {
          state.textContent = error.message;
        }
        recountButton.disabled = false;
      });
      item.append(pick, recountButton, open);
      if (person.status === "board") item.classList.add("is-on");
      return row;
    };

    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const profile = input.value.trim();
      if (!profile || running) return;
      find.disabled = true;
      status.textContent = "Asking Steam for the profile and its friends…";
      try {
        const answer = await api.vipFriends(profile);
        rows = [makeRow(answer.player, true), ...answer.friends.map((person) => makeRow(person, false))];
        sortRows();
        fillSizes();
        const onBoard = answer.friends.filter((person) => person.status === "board").length;
        status.textContent = answer.private ? `${answer.player.name || "This profile"}'s friends list is private: only the profile itself can be loaded.`
          : `${answer.player.name || "This profile"} has ${format.number(answer.total)} Steam ${answer.total === 1 ? "friend" : "friends"}`
            + `${answer.total > answer.friends.length ? ` (the first ${answer.friends.length} listed)` : ""}, ${format.number(onBoard)} on the scoreboard already.`;
        tools.hidden = false;
        recount();
      } catch (error) {
        status.textContent = error.message;
      } finally {
        find.disabled = false;
      }
    });
    pickNew.addEventListener("click", () => {
      for (const row of rows) if (!row.box.disabled) row.box.checked = !["board", "counting"].includes(row.person.status);
      recount();
    });
    pickNone.addEventListener("click", () => { for (const row of rows) row.box.checked = false; recount(); });
    stop.addEventListener("click", () => { stopped = true; stop.disabled = true; status.textContent = "Stopping after the ones loading now…"; });

    /** One profile, loaded as opening it would: resolves when all its games are in (or the load stopped). */
    const loadOne = (row, fresh = false) => new Promise((resolve) => {
      const state = newLoad();
      const show = () => {
        const profile = state.profile;
        if (!profile) return;
        const total = profile.games?.length ?? 0;
        if (row.person.games !== total) { row.person.games = total; row.games.textContent = gamesText(row.person); }
        const over = state.savedAt || !profile.public || !total || state.outForToday || state.checked >= total;
        row.state.textContent = !profile.public ? "Private" : !total ? "No games to count"
          : state.outForToday ? `Stopped at ${format.number(state.checked)} of ${format.number(total)} games (a limit): open it to carry on`
          : over ? `Loaded: ${format.number(total)} games. On the scoreboard in a minute`
          : `Loading… ${format.number(state.checked)} of ${format.number(total)} games`;
        if (over) { state.onProgress = null; row.item.classList.add(state.outForToday ? "is-stopped" : "is-done"); resolve(); }
      };
      state.onProgress = show;
      row.state.textContent = "Looking it up…";
      loadInto(state, row.person.steamid, { fresh }).then(show, (error) => {
        row.state.textContent = error.message || "Couldn't load it";
        row.item.classList.add("is-stopped");
        resolve();
      });
    });

    load.addEventListener("click", async () => {
      const queue = picked();
      if (!queue.length) return;
      running = true;
      stopped = false;
      stop.hidden = false;
      stop.disabled = false;
      for (const button of [find, pickNew, pickNone]) button.disabled = true;
      for (const row of rows) row.box.disabled = true;
      recount();
      let done = 0;
      const next = async () => {
        while (queue.length && !stopped && section.isConnected) {
          const row = queue.shift();
          row.box.checked = false;
          await loadOne(row);
          done++;
          status.textContent = `Loaded ${done} of ${done + queue.length}…`;
        }
      };
      showLoading(status);
      await Promise.all(Array.from({ length: LOAD_AT_ONCE }, next));
      running = false;
      stop.hidden = true;
      for (const button of [find, pickNew, pickNone]) button.disabled = false;
      for (const row of rows) row.box.disabled = !canLoad(row.person);
      status.textContent = `${done} loaded${queue.length ? `, ${queue.length} left (stopped)` : ""}. The scoreboard catches up within a minute.`;
      recount();
    });
    return section;
  }

  /** A small helper for the owner's tabs: a status line, and a button that keeps its own busy state. */
  function adminStatus() {
    const line = make("p", "vip-panel-status");
    line.setAttribute("role", "status");
    return line;
  }
  function adminButton(label, className = "button button--small") {
    const button = make("button", className, label);
    button.type = "button";
    return button;
  }
  /** Run `work` with `button` disabled; its error (if any) into `status`. */
  async function adminDo(button, status, work) {
    button.disabled = true;
    try { await work(); } catch (error) { status.textContent = error.message; }
    button.disabled = false;
  }
  const adminWhen = (ms) => (ms ? format.ago(Math.floor(ms / 1000)) : "never");
  /** What the word filter found in a message. */
  const adminFlag = (flag) => make("span", `admin-flag admin-flag--${flag.level}`, [flag.words.length ? `${flag.level === "serious" ? "Slur" : "Swearing"}: ${flag.words.join(", ")}` : "",
    flag.mine?.length ? `My words: ${flag.mine.join(", ")}` : ""].filter(Boolean).join(" · "));
  const adminDay = (seconds) => new Date(seconds * 1000).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });

  /**
   * A small window that asks before something is done to a person: a title, a line, how long (`lengths`: [days, label],
   * or none), and a reason they'll see. → { days, why }, or null when closed.
   */
  function adminAsk({ title, text, lengths = [], reason = "", yes }) {
    return new Promise((resolve) => {
      const box = make("dialog", "admin-ask");
      const form = make("form", "admin-ask-form");
      form.method = "dialog";
      form.append(make("h2", "admin-ask-title", title), make("p", "vip-panel-text", text));
      box.setAttribute("aria-label", title);
      let days = lengths[1]?.[0] ?? 0;
      if (lengths.length) {
        const row = make("div", "hunter-edit-choices");
        for (const [value, label] of lengths) {
          const chip = adminButton(label, "social-pick-chip");
          chip.setAttribute("aria-pressed", String(value === days));
          chip.addEventListener("click", () => {
            days = value;
            for (const other of row.children) other.setAttribute("aria-pressed", String(other === chip));
          });
          row.appendChild(chip);
        }
        form.appendChild(row);
      }
      const why = make("input", "account-input");
      Object.assign(why, { type: "text", maxLength: 120, placeholder: "Reason (you can leave it empty)", autocomplete: "off" });
      why.setAttribute("aria-label", "Reason");
      form.append(why, make("p", "admin-tile-note", reason));
      const go = make("button", "button button--primary button--small", yes);
      go.type = "submit";
      const cancel = adminButton("Cancel");
      cancel.addEventListener("click", () => box.close());
      const buttons = make("div", "admin-row-tools");
      buttons.append(go, cancel);
      form.appendChild(buttons);
      let answer = null;
      form.addEventListener("submit", () => { answer = { days, why: why.value.trim() }; });
      box.addEventListener("click", (event) => { if (event.target === box) box.close(); });
      box.addEventListener("close", () => { box.remove(); resolve(answer); });
      box.appendChild(form);
      document.body.appendChild(box);
      box.showModal();
    });
  }

  /** A small window to write one person a note, which goes to their bell. → the text, or null when closed. */
  function adminWrite(name) {
    return new Promise((resolve) => {
      const box = make("dialog", "admin-ask");
      const form = make("form", "admin-ask-form");
      form.method = "dialog";
      const title = `Message ${name}`;
      box.setAttribute("aria-label", title);
      const text = make("textarea", "account-input admin-notice-text");
      Object.assign(text, { rows: 4, maxLength: 300, required: true, placeholder: "Please pick another name: yours looks like Steam's own support." });
      text.setAttribute("aria-label", "Your message");
      const left = make("span", "admin-tile-note", "300 letters left");
      text.addEventListener("input", () => { left.textContent = `${300 - text.value.length} letters left`; });
      const go = make("button", "button button--primary button--small", "Send");
      go.type = "submit";
      const cancel = adminButton("Cancel");
      cancel.addEventListener("click", () => box.close());
      const buttons = make("div", "admin-row-tools");
      buttons.append(go, cancel, left);
      form.append(make("h2", "admin-ask-title", title), make("p", "vip-panel-text", "It shows in their bell as \"Message from Cheevio\". They can't answer it."), text, buttons);
      let answer = null;
      form.addEventListener("submit", () => { answer = text.value.trim() || null; });
      box.addEventListener("click", (event) => { if (event.target === box) box.close(); });
      box.addEventListener("close", () => { box.remove(); resolve(answer); });
      box.appendChild(form);
      document.body.appendChild(box);
      box.showModal();
    });
  }

  /** The comment ban's button for one person. `banned`: null, or { until (0: for good), why }. `changed(now)` after. */
  function adminBanButton(name, banned, status, changed) {
    const button = adminButton(banned ? "Let them comment" : "Ban from commenting", `button button--small${banned ? "" : " vip-remove"}`);
    if (banned) button.title = `${banned.until ? `Banned until ${adminDay(banned.until)}` : "Banned for good"}${banned.why ? `: ${banned.why}` : ""}`;
    button.addEventListener("click", () => adminDo(button, status, async () => {
      let ask = { days: 0, why: "" };
      if (!banned) {
        ask = await adminAsk({ title: `Stop ${name} commenting?`, text: "No comments, and no notes when asking for help. They can still use everything else on Cheevio.",
          lengths: [[1, "1 day"], [7, "1 week"], [30, "1 month"], [-1, "For good"]], reason: "They see the reason when they try to comment.", yes: "Ban" });
        if (!ask) return;
      }
      const { commentBan } = await api.accountBan(name, ask.days, ask.why);
      status.textContent = !commentBan ? `${name} can comment again.`
        : commentBan.until ? `${name} can't comment until ${adminDay(commentBan.until)}.` : `${name} can't comment any more.`;
      changed(commentBan);
    }));
    return button;
  }

  // --- Comments: the newest anywhere, with delete and a ban on their writer ----------------------------------
  function makeCommentsAdmin() {
    const section = make("section", "admin-comments");
    const status = adminStatus();
    const list = make("ul", "vip-list admin-comment-list");
    const more = adminButton("Older comments");
    more.hidden = true;
    // All of them, or only the ones the word filter flagged (worker/social.js: commentFlag) that nobody let be yet.
    const filter = make("div", "hunter-edit-choices admin-comment-filter");
    const params = new URLSearchParams(location.search);
    let by = params.get("by") ?? "";   // one person's only
    let onlyFlagged = !by && params.get("show") === "flagged";
    let helpNotes = !by && params.get("show") === "help";
    const allChip = adminButton("All", "social-pick-chip");
    const flaggedChip = adminButton("Flagged", "social-pick-chip");
    const helpChip = adminButton("Help notes", "social-pick-chip");
    const wordsChip = adminButton("My words", "social-pick-chip");
    let has = "";          // only the comments with this in them
    let myWords = false;   // the owner's own words for the filter, in place of the comments
    const drawFilter = () => {
      allChip.setAttribute("aria-pressed", String(!onlyFlagged && !helpNotes && !by && !has && !myWords));
      flaggedChip.setAttribute("aria-pressed", String(onlyFlagged));
      helpChip.setAttribute("aria-pressed", String(helpNotes));
      wordsChip.setAttribute("aria-pressed", String(myWords));
      person.hidden = !by && !has;
      personName.textContent = by || `"${has}"`;
      clear.textContent = by ? "Delete all their comments" : "Delete all of these";
      personCount.textContent = "";
      wordsPane.hidden = !myWords;
    };
    const wordsPane = makeWordsAdmin();
    filter.append(allChip, flaggedChip, helpChip, wordsChip);
    const find = make("form", "search vip-panel-add admin-comment-find");
    const findName = make("input");
    Object.assign(findName, { type: "search", autocomplete: "off", spellcheck: false, maxLength: 100 });
    findName.setAttribute("aria-label", "Find comments");
    const findBy = make("select", "account-input admin-find-by");
    findBy.setAttribute("aria-label", "Look for");
    for (const [value, label] of [["has", "Words"], ["by", "Person"]]) findBy.appendChild(Object.assign(make("option", "", label), { value }));
    const hint = () => { findName.placeholder = findBy.value === "by" ? "The person's name" : "A word or a link in any comment"; };
    findBy.addEventListener("change", hint);
    if (by) findBy.value = "by";
    hint();
    const findGo = make("button", "button", "Find");
    findGo.type = "submit";
    find.append(findBy, findName, findGo);
    find.addEventListener("submit", (event) => {
      event.preventDefault();
      const asked = findName.value.trim();
      if (!asked) return;
      if (findBy.value === "has" && asked.length < 3) { status.textContent = "Type at least 3 letters."; return; }
      show(findBy.value === "by" ? { name: asked } : { words: asked });
    });
    // One person's: who, and all of it gone at once (spam).
    const person = make("div", "admin-person");
    const personName = make("strong");
    const personText = make("span", "vip-words");
    const personCount = make("span", "vip-added");
    personText.append(personName, personCount);
    const clear = adminButton("Delete all their comments", "button button--small vip-remove");
    clear.addEventListener("click", () => adminDo(clear, status, async () => {
      if (has) {
        const text = has;
        if (window.prompt(`Delete every comment with "${text}" in it (${personCount.textContent}), with the replies under them? This can't be undone.\nType DELETE to confirm:`) !== "DELETE") return;
        const { deleted } = await api.adminCommentsClearText(text);
        await show({ words: text });
        status.textContent = `${counted(deleted, "comment", "comments")} deleted.`;
        return;
      }
      if (window.prompt(`Delete every comment ${by} wrote, everywhere, with the replies under them? This can't be undone.\nType the name to confirm:`) !== by) return;
      const name = by;
      const { deleted } = await api.adminCommentsClear(name);
      await show({ name });
      status.textContent = `${counted(deleted, "comment", "comments")} by ${name} deleted.`;
    }));
    person.append(personText, clear);
    section.append(make("p", "vip-panel-text", "The newest comments from every guestbook. Delete one (its replies go with it), "
      + "or stop its writer commenting anywhere (their account stays). The word filter flags slurs and swearing (in English, and My words): "
      + "flagged comments are still posted, for you to look at. Comments people reported are listed with them."), find, filter, person, wordsPane, status, list, more);
    let last = 0;
    const counts = (answer) => {
      flaggedChip.textContent = answer.flagged ? `Flagged · ${format.number(answer.flagged)}` : "Flagged";
      flaggedChip.classList.toggle("is-alert", answer.serious > 0);
      adminTabCount("comments", answer.flagged ?? 0, answer.serious > 0);
    };

    const banButton = (name, banned) => {
      const button = adminBanButton(name, banned, status, (now) => {
        for (const other of list.querySelectorAll(`[data-author="${CSS.escape(name)}"] .admin-ban`)) other.replaceWith(banButton(name, now));
      });
      button.classList.add("admin-ban");
      return button;
    };

    /** The notes people wrote when asking for help with a game. */
    const drawHelp = (rows) => {
      for (const row of rows) {
        const item = make("li", `vip-row admin-comment${row.flag ? ` admin-comment--${row.flag.level}` : ""}`);
        item.dataset.author = row.name;
        const words = make("div", "admin-comment-words");
        const head = make("div", "admin-comment-head");
        const who = makeNavLink("", hunterTo(row.name));
        who.textContent = row.name;
        head.append(who, " asked for help with ", make("strong", "", row.game), " · ", format.ago(row.created));
        words.appendChild(head);
        if (row.flag) words.appendChild(adminFlag(row.flag));
        words.appendChild(make("p", "admin-comment-text", row.note));
        const tools = make("div", "admin-row-tools");
        const remove = adminButton("Delete", "button button--small vip-remove");
        remove.addEventListener("click", () => adminDo(remove, status, async () => {
          if (!window.confirm(`Take down ${row.name}'s help request for ${row.game}?`)) return;
          await api.adminHelpDelete(row.name, row.appid);
          item.remove();
          status.textContent = "Taken down.";
        }));
        tools.append(remove);
        if (row.flag) {
          const ok = adminButton("Looks fine");
          ok.addEventListener("click", () => adminDo(ok, status, async () => {
            await api.adminHelpOk(row.name, row.appid);
            item.querySelector(".admin-flag")?.remove();
            item.classList.remove("admin-comment--serious", "admin-comment--language");
            ok.remove();
            status.textContent = "Noted: it won't be flagged again.";
          }));
          tools.append(ok);
        }
        tools.append(banButton(row.name, row.banned));
        item.append(words, tools);
        list.appendChild(item);
      }
    };

    const draw = (comments) => {
      for (const row of comments) {
        const item = make("li", "vip-row admin-comment");
        if (row.author) item.dataset.author = row.author;
        const words = make("div", "admin-comment-words");
        const head = make("div", "admin-comment-head");
        const who = row.author ? makeNavLink("", hunterTo(row.author)) : make("span", "", "(deleted account)");
        if (row.author) who.textContent = row.author;
        const where = row.profile ? makeNavLink("", hunterTo(row.profile)) : make("span", "", row.appid ? "an achievement" : "(deleted)");
        if (row.profile) where.textContent = row.profile;
        head.append(who, row.parent ? " replied on " : " on ", where, row.appid ? ` (Steam app ${row.appid}) · ` : "'s guestbook · ", format.ago(row.created));
        if (row.reports) head.append(" ", make("span", "admin-flag admin-flag--serious", `Reported by ${counted(row.reports, "person", "people")}`));
        const said = make("p", "admin-comment-text", row.text);
        if (has) markText(said, row.text, has);
        words.append(head, said);
        if (row.flag) {
          words.insertBefore(adminFlag(row.flag), words.lastChild);
          item.classList.add(`admin-comment--${row.flag.level}`);
        }
        const tools = make("div", "admin-row-tools");
        const remove = adminButton("Delete", "button button--small vip-remove");
        remove.addEventListener("click", () => adminDo(remove, status, async () => {
          if (!window.confirm("Delete this comment, and its replies?")) return;
          await api.adminCommentDelete(row.id);
          item.remove();
          status.textContent = "Deleted.";
        }));
        tools.append(remove);
        if (row.flag || row.reports) {
          const ok = adminButton("Looks fine");
          ok.addEventListener("click", () => adminDo(ok, status, async () => {
            await api.adminCommentOk(row.id);
            for (const flag of item.querySelectorAll(".admin-flag")) flag.remove();
            item.classList.remove("admin-comment--serious", "admin-comment--language");
            ok.remove();
            if (onlyFlagged) item.remove();
            status.textContent = "Off the flagged list.";
          }));
          tools.append(ok);
        }
        if (row.author) tools.append(banButton(row.author, row.banned));
        if (row.author && !by && !has) {
          const all = adminButton("All theirs");
          all.title = `Every comment ${row.author} wrote`;
          all.addEventListener("click", () => show({ name: row.author }));
          tools.append(all);
        }
        item.append(words, tools);
        list.appendChild(item);
        last = row.id;
      }
    };
    const load = async () => {
      showLoading(status);
      try {
        if (helpNotes) {
          const { help = [], total = 0 } = await api.adminHelp();
          if (!helpNotes) return;   // (another list asked for meanwhile)
          drawHelp(help);
          status.textContent = `${counted(total, "help request", "help requests")} with a note.`;
          more.hidden = true;
          if (!help.length) list.appendChild(make("li", "vip-empty", "No help notes right now."));
          return;
        }
        if (myWords) { status.textContent = ""; return; }
        const asked = by + "|" + has;
        const answer = await api.adminComments(last, onlyFlagged, by, has);
        if (asked !== by + "|" + has || helpNotes || myWords) return;
        draw(answer.comments ?? []);
        counts(answer);
        if (by || has) {
          const found = (by ? answer.theirs : answer.found) ?? 0;
          personCount.textContent = counted(found, "comment", "comments");
          clear.hidden = !found;
        }
        status.textContent = by || has ? "" : onlyFlagged ? `${format.number(answer.flagged ?? 0)} flagged, of ${format.number(answer.total ?? 0)} comments.`
          : `${format.number(answer.total ?? 0)} comments in all.`;
        more.hidden = (answer.comments ?? []).length < 50;
        if (!list.children.length) list.appendChild(make("li", "vip-empty", has ? "No comments with that in them." : by ? "No comments by that name." : onlyFlagged ? "Nothing flagged." : "No comments yet."));
      } catch (error) {
        status.textContent = error.message;
      }
    };
    more.addEventListener("click", () => adminDo(more, status, load));
    const show = ({ flagged = false, help = false, name = "", words = "", mine = false } = {}) => {
      has = words;
      myWords = mine;
      onlyFlagged = flagged;
      helpNotes = help;
      by = name;
      drawFilter();
      last = 0;
      list.replaceChildren();
      more.hidden = true;
      return load();
    };
    allChip.addEventListener("click", () => show());
    flaggedChip.addEventListener("click", () => show({ flagged: true }));
    helpChip.addEventListener("click", () => show({ help: true }));
    wordsChip.addEventListener("click", () => show({ mine: true }));
    drawFilter();
    load();
    return section;
  }

  /** `text` in `element`, every `find` in it marked (upper or lower case). */
  function markText(element, text, find) {
    const parts = [];
    const [low, wanted] = [text.toLowerCase(), find.toLowerCase()];
    let at = 0;
    for (let hit = low.indexOf(wanted); hit >= 0 && low.length === text.length; hit = low.indexOf(wanted, at)) {
      parts.push(text.slice(at, hit), make("mark", "admin-mark", text.slice(hit, hit + wanted.length)));
      at = hit + wanted.length;
    }
    element.replaceChildren(...parts, text.slice(at));
  }

  /** The owner's own words for the word filter: each only flagged, or its comment not posted at all. */
  function makeWordsAdmin() {
    const pane = make("div", "admin-words");
    const status = adminStatus();
    const form = make("form", "admin-word-form");
    const word = make("input", "account-input");
    Object.assign(word, { type: "text", maxLength: 40, placeholder: "A word, or part of a link", autocomplete: "off", spellcheck: false });
    word.setAttribute("aria-label", "A word for the filter");
    const how = make("select", "account-input");
    how.setAttribute("aria-label", "What happens");
    for (const [value, label] of [["0", "Flag it for me"], ["1", "Don't let it be posted"]]) how.appendChild(Object.assign(make("option", "", label), { value }));
    const add = make("button", "button button--primary button--small", "Add");
    add.type = "submit";
    form.append(word, how, add);
    const list = make("ul", "vip-list");
    const draw = (rows) => {
      list.replaceChildren(...rows.map((row) => {
        const item = make("li", "vip-row");
        const words = make("span", "vip-words admin-word");
        words.append(make("strong", "", row.word), make("span", `admin-word-how${row.stop ? " is-stop" : ""}`, row.stop ? "Can't be posted" : "Flagged for you"));
        const turn = adminButton(row.stop ? "Only flag it" : "Don't let it be posted");
        turn.addEventListener("click", () => adminDo(turn, status, async () => { draw((await api.adminWordSet(row.word, !row.stop)).words ?? []); }));
        const remove = adminButton("Remove", "button button--small vip-remove");
        remove.addEventListener("click", () => adminDo(remove, status, async () => { draw((await api.adminWordRemove(row.word)).words ?? []); }));
        item.append(words, turn, remove);
        return item;
      }));
      if (!rows.length) list.appendChild(make("li", "vip-empty", "No words of your own yet."));
    };
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      if (!word.value.trim()) { status.textContent = "Type a word first."; return; }
      adminDo(add, status, async () => {
        draw((await api.adminWordSet(word.value.trim(), how.value === "1")).words ?? []);
        status.textContent = `Added "${word.value.trim()}". It works for new comments and help notes.`;
        word.value = "";
      });
    });
    pane.append(make("p", "vip-panel-text", "Your own words, on top of the English list. Big or small letters and accents don't matter. "
      + "Put a * at the end to catch every ending: spam* also finds spammer and spamming."), form, status, list);
    api.adminWords().then((answer) => draw(answer.words ?? []), (error) => { status.textContent = error.message; });
    return pane;
  }

  /** A count on an admin tab's label (the flagged comments, on Comments), red when `alert`. */
  function adminTabCount(id, n, alert = false) {
    const tab = document.querySelector(`.admin-tab[data-tab="${id}"]`);
    if (!tab) return;
    tab.querySelector(".admin-tab-count")?.remove();
    if (n > 0) tab.appendChild(make("span", `admin-tab-count${alert ? " is-alert" : ""}`, format.number(n)));
  }

  // --- Steam & costs: the /guard report, readable --------------------------------------------------------------
  /** A stat tile: a label, the number, and (with a limit) a meter of how much of it is used, with a word for its state. */
  function adminTile(label, value, { used = null, note = "" } = {}) {
    const tile = make("div", "admin-tile");
    tile.append(make("span", "admin-tile-label", label), make("strong", "admin-tile-value", value));
    if (used !== null && Number.isFinite(used)) {
      const share = Math.max(0, Math.min(1, used));
      const level = share >= 0.9 ? "high" : share >= 0.7 ? "warn" : "ok";
      const meter = make("div", `admin-meter admin-meter--${level}`);
      meter.setAttribute("role", "meter");
      meter.setAttribute("aria-valuemin", "0");
      meter.setAttribute("aria-valuemax", "100");
      meter.setAttribute("aria-valuenow", String(Math.round(share * 100)));
      meter.setAttribute("aria-label", label);
      const fill = make("span", "admin-meter-fill");
      fill.style.width = `${share * 100}%`;
      meter.appendChild(fill);
      tile.append(meter, make("span", "admin-tile-note", `${Math.round(share * 100)}% used${level === "high" ? " · near the limit" : level === "warn" ? " · getting close" : ""}`));
    }
    if (note) tile.appendChild(make("span", "admin-tile-note", note));
    return tile;
  }
  /** A small table: `head` (column names), `rows` (arrays of cells); numbers right-aligned. */
  function adminTable(head, rows) {
    const table = make("table", "admin-table");
    const top = make("tr");
    for (const name of head) top.appendChild(make("th", "", name));
    table.appendChild(make("thead")).appendChild(top);
    const body = table.appendChild(make("tbody"));
    for (const row of rows) {
      const line = make("tr");
      for (const cell of row) {
        const td = make("td", typeof cell === "number" ? "is-number" : "");
        td.append(typeof cell === "number" ? format.number(cell) : cell ?? "");
        line.appendChild(td);
      }
      body.appendChild(line);
    }
    if (!rows.length) body.appendChild(make("tr")).appendChild(Object.assign(make("td", "admin-table-empty", "Nothing yet."), { colSpan: head.length }));
    return table;
  }

  function makeSteamAdmin() {
    const section = make("section", "admin-steam");
    const status = adminStatus();
    const refresh = adminButton("Refresh");
    const body = make("div", "admin-steam-body");
    const top = make("div", "admin-pane-top");
    top.append(make("p", "vip-panel-text", "Steam's daily allowance and Cloudflare's monthly one, as the helper counts them."), refresh);
    section.append(top, status, body);
    const USAGE = { requests: "Worker requests", cpuMs: "Worker CPU time (ms)", objectRequests: "Durable Object requests",
      objectGbSeconds: "Durable Object duration (GB-s)", rowsRead: "Rows read", rowsWritten: "Rows written" };
    const load = async () => {
      showLoading(status);
      try {
        const report = await api.adminGuard();
        const steam = report.steam ?? {};
        const parts = [];
        const tiles = make("div", "admin-tiles");
        tiles.append(
          adminTile("Steam calls today", format.number(steam.calls ?? 0), { used: steam.limit ? (steam.calls ?? 0) / steam.limit : null,
            note: `of ${format.number(steam.limit ?? 0)} · resets in ${steam.resetsIn ?? "?"}` }),
          adminTile("Site guard", format.number(steam.guard ?? 0), { note: "past this, only kept answers" }),
          adminTile("Refused by Steam", format.number(steam.health?.refused ?? 0), { note: `${(steam.health?.pauses ?? []).length} pauses today` }),
          adminTile("Yesterday", format.number(steam.yesterday?.calls ?? 0), { note: steam.yesterday?.day ?? "" }));
        parts.push(tiles);

        const methods = Object.entries(steam.byMethod ?? {}).sort((a, b) => b[1] - a[1]);
        parts.push(make("h3", "admin-sub", "Calls by Steam method"), adminTable(["Method", "Calls"], methods.map(([name, n]) => [name, n])));
        const players = (steam.topPlayers ?? []).map((row) => {
          const link = makeNavLink("", { u: row.steamid });
          link.textContent = row.name || row.steamid;
          return [link, row.calls ?? 0];
        });
        parts.push(make("h3", "admin-sub", "Profiles that used the most"), adminTable(["Profile", "Calls"], players));
        const pauses = steam.health?.pauses ?? [];
        if (pauses.length) {
          parts.push(make("h3", "admin-sub", "Pauses"), adminTable(["When", "Why"],
            pauses.map((pause) => [format.ago(Math.floor(Date.parse(pause.at) / 1000)), pause.kind ?? pause.why ?? ""])));
        }

        parts.push(make("h3", "admin-sub", "Cloudflare this month"));
        if (report.usage && report.included) {
          const cost = make("div", "admin-tiles");
          for (const [key, label] of Object.entries(USAGE)) {
            const used = Number(report.usage[key]) || 0;
            const included = Number(report.included[key]) || 0;
            cost.appendChild(adminTile(label, format.number(Math.round(used)), { used: included ? used / included : null, note: `of ${format.number(included)} included` }));
          }
          parts.push(cost, make("p", "vip-panel-text", `${report.off ? "The spending guard switched the helper off this cycle." : "The spending guard hasn't switched anything off."} `
            + `It switches off at ${Math.round((report.share ?? 0.9) * 100)}% of any of these. Cycle from ${report.cycleStart ? format.date(Math.floor(Date.parse(report.cycleStart) / 1000)) : "?"}.`));
        } else {
          parts.push(make("p", "vip-panel-text", typeof report.spending === "string" ? report.spending : report.error || "Not available."));
        }
        body.replaceChildren(...parts);
        status.textContent = "";
      } catch (error) {
        status.textContent = error.message;
      }
    };
    refresh.addEventListener("click", () => adminDo(refresh, status, load));
    load();
    return section;
  }

  // --- Preload: tonight's on or off, the queue, add and remove ----------------------------------------------------
  function makePreloadAdmin() {
    const TIERS = ["You", "Steam group", "Your friends", "Visitors' friends"];
    const section = make("section", "admin-preload");
    const status = adminStatus();
    const tonight = make("div", "admin-tonight");
    const counts = make("p", "vip-panel-text");
    const form = make("form", "search vip-panel-add");
    const input = make("input");
    Object.assign(input, { type: "text", placeholder: "Add a Steam profile to tonight's preload", autocomplete: "off", spellcheck: false });
    const add = make("button", "button button--primary", "Add");
    add.type = "submit";
    form.append(input, add);
    const list = make("ul", "vip-list loader-list");
    section.append(make("p", "vip-panel-text", "Each night, in the hour from 23:00 UTC, the helper loads profiles that nobody opened, when the day left "
      + "Steam calls to spare. The ones you add go first."), tonight, counts, form, status, list);

    const draw = (answer) => {
      const today = answer.today;
      const how = answer.forced || "auto";
      const state = today ? (today.on ? "On tonight" : "Off tonight") : "Decided at 23:00 UTC";
      tonight.replaceChildren(make("span", "admin-tonight-state", `${state}${answer.forced ? " (set by you)" : ""}`));
      const choices = make("div", "hunter-edit-choices");
      for (const [value, label] of [["on", "On"], ["off", "Off"], ["auto", "As the rule says"]]) {
        const button = adminButton(label, "social-pick-chip");
        button.setAttribute("aria-pressed", String(how === value));
        button.addEventListener("click", () => adminDo(button, status, async () => { draw(await api.adminPreloadTonight(value)); status.textContent = "Saved."; }));
        choices.appendChild(button);
      }
      tonight.appendChild(choices);
      tonight.appendChild(make("span", "admin-tile-note", `The rule: on when the day used under ${format.number(answer.onWhenUnder ?? 0)} Steam calls by 23:00.`));
      const s = answer.states ?? {};
      counts.textContent = `Waiting ${format.number(s.new ?? 0)} · loading ${format.number(s.loading ?? 0)} · done ${format.number(s.done ?? 0)} · skipped ${format.number(s.skip ?? 0)} (private, or over 1,000 games).`;
      list.replaceChildren(...(answer.queue ?? []).map((row) => {
        const item = make("li", "vip-row");
        const who = makeNavLink("vip-who", { u: row.steamid });
        if (row.avatar) who.appendChild(makeImage("vip-avatar", row.avatar));
        const words = make("span", "vip-words");
        const facts = [TIERS[row.tier] ?? `Tier ${row.tier}`, { new: "waiting", loading: "loading", done: "done", skip: "skipped" }[row.state] ?? row.state,
          row.size ? `${format.number(row.size)} games` : "", `added ${adminWhen(row.added)}`].filter(Boolean);
        words.append(make("strong", "", row.name || row.steamid), make("span", "vip-added", facts.join(" · ")));
        who.appendChild(words);
        const remove = adminButton("Remove", "button vip-remove");
        remove.addEventListener("click", () => adminDo(remove, status, async () => { draw(await api.adminPreloadRemove(row.steamid)); }));
        item.append(who, remove);
        return item;
      }));
      if (!(answer.queue ?? []).length) list.appendChild(make("li", "vip-empty", "Nothing in the preload yet."));
    };
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const profile = input.value.trim();
      if (!profile) return;
      adminDo(add, status, async () => {
        draw(await api.adminPreloadAdd(profile));
        input.value = "";
        status.textContent = "Added: it goes first tonight (if it isn't on the scoreboard already).";
      });
    });
    api.adminPreload().then(draw, (error) => { status.textContent = error.message; });
    return section;
  }

  // --- Site: the notice, who's online, spam blocks, the last deploy ----------------------------------------------
  function makeSiteAdmin() {
    const section = make("section", "admin-site");
    const part = (title, ...content) => {
      const box = make("div", "admin-site-part");
      box.append(make("h3", "admin-sub", title), ...content);
      section.appendChild(box);
      return box;
    };

    // The emergency switches
    const switchStatus = adminStatus();
    const switches = make("div", "admin-switches");
    const drawSwitches = (state) => {
      switches.replaceChildren(...[
        ["join", "New accounts", "People can make a Cheevio account", "Off: nobody can make a new account"],
        ["comments", "Comments", "People can write comments and help notes", "Off: only you can write. Old comments stay"],
      ].map(([id, label, on, off]) => {
        const row = make("label", `admin-switch${state[id] ? "" : " is-off"}`);
        const words = make("span", "vip-words");
        words.append(make("strong", "", label), make("span", "vip-added", state[id] ? on : off));
        const box = make("input", "settings-switch");
        box.type = "checkbox";
        box.setAttribute("role", "switch");
        box.checked = state[id];
        box.addEventListener("change", async () => {
          const wanted = box.checked;
          box.disabled = true;
          try {
            if (!wanted && !window.confirm(`Turn off ${label.toLowerCase()} for everyone, until you turn it back on?`)) return drawSwitches(state);
            const now = await api.adminSwitches([id, wanted]);
            drawSwitches(now);
            switchStatus.textContent = `${label}: ${now[id] ? "on" : "off"}.`;
          } catch (error) {
            drawSwitches(state);
            switchStatus.textContent = error.message;
          }
        });
        row.append(words, box);
        return row;
      }));
    };
    part("Emergency switches", make("p", "vip-panel-text", "For a spam attack. They stay off until you turn them back on."), switches, switchStatus);
    api.adminSwitches().then(drawSwitches, (error) => { switchStatus.textContent = error.message; });

    // The notice
    const noticeStatus = adminStatus();
    const noticeNow = make("p", "vip-panel-text");
    const noticeForm = make("form", "admin-notice-form");
    const text = make("textarea", "account-input admin-notice-text");
    Object.assign(text, { rows: 2, maxLength: 240, placeholder: "Steam is having a slow day: loading may take longer than usual." });
    text.setAttribute("aria-label", "The notice");
    const tone = make("select", "account-input");
    tone.setAttribute("aria-label", "How it looks");
    for (const [value, label] of [["info", "Note"], ["warn", "Warning"]]) tone.appendChild(Object.assign(make("option", "", label), { value }));
    const hours = make("select", "account-input");
    hours.setAttribute("aria-label", "For how long");
    for (const [value, label] of [[1, "1 hour"], [6, "6 hours"], [24, "1 day"], [72, "3 days"], [168, "1 week"]]) hours.appendChild(Object.assign(make("option", "", label), { value: String(value) }));
    hours.value = "24";
    const put = make("button", "button button--primary button--small", "Put it up");
    put.type = "submit";
    const down = adminButton("Take it down");
    const noticeRow = make("div", "admin-notice-row");
    noticeRow.append(tone, hours, put, down);
    noticeForm.append(text, noticeRow);
    const showNotice = (notice) => {
      noticeNow.textContent = notice ? `Up now, until ${new Date(notice.until).toLocaleString()}: "${notice.text}"` : "No notice up.";
      down.hidden = !notice;
      siteNotice(notice);   // this page too, at once
    };
    noticeForm.addEventListener("submit", (event) => {
      event.preventDefault();
      if (!text.value.trim()) { noticeStatus.textContent = "Write the notice first."; return; }
      adminDo(put, noticeStatus, async () => {
        showNotice((await api.adminNoticeSet(text.value.trim(), Number(hours.value), tone.value)).notice);
        noticeStatus.textContent = "Up: every open page shows it within a minute.";
      });
    });
    down.addEventListener("click", () => adminDo(down, noticeStatus, async () => {
      showNotice((await api.adminNoticeSet("", 0, "info")).notice);
      noticeStatus.textContent = "Taken down.";
    }));
    part("Site notice", make("p", "vip-panel-text", "A line at the top of every page, for everyone, until it ends or you take it down."), noticeNow, noticeForm, noticeStatus);
    api.adminNotice().then((answer) => showNotice(answer.notice), (error) => { noticeStatus.textContent = error.message; });

    // Who's online
    const onlineFacts = make("div", "admin-tiles");
    const people = make("ul", "admin-people");
    const onlineRefresh = adminButton("Refresh");
    const onlineStatus = adminStatus();
    const loadOnline = async () => {
      const [pulse, who] = await Promise.all([api.pulse().catch(() => null), api.account("who-online").catch(() => null)]);
      onlineFacts.replaceChildren(adminTile("On Cheevio now", format.number(pulse?.online ?? 0)),
        adminTile("Members", format.number(pulse?.members ?? 0)), adminTile("Guests", format.number(pulse?.guests ?? 0)));
      people.replaceChildren(...(who?.people ?? []).map((card) => {
        const item = make("li");
        const link = makeNavLink("", hunterTo(card.name));
        link.textContent = card.name;
        item.appendChild(link);
        return item;
      }));
      if (who?.more) people.appendChild(make("li", "admin-tile-note", `and ${format.number(who.more)} more`));
      if (!(who?.people ?? []).length) people.appendChild(make("li", "admin-tile-note", "No members showing as online."));
    };
    onlineRefresh.addEventListener("click", () => adminDo(onlineRefresh, onlineStatus, loadOnline));
    const onlineTop = make("div", "admin-pane-top");
    onlineTop.append(make("p", "vip-panel-text", "Over the last few minutes. Members who hide that they're online aren't listed."), onlineRefresh);
    part("Who's online", onlineTop, onlineFacts, people, onlineStatus);
    loadOnline();

    // Spam blocks
    const blockStatus = adminStatus();
    const blockList = make("ul", "vip-list");
    const drawBlocks = (rows) => {
      blockList.replaceChildren(...rows.map((row) => {
        const item = make("li", "vip-row");
        const words = make("span", "vip-words");
        words.append(make("strong", "", row.visitor), make("span", "vip-added", `blocked ${adminWhen(row.at)}`));
        const lift = adminButton("Lift", "button vip-copy");
        lift.addEventListener("click", () => adminDo(lift, blockStatus, async () => {
          drawBlocks((await api.adminBlockLift(row.visitor)).blocks ?? []);
          blockStatus.textContent = "Lifted: within 10 minutes everywhere.";
        }));
        item.append(words, lift);
        return item;
      }));
      if (!rows.length) blockList.appendChild(make("li", "vip-empty", "Nobody is blocked today."));
    };
    const blockNote = make("p", "vip-panel-text", "Connections blocked until midnight UTC for too many requests. Kept for the day only.");
    part("Spam blocks", blockNote, blockList, blockStatus);
    api.adminBlocks().then((answer) => {
      blockNote.textContent = `Connections blocked until midnight UTC after ${answer.strikes} refused requests in a day. Kept for the day only.`;
      drawBlocks(answer.blocks ?? []);
    }, (error) => { blockStatus.textContent = error.message; });

    // A backup: asked for a part at a time, put together here, and saved as one file.
    const backupStatus = adminStatus();
    const backup = adminButton("Download a backup");
    backup.addEventListener("click", () => adminDo(backup, backupStatus, async () => {
      const parts = [];
      let rows = 0;
      for (let from = 0; from !== null;) {
        const { part, next } = await api.adminBackup(from);
        parts.push(part);
        rows += part.rows.length;
        backupStatus.textContent = `Collecting: ${format.number(rows)} rows so far…`;
        from = next;
      }
      const tables = {};
      for (const { table, rows: some } of parts) (tables[table] ??= []).push(...some);
      const link = make("a");
      link.href = URL.createObjectURL(new Blob([JSON.stringify({ cheevio: "backup", made: new Date().toISOString(), tables })], { type: "application/json" }));
      link.download = `cheevio-backup-${new Date().toISOString().slice(0, 10)}.json`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 60000);
      backupStatus.textContent = `Saved ${link.download}: ${format.number(rows)} rows. Keep it somewhere safe.`;
    }));
    part("Backup", make("p", "vip-panel-text", "One file with every account, comment, follow, friendship and help request. It holds private things, so don't share it. "
      + "Passwords, passkeys, recovery codes and sign-ins are left out, for safety."), backup, backupStatus);

    // The last deploy
    const deploy = make("p", "vip-panel-text", "Asking GitHub…");
    part("Last deploy", deploy);
    api.deploy().then((run) => {
      if (!run?.id) { deploy.textContent = "No deploys found."; return; }
      const how = run.status !== "completed" ? "Running now" : run.conclusion === "success" ? "Succeeded" : `Failed (${run.conclusion})`;
      const link = makeLink("", `https://github.com/sylentxd/cheevio/actions/runs/${run.id}`, "See it on GitHub ↗");
      deploy.replaceChildren(make("strong", `admin-deploy admin-deploy--${run.status !== "completed" ? "running" : run.conclusion === "success" ? "ok" : "failed"}`, how),
        ` · started ${format.ago(Math.floor(Date.parse(run.started) / 1000))} · `, link);
    }, (error) => { deploy.textContent = error.message; });
    return section;
  }

  // --- Hidden: players taken off the scoreboard ------------------------------------------------------------------
  function makeHiddenAdmin() {
    const section = make("section", "admin-hidden");
    const status = adminStatus();
    const list = make("ul", "vip-list");
    const form = make("form", "admin-hide-form");
    const profile = make("input", "account-input");
    Object.assign(profile, { type: "text", placeholder: "Their Steam profile link, id/name or SteamID64", autocomplete: "off", spellcheck: false });
    profile.setAttribute("aria-label", "Who to hide");
    const why = make("input", "account-input");
    Object.assign(why, { type: "text", maxLength: 120, placeholder: "Why (only you see this)", autocomplete: "off" });
    why.setAttribute("aria-label", "Why");
    const hide = make("button", "button button--primary", "Hide");
    hide.type = "submit";
    form.append(profile, why, hide);
    const draw = (rows) => {
      list.replaceChildren(...rows.map((row) => {
        const item = make("li", "vip-row");
        const who = makeNavLink("vip-who", { u: row.steamid });
        if (row.avatar) who.appendChild(makeImage("vip-avatar", row.avatar));
        const words = make("span", "vip-words");
        words.append(make("strong", "", row.name || row.steamid),
          make("span", "vip-added", [row.at ? `Hidden ${adminDay(row.at)}` : "Hidden a while ago", row.why].filter(Boolean).join(" · ")));
        who.appendChild(words);
        const back = adminButton("Put back", "button vip-copy");
        back.addEventListener("click", () => adminDo(back, status, async () => {
          draw((await api.adminUnhide(row.steamid)).hidden ?? []);
          status.textContent = `${row.name || row.steamid} can be on the scoreboard again, once their profile is next opened.`;
        }));
        item.append(who, back);
        return item;
      }));
      if (!rows.length) list.appendChild(make("li", "vip-empty", "Nobody is hidden."));
    };
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      if (!profile.value.trim()) { status.textContent = "Say who first."; return; }
      if (!window.confirm("Take this player off the scoreboard? Their score history and weekly wins are deleted. If you put them back, they start counting anew.")) return;
      adminDo(hide, status, async () => {
        const answer = await api.adminHide(profile.value.trim(), why.value.trim());
        draw(answer.hidden ?? []);
        profile.value = why.value = "";
        status.textContent = `${answer.added || "They"} won't show on the scoreboard any more.`;
      });
    });
    section.append(make("p", "vip-panel-text", "Players you took off the scoreboard. People who hid themselves in their settings aren't listed."), form, status, list);
    api.adminHidden().then((answer) => draw(answer.hidden ?? []), (error) => { status.textContent = error.message; });
    return section;
  }

  // --- Growth: new accounts, active people and comments, a day at a time ---------------------------------------
  /** One measure's bars, a bar a day (`rows`: [day, number, or null when it wasn't counted yet]). */
  function makeGrowthChart(label, rows, sum) {
    const box = make("figure", "growth");
    const known = rows.filter(([, n]) => n !== null);
    const most = Math.max(1, ...known.map(([, n]) => n));
    const total = known.reduce((all, [, n]) => all + n, 0);
    const shown = (day) => new Date(`${day}T12:00:00Z`).toLocaleDateString(undefined, { day: "numeric", month: "short" });
    const head = make("figcaption", "growth-head");
    const value = make("strong", "growth-value", format.number(sum ? total : Math.round(total / Math.max(1, known.length))));
    const note = make("span", "growth-note", sum ? "in 30 days" : "a day, on average");
    head.append(make("span", "growth-label", label), value, note);
    const plot = make("div", "growth-plot");
    const top = make("span", "growth-max", format.number(most));
    const bars = make("div", "growth-bars");
    bars.setAttribute("role", "img");
    bars.setAttribute("aria-label", `${label}, a bar for each of the last ${rows.length} days. The most: ${format.number(most)}.`);
    const tip = make("div", "growth-tip");
    tip.hidden = true;
    for (const [day, n] of rows) {
      const slot = make("div", "growth-slot");
      const bar = make("span", "growth-bar");
      bar.style.height = n ? `${Math.max(3, (n / most) * 100)}%` : "0";
      slot.appendChild(bar);
      const tell = () => {
        tip.replaceChildren(make("strong", "", n === null ? "Not counted yet" : format.number(n)), ` on ${shown(day)}`);
        tip.hidden = false;
        const at = slot.offsetLeft + slot.offsetWidth / 2;
        tip.style.left = `${Math.max(tip.offsetWidth / 2, Math.min(bars.offsetWidth - tip.offsetWidth / 2, at))}px`;
      };
      slot.addEventListener("pointerenter", tell);
      slot.addEventListener("click", tell);
      bars.appendChild(slot);
    }
    bars.addEventListener("pointerleave", () => { tip.hidden = true; });
    const days = make("div", "growth-days");
    days.append(make("span", "", shown(rows[0][0])), make("span", "", "Today"));
    bars.appendChild(tip);
    plot.append(top, bars);
    box.append(head, plot, days);
    return box;
  }
  function makeGrowthAdmin() {
    const section = make("section", "admin-growth");
    const status = adminStatus();
    const body = make("div");
    section.append(make("p", "vip-panel-text", "The last 30 days. Point at a bar to see its day."), status, body);
    showLoading(status);
    api.adminGrowth().then(({ days = [], accounts = 0, activeSince = "" }) => {
      status.textContent = "";
      status.hidden = true;
      if (!days.length) { body.appendChild(make("p", "vip-empty", "Nothing yet.")); return; }
      const table = make("details", "growth-table");
      table.append(make("summary", "", "See the numbers as a list"), adminTable(["Day", "New accounts", "Active people", "Comments"],
        [...days].reverse().map((row) => [row.day, row.joined, row.active ?? "–", row.comments])));
      body.append(
        makeGrowthChart("New accounts", days.map((row) => [row.day, row.joined]), true),
        makeGrowthChart("Active people", days.map((row) => [row.day, row.active]), false),
        makeGrowthChart("Comments", days.map((row) => [row.day, row.comments]), true),
        make("p", "admin-tile-note", `${format.number(accounts)} accounts in all. Active people: signed-in people who had Cheevio open that day${activeSince ? `, counted since ${adminDay(Date.parse(activeSince) / 1000)}` : ""}. Deleted accounts and comments aren't in the numbers.`),
        table);
    }, (error) => { status.textContent = error.message; });
    return section;
  }

  // --- Problems: what went wrong on the server, the latest first ------------------------------------------------
  function makeProblemsAdmin() {
    const section = make("section", "admin-problems");
    const status = adminStatus();
    const list = make("ul", "vip-list");
    const refresh = adminButton("Refresh");
    const clearAll = adminButton("Clear all");
    const top = make("div", "admin-pane-top");
    const tools = make("div", "admin-row-tools admin-problem-tools");
    tools.append(refresh, clearAll);
    top.append(make("p", "vip-panel-text", "What failed on the server in the last 14 days. The same problem is listed once, with how often it came. Red: it came back many times in the last day."), tools);
    const draw = (rows) => {
      list.replaceChildren(...rows.map((row) => {
        const item = make("li", `vip-row admin-comment${row.bad ? " admin-comment--serious" : ""}`);
        const words = make("div", "admin-comment-words");
        const head = make("div", "admin-problem-head");
        head.append(make("strong", "", row.what), make("span", `admin-flag admin-flag--${row.bad ? "serious" : "language"}`, counted(row.count, "time", "times")));
        words.append(head, make("p", "admin-problem-text", row.text),
          make("p", "vip-added", row.count > 1 ? `Last ${format.ago(row.last)} · first ${format.ago(row.first)}` : format.ago(row.last)));
        const done = adminButton("Clear");
        done.addEventListener("click", () => adminDo(done, status, async () => { draw((await api.adminProblemClear(row.id)).problems ?? []); }));
        item.append(words, done);
        return item;
      }));
      clearAll.hidden = !rows.length;
      if (!rows.length) list.appendChild(make("li", "vip-empty", "Nothing went wrong. 🎉"));
      adminTabCount("problems", rows.filter((row) => row.bad).length, true);
    };
    const load = async () => { draw((await api.adminProblems()).problems ?? []); status.textContent = ""; };
    refresh.addEventListener("click", () => adminDo(refresh, status, load));
    clearAll.addEventListener("click", () => adminDo(clearAll, status, async () => { draw((await api.adminProblemClear()).problems ?? []); }));
    section.append(top, status, list);
    adminDo(refresh, status, load);
    return section;
  }

  // --- Log: what the owner did, newest first --------------------------------------------------------------------
  const ADMIN_DID = {
    rename: "Renamed", delete: "Deleted the account", ban: "Stopped commenting for", unban: "Let comment again", freeze: "Froze", unfreeze: "Unfroze",
    signout: "Signed out everywhere", unlink: "Unlinked the Steam profile of", "comment-delete": "Deleted a comment by", "comments-clear": "Deleted all comments by",
    "comment-ok": "Let a flagged comment be, by", "help-delete": "Took down a help request by", "help-ok": "Let a flagged help note be, by", hide: "Hid from the scoreboard", unhide: "Put back on the scoreboard",
    notice: "Put up a notice", "notice-off": "Took the notice down", "join-off": "Turned new accounts off", "join-on": "Turned new accounts on",
    "comments-off": "Turned comments off", "comments-on": "Turned comments on", "vip-add": "Made a Friend of Cheevio", "vip-remove": "Took back Friend of Cheevio from",
    lift: "Lifted a spam block", message: "Sent a message to", "word-add": "Added to my words:", "word-remove": "Removed from my words:",
    "text-clear": "Deleted all comments with", backup: "Downloaded a backup",
  };
  function makeLogAdmin() {
    const section = make("section", "admin-log");
    const status = adminStatus();
    const list = make("ul", "admin-log-list");
    const more = adminButton("Older");
    more.hidden = true;
    section.append(make("p", "vip-panel-text", "What you did here, newest first. Kept for a year. A deleted comment's words are kept for 90 days, in case someone asks."), status, list, more);
    let last = 0;
    const load = async () => {
      showLoading(status);
      try {
        const { log = [] } = await api.adminLog(last);
        for (const row of log) {
          const item = make("li", "admin-log-row");
          const words = make("div", "admin-log-words");
          words.append(make("span", "", ADMIN_DID[row.what] ?? row.what));
          if (row.who) words.append(" ", make("strong", "", row.who));
          if (row.note) words.appendChild(make("p", "admin-log-note", row.note));
          const when = make("time", "vip-added", format.ago(row.at));
          when.title = new Date(row.at * 1000).toLocaleString();
          item.append(words, when);
          list.appendChild(item);
          last = row.id;
        }
        status.textContent = "";
        status.hidden = true;
        more.hidden = log.length < 50;
        if (!list.children.length) list.appendChild(make("li", "vip-empty", "Nothing yet. What you do here from now on is listed."));
      } catch (error) {
        status.hidden = false;
        status.textContent = error.message;
      }
    };
    more.addEventListener("click", () => adminDo(more, status, load));
    load();
    return section;
  }

  /** The owner's panel: Cheevio accounts (worker/accounts.js), found by name, renamed or deleted. */
  function makeAccountsAdmin() {
    const section = make("section", "admin-accounts");
    const heading = make("h2", "vip-panel-title admin-accounts-title", "Cheevio accounts");
    heading.hidden = true;   // (the tab says it)
    const search = make("form", "search vip-panel-add");
    const query = make("input");
    Object.assign(query, { type: "search", placeholder: "Find an account by name or hunter number", autocomplete: "off", spellcheck: false });
    const find = make("button", "button", "Find");
    find.type = "submit";
    search.append(query, find);
    const status = make("p", "vip-panel-status");
    const list = make("ul", "vip-list");
    section.append(heading, make("p", "vip-panel-text", "Rename one (an offensive or impersonating name: its passkeys keep working) or delete one with everything it kept."),
      search, status, list);

    const load = async () => {
      showLoading(status);
      try {
        const { total, accounts } = await api.accountsList(query.value.trim());
        status.textContent = query.value.trim()
          ? `${accounts.length} matching, of ${format.number(total)} accounts.`
          : `${format.number(total)} ${total === 1 ? "account" : "accounts"}${total > accounts.length ? ` (the newest ${accounts.length} shown)` : ""}.`;
        draw(accounts);
      } catch (error) {
        status.textContent = error.message;
      }
    };
    const draw = (accounts) => {
      list.replaceChildren(...accounts.map((row) => {
        const item = make("li", "vip-row admin-account");
        const who = makeNavLink("vip-who", { p: row.name });
        const words = make("span", "vip-words");
        const facts = [`Joined ${format.date(row.created)}`, row.seen ? `seen ${format.ago(row.seen)}` : "",
          `${row.passkeys} passkey${row.passkeys === 1 ? "" : "s"}`, `${row.followers} follower${row.followers === 1 ? "" : "s"}`,
          `${row.comments} comment${row.comments === 1 ? "" : "s"}`, row.steamid ? `Steam: ${row.steam_name || row.steamid}` : ""].filter(Boolean);
        words.append(make("strong", "", `${row.name} · #${row.number}`), make("span", "vip-added", facts.join(" · ")));
        who.appendChild(words);

        const rename = make("button", "button vip-copy", "Rename");
        rename.type = "button";
        rename.addEventListener("click", async () => {
          const to = window.prompt(`Rename ${row.name} to (1–32 letters, numbers, _ . - or spaces between; only you can go past the usual 3–20):`, row.name);
          if (!to || to.trim() === row.name) return;
          rename.disabled = true;
          try {
            const { renamed } = await api.accountRename(row.name, to.trim());
            status.textContent = `${renamed.from} is now ${renamed.to}.`;
            await load();
            status.textContent = `${renamed.from} is now ${renamed.to}.`;
          } catch (error) {
            status.textContent = error.message;
            rename.disabled = false;
          }
        });
        const remove = make("button", "button vip-remove", "Delete");
        remove.type = "button";
        remove.addEventListener("click", async () => {
          if (window.prompt(`Delete ${row.name} for good? Its profile, passkeys, follows, friends, comments and GGs all go.
Type the name to confirm:`) !== row.name) return;
          remove.disabled = true;
          try {
            await api.accountDelete(row.name);
            item.remove();
            status.textContent = `${row.name} is deleted.`;
          } catch (error) {
            status.textContent = error.message;
            remove.disabled = false;
          }
        });
        const more = make("button", "button vip-copy", "Details");
        more.type = "button";
        more.setAttribute("aria-expanded", "false");
        let details = null;
        more.addEventListener("click", async () => {
          if (details) { details.remove(); details = null; more.setAttribute("aria-expanded", "false"); return; }
          details = make("div", "admin-details");
          showLoading(details);
          item.appendChild(details);
          more.setAttribute("aria-expanded", "true");
          drawDetails(row.name, details);
        });
        item.classList.add("admin-account--open-able");
        item.append(who, more, rename, remove);
        return item;
      }));
      if (!accounts.length) list.appendChild(make("li", "vip-empty", query.value.trim() ? "No account with that in its name." : "No accounts yet."));
    };
    /** One account's details under its row: its facts, where it's signed in, and the owner's tools for it. */
    const drawDetails = async (name, box) => {
      let account;
      try { ({ account } = await api.accountDetails(name)); } catch (error) { box.textContent = error.message; return; }
      if (!box.isConnected) return;
      const facts = [`Joined ${format.date(account.created)}`, account.renamed ? `renamed ${format.ago(account.renamed)}` : "",
        account.password ? "has a password" : "no password", `${account.passkeys} passkey${account.passkeys === 1 ? "" : "s"}`,
        `${account.comments} comment${account.comments === 1 ? "" : "s"}`, account.badge ? `badge: ${account.badge}` : "",
        ""].filter(Boolean);
      const limits = make("div", "admin-limits");
      const drawLimits = () => {
        const why = (it) => (it.why ? ` Reason: ${it.why}` : "");
        limits.replaceChildren(...[
          account.frozen ? make("span", "admin-flag admin-flag--frozen", `Frozen.${why(account.frozen)}`) : null,
          account.commentBan ? make("span", "admin-flag admin-flag--serious",
            `${account.commentBan.until ? `Can't comment until ${adminDay(account.commentBan.until)}.` : "Can't comment."}${why(account.commentBan)}`) : null,
        ].filter(Boolean));
        limits.hidden = !limits.children.length;
      };
      drawLimits();
      // Today's use of the limits by the network they're on (noted every minute while they have Cheevio open, signed in).
      const usage = account.usage;
      const usageLine = make("p", "vip-added admin-details-usage", usage
        ? [`Today: ${format.number(usage.requests)} request${usage.requests === 1 ? "" : "s"}`,
          `${format.number(usage.keys)} Steam API call${usage.keys === 1 ? "" : "s"}`,
          usage.strikes ? `${format.number(usage.strikes)} strike${usage.strikes === 1 ? "" : "s"}` : "",
          usage.blocked ? "blocked" : ""].filter(Boolean).join(" · ") + " (their network's count)"
        : "Today: no API use noted (not on Cheevio signed in today).");
      const sessions = make("ul", "admin-sessions");
      for (const session of account.sessions) {
        sessions.appendChild(make("li", "", `${session.device} · signed in ${format.ago(session.created)} · last used ${format.ago(session.seen)}`));
      }
      if (!account.sessions.length) sessions.appendChild(make("li", "", "Not signed in anywhere."));
      const line = adminStatus();
      const tools = make("div", "admin-row-tools");
      const signOut = adminButton("Sign out everywhere", "button button--small vip-remove");
      signOut.disabled = !account.sessions.length;
      signOut.addEventListener("click", () => adminDo(signOut, line, async () => {
        if (!window.confirm(`Sign ${name} out on every device? Their passkeys and password keep working.`)) return;
        const { signedOut } = await api.accountSignOut(name);
        sessions.replaceChildren(make("li", "", "Not signed in anywhere."));
        line.textContent = `Signed out of ${signedOut} ${signedOut === 1 ? "device" : "devices"}.`;
      }));
      const makeBan = () => {
        const button = adminBanButton(name, account.commentBan, line, (now) => { account.commentBan = now; drawLimits(); button.replaceWith(makeBan()); });
        return button;
      };
      const freeze = adminButton("", "button button--small");
      const drawFreeze = () => {
        freeze.textContent = account.frozen ? "Unfreeze" : "Freeze";
        freeze.classList.toggle("vip-remove", !account.frozen);
      };
      drawFreeze();
      freeze.addEventListener("click", () => adminDo(freeze, line, async () => {
        const ask = account.frozen ? { why: "" } : await adminAsk({ title: `Freeze ${name}?`,
          text: "They can look around, but not comment, follow, add friends, react, ask for help, or change their profile, name or password. They can't delete the account either. Nothing is lost, and you can undo it.",
          reason: "They see the reason when they try something.", yes: "Freeze" });
        if (!ask) return;
        ({ frozen: account.frozen } = await api.accountFreeze(name, !account.frozen, ask.why));
        drawFreeze();
        drawLimits();
        line.textContent = account.frozen ? `${name} is frozen.` : `${name} is free again.`;
      }));
      const theirs = makeNavLink("button button--small", { admin: "comments", by: name });
      theirs.textContent = "Their comments";
      const message = adminButton("Send a message");
      message.addEventListener("click", () => adminDo(message, line, async () => {
        const text = await adminWrite(name);
        if (!text) return;
        await api.accountMessage(name, text);
        line.textContent = `Sent: it's in ${name}'s bell.`;
      }));
      tools.append(message, theirs, makeBan(), freeze, signOut);
      const steamLine = make("p", "admin-details-steam");
      if (account.steam) {
        const link = makeNavLink("", { u: account.steam.steamid });
        link.textContent = account.steam.name || account.steam.steamid;
        steamLine.append("Steam (verified): ", link);
        const unlink = adminButton("Unlink Steam", "button button--small vip-remove");
        unlink.addEventListener("click", () => adminDo(unlink, line, async () => {
          if (!window.confirm(`Unlink ${name}'s Steam profile? Their verified mark goes, and they'd have to prove it again.`)) return;
          await api.accountUnlink(name);
          steamLine.textContent = "Steam: not linked.";
          line.textContent = "Unlinked.";
        }));
        tools.append(unlink);
      } else steamLine.textContent = "Steam: not linked.";
      box.replaceChildren(make("p", "vip-added", facts.join(" · ")), limits, usageLine, steamLine, make("p", "admin-details-head", "Signed in on"), sessions, tools, line);
    };
    search.addEventListener("submit", (event) => { event.preventDefault(); load(); });
    load();
    return section;
  }

  const WHY_SHOTS_SHOWN = 3;
  /** A part of the Features page folded under its heading: `section`'s own first heading becomes what you click. */
  function foldWhy(section) {
    const box = make("details", "why-faq-item why-fold");
    const heading = section.querySelector(".why-heading");
    const summary = make("summary", "why-faq-question");
    summary.appendChild(make("h2", "why-fold-title", heading.textContent));
    heading.remove();
    box.append(summary, section);
    return box;
  }
  function showFeatures() {
    setTitle("Features");
    const page = make("article", "why");

    const intro = make("header", "why-intro");
    intro.append(
      make("p", "why-kicker", "Features"),
      make("h1", "why-title", "Achievement hunting without the gatekeeping."),
      make("p", "why-lead", "If your profile is public, your hunt counts, the same as everyone else's. "
        + "No sign-up needed, no paywall, no one deciding who gets to be on the board."),
    );

    const promises = make("ul", "why-promises");
    for (const [icon, title, text, more] of WHY_PROMISES) {
      const item = make("li", "why-promise");
      const mark = make("span", "why-promise-icon");
      mark.innerHTML = icon;
      item.append(mark, make("h2", "why-promise-title", title), make("p", "why-promise-text", text));
      if (more) {
        const link = makeNavLink("why-promise-more", more[1]);
        link.textContent = more[0];
        item.appendChild(link);
      }
      promises.appendChild(item);
    }

    // A screenshot: it grows a little on hover (CSS), and opens full screen on a click.
    const picture = (file, alt, className) => {
      const image = make("img", className);
      image.src = `assets/why/${file}.webp`;
      image.alt = alt;
      image.loading = "lazy";
      const size = WHY_SHOT_SIZES[file];
      if (size) [image.width, image.height] = size;
      return makeZoomable(image);
    };

    const shots = make("section", "why-shots");
    shots.appendChild(make("h2", "why-heading", "See it in action"));
    for (const [file, title, text] of WHY_SHOTS) {
      const row = make("figure", "why-shot");
      const caption = make("figcaption", "why-shot-text");
      caption.append(make("h3", "why-shot-title", title), make("p", "why-shot-copy", text));
      row.append(picture(file, title, "why-shot-image"), caption);
      shots.appendChild(row);
    }
    // The first WHY_SHOTS_SHOWN, the rest a click away.
    const later = [...shots.querySelectorAll(".why-shot")].slice(WHY_SHOTS_SHOWN);
    for (const row of later) row.hidden = true;
    const moreShots = make("button", "button why-more", `Show ${later.length} more`);
    moreShots.type = "button";
    moreShots.addEventListener("click", () => {
      for (const row of later) row.hidden = false;
      moreShots.remove();
      later[0].tabIndex = -1;
      later[0].focus({ preventScroll: true });
    });
    shots.append(make("p", "why-note", "Screenshots from a demo profile."), moreShots);

    const compare = make("section", "why-compare");
    compare.append(
      make("h2", "why-heading", "How Cheevio compares"),
      make("p", "why-compare-text", "No ban hammer, no paywall, no sign-up. See for yourself."),
    );
    const scroller = make("div", "why-table-wrap");
    const table = make("table", "why-table");
    const head = make("tr");
    head.appendChild(make("th", "", ""));
    for (const column of WHY_COLUMNS) {
      const cell = make("th", "", column);
      cell.scope = "col";
      head.appendChild(cell);
    }
    const thead = make("thead");
    thead.appendChild(head);
    const body = make("tbody");
    for (const [site, ...answers] of WHY_COMPARE) {
      const row = make("tr", site === "Cheevio" ? "why-cheevio" : "");
      const label = make("th", "", site);
      label.scope = "row";
      row.appendChild(label);
      for (const answer of answers) row.appendChild(make("td", "", answer));
      body.appendChild(row);
    }
    table.append(thead, body);
    scroller.appendChild(table);
    compare.appendChild(scroller);

    // The legend, then where to say if something changed.
    const notes = make("div", "why-notes");
    const legend = make("ul", "why-legend");
    for (const [mark, text] of WHY_NOTES) {
      const item = make("li", "why-legend-item");
      item.append(make("span", "why-legend-mark", mark), make("span", "", text));
      legend.appendChild(item);
    }
    const report = make("p", "why-sources-report");
    report.textContent = "Checked December 2026";
    notes.append(legend, report);
    compare.appendChild(notes);

    // The honest part: the trade-offs, said plainly.
    const honest = make("section", "why-honest");
    honest.append(make("h2", "why-heading", "The honest part"),
      make("p", "why-honest-text", "Every site has trade-offs. Here are ours, so nothing catches you by surprise."));
    const downsides = make("ul", "why-downsides");
    for (const [title, text] of WHY_DOWNSIDES) {
      const item = make("li", "why-downside");
      item.append(make("h3", "why-downside-title", title), make("p", "why-downside-text", text));
      downsides.appendChild(item);
    }
    honest.appendChild(downsides);

    // Questions, each one opening on a click.
    const faq = make("section", "why-faq");
    faq.appendChild(make("h2", "why-heading", "Good to know"));
    for (const [question, answer, link] of WHY_FAQ) {
      const item = make("details", "why-faq-item");
      item.name = "why-faq";   // one open at a time
      const text = make("p", "why-faq-answer", answer);
      if (link) text.appendChild(makeLink("", link[1], link[0]));
      item.append(make("summary", "why-faq-question", question), text);
      // Every answer opened by a click at least once: Fine Print. (Clicks, not "toggle": the page opens
      // them itself to measure them, below.)
      item.querySelector("summary").addEventListener("click", () => {
        item.dataset.read = "1";
        if (faq.querySelectorAll(".why-faq-item[data-read]").length === WHY_FAQ.length) unlockSite("fine-print");
      });
      faq.appendChild(item);
    }

    // The way in: the home page's profile box, right here, with its "Hunt!" button bigger.
    const start = make("section", "why-go");
    const form = make("form", "search search--big why-go-search");
    form.setAttribute("role", "search");
    form.innerHTML = `
      <label class="sr-only" for="why-profile">Steam profile link or custom name</label>
      <input id="why-profile" name="profile" type="text" autocomplete="off" spellcheck="false"
             placeholder="Profile link, id/name or SteamID64">
      <button class="button button--hunt why-go-button" type="submit" title="Show their achievements">
        <span class="hunt-go-text">Start hunting →</span>
        <span class="hunt-go-spark hunt-go-spark--1" aria-hidden="true">✦</span>
        <span class="hunt-go-spark hunt-go-spark--2" aria-hidden="true">✦</span>
        <span class="hunt-go-spark hunt-go-spark--3" aria-hidden="true">✦</span>
      </button>`;
    wireSearch(form);
    start.append(
      make("h2", "why-go-title", "Your hunt is waiting."),
      make("p", "why-go-text", "Paste your Steam profile and see your Hunt Score in seconds. Free, no sign-up."),
      form,
      makeLookups("lookups--home"),
    );

    const folds = make("div", "why-folds");
    folds.append(foldWhy(compare), foldWhy(honest));
    page.append(intro, shots, promises, folds, faq, start);
    app.replaceChildren(page);
    renderLookups();

    // The questions keep room for their longest answer, so opening one doesn't push the page below down.
    const fitFaq = () => {
      if (!faq.isConnected) return window.removeEventListener("resize", fitFaq);
      const items = [...faq.querySelectorAll(".why-faq-item")];
      const open = items.map((item) => item.open);
      faq.style.minHeight = "";
      const height = () => faq.getBoundingClientRect().height;   // exact: whole pixels would leave a sliver
      let tallest = height();
      for (const item of items) {
        for (const other of items) other.open = other === item;
        tallest = Math.max(tallest, height());
      }
      items.forEach((item, i) => { item.open = open[i]; });
      faq.style.minHeight = `${tallest}px`;
    };
    fitFaq();
    document.fonts?.ready.then(fitFaq);
    window.addEventListener("resize", fitFaq);
  }

  // --- Hunt Score explained (?hunt-score) ----------------------------------------------------------------

  // Shares of players to show the points scale with (the points themselves come from js/score.js).
  const SCORE_EXAMPLES = [100, 50, 20, 10, 5, 1, 0.1];

  /**
   * Everything Cheevio keeps in this browser, gone: localStorage's cheevio.* and the saved stats. `keepSignIn`: the
   * session and the account's name stay (Settings' "Clear everything"); without it, the sign-in goes too.
   */
  async function clearBrowser({ keepSignIn = false } = {}) {
    const stay = new Set(keepSignIn ? ["cheevio.session", ACCOUNT_NAME_KEY, ACCOUNT_STEAM_KEY] : []);
    try {
      for (const key of Object.keys(localStorage)) if (key.startsWith("cheevio.") && !stay.has(key)) localStorage.removeItem(key);
    } catch { /* storage unavailable: nothing to clear */ }
    await store.clear();
  }

  /**
   * ?settings: everything this browser keeps for Cheevio, in one place, each with a way to change or clear it
   * (the pop-ups, the lists' orders, the ♡, the pins, Recent, the saved stats). Each change redraws the page.
   */
  const ALERT_GROUPS = [
    ["follows", "New followers", "Someone follows you."],
    ["requests", "Friend requests", "Someone asks to be friends, or says yes to you."],
    ["guestbook", "Guestbook messages", "Someone writes in your guestbook."],
    ["replies", "Replies", "Someone answers you, in a guestbook or under an achievement."],
    ["mentions", "Mentions", "Someone writes @ and your name."],
    ["reactions", "GGs and emojis", "Someone reacts to an unlock or a message of yours."],
    ["help", "Offers to help", "A friend can help with a game you asked about."],
  ];
  function showSettings() {
    setTitle("Settings");
    const page = make("article", "privacy settings-page");
    const intro = make("header", "why-intro");
    intro.append(make("p", "why-kicker", "Settings"), make("h1", "why-title", "Your Cheevio, your way."),
      make("p", "why-lead", api.signedIn()
        ? "What Cheevio keeps for you. Signed in, it follows your account to your other devices."
        : "What Cheevio keeps in this browser. With an account, it would follow you to your other devices."));
    page.appendChild(intro);
    const redraw = () => { if (new URLSearchParams(location.search).has("settings")) showSettings(); };
    const section = (title, ...rows) => {
      const box = make("section", "privacy-section");
      box.appendChild(make("h2", "why-heading", title));
      const list = make("div", "settings-list");
      list.append(...rows);
      box.appendChild(list);
      page.appendChild(box);
    };
    /** One setting: its name and what it is now, then its control. */
    const row = (name, note, ...controls) => {
      const line = make("div", "settings-row");
      const text = make("div", "settings-text");
      text.append(make("strong", "settings-name", name));
      if (note) text.append(typeof note === "string" ? make("p", "settings-note", note) : note);
      line.append(text, ...controls);
      return line;
    };
    const button = (label, onClick, { danger = false, disabled = false } = {}) => {
      const it = make("button", `button button--small${danger ? " settings-danger" : ""}`, label);
      it.type = "button";
      it.disabled = disabled;
      it.addEventListener("click", onClick);
      return it;
    };

    // Display.
    const toasts = make("input", "settings-switch");
    toasts.type = "checkbox";
    toasts.checked = memory.get(TOASTS_KEY) !== "off";
    toasts.setAttribute("aria-label", "Cheevo pop-ups");
    toasts.addEventListener("change", () => setSetting(TOASTS_KEY, toasts.checked ? "on" : "off"));
    const orders = [LIST_KEY, GAME_SORT_KEY, FEATS_FILTER_KEY, FEATS_SORT_KEY];
    const changed = orders.some((key) => memory.get(key) != null);
    section("Display",
      row("Cheevo pop-ups", "A pop-up when you unlock one of Cheevio's own achievements.", toasts),
      row("Filters and orders", changed ? "How you sorted and filtered the games list, a game's achievements and the cheevos page."
        : "All as they come: nothing changed yet.",
      button("Reset", () => { for (const key of orders) setSetting(key, null); redraw(); }, { disabled: !changed })));

    // Which notifications the bell tells about: kept with the account (worker/social.js: alerts-mute).
    if (api.signedIn()) {
      const muted = new Set();
      const switches = new Map();
      // (Opened straight here, the account isn't in yet: off limits until it is, so nothing wrong shows or is saved.)
      const drawSwitches = () => {
        muted.clear();
        for (const id of accountInfo?.muted ?? []) muted.add(id);
        for (const [id, box] of switches) { box.disabled = !accountInfo; box.checked = Boolean(accountInfo) && !muted.has(id); }
      };
      section("Notifications", ...ALERT_GROUPS.map(([id, name, note]) => {
        const box = make("input", "settings-switch");
        box.type = "checkbox";
        switches.set(id, box);
        box.setAttribute("aria-label", name);
        const line = row(name, note, box);
        box.addEventListener("change", async () => {
          if (box.checked) muted.delete(id); else muted.add(id);
          try {
            await api.account("alerts-mute", { muted: [...muted] });
            if (accountInfo) accountInfo.muted = [...muted];
          } catch (error) {
            box.checked = !box.checked;
            if (box.checked) muted.delete(id); else muted.add(id);
            line.querySelector(".settings-note").textContent = error.message;
          }
        });
        return line;
      }));
      drawSwitches();
      if (!accountInfo) {
        syncAccount().then(() => {
          drawSwitches();
          if (!accountInfo) page.querySelector(".settings-switch:disabled")?.closest(".settings-list").before(make("p", "social-error", "Couldn't load your choices. Reload the page to try again."));
        });
      }
    }

    // The desktop app's own settings (only in the app: buildAppShell).
    if (appBridge) {
      const dense = make("input", "settings-switch");
      dense.type = "checkbox";
      dense.checked = document.documentElement.classList.contains("app-compact");
      dense.setAttribute("aria-label", "Compact density");
      dense.addEventListener("change", () => setAppDensity(dense.checked));
      const collapsed = document.documentElement.classList.contains("app-side-collapsed");
      section("The app",
        row("Compact density", "Less air around the content: more rows on screen.", dense),
        row("Sidebar", collapsed ? "Collapsed to icons." : "Wide, with names.",
          button(collapsed ? "Expand" : "Collapse", () => { toggleSidebar(); redraw(); })));
    }

    // Export: the Steam data of the profile on screen (or your ♡ one), as CSV or JSON.
    const exportNote = make("p", "settings-note");
    const exportStatus = make("p", "settings-note");
    const doExport = async (format) => {
      exportStatus.textContent = "";
      let profile = player.profile;
      if (!profile) {
        const mine = myProfile();
        if (!mine?.steamid && !mine?.input) {
          exportStatus.textContent = "Open a profile first, then come back here to export its data.";
          return;
        }
        exportStatus.textContent = "Loading your profile…";
        try { profile = await loadPlayer(mine.input || mine.steamid); }
        catch (error) { exportStatus.textContent = error.message; return; }
      }
      if (!profile?.games?.length) { exportStatus.textContent = "No game data loaded for this profile."; return; }
      exportStatus.textContent = "Preparing…";
      try {
        const stamp = new Date().toISOString().slice(0, 10);
        const safeName = (profile.name || "profile").replace(/[^A-Za-z0-9_-]/g, "_");
        if (format === "csv") {
          const rows = [["Game", "App ID", "Achievement", "Description", "Unlocked", "Unlock date", "Rarity %", "Playtime (hours)"]];
          for (const game of profile.games) {
            const achievements = player.progress.get(game.appid) ?? [];
            const hours = game.playtime ? (game.playtime / 60).toFixed(1) : "";
            if (!achievements.length) {
              rows.push([game.name, game.appid, "", "", "", "", "", hours]);
              continue;
            }
            for (const a of achievements) {
              rows.push([
                game.name, game.appid, a.name, a.description || "",
                a.achieved ? "yes" : "no",
                a.time ? new Date(a.time * 1000).toISOString().slice(0, 10) : "",
                a.percent != null ? a.percent : "",
                hours,
              ]);
            }
          }
          const csv = rows.map((r) => r.map((cell) => {
            const s = String(cell ?? "");
            return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
          }).join(",")).join("\r\n");
          const file = new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" });
          const link = make("a");
          link.href = URL.createObjectURL(file);
          link.download = `cheevio-${safeName}-${stamp}.csv`;
          document.body.appendChild(link);
          link.click();
          link.remove();
          setTimeout(() => URL.revokeObjectURL(link.href), 60000);
        } else {
          const data = {
            profile: { name: profile.name, steamid: profile.steamid, url: profile.url, level: profile.level },
            exported: new Date().toISOString(),
            games: profile.games.map((game) => ({
              appid: game.appid,
              name: game.name,
              playtime_minutes: game.playtime || 0,
              last_played: game.lastPlayed ? new Date(game.lastPlayed * 1000).toISOString() : null,
              achievements: (player.progress.get(game.appid) ?? []).map((a) => ({
                id: a.id,
                name: a.name,
                description: a.description || "",
                achieved: Boolean(a.achieved),
                unlock_time: a.time ? new Date(a.time * 1000).toISOString() : null,
                rarity_percent: a.percent ?? null,
                hidden: Boolean(a.hidden),
              })),
            })),
          };
          const file = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
          const link = make("a");
          link.href = URL.createObjectURL(file);
          link.download = `cheevio-${safeName}-${stamp}.json`;
          document.body.appendChild(link);
          link.click();
          link.remove();
          setTimeout(() => URL.revokeObjectURL(link.href), 60000);
        }
        exportStatus.textContent = `Downloaded ${profile.name || "profile"}'s Steam data as ${format.toUpperCase()}.`;
      } catch (error) {
        exportStatus.textContent = "Couldn't create the file. Try again.";
      }
    };
    const hasData = Boolean(player.profile?.games?.length) || Boolean(myProfile());
    exportNote.textContent = hasData
      ? "Download the Steam data of the profile on screen (or your ♡ one): games, achievements, unlock times, rarity and playtime. CSV opens in Excel or Google Sheets; JSON is for tools."
      : "Open a profile first, then come back here to export its Steam data: games, achievements, unlock times, rarity and playtime.";
    const exportRow = row("Export Steam data", exportNote,
      button("CSV", () => doExport("csv"), { disabled: !hasData }),
      button("JSON", () => doExport("json"), { disabled: !hasData }));
    exportRow.querySelector(".settings-text").appendChild(exportStatus);
    section("Export", exportRow);

    // Your profiles.
    const mine = myProfile();
    const saved = memory.get(SAVED_KEY, []).filter(Boolean);
    const recent = memory.get(RECENT_KEY, []).filter(Boolean);
    const games = memory.get(RECENT_GAMES_KEY, []).filter(Boolean);
    let mineNote = "None yet: press the ♡ next to your name on your own profile.";
    if (mine) {
      mineNote = make("p", "settings-note");
      const link = makeNavLink("", { u: mine.input || mine.steamid });
      link.textContent = mine.name || "Your profile";
      mineNote.append(link, ": your place on the scoreboard, a Challenge link, and one click away on the home page.");
    }
    section("Profiles",
      row("♡ Your profile", mineNote, button("Unmark", () => { setMine(null); redraw(); }, { disabled: !mine })),
      row("Pinned", saved.length ? `${format.number(saved.length)} of ${format.number(SAVED_MAX)} pinned on the home page.` : "None pinned.",
        button("Unpin all", () => {
          if (!confirm(`Unpin all ${saved.length} profiles?`)) return;
          memory.set(SAVED_KEY, []);
          memory.set(SITE_KEY, { ...siteState(), pinned: {} });
          notePrefsChanged();
          redraw();
        }, { disabled: !saved.length })),
      row("Recent", recent.length || games.length
        ? `${counted(recent.length, "profile")} and ${counted(games.length, "game")} opened lately.` : "Nothing opened lately.",
      button("Clear", () => {
        for (const item of recent) forgetRecent(recentProfileKey(item));
        for (const item of games) forgetRecent(recentGameKey(item));
        redraw();
      }, { disabled: !recent.length && !games.length })));

    // Saved stats (counted from the browser's database: filled in when it answers).
    const statsNote = showLoading(make("p", "settings-note"), "Counting…");
    const clearStats = button("Clear", async () => {
      clearStats.disabled = true;
      try { await store.clear(); } catch { statsNote.textContent = "Couldn't clear them just now. Try again."; clearStats.disabled = false; return; }
      redraw();
    }, { disabled: true });
    store.count().then((n) => {
      statsNote.textContent = n ? `${counted(n, "profile")} saved here, so they open instantly. Cleared, they load from Steam again.`
        : "None saved yet.";
      clearStats.disabled = !n;
    });
    const account = api.signedIn()
      ? row("Account", `Signed in as ${memory.get(ACCOUNT_NAME_KEY) || "your account"}.`, makeNavLink("button button--small", { account: "" }))
      : row("Account", "None: everything here stays in this browser.", makeNavLink("button button--small", { account: "" }));
    account.lastChild.textContent = api.signedIn() ? "Account →" : "Sign in or create one →";
    section("This browser",
      row("Saved stats", statsNote, clearStats),
      account,
      row("Everything", api.signedIn()
        ? "Clear all Cheevio keeps here, but stay signed in. Your account's copy comes back on the next sync."
        : "Clear all Cheevio keeps here: your cheevos, ♡, pins, Recent, settings and saved stats. It can't be undone.",
      button("Clear everything", async () => {
        if (!confirm(api.signedIn() ? "Clear everything Cheevio keeps in this browser? You stay signed in."
          : "Clear everything Cheevio keeps in this browser, your cheevos too? It can't be undone.")) return;
        await clearBrowser({ keepSignIn: true });
        location.href = `${location.pathname}?settings`;   // a fresh start, as on a first visit
      }, { danger: true })));
    app.replaceChildren(page);
  }

  /** ?privacy: what Cheevio keeps, where, for how long, and who sees it. Keep it in step with the code. */
  function showPrivacy() {
    setTitle("Privacy");
    const page = make("article", "privacy");
    const intro = make("header", "why-intro");
    intro.append(make("p", "why-kicker", "Privacy"), make("h1", "why-title", "What Cheevio keeps."),
      make("p", "why-lead", "Cheevio reads what Steam shows publicly. No ads, no trackers, no analytics, no Steam login, no email."));
    page.appendChild(intro);
    const section = (title, ...items) => {
      const box = make("section", "privacy-section");
      box.appendChild(make("h2", "why-heading", title));
      const list = make("ul", "privacy-list");
      for (const item of items) list.appendChild(make("li", "", item));
      box.appendChild(list);
      page.appendChild(box);
    };
    section("In your browser",
      "The stats of the profiles you open, so they open instantly next time.",
      "Your cheevos, ♡ profile, pins, recent profiles and games, and settings.",
      "Your sign-in, when you have an account (a session key), and a Friends of Cheevio link if you were given one.",
      "It stays on your device. Clearing this site's data in your browser removes all of it.",
      "One cookie, sylent_feats on sylent.eu: only the names of cheevos earned on sylent.eu (sending a report, for one).");
    section("On Cheevio's helper (a Cloudflare Worker)",
      "Steam's answers, so Steam isn't asked again: a profile for a few minutes to a day, each player's achievements for up to 30 days.",
      "The scoreboard: every public profile looked up on Cheevio gets a place, with its Steam ID, name, avatar, level, the country shown on Steam, and its Hunt Score over time.",
      "Your connection's IP address (on IPv6, its /64 network), to count requests and new profiles for the daily limits. Forgotten at midnight UTC.",
      "Wrong passwords or recovery codes tried for an account, counted by that same address, so a guesser elsewhere can't lock you out. Forgotten after a day.",
      "Which cheevos you have, for how rare each one is: under a random id your browser makes (or your account's, signed in), with no Steam ID. Dropped after 120 days without a visit.",
      "How many people have Cheevio open right now: counted in memory only, never stored. How many signed-in people opened it each day: one number a day, no names.",
      "What went wrong on the server, so it can be fixed: for 14 days, without Steam IDs or addresses.",
      "Players taken off the scoreboard: their Steam ID, when, and a short note why, so they stay off.");
    section("With an account",
      "Its name, which is public: it's your hunter page's address (?p=name). A name you give up stays held for 30 days, so old links still lead to you.",
      "A hash of your password (salted, 100,000 rounds of PBKDF2), never the password itself; your passkeys' public keys; a hash of your recovery code.",
      "The devices you're signed in on: the browser and system (\"Chrome on Windows\") and when each was last used.",
      `${ACCOUNT_SYNCS[0].toUpperCase()}${ACCOUNT_SYNCS.slice(1)}, so they follow you to every device.`,
      "What you do on Cheevio's social side: follows, friends, guestbook entries, comments you report, GGs, tips that helped you, your showcase and banner, which notifications you turned off, and the Steam profile you linked, if you did.",
      "What Cheevio's owner did about an account or its comments (a ban, a deleted comment) and the reason: for a year. The words of a deleted or checked comment: for 90 days. They go when the account is deleted, but for the name of an account the owner deleted.",
      "A message Cheevio's owner sent you: 30 days in your bell, and its words for 90 days in the owner's log.",
      "Copies for safety (backups), kept by Cheevio's owner only, without passwords, passkeys or sign-ins. An account you delete can stay in an older copy until that copy is deleted.",
      "Your hunter page is public. Who sees your Steam stats on it is your choice: everyone, friends, or nobody. The same people see \"Has it\" by your comment on an achievement you have.");
    section("Others involved",
      "GitHub Pages hosts the site and Cloudflare runs the helper: like any host, they see the requests that reach them.",
      "Cloudflare Turnstile, a quick human check, only for connections that look like a bot.",
      "Game pictures and avatars load from Steam's servers. Wishlist deals come from Dealium.",
      "Reports go through sylent.eu's contact form: your message, the page it was about, and a way to reply if you give one.");
    section("Your choices",
      "Download everything your account keeps, as a file, from your account box. Sign out of any device from there too.",
      "Delete your account: everything it kept goes with it. What's saved in your browser stays until you clear it.",
      "Rather not be on the scoreboard? With a Cheevio account and your Steam profile linked, hide yourself from your profile's Edit panel "
      + "(and put yourself back the same way). Or send a message, and your profile is taken off.");
    const contact = make("p", "privacy-contact");
    contact.append("Questions about your data: ", makeLink("", "https://www.sylent.eu/?site=Cheevio#contact", "send a message"), ". Last updated December 22, 2026.");
    page.appendChild(contact);
    app.replaceChildren(page);
  }

  function showHuntScore() {
    unlockSite("scholar");
    setTitle("Hunt Score");
    const page = make("article", "points");

    const intro = make("header", "why-intro");
    intro.append(
      make("p", "why-kicker", "Hunt Score"),
      make("h1", "why-title", "Every achievement counts."),
      make("p", "why-lead", "Hunt your way up the ladder."),
    );

    // A worked example.
    const example = make("section", "points-example");
    example.appendChild(makeScoreDemo());

    // How points work: the scale, by rarity, then the bonus and the rest.
    const how = make("section", "points-how");
    how.appendChild(make("h2", "why-heading", "How points work"));
    const scale = make("ol", "points-scale");
    const most = score.points(score.SCORE.rarest);
    for (const percent of SCORE_EXAMPLES) {
      const value = score.points(percent);
      const tier = rarity(percent);
      const step = make("li", `points-step${tier ? ` rarity--${tier.id}` : ""}`);
      const bar = make("span", "points-step-bar");
      bar.style.height = `${Math.round((value / most) * 80)}%`;   // room left above for the points
      const column = make("span", "points-step-column");   // the points sit on top of the bar
      column.append(make("span", "points-step-points", `${value}`), bar);
      step.append(column, make("span", "points-step-share", percent >= 1 ? `${percent}%` : `${percent}% or rarer`));
      step.title = `${tier ? `${tier.label}: ` : ""}an achievement ${percent}% of owners have is worth ${value} points`;
      scale.appendChild(step);
    }
    const scaleNote = make("p", "points-scale-note", "Points per achievement, by the share of the game's owners who have it.");
    const rules = make("ul", "points-rules");
    const rule = (title, text) => {
      const item = make("li", "points-rule");
      item.append(make("h3", "points-rule-title", title), make("p", "points-rule-text", text));
      return item;
    };
    rules.append(
      rule("Rarer is worth more", `${score.SCORE.base} points if everyone has it, ${score.SCORE.perTenfold} more for every ten times rarer, `
        + `up to ${most} from ${score.SCORE.rarest}%. A single freak achievement can't outweigh years of hunting.`),
      rule("Perfect games count extra", `Unlock every achievement in a game and its points go up by ${Math.round(score.SCORE.perfectBonus * 100)}%. `
        + `DLC and other extra sets count on their own: finish one and its points go up by ${Math.round(score.SCORE.setBonus * 100)}%.`),
      rule("Rarity from Steam", "How rare an achievement is comes from Steam: the share of everyone who owns the game. "
        + `When Steam doesn't say, it's worth ${score.SCORE.unknown}.`),
    );
    how.append(scale, scaleNote, rules);

    page.append(intro, example, how);
    app.replaceChildren(page);
  }

  // The Hunt Score page's worked example: a game with everything unlocked. `points` and `share` (% of owners with its
  // rarest achievement) are what it shows until Steam's rarities of today are in (makeScoreDemo).
  const SCORE_DEMO = { appid: 292030, name: "The Witcher 3: Wild Hunt", total: 78, points: { total: 2773, most: 2773, bonus: 555 }, share: 1.9 };

  /**
   * A picture that opens full screen on a click (or Enter): the whole picture, as big as the window allows.
   * A click anywhere, Escape or × closes it. Its hover effect (CSS) stays as it is.
   */
  function makeZoomable(image) {
    image.classList.add("zoomable");
    image.tabIndex = 0;
    image.setAttribute("role", "button");
    image.setAttribute("aria-label", `${image.alt}: view full screen`);
    const open = () => {
      const box = make("dialog", "lightbox");
      box.setAttribute("aria-label", image.alt);
      const big = make("img", "lightbox-image");
      big.src = image.currentSrc || image.src;
      big.alt = image.alt;
      const shut = make("button", "lightbox-close", "×");
      shut.type = "button";
      shut.setAttribute("aria-label", "Close");
      const caption = image.alt ? make("p", "lightbox-caption", image.alt) : null;
      box.append(shut, big);
      if (caption) box.appendChild(caption);
      box.addEventListener("click", () => box.close());
      box.addEventListener("close", () => { box.remove(); image.focus({ preventScroll: true }); });
      document.body.appendChild(box);
      box.showModal();
      shut.focus();
    };
    image.addEventListener("click", open);
    image.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") { event.preventDefault(); open(); }
    });
    return image;
  }

  /** The worked example: a perfect game's header as on its own page, with its numbers explained under it. */
  function makeScoreDemo() {
    const figure = make("figure", "points-demo");
    const mark = (number) => make("span", "points-mark", String(number));
    const draw = ({ name, total, points, share }) => {
      const owners = format.percent(Math.max(share, 0.1)).replace("<", "");
      const header = make("div", "game points-demo-game");
      const info = make("div", "game-info");
      const title = make("p", "game-name");
      title.append(makePerfectStar(), name);
      const numbers = make("p", "game-numbers");
      numbers.append(make("strong", "game-perfect", "100%"), ` · ${format.number(total)} of ${counted(total, "achievement")}`);
      const line = make("p", "game-points");
      const part = (...children) => {   // (a marker stays with its words when the line wraps)
        const span = make("span", "points-demo-part");
        span.append(...children);
        return span;
      };
      line.append(part(mark(1), make("strong", "", `${format.number(points.total)} pts`), ` of ${format.number(points.most)} possible`),
        part(mark(2), make("span", "game-points-bonus", `incl. +${format.number(points.bonus)} perfect bonus`)));
      const rank = make("p", "game-rank");
      rank.append(mark(3), make("strong", "", `~${owners}`), " of owners have every achievement");
      info.append(title, numbers, makeProgressBar(100, "bar--big", true), line, rank);
      header.append(makeArt("game-art", SCORE_DEMO.appid), info);

      const notes = make("ol", "points-notes");
      const note = (number, heading, text) => {
        const item = make("li", number ? "points-note" : "points-note points-note--total");
        if (number) item.appendChild(mark(number));
        const words = make("div", "points-note-words");
        words.append(make("h3", "points-note-title", heading), make("p", "points-note-text", text));
        item.appendChild(words);
        notes.appendChild(item);
      };
      note(1, "Points", `Every achievement earns ${score.SCORE.base} to ${score.points(score.SCORE.rarest)} points. The fewer owners have it, the more.`);
      note(2, "Perfect bonus", `Unlock them all and the ${format.number(points.total - points.bonus)} points go up by ${Math.round(score.SCORE.perfectBonus * 100)}%: `
        + `+${format.number(points.bonus)}. It's already in the total.`);
      note(3, "How rare", `About ${owners} of the game's owners have its rarest achievement, so no more than that have them all.`);
      note(0, "= Hunt Score", "All your games' points together. The higher it is, the higher you climb.");
      figure.replaceChildren(header, notes);
    };
    draw(SCORE_DEMO);
    if (api.enabled) {
      api.game(SCORE_DEMO.appid).then(({ name, achievements }) => {
        const rarest = Math.min(...achievements.map((item) => item.percent ?? Infinity));
        if (!achievements.length || !Number.isFinite(rarest)) return;
        draw({ name: name || SCORE_DEMO.name, total: achievements.length, share: rarest,
          points: score.game(achievements.map((item) => ({ ...item, achieved: true }))) });
      }).catch(() => {});   // (the numbers above stay)
    }
    return figure;
  }

  // --- Profile lookups left today ----------------------------------------------------------------------

  /**
   * New profiles each day: the first few are free, then each new one waits a little longer than the
   * last (LOOKUP_FREE and LOOKUP_WAITS in worker/cheevio.js; the owner and VIPs never wait).
   * { used, free, next (Unix seconds, 0: now), wait (seconds), after (minutes) }, or null while unknown
   * or unlimited: then nothing is shown. Reopening or refreshing a profile already opened today is
   * always free. `nextAt` (added here): when the wait ends by this computer's clock, from "wait", so a
   * clock that's off doesn't matter ("next" is the helper's clock: only for an older helper).
   */
  let lookups = null;
  // Server load: how much of the day's Steam allowance (shared by everyone) is left for loading
  // achievements, 0–100, from /quota; null when unknown. Shown in the top bar (renderEnergy), and
  // colours the counter's dot.
  let fuel = null;
  const FUEL_LOW = 25;   // under this: amber
  const FUEL_BUSY = 60;  // under this (and at FUEL_LOW or more): "Medium" server load
  /** Today's server load, from the capacity left: "Low", "Medium", "High" (under FUEL_LOW) or "Full" (none left). */
  const loadLevel = (left) => (left === 0 ? "Full" : left < FUEL_LOW ? "High" : left < FUEL_BUSY ? "Medium" : "Low");
  // The waits after the free ones, as worker/cheevio.js: LOOKUP_WAITS has them (keep the two in step).
  const LOOKUP_WAITS_TEXT = "2, 5, 7, 10, 15, 20, 25, 30, 45, then 60 minutes";

  function setLookups(answer) {
    // The owner and VIPs: no waits at all, shown as "Ready to hunt (∞)".
    if (answer?.unlimited) {
      lookups = { unlimited: true, role: answer.role || "vip" };
      renderLookups();
      return;
    }
    lookups = answer && Number.isFinite(answer.free)
      ? { ...answer, nextAt: Number.isFinite(answer.wait) ? (answer.wait ? Date.now() / 1000 + answer.wait : 0) : answer.next || 0 }
      : null;
    renderLookups();
  }

  /** Seconds until a new profile may be opened (0: now). */
  const lookupsWait = () => (lookups?.nextAt ? Math.max(0, Math.ceil(lookups.nextAt - Date.now() / 1000)) : 0);
  const lookupsOut = () => lookupsWait() > 0;

  // The profiles opened today (by UTC day, as the helper counts): opening or refreshing those again is
  // free, so their Refresh works even while a new profile waits. { day, ids }.
  const OPENED_KEY = "cheevio.opened";
  function openedToday() {
    const saved = memory.get(OPENED_KEY);
    return saved?.day === utcDay(new Date()) && Array.isArray(saved.ids) ? saved.ids : [];
  }
  function noteOpened(steamid) {
    const ids = openedToday();
    if (steamid && !ids.includes(steamid)) memory.set(OPENED_KEY, { day: utcDay(new Date()), ids: [...ids, steamid].slice(-500) });
  }
  /** Whether opening `steamid` again has to wait: it's new today, and a new profile's wait is running. */
  const lookupWaitsFor = (steamid) => lookupsOut() && !openedToday().includes(steamid);

  // A profile opened from a link (the scoreboard, friends, Compare) that would use one of today's
  // lookups is asked about first, never spent without a word. Not for a name typed in the search
  // box (asking for it is the point), the ♡ profile, one saved in this browser or opened today, or
  // the owner and VIPs. LOOKUP_ASK_KEY: false once "Don't ask again" is ticked.
  const LOOKUP_ASK_KEY = "cheevio.askLookup";
  const lookupSaidYes = new Set();   // steamids said yes to this visit
  async function lookupNeedsAsk(input) {
    if (!lookups || lookups.unlimited || lookupsOut() || memory.get(LOOKUP_ASK_KEY, true) === false) return false;
    const id = profileKey(input);
    if (!/^7656119\d{10}$/.test(id) || lookupSaidYes.has(id) || openedToday().includes(id) || myProfile()?.steamid === id) return false;
    const saved = await store.get(id.toLowerCase()).catch(() => null);
    return !(saved?.profile && saved.complete !== false);
  }
  /** "Open this profile?": what it costs, Open (then `open()`) or Go back. */
  function showLookupAsk(inputs, open) {
    const left = Math.max(0, lookups.free - lookups.used);
    const many = inputs.length > 1;
    const what = many ? "These are new profiles today" : "It's a new profile today";
    const text = left >= inputs.length
      ? `${what}, so opening ${many ? "them uses" : "it uses"} ${inputs.length === 1 ? "one" : inputs.length} of your ${left} free `
        + `${left === 1 ? "lookup" : "lookups"} left. You get ${lookups.free} a day, new ones at ${lookupsResetTime()}; profiles you've opened today stay free.`
      : `${what}, and today's free lookups are used up: opening ${many ? "them" : "it"} starts a ${lookups.after} min wait before your next new profile.`;
    const yes = make("button", "button button--primary", many ? "Open both" : "Open profile");
    yes.type = "button";
    const no = make("button", "button", "Go back");
    no.type = "button";
    const never = make("label", "lookup-ask-never");
    const tick = make("input");
    tick.type = "checkbox";
    never.append(tick, " Don't ask again");
    yes.addEventListener("click", () => {
      if (tick.checked) memory.set(LOOKUP_ASK_KEY, false);
      for (const input of inputs) lookupSaidYes.add(profileKey(input));
      open();
    });
    no.addEventListener("click", () => (history.length > 1 ? history.back() : go({})));
    const buttons = make("div", "message-actions");
    buttons.append(yes, no);
    app.replaceChildren(makeMessage(many ? "Open these profiles?" : "Open this profile?", text, buttons, never));
    yes.focus();
  }

  // Huge libraries have their own, smaller allowance (BIG_LIBRARY in worker/cheevio.js), whatever lookups are left.
  const BIG_LIBRARY_NOTE = "Libraries of 1,000+ games load fully once a day, so there's enough for everyone. "
    + "Refresh still picks up what you've played since.";

  /**
   * When the day's count starts over (midnight UTC), in the visitor's own time, saying whose clock:
   * "1:00 AM your time (midnight UTC)", or "midnight UTC" where the two are the same. `short`: only
   * "1:00 AM" (the top bar, where there's no room).
   */
  function lookupsResetTime(short = false) {
    const now = new Date();
    const midnight = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
    const local = midnight.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
    if (short) return local;
    return midnight.getTimezoneOffset() === 0 ? "midnight UTC" : `${local} your time (midnight UTC)`;
  }

  /** Nothing to say about lookups: Cheevio isn't busy, no wait runs, and it's not the last one before a wait. */
  function lookupsQuiet() {
    if (fuel != null && fuel < FUEL_LOW) return false;
    return Boolean(lookups.unlimited) || (!lookupsWait() && lookups.free - lookups.used !== 1);
  }

  function lookupsText() {
    // By today's server load: "Ready to hunt", "Busy" under FUEL_LOW, and when it's used up
    // "Paused until 1:00 AM" (profiles still open; new games load after the refill).
    if (fuel === 0) return `Paused until ${lookupsResetTime(true)}`;
    const low = fuel != null && fuel < FUEL_LOW;
    const base = low ? "Busy" : "Ready to hunt";
    if (lookups.unlimited) return `${base} (∞)`;
    const wait = lookupsWait();
    // "Ready to hunt (2/3)": free lookups left; "Ready to hunt in 4:12": a new profile's wait running.
    if (wait) return low ? `${base} · ${clock(wait)}` : `${base} in ${clock(wait)}`;
    const left = Math.max(0, lookups.free - lookups.used);
    if (left === 1 && !low) return "1 new profile left, then a short wait";
    if (left) return `${base} (${left}/${lookups.free})`;
    return base;
  }

  /** Today's capacity left, from the helper (or 0 once it says Cheevio is busy for the day). */
  function setFuel(value) {
    if (!Number.isFinite(value)) return;
    fuel = Math.max(0, Math.min(100, Math.round(value)));
    if (lookups) renderLookups();
    renderEnergy();
  }

  const BOLT_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13.5 2 4 13.5h6.5L9.5 22 20 9.5h-6.5z" fill="currentColor"/></svg>';

  /** The top bar's energy: a bolt, a small bar and the percentage; a click opens the meter and what it means. */
  function renderEnergy() {
    const box = document.querySelector("[data-energy]");
    if (!box) return;
    box.hidden = fuel == null;
    if (fuel == null) return;
    if (!box.querySelector(".energy-button")) {
      const button = make("button", "energy-button");
      button.type = "button";
      button.setAttribute("aria-expanded", "false");
      const panel = make("span", "lookups-help-panel energy-panel");
      panel.hidden = true;
      panel.setAttribute("role", "note");
      button.addEventListener("click", (event) => {
        event.stopPropagation();
        const open = panel.hidden;
        closeLookupsHelp();   // only one open at a time
        panel.hidden = !open;
        button.setAttribute("aria-expanded", String(open));
      });
      panel.addEventListener("click", (event) => event.stopPropagation());
      // Built once and then only updated, so the bar slides when the live pulse moves it.
      const icon = make("span", "energy-icon");
      icon.innerHTML = BOLT_SVG;   // our own SVG
      const bar = make("span", "energy-bar");
      bar.appendChild(make("span", "energy-fill"));
      button.append(icon, bar, make("span", "energy-value"));
      box.replaceChildren(button, panel);
    }
    const level = fuel === 0 ? "empty" : fuel < FUEL_LOW ? "low" : "ok";
    box.className = `energy energy--${level}`;
    const button = box.querySelector(".energy-button");
    // Shown as load (the share of today's capacity used), so a quiet day reads low and a full one 100%.
    const load = 100 - fuel;
    button.querySelector(".energy-fill").style.width = `${load}%`;
    button.querySelector(".energy-value").textContent = `${load}%`;
    const said = `Server load today: ${loadLevel(fuel)}, ${load}% (${fuel}% capacity left)`;
    button.setAttribute("aria-label", said);
    button.title = said;
    box.querySelector(".energy-panel").replaceChildren(makeFuel());
  }

  // --- The live pulse: server load and who's online, every PULSE_MS while the page is in view ---------
  // (GET /pulse in worker/cheevio.js: not counted towards the daily requests.)
  const PULSE_MS = 60 * 1000;
  let online = null;   // visitors with Cheevio open right now (by network, so a household counts once)
  let pulseTimer = 0;
  let onlineNow = null;   // of them, { members: accounts signed in, guests } (null: an older helper, that doesn't say)

  /** The top bar's own pill for who's online: a breathing green dot and the members, then a grey one and the guests. */
  function renderOnline() {
    const box = document.querySelector("[data-online]");
    if (!box) return;
    const { members = 0, guests = 0 } = onlineNow ?? {};
    const some = (count, one, many) => `${format.number(count)} ${count === 1 ? one : many}`;
    const parts = onlineNow
      ? [[members, "online-dot", some(members, "member", "members")], [guests, "offline-dot", some(guests, "guest", "guests")]].filter(([count]) => count > 0)
      : online > 0 ? [[online, "online-dot", `${format.number(online)} online`]] : [];
    box.hidden = !parts.length;
    renderLiveOnline();   // (the home page's "Hunting right now")
    if (!members) closeOnlineList();   // (nobody left to name)
    const text = parts.map(([, , words]) => words).join(" · ");
    if (!parts.length || box.dataset.drawn === text) return;   // (the same: the dot goes on breathing)
    box.dataset.drawn = text;
    box.replaceChildren(...parts.map(([, dot, words]) => {
      const part = make("span", "online-part");
      part.append(make("i", dot), make("span", "online-count", words));
      return part;
    }));
    // With members here: hover (or focus, or tap) shows who (showOnlineList); its own words say what the pill is then.
    const listable = members > 0;
    box.title = listable ? "" : `${onlineNow ? "On Cheevio right now. Members are signed in, guests aren't." : "On Cheevio right now."} (Updates every minute)`;
    box.tabIndex = listable ? 0 : -1;
    box.classList.toggle("online--listable", listable);
    if (listable) box.setAttribute("aria-label", `${text}. Show which members are online`); else box.removeAttribute("aria-label");
    wireOnlineList(box);
  }

  // --- Who's online: the members, named, under the top bar's pill ------------------------------------------
  // (Asked of worker/social.js, "who-online": not members who hide being online, nor anyone you blocked or who
  // blocked you. Kept ONLINE_LIST_MS, so moving the mouse over and off again doesn't ask each time.)
  const ONLINE_LIST_MS = 30 * 1000;
  let onlineList = null;        // { at, answer } (answer: { people, more }, or null when it failed)
  let onlineListBox = null;     // the list on screen
  let onlineListTimer = 0;

  function closeOnlineList() {
    clearTimeout(onlineListTimer);
    onlineListBox?.remove();
    onlineListBox = null;
    document.querySelector("[data-online]")?.setAttribute("aria-expanded", "false");
  }

  function wireOnlineList(box) {
    if (box.dataset.wired) return;
    box.dataset.wired = "1";
    box.setAttribute("aria-haspopup", "true");
    box.setAttribute("aria-expanded", "false");
    const open = () => { clearTimeout(onlineListTimer); if (box.classList.contains("online--listable")) showOnlineList(box); };
    const leave = () => { clearTimeout(onlineListTimer); onlineListTimer = setTimeout(closeOnlineList, 250); };
    box.addEventListener("pointerenter", (event) => { if (event.pointerType === "mouse") open(); });
    box.addEventListener("pointerleave", (event) => { if (event.pointerType === "mouse") leave(); });
    box.addEventListener("focus", open);
    box.addEventListener("blur", (event) => { if (!onlineListBox?.contains(event.relatedTarget)) leave(); });
    // A tap (no hover on a phone): open or close.
    box.addEventListener("click", () => { if (onlineListBox) closeOnlineList(); else open(); });
    box.addEventListener("keydown", (event) => {
      if (event.key === "Escape") closeOnlineList();
      else if (event.key === "Enter" || event.key === " ") { event.preventDefault(); if (onlineListBox) closeOnlineList(); else open(); }
    });
    document.addEventListener("pointerdown", (event) => {
      if (onlineListBox && !box.contains(event.target) && !onlineListBox.contains(event.target)) closeOnlineList();
    });
    window.addEventListener("scroll", () => { if (onlineListBox) place(box); }, { passive: true });
    window.addEventListener("resize", () => { if (onlineListBox) place(box); });
  }

  /** Under the pill, kept inside the window. */
  function place(box) {
    const at = box.getBoundingClientRect();
    const width = onlineListBox.offsetWidth;
    onlineListBox.style.top = `${Math.round(at.bottom + 8)}px`;
    onlineListBox.style.left = `${Math.round(Math.max(8, Math.min(at.left, window.innerWidth - width - 8)))}px`;
  }

  async function showOnlineList(box) {
    if (!onlineListBox) {
      onlineListBox = make("div", "online-list");
      onlineListBox.id = "online-list";
      onlineListBox.setAttribute("role", "dialog");
      onlineListBox.setAttribute("aria-label", "Members online");
      onlineListBox.addEventListener("pointerenter", () => clearTimeout(onlineListTimer));
      onlineListBox.addEventListener("pointerleave", (event) => {
        if (event.pointerType === "mouse") onlineListTimer = setTimeout(closeOnlineList, 250);
      });
      onlineListBox.addEventListener("focusout", (event) => {
        if (!onlineListBox?.contains(event.relatedTarget) && event.relatedTarget !== box) onlineListTimer = setTimeout(closeOnlineList, 250);
      });
      onlineListBox.addEventListener("keydown", (event) => { if (event.key === "Escape") { closeOnlineList(); box.focus(); } });
      // (A name opens that hunter's page: the list goes with the page it was on.)
      onlineListBox.addEventListener("click", (event) => { if (event.target.closest("a")) closeOnlineList(); });
      document.body.appendChild(onlineListBox);
      box.setAttribute("aria-controls", onlineListBox.id);
      box.setAttribute("aria-expanded", "true");
    }
    const shown = onlineListBox;
    const fresh = onlineList?.answer && Date.now() - onlineList.at < ONLINE_LIST_MS;   // (a failed answer: asked again)
    if (!fresh) {
      if (!shown.childElementCount) drawOnlineList(shown, undefined);   // (asked again while open: the names stay meanwhile)
      place(box);
      const answer = await api.account("who-online").catch(() => null);
      onlineList = { at: answer ? Date.now() : 0, answer };
      if (onlineListBox !== shown) return;   // closed (or opened again) meanwhile
      // Its count of members is the one the names come from: the pill takes it, so the two always agree.
      if (onlineNow && Number.isFinite(answer?.members) && answer.members !== onlineNow.members) {
        onlineNow.members = answer.members;
        renderOnline();
        if (onlineListBox !== shown) return;   // nobody left: the list went
      }
    }
    drawOnlineList(shown, onlineList.answer);
    place(box);
  }

  // --- A green dot on the names of members online, wherever names are on the page --------------------------
  // (Guestbooks, followers, the feed…: every name drawn by makeHunter or makeFace carries data-person. The same
  // "who-online" answer as the list, asked again only once it's ONLINE_LIST_MS old, and only with names on screen.
  // Members past its ONLINE_LISTED get no dot.)
  let onlineNames = new Set();
  let onlineAsking = null;
  async function refreshOnlineDots() {
    if (!app.querySelector("[data-person]")) return;
    if (!(onlineNow?.members > 0)) onlineNames = new Set();
    else {
      if (!onlineList || Date.now() - onlineList.at >= ONLINE_LIST_MS) {
        onlineAsking ??= api.account("who-online").then((answer) => { onlineList = { at: Date.now(), answer }; },
          () => { onlineList = { at: Date.now(), answer: null }; }).finally(() => { onlineAsking = null; });
        await onlineAsking;
      }
      if (onlineList?.answer) onlineNames = new Set(onlineList.answer.people.map((person) => person.name));
    }
    for (const element of app.querySelectorAll("[data-person]")) element.classList.toggle("is-online", onlineNames.has(element.dataset.person));
  }
  // Names drawn later (a tab opened, the feed arriving) get theirs too: a moment after the page changes.
  let onlineDotsTimer = 0;
  new MutationObserver(() => { clearTimeout(onlineDotsTimer); onlineDotsTimer = setTimeout(refreshOnlineDots, 200); })
    .observe(app, { childList: true, subtree: true });

  /** The list's insides: the members' names (links to their pages), then how many more. `answer` undefined: still asking. */
  function drawOnlineList(list, answer) {
    const members = Number.isFinite(answer?.members) ? answer.members : onlineNow?.members ?? 0;
    const title = make("p", "online-list-title");
    title.append(make("i", "online-dot"), `${format.number(members)} ${members === 1 ? "member" : "members"} online`);
    if (answer === undefined) return list.replaceChildren(title, make("p", "online-list-note", "Looking…"));
    if (!answer) return list.replaceChildren(title, make("p", "online-list-note", "Couldn't get the list just now."));
    const names = make("ul", "online-list-people");
    for (const person of answer.people) {
      const item = make("li");
      const link = makeNavLink("online-list-name", hunterTo(person.name));
      link.textContent = person.name;
      if (person.name === myHunter()) link.append(make("span", "online-list-you", "you"));
      item.appendChild(link);
      names.appendChild(item);
    }
    // The rest: past the list's length, keeping it to themselves, or blocked (counted, never named).
    const rest = Math.max(answer.more ?? 0, members - answer.people.length);
    const parts = [title];
    if (answer.people.length) parts.push(names);
    if (rest > 0) parts.push(make("p", "online-list-note", answer.people.length ? `and ${format.number(rest)} more` : "Nobody who shows it right now."));
    parts.push(make("p", "online-list-note online-list-guests", onlineNow?.guests
      ? `Plus ${format.number(onlineNow.guests)} ${onlineNow.guests === 1 ? "guest" : "guests"}, not signed in.` : "Updates every minute."));
    list.replaceChildren(...parts);
  }

  // --- The desktop app (cheevio-app) -------------------------------------------------------------
  // The site runs unchanged in a browser. In the app, preload.js puts window.cheevioApp here:
  // native toasts for new notifications, the tray's unread count, the global hotkey, and backups.
  const appBridge = typeof window.cheevioApp === "object" && window.cheevioApp !== null ? window.cheevioApp : null;
  // The app's own small settings, kept in this browser (declared here: buildAppShell runs at once).
  const APP_SIDE_KEY = "cheevio.appSideCollapsed";
  const APP_DENSE_KEY = "cheevio.appCompact";
  if (appBridge) {
    document.documentElement.classList.add("in-app");   // css: the app's own look
    buildAppShell();
  }
  let appBridgePrimed = false;
  function appBridgeAlerts(before, after) {
    if (!appBridge) return;
    appBridge.setUnread?.(after);
    // (The first reading only sets the count: no toast for what was already new when the app opened.)
    if (!appBridgePrimed) { appBridgePrimed = true; return; }
    if (after > before) {
      appBridge.notify?.("Cheevio", after - before === 1 ? "1 new notification" : `${format.number(after - before)} new notifications`);
    }
  }
  // The app's global hotkey: jump to the profile search.
  appBridge?.onSearch?.(() => {
    const search = document.getElementById("top-profile");
    if (search) { search.focus(); search.select(); }
  });
  // Backups: this browser's data as a file the app keeps (Documents/Cheevio/backups), now and then.
  if (appBridge?.backup) {
    const saveBackup = () => {
      try {
        const data = {};
        for (let i = 0; i < localStorage.length; i++) {
          const key = localStorage.key(i);
          if (key) data[key] = localStorage.getItem(key);
        }
        appBridge.backup(JSON.stringify(data));
      } catch { /* storage unavailable: no backup */ }
    };
    saveBackup();
    setInterval(saveBackup, 30 * 60000);
  }

  // The app's own small settings, kept in this browser: the sidebar wide or collapsed to icons,
  // and the content comfortable or compact (Settings → The app). The keys are declared above,
  // where the bridge is (buildAppShell runs there at once).
  function toggleSidebar(force) {
    const collapsed = force ?? !document.documentElement.classList.contains("app-side-collapsed");
    document.documentElement.classList.toggle("app-side-collapsed", collapsed);
    if (collapsed) memory.set(APP_SIDE_KEY, "1"); else memory.remove(APP_SIDE_KEY);
    const toggle = document.querySelector(".app-side-toggle");
    if (toggle) {
      toggle.textContent = collapsed ? "»" : "«";
      toggle.title = collapsed ? "Expand the sidebar" : "Collapse the sidebar";
    }
  }
  function setAppDensity(compact) {
    document.documentElement.classList.toggle("app-compact", compact);
    if (compact) memory.set(APP_DENSE_KEY, "1"); else memory.remove(APP_DENSE_KEY);
  }

  /** The sidebar's recent profiles and games (the site already keeps them: RECENT_KEY, RECENT_GAMES_KEY). */
  function drawAppRecents() {
    const box = document.querySelector(".app-side-recents");
    if (!box || !appBridge) return;
    const profiles = memory.get(RECENT_KEY, []).filter(Boolean).map((item) => ({
      at: item.at || 0, label: item.name || item.input || "Profile",
      params: { u: item.input || item.steamid } }));
    const games = memory.get(RECENT_GAMES_KEY, []).filter(Boolean).map((item) => ({
      at: item.at || 0, label: item.name || `App ${item.appid}`,
      params: { u: item.input, app: item.appid } }));
    const items = [...profiles, ...games].filter((item) => item.params.u).sort((a, b) => b.at - a.at).slice(0, 5);
    box.hidden = !items.length;
    box.replaceChildren(make("p", "app-side-heading", "Recent"),
      ...items.map((item) => {
        const link = makeNavLink("app-side-recent", item.params);
        link.title = item.label;
        link.textContent = item.label;
        return link;
      }));
  }

  // --- The app's own shell ---------------------------------------------------------------------------
  // In the app the site stops looking like a page: a title bar with back/forward, a sidebar with the
  // pages, a status bar under the content. Built by moving the top bar's own pieces (the site's
  // renderers find them by their data- attributes wherever they are), so a browser never sees it.
  function buildAppShell() {
    if (memory.get(APP_DENSE_KEY)) document.documentElement.classList.add("app-compact");
    const ICONS = {
      back: '<path d="M15 5l-7 7 7 7"/>',
      forward: '<path d="M9 5l7 7-7 7"/>',
      home: '<path d="M4 11 12 4l8 7"/><path d="M6 9.5V20h12V9.5"/>',
      board: '<path d="M7 4h10v4a5 5 0 0 1-10 0Z"/><path d="M7 6H4a3 3 0 0 0 3 4M17 6h3a3 3 0 0 1-3 4M12 13v3M8 20h8M12 16c-2 0-3 1-3 2h6c0-1-1-2-3-2Z"/>',
      hunt: '<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1-5.4-2.9-5.4 2.9 1-6.1L3.2 9.5l6.1-.9Z"/>',
      features: '<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/>',
      journal: '<path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3Z"/><path d="M5 17a3 3 0 0 1 3-3h11"/>',
      achievements: '<circle cx="12" cy="9" r="5"/><path d="m9 14-2 7 5-3 5 3-2-7"/>',
      settings: '<circle cx="12" cy="12" r="3"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1"/>',
    };
    const svg = (paths) => `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${paths}</svg>`;

    // The title bar: back/forward and the page's name. Windows' own minimize/maximize/close sit at
    // its right end (main.js: titleBarOverlay); dragging the bar moves the window (css: app-region).
    const titlebar = make("div", "app-titlebar");
    const titleButton = (icon, label, onClick) => {
      const button = make("button", "app-title-btn");
      button.type = "button";
      button.title = label;
      button.setAttribute("aria-label", label);
      button.innerHTML = svg(ICONS[icon]);
      button.addEventListener("click", onClick);
      return button;
    };
    const titleText = make("span", "app-title-text", document.title.replace(/ \| Cheevio$/, ""));
    titlebar.append(
      titleButton("back", "Back (Alt+Left)", () => history.back()),
      titleButton("forward", "Forward (Alt+Right)", () => history.forward()),
      titleText);
    document.body.appendChild(titlebar);
    // The site sets document.title per page (setTitle); the bar shows the same words (home: just "Cheevio").
    const HOME_TITLE = "Cheevio | Achievement hunting, on your own terms.";
    const showTitle = () => {
      titleText.textContent = document.title === HOME_TITLE ? "Cheevio" : document.title.replace(/ \| Cheevio$/, "");
    };
    showTitle();
    const titleTag = document.querySelector("title");
    if (titleTag) {
      new MutationObserver(showTitle).observe(titleTag, { childList: true, characterData: true, subtree: true });
    }

    // The sidebar: the logo, the pages, the profile search, and at the bottom the bell and you.
    const sidebar = make("aside", "app-sidebar");
    const logo = document.querySelector(".topbar .logo");
    if (logo) { logo.dataset.nav = ""; sidebar.appendChild(logo); }   // (home, without a reload)
    const PAGES = [
      ["Home", "home", {}, true],
      ["Scoreboard", "board", { board: "" }],
      ["Hunt Score", "hunt", { "hunt-score": "" }],
      ["Features", "features", { features: "" }],
      ["Hunt journal", "journal", { journal: "" }],
      ["Achievements", "achievements", { achievements: "" }],
      ["Settings", "settings", { settings: "" }],
    ];
    for (const [label, icon, params, home] of PAGES) {
      const link = makeNavLink("app-side-link", params);
      if (home) link.dataset.appHome = "";
      link.title = label;   // (the word itself when the sidebar is collapsed to icons)
      link.innerHTML = svg(ICONS[icon]);
      link.appendChild(make("span", "app-side-label", label));
      sidebar.appendChild(link);
    }
    const recents = make("div", "app-side-recents");
    recents.hidden = true;
    sidebar.appendChild(recents);
    const search = document.getElementById("top-search");
    if (search) {
      // A paste button (the app only): a Steam link copied to the clipboard is one click away.
      const paste = make("button", "app-paste-btn");
      paste.type = "button";
      paste.title = "Paste a Steam link from the clipboard and open it";
      paste.setAttribute("aria-label", "Paste from the clipboard");
      paste.innerHTML = svg('<rect x="8" y="4" width="8" height="4" rx="1"/><path d="M8 6H6a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-2"/>');
      paste.addEventListener("click", async () => {
        let text = "";
        try { text = await appBridge.readClipboard?.() || ""; } catch { text = ""; }
        const input = document.getElementById("top-profile");
        if (!input || !text.trim()) { paste.title = "The clipboard is empty"; return; }
        input.value = text.trim();
        search.requestSubmit();
      });
      search.insertBefore(paste, search.querySelector("button"));
      sidebar.appendChild(search);
    }
    const bottom = make("div", "app-side-bottom");
    for (const selector of ["[data-bell]", "[data-profile-pill]", "[data-feats]"]) {
      const element = document.querySelector(`.topbar ${selector}`);
      if (element) bottom.appendChild(element);
    }
    sidebar.appendChild(bottom);
    const sideToggle = make("button", "app-side-toggle", "«");
    sideToggle.type = "button";
    sideToggle.title = "Collapse the sidebar";
    sideToggle.setAttribute("aria-label", "Collapse or expand the sidebar");
    sideToggle.addEventListener("click", () => toggleSidebar());
    sidebar.appendChild(sideToggle);
    document.body.appendChild(sidebar);
    if (memory.get(APP_SIDE_KEY)) toggleSidebar(true);   // (the saved choice; also sets the button's words)
    drawAppRecents();

    // The status bar: the app's version, lookups left, the server's load, who's online — and the
    // small links the website's footer carried.
    const statusbar = make("footer", "app-statusbar");
    const version = make("span", "app-status-version", "Cheevio app");
    appBridge.version?.().then((v) => { if (v) version.textContent = `Cheevio app ${v}`; }).catch(() => {});
    statusbar.appendChild(version);
    for (const selector of ["[data-lookups]", "[data-energy]", "[data-online]"]) {
      const element = document.querySelector(`.topbar-more ${selector}`);
      if (element) statusbar.appendChild(element);
    }
    // Offline (api.js lights this when an answer came from the keep) and the game Steam is running.
    const offline = make("span", "app-status-offline", "Offline — saved data");
    offline.hidden = true;
    const hunting = make("button", "app-status-hunting");
    hunting.type = "button";
    hunting.hidden = true;
    appBridge.onNowHunting?.((game) => {
      hunting.hidden = !game;
      if (!game) return;
      hunting.textContent = `Now hunting: ${game.name}`;
      hunting.title = "Open this game on Cheevio";
      hunting.onclick = () => {
        const mine = myProfile();
        const input = mine?.input || mine?.steamid || memory.get(RECENT_KEY, [])?.[0]?.input;
        if (input) go({ u: input, app: game.appid });
      };
    });
    statusbar.append(offline, hunting);
    const right = make("span", "app-status-right");
    const privacy = makeNavLink("app-status-link", { privacy: "" });
    privacy.textContent = "Privacy";
    const report = make("a", "app-status-link", "Report an issue");
    report.href = "https://www.sylent.eu/?site=Cheevio#contact";
    report.target = "_blank";
    report.rel = "noopener noreferrer";
    right.append(privacy, report);
    statusbar.appendChild(right);
    document.body.appendChild(statusbar);

    // No web behaviours: the right-click menu is the browser's, not the app's (typing stays normal).
    document.addEventListener("contextmenu", (event) => {
      if (!event.target.closest("input, textarea, [contenteditable]")) event.preventDefault();
    });

    buildCommandPalette();
  }

  // The command palette (Ctrl+K): jump to any page, or to the profile search, without the mouse.
  function buildCommandPalette() {
    const ITEMS = [
      { label: "Home", params: {} },
      { label: "Scoreboard", params: { board: "" } },
      { label: "Hunt Score", params: { "hunt-score": "" } },
      { label: "Features", params: { features: "" } },
      { label: "Hunt journal", params: { journal: "" } },
      { label: "Achievements", params: { achievements: "" } },
      { label: "Settings", params: { settings: "" } },
      { label: "Privacy", params: { privacy: "" } },
      { label: "Look up a Steam profile…", run: () => {
          const search = document.getElementById("top-profile");
          if (search) { search.focus(); search.select(); }
        } },
    ];
    const box = make("div", "app-palette");
    box.hidden = true;
    const panel = make("div", "app-palette-panel");
    const input = make("input", "app-palette-input");
    Object.assign(input, { type: "text", placeholder: "Jump to… (Esc to close)", autocomplete: "off", spellcheck: false });
    input.setAttribute("aria-label", "Jump to a page");
    const list = make("div", "app-palette-list");
    panel.append(input, list);
    box.appendChild(panel);
    document.body.appendChild(box);

    let shown = [];   // the items the filter left, in order
    let active = 0;
    const close = () => { box.hidden = true; };
    const run = (item) => {
      close();
      if (item.params) go(item.params);
      else item.run?.();
    };
    const draw = () => {
      const query = input.value.trim().toLowerCase();
      shown = ITEMS.filter((item) => item.label.toLowerCase().includes(query));
      if (active >= shown.length) active = Math.max(0, shown.length - 1);
      list.replaceChildren(...shown.map((item, index) => {
        const row = make("button", "app-palette-item");
        row.type = "button";
        row.textContent = item.label;
        if (index === active) row.classList.add("is-active");
        row.addEventListener("click", () => run(item));
        row.addEventListener("pointerenter", () => { if (active !== index) { active = index; draw(); } });
        return row;
      }));
      if (!shown.length) list.appendChild(make("p", "app-palette-empty", "Nothing matches."));
    };
    const open = () => { box.hidden = false; input.value = ""; active = 0; draw(); input.focus(); };
    input.addEventListener("input", () => { active = 0; draw(); });
    input.addEventListener("keydown", (event) => {
      if (event.key === "Escape") { event.preventDefault(); close(); }
      else if (event.key === "ArrowDown") { event.preventDefault(); active = Math.min(active + 1, shown.length - 1); draw(); }
      else if (event.key === "ArrowUp") { event.preventDefault(); active = Math.max(active - 1, 0); draw(); }
      else if (event.key === "Enter") { event.preventDefault(); if (shown[active]) run(shown[active]); }
    });
    box.addEventListener("pointerdown", (event) => { if (event.target === box) close(); });
    document.addEventListener("keydown", (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        if (box.hidden) open(); else close();
      }
      // Back and forward from the keyboard, as in a browser.
      if (event.altKey && event.key === "ArrowLeft") { event.preventDefault(); history.back(); }
      if (event.altKey && event.key === "ArrowRight") { event.preventDefault(); history.forward(); }
    });
  }

  // --- The hunt journal (desktop app only) ---------------------------------------------------------
  // Notes that stay on this PC: the app keeps them as a file (Documents/Cheevio/journal.json),
  // never sent to Cheevio's server. In a browser there is no journal.
  let journal = { entries: [] };   // { entries: [{ id, at, appid, game, input, text }] }
  const journalSave = () => appBridge?.journalSave?.(JSON.stringify(journal));

  /** The journal page (?journal). In a browser: a note saying it belongs to the app. */
  async function showJournal() {
    setTitle("Hunt journal");
    if (!appBridge) {
      app.replaceChildren(make("article", "journal",
        make("h1", "section-title", "Hunt journal"),
        make("p", "journal-note", "The hunt journal is part of the Cheevio desktop app: your notes stay on your PC, never on the server.")));
      return;
    }
    app.replaceChildren(makeLoading());
    try { journal = JSON.parse(await appBridge.journalLoad() || "") ?? { entries: [] }; }
    catch { journal = { entries: [] }; }
    if (!Array.isArray(journal.entries)) journal.entries = [];
    drawJournal();
  }

  function drawJournal() {
    const page = make("article", "journal");
    page.append(make("h1", "section-title", "Hunt journal"),
      make("p", "journal-note", "Only in the desktop app. Your notes stay on this PC — never sent to Cheevio's server."));

    // A new note: the text, and optionally one of the recently opened games.
    const form = make("form", "journal-form");
    const input = make("textarea", "journal-input");
    Object.assign(input, { maxLength: 2000, rows: 3, placeholder: "What happened? A plan, a streak, a rare find…" });
    input.setAttribute("aria-label", "Journal note");
    const games = memory.get(RECENT_GAMES_KEY, []) || [];
    const picker = make("select", "journal-game");
    picker.title = "Attach the note to a game (your recently opened ones)";
    picker.appendChild(make("option", "", "No game"));
    for (const game of games) {
      const option = make("option", "", game.name || `App ${game.appid}`);
      option.value = String(game.appid);
      picker.appendChild(option);
    }
    const add = make("button", "button button--primary", "Add note");
    add.type = "submit";
    form.append(input, picker, add);
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const text = input.value.trim();
      if (!text) { input.focus(); return; }
      const game = games.find((item) => String(item.appid) === picker.value);
      journal.entries.unshift({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        at: Math.floor(Date.now() / 1000),
        ...(game ? { appid: game.appid, game: game.name, input: game.input } : {}),
        text,
      });
      journalSave();
      drawJournal();
    });
    page.appendChild(form);

    // The notes, newest first.
    const list = make("div", "journal-list");
    if (!journal.entries.length) list.appendChild(make("p", "journal-empty", "No notes yet. Add your first one above."));
    for (const entry of journal.entries) {
      const row = make("div", "journal-entry");
      const head = make("div", "journal-entry-head");
      head.appendChild(make("span", "journal-when", `${format.date(entry.at)} · ${format.ago(entry.at)}`));
      if (entry.game && entry.input) {
        const link = makeNavLink("journal-game-link", { u: entry.input, app: entry.appid });
        link.textContent = entry.game;
        head.appendChild(link);
      } else if (entry.game) {
        head.appendChild(make("span", "journal-game-link", entry.game));
      }
      const del = make("button", "comment-tool comment-tool--danger journal-delete");
      del.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>';
      del.title = "Delete note";
      del.setAttribute("aria-label", "Delete note");
      del.type = "button";
      del.addEventListener("click", () => {
        journal.entries = journal.entries.filter((item) => item.id !== entry.id);
        journalSave();
        drawJournal();
      });
      head.appendChild(del);
      row.append(head, make("p", "journal-text", entry.text));
      list.appendChild(row);
    }
    page.appendChild(list);
    app.replaceChildren(page);
  }

  /** Signed in with Cheevio open, on any page: online on your Cheevio profile (worker/social.js: noteHere). */
  async function sayHere() {
    if (!api.enabled || !api.signedIn()) return;
    const answer = await api.account("here").catch(() => null);
    if (Number.isFinite(answer?.alerts)) {
      const before = alertCount;
      alertCount = answer.alerts;
      renderAlertDot();
      appBridgeAlerts(before, alertCount);
    }
  }

  async function takePulse() {
    await sayHere();   // (a tab in the background too; first, so the count has you as a member)
    if (!api.enabled || document.hidden) return;
    try {
      const answer = await api.pulse();
      if (Number.isFinite(answer?.online)) online = answer.online;
      onlineNow = Number.isFinite(answer?.members) && Number.isFinite(answer?.guests) ? { members: answer.members, guests: answer.guests } : null;
      renderOnline();
      refreshOnlineDots();
      // An open list asks again with every pulse: who came and who went, not only when the count changed.
      const pill = document.querySelector("[data-online]");
      if (onlineListBox && pill) { onlineList = null; showOnlineList(pill); }
      if (online === 1) unlockSite("home-alone");
      if (online >= 6) unlockSite("group-activity");
      if (online >= 7) unlockSite("blake");
      checkClock();
      if (Number.isFinite(answer?.fuel)) setFuel(answer.fuel);   // renders the meter
      else renderEnergy();
      if (answer && "notice" in answer) siteNotice(answer.notice);
    } catch {
      // Quietly: the meter keeps its last reading, and the next pulse tries again.
    }
  }

  /**
   * The owner's site notice (worker: Scoreboard.notice, through /pulse): a line above the page, for everyone, while
   * it lasts. It can't be closed: it stays until the owner takes it down.
   */
  // The owner's sign-off at the end of a notice, "… - Sylent" (a hyphen, any dash or a minus): left off, the notice is just its words.
  const NOTICE_SIGNED = /\s*[-‐‑‒–—―−~]\s*(Sylent)\s*$/iu;
  /** On the home page only, so the other pages start with what they're about. A warning is on every page, and the
   *  admin page shows either kind (that's where it's written). */
  let noticeHome = false;
  function placeNotice(home = noticeHome) {
    noticeHome = home;
    const bar = document.querySelector(".site-notice");
    if (bar) bar.hidden = !(home || bar.classList.contains("site-notice--warn") || new URLSearchParams(location.search).has("admin"));
  }
  function siteNotice(notice) {
    let bar = document.querySelector(".site-notice");
    const id = notice ? `${notice.until}:${notice.text}` : "";
    if (!notice) { bar?.remove(); return; }
    if (bar?.dataset.id === id) return;
    bar?.remove();
    bar = make("div", `site-notice site-notice--${notice.tone === "warn" ? "warn" : "info"}`);
    bar.dataset.id = id;
    bar.setAttribute("role", "status");
    // A thin strip across the page: the words in the middle, still. Only words too long for it glide across, left
    // to right (siteNoticeFit; still and wrapped with reduced motion: see the CSS). A warning starts with its sign.
    // A closing "- Sylent" isn't shown (NOTICE_SIGNED).
    const signed = notice.text.match(NOTICE_SIGNED);
    const text = signed ? notice.text.slice(0, signed.index) : notice.text;
    const words = make("span", "site-notice-text");
    const track = make("span", "site-notice-track", text);
    const seconds = Math.max(12, Math.min(40, 8 + text.length * 0.18));
    words.style.setProperty("--notice-seconds", `${seconds}s`);
    bar.dataset.seconds = seconds;
    words.appendChild(track);
    if (notice.tone === "warn") {
      const mark = make("span", "site-notice-mark");
      mark.setAttribute("aria-hidden", "true");
      mark.innerHTML = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">'
        + '<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/></svg>';
      bar.appendChild(mark);
    }
    bar.appendChild(words);
    app.before(bar);
    placeNotice();
    siteNoticeFit(bar);
    new ResizeObserver(() => siteNoticeFit(bar)).observe(bar);
  }
  /** Glide only when the words don't fit the strip (measured still, at their own width). */
  function siteNoticeFit(bar) {
    const words = bar.querySelector(".site-notice-text");
    bar.classList.remove("site-notice--glide");
    if (words.scrollWidth <= words.clientWidth + 1) return;
    bar.classList.add("site-notice--glide");
    // Not from fully off the edge (an empty strip for seconds): from where the words start at the strip's left edge,
    // their share of the whole glide (the strip's width plus theirs) already gone.
    const track = words.firstElementChild, width = track.offsetWidth;
    track.style.animationDelay = `${-(width / (words.clientWidth + width)) * Number(bar.dataset.seconds)}s`;
  }

  function startPulse() {
    if (!api.enabled || pulseTimer) return;
    pulseTimer = setInterval(takePulse, PULSE_MS);
    // A tab in the background doesn't ask (signed in, it still says it's here); back in view, it asks at once.
    document.addEventListener("visibilitychange", () => { if (!document.hidden) takePulse(); });
    takePulse();
  }

  /** Fill every place the count is shown: the top bar and the home page (a running wait counts down). */
  let lookupsTimer = 0;
  function renderLookups() {
    for (const element of document.querySelectorAll("[data-lookups]")) {
      element.hidden = !lookups;
      if (!lookups) continue;
      if (!element.querySelector(".lookups-text")) buildLookups(element);
      element.querySelector(".lookups-help-panel").replaceChildren(...lookupsHelp());
    }
    tickLookups();
    if (lookupsOut() && !lookupsTimer) lookupsTimer = setInterval(tickLookups, 1000);
  }

  /** The count's text, each second while a wait runs (and once more when it's over). */
  function tickLookups() {
    for (const element of document.querySelectorAll("[data-lookups]")) {
      if (!lookups || !element.querySelector(".lookups-text")) continue;
      element.hidden = lookupsQuiet();
      const text = element.querySelector(".lookups-text");
      text.textContent = lookupsText();
      // How long the next new profile makes the one after it wait (none while free ones are left).
      text.title = fuel === 0
        ? `Server load is full: Cheevio has used up today's Steam capacity. Saved profiles still open; new games load after ${lookupsResetTime()}.`
        : fuel != null && fuel < FUEL_LOW
        ? `Server load is high today (${fuel}% capacity left): big libraries may have to finish loading after ${lookupsResetTime()}.`
        : lookups.after && !lookupsOut() ? `Opening a new profile now starts a ${lookups.after} min wait before the next` : "";
      element.classList.toggle("lookups--out", lookupsOut());
      element.classList.toggle("lookups--fuel-low", fuel != null && fuel > 0 && fuel < FUEL_LOW);
      element.classList.toggle("lookups--fuel-empty", fuel === 0);
    }
    if (!lookupsOut() && lookupsTimer) {
      clearInterval(lookupsTimer);
      lookupsTimer = 0;
    }
  }

  /**
   * "Server load": how busy Cheevio is today, as a meter of how much of the day's Steam allowance is left (everyone shares it),
   * with what that means; null when the helper hasn't said.
   */
  function makeFuel() {
    if (fuel == null) return null;
    const box = make("div", "fuel");
    const head = make("p", "fuel-head");
    head.append(make("strong", "lookups-help-title", "Server load"), make("span", "fuel-value", `${loadLevel(fuel)} · ${100 - fuel}%`));
    const bar = make("span", `fuel-bar${fuel === 0 ? " fuel-bar--empty" : fuel < FUEL_LOW ? " fuel-bar--low" : ""}`);
    bar.setAttribute("role", "meter");
    bar.setAttribute("aria-label", "Server load today");
    bar.setAttribute("aria-valuemin", "0");
    bar.setAttribute("aria-valuemax", "100");
    bar.setAttribute("aria-valuenow", String(100 - fuel));
    const fill = make("span", "fuel-fill");
    fill.style.width = `${100 - fuel}%`;   // load: the share of today's capacity used
    bar.appendChild(fill);
    const note = make("p", "fuel-note", fuel === 0
      ? `All used up for today: saved profiles still open, and new games load after ${lookupsResetTime()}, when it refills.`
      : fuel < FUEL_LOW
      ? `High server load: big libraries may have to finish loading after ${lookupsResetTime()}, when capacity refills.`
      : `Steam answers a set number of questions a day, shared by everyone on Cheevio. Loading games uses that capacity; it refills at ${lookupsResetTime()}.`);
    box.append(head, bar, note);
    return box;
  }

  /** "Why the wait?": how new profiles work, and why there's a limit at all. */
  function lookupsHelp() {
    const item = (text) => make("li", "", text);
    if (lookups.unlimited) {
      return [
        make("strong", "lookups-help-title", lookups.role === "owner" ? "Owner access" : "You're a Friend of Cheevio"),
        make("p", "", lookups.role === "owner"
          ? "No waits between new profiles and no Refresh waits, in this browser. Happy hunting!"
          : "No waits between new profiles, and big libraries skip the daily stretch, in this browser. Happy hunting!"),
      ];
    }
    const list = make("ul", "lookups-help-list");
    list.append(
      item(`Your first ${lookups.free} new profiles each day have no wait. After that, each new one waits `
        + `a little longer than the last: ${LOOKUP_WAITS_TEXT}.`),
      item("Reopening or refreshing a profile you've opened today is always free."),
      item(`It all starts over at ${lookupsResetTime()}.`),
      item(BIG_LIBRARY_NOTE),
    );
    return [
      make("strong", "lookups-help-title", "Why the wait?"),
      make("p", "", "Cheevio asks Steam for every game and achievement it shows. Steam only allows so many of "
        + "those questions a day, shared by everyone using Cheevio. A normal visit never waits; "
        + "looking up profile after profile slows down, so there's enough for everyone."),
      list,
    ];
  }

  /** The count, a "?" button, and the explanation it opens (closed by clicking elsewhere or Esc). */
  function buildLookups(element) {
    const help = make("button", "lookups-help", "?");
    help.type = "button";
    help.setAttribute("aria-label", "Why is there a wait between new profiles?");
    help.setAttribute("aria-expanded", "false");
    const panel = make("span", "lookups-help-panel");
    panel.hidden = true;
    panel.setAttribute("role", "note");
    const toggle = (open) => {
      panel.hidden = !open;
      help.setAttribute("aria-expanded", String(open));
    };
    help.addEventListener("click", (event) => {
      event.stopPropagation();
      const open = panel.hidden;
      closeLookupsHelp();   // only one open at a time
      toggle(open);
    });
    panel.addEventListener("click", (event) => event.stopPropagation());
    element.replaceChildren(make("span", "lookups-text"), help, panel);
  }

  // Any open lookups explanation closes on a click elsewhere or Esc (one listener for all of them).
  function closeLookupsHelp() {
    for (const panel of document.querySelectorAll(".lookups-help-panel:not([hidden])")) {
      panel.hidden = true;
      panel.parentElement.querySelector(".lookups-help, .energy-button")?.setAttribute("aria-expanded", "false");
    }
  }
  document.addEventListener("click", closeLookupsHelp);
  document.addEventListener("keydown", (event) => { if (event.key === "Escape") closeLookupsHelp(); });

  function makeLookups(className) {
    const element = make("p", `lookups ${className}`);
    element.dataset.lookups = "";
    element.hidden = true;
    return element;
  }

  async function fetchLookups() {
    if (!api.enabled) return;
    try {
      const answer = await api.quota();
      if (Number.isFinite(answer?.fuel)) fuel = answer.fuel;
      if (!lookups) setLookups(answer);   // a lookup that answered first has the newer count
      else renderLookups();
      renderEnergy();
      if (api.vipLink) confirmVip(answer?.unlimited ? answer.role || "vip" : "");
    } catch {
      // Not worth a message: the count shows up after the next lookup.
    }
  }

  /**
   * Just opened with a VIP link or the owner's (?vip=, or cheevio.sylent.eu/<code> via 404.html; see
   * js/api.js): say whether it worked, for a few seconds. `role`: "owner" or "vip" when the helper
   * knows the code (it answers "unlimited"), "" when it doesn't: then the code is forgotten.
   */
  /**
   * Once a profile is in, at most one quiet suggestion per visit, in a strip that slides open above the
   * top bar (pushing the page down), with a × to close it: none on someone's very first visit; signed out with CLAIM_MIN+ cheevos, now and then, to
   * keep them with an account (claimDue); on other visits, now and then, to join Cheevio's Steam group.
   */
  const SUGGESTION_DELAY_MS = 1500;
  let suggested = false;   // this visit had its suggestion
  function offerSuggestion() {
    checkGroupMember();   // (for this visit's suggestion, when it comes to the group's: answered by then, mostly)
    if (suggested) return;
    let words;
    if (memory.get(BOOKMARK_KEY) === "due") {
      memory.set(BOOKMARK_KEY, "shown");   // someone new: nothing over the page on their first visit ("Is this you?" is on it)
      suggested = true;
      return;
    } else if (claimDue()) {
      const count = siteCheevoCount();
      memory.set(CLAIM_KEY, { at: Date.now(), count });
      const link = make("a", "bookmark-link", "Keep them safe with an account");
      link.href = "?account";
      link.addEventListener("click", (event) => {
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        openSignIn();
      });
      words = ["Your ", make("strong", "", `${count} cheevos`), " live only in this browser. Clearing it erases them. ", link, "."];
    } else if (!inGroupKnown() && Math.random() < GROUP_CHANCE) {
      const link = make("a", "bookmark-link", "Cheevio's group");
      link.href = GROUP_URL;
      link.target = "_blank";
      link.rel = "noopener";
      link.addEventListener("click", () => memory.set(GROUP_KEY, "joined"));
      words = ["Your Steam profile looks lonely without ", link, " on it."];
    } else return;
    const forGroup = words.some((part) => part?.href === GROUP_URL);
    suggested = true;
    setTimeout(() => {
      if (forGroup && inGroupKnown()) return;   // the helper said they're in it meanwhile (checkGroupMember)
      const bar = make("aside", "bookmark-bar");
      bar.setAttribute("aria-label", "Suggestion");
      const inner = make("div", "bookmark-bar-inner");
      const text = make("p", "bookmark-text");
      text.append(...words);
      const done = make("button", "bookmark-close", "×");
      done.type = "button";
      done.title = "No thanks";
      done.setAttribute("aria-label", "No thanks");
      const close = () => {
        bar.classList.remove("bookmark-bar--open");
        bar.addEventListener("transitionend", () => bar.remove(), { once: true });
        setTimeout(() => bar.remove(), 800);   // no transition (reduced motion): still gone
      };
      done.addEventListener("click", close);
      text.querySelector("a")?.addEventListener("click", close);   // joined (or went to look): done
      inner.append(text, done);
      bar.append(inner);
      document.body.prepend(bar);
      requestAnimationFrame(() => requestAnimationFrame(() => bar.classList.add("bookmark-bar--open")));
    }, SUGGESTION_DELAY_MS);
  }

  // Whether your ♡ profile is in Cheevio's Steam group: asked of the helper (/member) once a visit, ahead of the
  // suggestions; a member is remembered (GROUP_KEY "joined") and never asked to join. Until it answers: not known.
  let groupAsked = "";
  function checkGroupMember() {
    const steamid = myProfile()?.steamid ?? "";
    if (!api.enabled || !steamid || memory.get(GROUP_KEY) === "joined" || groupAsked === steamid) return;
    groupAsked = steamid;
    api.member(steamid).then(({ member }) => { if (member === true) memory.set(GROUP_KEY, "joined"); }).catch(() => {});
  }
  const inGroupKnown = () => memory.get(GROUP_KEY) === "joined";

  /** How many cheevos this browser has (the ones there still are). */
  const siteCheevoCount = () => { const { unlocked } = siteState(); return SITE_ACHIEVEMENTS.filter(([id]) => unlocked[id]).length; };
  /** Time to suggest an account: signed out, CLAIM_MIN+ cheevos, more than last time, and not in the last CLAIM_EVERY_MS. */
  function claimDue() {
    if (!api.enabled || api.signedIn()) return false;
    const count = siteCheevoCount();
    const last = memory.get(CLAIM_KEY, null);
    return count >= CLAIM_MIN && (!last || (count > last.count && Date.now() - last.at > CLAIM_EVERY_MS));
  }

  const VIP_NOTE_MS = 6000;
  function confirmVip(role) {
    if (role === "owner") memory.set(FREE_KEY, true);   // the owner: no Refresh cooldown from now on, before the next lookup says so
    if (!role) api.forgetVip();
    const note = make("div", `site-updating vip-note${role ? "" : " vip-note--bad"}`);
    note.setAttribute("role", "status");
    note.append(make("span", "site-updating-dot"), make("span", "site-updating-text", role === "owner"
      ? "Owner access in this browser: no lookup waits, no Refresh waits."
      : role
        ? "You're a Friend of Cheevio in this browser: no waits between profiles, and big libraries skip the daily stretch."
        : "That link isn't valid (any more). Ask for a new one."));
    document.body.appendChild(note);
    setTimeout(() => note.remove(), VIP_NOTE_MS);
  }

  /** `input`: the profile asked for, put back in a search box to correct it ("" when the page has its own way on). */
  function showProfileError(error, input = "") {
    if (error.status === 403 && error.puzzle) {
      showPuzzleCheck();
      return;
    }
    if (error.status === 403 && error.human && error.sitekey) {
      showHumanCheck(error.sitekey);
      return;
    }
    if (error.status === 503 && error.steamDown) {
      setTitle("Steam isn't answering");
      app.replaceChildren(makeMessage("Steam isn't answering",
        "Steam is having a moment, so Cheevio is giving it a break. Try again in a few minutes. "
        + "Profiles you've opened before still show what was loaded."));
      return;
    }
    if (error.status === 429 && error.blocked) {
      setTitle("Paused for today");
      app.replaceChildren(makeMessage("Paused for today",
        `Cheevio got far too many requests from your connection, so it's paused for you until ${lookupsResetTime()}. `
        + "Profiles you've already opened still show what was loaded."));
      return;
    }
    if (error.status === 429 && error.lookups) {
      setLookups(error.lookups);
      // A dial that counts down to the next new profile; at zero, a button to open it.
      const remaining = lookupsWait() || error.retryAfter || 60;
      const until = Date.now() / 1000 + remaining;
      // The whole wait (worker/cheevio.js: LOOKUP_WAITS), so the dial starts part-way when it's partly over.
      const waits = [2, 5, 7, 10, 15, 20, 25, 30, 45, 60];
      const used = Number(error.lookups.used) || 0, free = Number(error.lookups.free) || 0;
      const total = Math.max(remaining, (waits[Math.min(Math.max(0, used - free), waits.length - 1)] || 0) * 60);

      const RADIUS = 54, ROUND = 2 * Math.PI * RADIUS;
      const dial = make("div", "wait-dial");
      dial.innerHTML = `<svg viewBox="0 0 120 120" aria-hidden="true">
        <circle class="wait-track" cx="60" cy="60" r="${RADIUS}"/>
        <circle class="wait-arc" cx="60" cy="60" r="${RADIUS}" stroke-dasharray="${ROUND}"/></svg>`;
      const arc = dial.querySelector(".wait-arc");
      const time = make("span", "wait-time", "");
      const unit = make("span", "wait-unit", "left");
      const middle = make("div", "wait-middle");
      middle.append(time, unit);
      dial.append(middle);

      const ready = new Date(until * 1000).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
      const text = make("p", "message-text", "You've opened quite a few new profiles today, so the next one needs a short break first. "
        + "It keeps Cheevio quick for everyone.");
      const chip = make("p", "wait-chip", `Next profile at ${ready}`);
      setTitle("A short wait");
      const box = make("section", "message wait");
      box.append(dial, make("h1", "message-title", "A short wait"), text, chip,
        make("p", "message-note", "Profiles you've already opened today still work."));
      app.replaceChildren(box);
      const tick = () => {
        const left = Math.max(0, Math.ceil(until - Date.now() / 1000));
        time.textContent = clock(left);
        // How much is left (the ring), and its colour: red with most of the wait ahead, through amber
        // halfway, to green nearly there. Both glide from second to second (css/styles.css: --wait).
        const share = Math.min(1, left / total);
        arc.style.strokeDashoffset = String(ROUND * (1 - share));
        box.style.setProperty("--wait", `hsl(${(150 * (1 - share) ** 2).toFixed(1)} 78% 55%)`);
        if (left) return;
        clearInterval(viewTimer);
        arc.style.strokeDashoffset = "0";
        box.style.removeProperty("--wait");
        box.classList.add("wait--done");   // a full green ring: ready
        unlockSite("patience");
        time.textContent = "Ready";
        unit.textContent = "";
        chip.textContent = "You can open a new profile now";
        const again = make("button", "button button--primary", "Open profile");
        again.type = "button";
        again.addEventListener("click", () => location.reload());
        box.append(again);
      };
      clearInterval(viewTimer);
      viewTimer = setInterval(tick, 1000);
      tick();
      return;
    }
    if (error.status === 429 && error.daily) {
      // The daily cap on requests (DAILY_LIMITS in worker/cheevio.js).
      setTitle("Daily limit reached");
      app.replaceChildren(makeNotice("calendar", "You've reached today's limit",
        `It resets at ${lookupsResetTime()}.`,
        make("p", "message-note", "Cheevio shares one daily allowance from Steam between everyone, so each visitor gets a fair share. "
          + "Profiles you've already opened still show what was loaded.")));
      return;
    }
    setTitle("Profile not found");
    app.replaceChildren(makeMessage(error.status === 404 ? "No such Steam profile" : "Something went wrong", error.message,
      ...(input ? [makeProfileRetry(input)] : [])));
    if (input) topSearch.elements.profile.value = input;
  }

  // Steam's own answer to "How can I find my SteamID?".
  const STEAM_ID_HELP_URL = "https://help.steampowered.com/en/faqs/view/2816-BE67-5B69-0FEC";

  /** Under "No such Steam profile": what was asked for, to correct, with examples of what works. */
  function makeProfileRetry(input) {
    const box = make("div", "profile-retry");
    const form = make("form", "search");
    form.setAttribute("role", "search");
    const field = make("input");
    Object.assign(field, { name: "profile", type: "text", autocomplete: "off", spellcheck: false, value: input, placeholder: "Steam profile or ID" });
    field.setAttribute("aria-label", "Steam profile link, custom name or SteamID64");
    const submit = make("button", "button button--primary", "Try again");
    submit.type = "submit";
    form.append(field, submit);
    wireSearch(form);
    const examples = make("ul", "profile-retry-examples");
    for (const example of ["steamcommunity.com/id/name", "steamcommunity.com/profiles/7656119…", "name", "7656119… (17 digits)"]) {
      const item = make("li");
      item.appendChild(make("code", "", example));
      examples.appendChild(item);
    }
    const help = make("p", "message-note");
    help.appendChild(makeLink("", STEAM_ID_HELP_URL, "Find your Steam ID ↗"));
    box.append(form, make("p", "message-note", "Any of these works:"), examples, help);
    return box;
  }

  // --- The human checks: the background puzzle, and Cloudflare Turnstile -------------------------------

  // Before a visitor's first new profile of the day, the helper asks the page to solve a small puzzle
  // (worker/cheevio.js: "Human checks"); a visitor who looks suspicious also gets Cloudflare Turnstile.
  // The helper keeps the results, not this page.

  // SHA-256 of a short text (at most 55 bytes: one block), only its first 32 bits: the puzzle wants
  // leading zero bits. Plain JavaScript, much faster than crypto.subtle for a million small hashes.
  const SHA_K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01,
    0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc,
    0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147,
    0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08,
    0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
    0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2]);
  const shaW = new Uint32Array(64);
  function sha256First(text) {
    const w = shaW;
    w.fill(0, 0, 16);
    for (let i = 0; i < text.length; i++) w[i >> 2] |= text.charCodeAt(i) << (24 - (i & 3) * 8);
    w[text.length >> 2] |= 0x80 << (24 - (text.length & 3) * 8);
    w[15] = text.length * 8;
    for (let i = 16; i < 64; i++) {
      const a = w[i - 15], b = w[i - 2];
      const s0 = ((a >>> 7) | (a << 25)) ^ ((a >>> 18) | (a << 14)) ^ (a >>> 3);
      const s1 = ((b >>> 17) | (b << 15)) ^ ((b >>> 19) | (b << 13)) ^ (b >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
    }
    let a = 0x6a09e667, b = 0xbb67ae85, c = 0x3c6ef372, d = 0xa54ff53a, e = 0x510e527f, f = 0x9b05688c, g = 0x1f83d9ab, h = 0x5be0cd19;
    for (let i = 0; i < 64; i++) {
      const t1 = (h + (((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7))) + ((e & f) ^ (~e & g)) + SHA_K[i] + w[i]) | 0;
      const t2 = ((((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10))) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
    }
    return (0x6a09e667 + a) >>> 0;
  }

  /** Solves the helper's puzzle a slice at a time (the page stays responsive); `onProgress(0–1)` as it goes. */
  async function solvePuzzle({ salt, bits }, onProgress) {
    const expected = 2 ** bits;
    const shift = 32 - bits;
    for (let n = 0; ; ) {
      const end = n + 20000;
      for (; n < end; n++) if (sha256First(salt + n) >>> shift === 0) return n;
      onProgress(1 - Math.exp(-n / expected));   // how likely it'd be done by now
      await new Promise((resolve) => setTimeout(resolve));
    }
  }

  function showPuzzleCheck() {
    clearInterval(viewTimer);
    setTitle("A quick check");
    const box = make("section", "pow");
    const ring = make("div", "pow-ring");
    ring.innerHTML = ICONS.shield;
    const title = make("p", "pow-title", "A quick check…");
    const text = make("p", "pow-text", "Your browser solves a tiny puzzle so Cheevio knows it isn't a bot. Nothing to click, once a day.");
    box.append(ring, title, text);
    app.replaceChildren(box);
    const progress = (share) => box.style.setProperty("--pow", (Math.min(0.94, share) * 100).toFixed(1));
    (async () => {
      const given = await api.puzzle();
      if (given.solved) return location.reload();   // the helper has the puzzle switched off
      const n = await solvePuzzle(given, progress);
      if (!box.isConnected) return;
      await api.puzzle(given, n);
      box.style.setProperty("--pow", "100");
      box.classList.add("pow--done");
      title.textContent = "All good";
      text.textContent = "Opening the profile…";
      setTimeout(() => { if (box.isConnected) location.reload(); }, 600);
    })().catch((error) => {
      if (!box.isConnected) return;
      box.classList.add("pow--bad");
      title.textContent = "The quick check didn't work out";
      text.textContent = error.message || "Reload the page to try again.";
    });
  }
  const TURNSTILE_SCRIPT = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
  let turnstileReady = null;   // the promise of Cloudflare's script, loaded once when first needed

  function loadTurnstile() {
    turnstileReady ??= new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = TURNSTILE_SCRIPT;
      script.async = true;
      script.addEventListener("load", () => (window.turnstile ? resolve(window.turnstile) : reject(new Error("no turnstile"))));
      script.addEventListener("error", () => { turnstileReady = null; reject(new Error("blocked")); });
      document.head.appendChild(script);
    });
    return turnstileReady;
  }

  function showHumanCheck(sitekey) {
    clearInterval(viewTimer);
    setTitle("Quick check");
    const widget = make("div", "human-widget");
    const status = make("p", "human-status");
    status.hidden = true;
    const box = makeNotice("shield", "Quick check",
      "Before the next new profile, Cheevio checks you're a person. Once a day, and it usually takes a second.",
      widget, status,
      make("p", "message-note", "Friends of Cheevio skip this. The check is Cloudflare Turnstile: no puzzles, no ad tracking."));
    box.classList.add("human");
    app.replaceChildren(box);
    fadeIn(box);

    const say = (text, kind = "") => {
      status.className = `human-status${kind ? ` human-status--${kind}` : ""}`;
      status.replaceChildren(...(kind === "done" ? [makeIcon("check", "human-status-icon")] : []), text);
      status.hidden = false;
    };
    loadTurnstile().then((turnstile) => {
      if (!box.isConnected) return;
      const id = turnstile.render(widget, {
        sitekey, theme: "dark",
        callback: async (token) => {
          showLoading(status, "Checking…");
          status.className = "human-status";
          status.hidden = false;
          try {
            await api.human(token);
            widget.hidden = true;
            say("You're through. Opening the profile…", "done");
            setTimeout(() => { if (box.isConnected) location.reload(); }, 700);
          } catch (error) {
            say(error.message || "The check didn't go through. Try it once more.", "bad");
            turnstile.reset(id);
          }
        },
        "expired-callback": () => turnstile.reset(id),
        "error-callback": () => { say("The check hit a snag. It tries again by itself; reloading the page helps too.", "bad"); },
      });
    }).catch(() => {
      if (!box.isConnected) return;
      widget.hidden = true;
      say("The check couldn't load. An ad blocker or privacy extension may be blocking challenges.cloudflare.com: "
        + "allow it for this site and reload.", "bad");
    });
  }

  // --- Recent profiles, and "My profile" ----------------------------------------------------------------

  /**
   * "My profile" (the heart), with its steamid: one marked from an older entry may have only the input
   * (what was typed), so it's found among the recent and saved profiles by that, and kept fixed.
   */
  function myProfile() {
    const mine = memory.get(MINE_KEY);
    if (!mine || mine.steamid) return mine;
    const known = [...memory.get(RECENT_KEY, []), ...memory.get(SAVED_KEY, [])]
      .find((item) => item?.steamid && item.input === mine.input)
      // (The input may be the Steam ID itself, as a profile link's is.)
      ?? (/^7656119\d{10}$/.test(String(mine.input)) ? { ...mine, steamid: String(mine.input) } : null);
    if (known) memory.set(MINE_KEY, known);
    return known ?? mine;
  }

  /** Note a profile that was just shown, at the top of the recent ones (and refresh "My profile"'s name). */
  function rememberProfile(profile, input = player.input) {
    if (!profile?.steamid) return;
    unlockSite("first-hunt");
    countProfile(profile.steamid);
    if (profile.country) countSite("countries", String(profile.country).toUpperCase(), "globetrotter", 10);
    if (profile.steamid === OWNER_STEAMID) unlockSite("redacted");
    boardRun = fromBoard ? boardRun + 1 : 0;
    fromBoard = false;
    if (boardRun >= 4) unlockSite("eeny-meeny");
    if (siteState().profiles.length >= 13) unlockSite("blood-slides");
    // Back to a profile after 30+ days (by when this browser last opened it): The North Remembers.
    {
      const state = siteState();
      const last = state.seen[profile.steamid];
      if (last && Date.now() / 1000 - last >= 30 * 86400) unlockSite("north-remembers");
      const fresh = siteState();   // (as unlockSite may have saved meanwhile)
      fresh.seen = Object.fromEntries(Object.entries({ ...fresh.seen, [profile.steamid]: Math.floor(Date.now() / 1000) })
        .sort((a, b) => b[1] - a[1]).slice(0, 200));
      memory.set(SITE_KEY, fresh);
    }
    // A pinned profile that's private now: Surprise, Motherf***er.
    if (profile.public === false && memory.get(SAVED_KEY, []).some((item) => item?.steamid === profile.steamid)) unlockSite("surprise");
    // Three different profiles within a minute: Speedrunner.
    if (!recentOpens.some(([id]) => id === profile.steamid)) recentOpens.push([profile.steamid, Date.now()]);
    while (recentOpens.length && Date.now() - recentOpens[0][1] > 60000) recentOpens.shift();
    if (recentOpens.length >= 3) unlockSite("speedrunner");
    // Your own profile (the ♡) owns Deep Rock Galactic: Found Carl!
    if (myProfile()?.steamid === profile.steamid && profile.games?.some((game) => game.appid === DRG_APPID)) unlockSite("carl");
    const entry = { input, steamid: profile.steamid, name: profile.name, avatar: profile.avatar };
    forgetShelfSeen(profile.steamid);   // looked at now: its next Hunt Score is the one to compare with
    const recent = memory.get(RECENT_KEY, []).filter((item) => item?.steamid && item.steamid !== entry.steamid);
    memory.set(RECENT_KEY, [{ ...entry, at: Math.floor(Date.now() / 1000) }, ...recent].slice(0, RECENT_MAX));
    syncSoon();   // (to your other devices too)
    const mine = memory.get(MINE_KEY);
    // (Or "My profile" marked without its steamid, from an older entry: the same input fills it in.)
    if (mine && (mine.steamid === entry.steamid || (!mine.steamid && mine.input === input))) memory.set(MINE_KEY, entry);
    const saved = memory.get(SAVED_KEY, []);
    if (saved.some((item) => item?.steamid === entry.steamid)) {
      memory.set(SAVED_KEY, saved.map((item) => (item?.steamid === entry.steamid ? entry : item)));
    }
  }

  // The heart (My profile) and the pushpin (saved), outlined when off and filled in when on (CSS).
  const PIN_ICON = '<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" '
    + 'stroke-width="1.4" stroke-linejoin="round" stroke-linecap="round">'
    + '<path class="again-pin-fill" d="M9.6 1.8l4.6 4.6-1.6.6-2.3 2.3.3 3.1-1.3 1.3-6.9-6.9 1.3-1.3 3.1.3 2.3-2.3z"/><path d="M5.2 10.8 1.8 14.2"/></svg>';
  const HEART_ICON = '<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round">'
    + '<path class="again-pin-fill" d="M8 14.2S1.5 10.3 1.5 5.9A3.4 3.4 0 0 1 8 4.4a3.4 3.4 0 0 1 6.5 1.5c0 4.4-6.5 8.3-6.5 8.3z"/></svg>';

  /** Make `item` ({ input, steamid, name, avatar }) "My profile" (the ♡), or take the ♡ off (null). */
  function setMine(item) {
    const before = memory.get(MINE_KEY);
    if (item) {
      // Imposter: the ♡ moved from the profile you had marked to someone else's.
      const was = before?.steamid ?? siteState().formerMine;
      if (was && item.steamid && was !== item.steamid) unlockSite("imposter");
      memory.set(MINE_KEY, item);
      unlockSite("know-thyself");
      memory.set(SAVED_KEY, memory.get(SAVED_KEY, []).filter((other) => !sameProfile(other, item)));   // it has its own place now
      checkShelby();
      store.persist();   // they'll be back: ask the browser to keep the saved stats
    } else {
      memory.set(MINE_KEY, null);
      memory.set(SITE_KEY, { ...siteState(), formerMine: before?.steamid });   // for Imposter
    }
    notePrefsChanged();
  }
  const sameProfile = (a, b) => Boolean(a && b) && (a.steamid && b.steamid ? a.steamid === b.steamid : a.input === b.input);

  /**
   * The ♡ after a profile's name: whether it's yours (as on the home page), and a click to say so or take it back.
   * Changes in place: the rest of the page (a Challenge link, "You" on the board) follows on the next visit.
   */
  function makeMineHeart(profile) {
    const button = make("button", "player-mine");
    button.type = "button";
    button.innerHTML = HEART_ICON;   // our own SVG
    const show = () => {
      const own = myProfile()?.steamid === profile.steamid;
      button.classList.toggle("is-on", own);
      button.setAttribute("aria-pressed", String(own));
      button.title = own ? "Your ♡ profile. Click if this isn't you after all."
        : "This is me: mark it as your own profile (♡), for your place on the scoreboard, a Challenge link, and one click away on the home page";
      button.setAttribute("aria-label", own ? "Your profile (♡): click to unmark" : "This is me: mark as your profile (♡)");
    };
    button.addEventListener("click", () => {
      const own = myProfile()?.steamid === profile.steamid;
      const input = player?.profile?.steamid === profile.steamid && player.input ? player.input : profile.steamid;
      setMine(own ? null : { input, steamid: profile.steamid, name: profile.name, avatar: profile.avatar });
      show();
    });
    show();
    return button;
  }

  /**
   * "Is this you?" under a profile's header, while no profile is marked as yours: Yes marks it (as the ♡ does) and
   * shows the way to your place. Not on the example (OWNER_STEAMID), nor on one that isn't your account's Steam
   * profile; a No is remembered for that profile, and after ASK_MINE_MAX of them it stops asking.
   */
  const NOT_MINE_KEY = "cheevio.notMine";   // steamids answered No
  const ASK_MINE_MAX = 3;
  function makeMineQuestion(profile, header) {
    const no = memory.get(NOT_MINE_KEY, []) ?? [];
    const linked = memory.get(ACCOUNT_STEAM_KEY);
    if (!profile.steamid || memory.get(MINE_KEY) || no.includes(profile.steamid) || no.length >= ASK_MINE_MAX) return null;
    if (linked ? linked !== profile.steamid : profile.steamid === OWNER_STEAMID) return null;
    const box = make("section", "mine-ask");
    box.setAttribute("aria-label", "Is this you?");
    const words = make("p", "mine-ask-words");
    words.append(make("strong", "", "Is this you?"), make("span", "", "Say yes to see your place on the scoreboard and find your profile on the home page."));
    const yes = make("button", "button button--small mine-ask-yes", "Yes, that's me");
    const nope = make("button", "button button--small mine-ask-no", "No");
    yes.type = nope.type = "button";
    const heart = header.querySelector(".player-mine");
    let said = false;
    yes.addEventListener("click", () => {
      said = true;
      if (!memory.get(MINE_KEY)) heart?.click();
      const board = makeNavLink("button button--small", { board: "" });
      board.textContent = "See your place →";
      words.replaceChildren(make("strong", "", "Nice to meet you!"), make("span", "", "The ♡ next to your name shows it's yours. Click it to undo."));
      yes.remove();
      nope.replaceWith(board);
      board.focus({ preventScroll: true });
    });
    nope.addEventListener("click", () => {
      memory.set(NOT_MINE_KEY, [...no, profile.steamid]);
      box.remove();
    });
    // (Marked with the ♡ itself meanwhile: nothing left to ask.)
    heart?.addEventListener("click", () => { if (!said && memory.get(MINE_KEY)) box.remove(); });
    box.append(words, yes, nope);
    return box;
  }

  /** Take a profile or a game out of "Recent" (by its key: recentProfileKey, recentGameKey), on your other devices too. */
  function forgetRecent(key) {
    memory.set(RECENT_GONE_KEY, trimGone({ ...memory.get(RECENT_GONE_KEY, {}), [key]: Math.floor(Date.now() / 1000) }));
    memory.set(RECENT_KEY, memory.get(RECENT_KEY, []).filter((item) => item && recentProfileKey(item) !== key));
    memory.set(RECENT_GAMES_KEY, memory.get(RECENT_GAMES_KEY, []).filter((item) => item && recentGameKey(item) !== key));
    memory.remove(LAST_KEY);   // (else it stands in for an empty list)
    syncSoon();
  }

  /**
   * On the home page, each one click away: "My profile" (the heart), the pinned profiles (the pin, at
   * most SAVED_MAX), then the recent ones not pinned. On each, the heart makes it "My profile"
   * (or stops it being that) and the pin pins it (or unpins it); a recent one can be removed (the ×).
   * Nothing inside when there are none.
   */
  function makeRecent() {
    let recent = memory.get(RECENT_KEY, []).filter((item) => item?.input);
    const last = memory.get(LAST_KEY);
    if (!recent.length && last?.input) recent = [last];   // from before the recent list existed
    const mine = memory.get(MINE_KEY);
    const saved = memory.get(SAVED_KEY, []).filter((item) => item?.input);
    const same = sameProfile;
    const isSaved = (item) => saved.some((other) => same(other, item));
    const others = saved.filter((item) => !same(item, mine));
    const unsaved = recent.filter((item) => !same(item, mine) && !isSaved(item));
    // A shelf of pictures: people as round avatars with their names under them (yours first, ringed; then the pinned,
    // then the recent). Profiles only: the recent games aren't on it. The ♡, pin and × show on hover or focus, or all
    // at once with "Edit" (a phone has no hover). It stays in Edit when redrawn after one of them.
    const box = make("div", "recent-profiles shelf");
    if (!mine && !others.length && !unsaved.length) return box;
    const editing = makeRecent.editing === true;
    box.classList.toggle("is-editing", editing);
    const redraw = () => box.replaceWith(makeRecent());

    const button = (kind, on, title, onClick) => {
      const it = make("button", `again-pin again-pin--${kind}${on ? " is-on" : ""}`);
      it.type = "button";
      it.innerHTML = kind === "heart" ? HEART_ICON : PIN_ICON;   // our own SVGs
      it.title = title;
      it.setAttribute("aria-label", title);
      it.setAttribute("aria-pressed", String(on));
      it.addEventListener("click", onClick);
      return it;
    };
    // ×: out of Recent.
    const makeForget = (key, name) => {
      const it = make("button", "again-pin again-pin--remove", "×");
      it.type = "button";
      it.title = "Remove from Recent";
      it.setAttribute("aria-label", `Remove ${name} from Recent`);
      it.addEventListener("click", () => { forgetRecent(key); redraw(); });
      return it;
    };
    /** One person: the avatar (or their first letter), the name under it, and the tools over it. */
    const person = (item, where) => {
      const cell = make("div", `shelf-person shelf-person--${where}`);
      if (item.steamid) cell.dataset.steamid = item.steamid;
      // (Your ♡, when your signed-in account is linked to it: your Cheevio profile, its Stats a click away.)
      const accountName = where === "mine" && api.signedIn() && item.steamid && memory.get(ACCOUNT_STEAM_KEY) === item.steamid
        ? myHunter() : null;
      const name = item.name || item.input;
      const link = makeNavLink("shelf-link", accountName ? hunterTo(accountName) : { u: item.input });
      link.title = where === "mine" ? `${name}: your profile` : where === "saved" ? `${name} (pinned)` : name;
      const ring = make("span", "shelf-ring");
      if (item.avatar) ring.appendChild(makeImage("shelf-avatar", item.avatar));
      else ring.appendChild(make("span", "shelf-avatar shelf-avatar--letter", String(name).trim().charAt(0).toUpperCase() || "?"));
      if (where === "saved") ring.appendChild(make("span", "shelf-badge", "📌"));
      link.append(ring, make("span", "shelf-name", where === "mine" ? "You" : name));
      cell.appendChild(link);
      const tools = make("div", "shelf-tools");
      const isMine = where === "mine";
      tools.appendChild(button("heart", isMine, isMine ? "Not my profile" : "This is my profile", () => {
        setMine(isMine ? null : item);
        redraw();
      }));
      if (!isMine) {
        const on = where === "saved";
        const full = !on && saved.length >= SAVED_MAX;
        const pin = button("pin", on, on ? "Unpin" : full ? `Up to ${SAVED_MAX} pinned: unpin one first` : "Pin: keep it here", () => {
          const state = siteState();
          state.pinned = state.pinned ?? {};
          if (on) {
            memory.set(SAVED_KEY, saved.filter((other) => !same(other, item)));
            const since = state.pinned[item.steamid];
            if (since && Date.now() / 1000 - since >= 30 * 86400) unlockSite("mayhem-vote");
            recentUnpins.push(Date.now());
            while (recentUnpins.length && Date.now() - recentUnpins[0] > 60000) recentUnpins.shift();
            if (recentUnpins.length >= 5) unlockSite("the-purge");
            delete state.pinned[item.steamid];
            memory.set(SITE_KEY, { ...siteState(), pinned: state.pinned });
          } else if (!full) {
            state.pinned[item.steamid] = Math.floor(Date.now() / 1000);
            memory.set(SITE_KEY, { ...siteState(), pinned: state.pinned });
            memory.set(SAVED_KEY, [...saved, item]);
            checkShelby();
            if (saved.length + 1 >= 3) unlockSite("picking-favorites");
            store.persist();
          }
          notePrefsChanged();
          redraw();
        });
        pin.setAttribute("aria-label", `${on ? "Unpin" : "Pin"} ${name}`);
        if (full) pin.classList.add("is-full");
        tools.appendChild(pin);
        if (!on) tools.appendChild(makeForget(recentProfileKey(item), name));
      }
      cell.appendChild(tools);
      if (accountName) {
        const stats = makeNavLink("shelf-stats", { u: item.input });
        stats.textContent = "Stats";
        stats.title = "Your Steam stats";
        cell.appendChild(stats);
      }
      return cell;
    };

    const people = make("div", "shelf-row shelf-row--people");
    people.setAttribute("aria-label", "Your profile, pinned and recent profiles");
    people.setAttribute("role", "group");
    if (mine) people.appendChild(person(mine, "mine"));
    if (mine && (others.length || unsaved.length)) people.appendChild(make("span", "shelf-divider"));
    for (const item of others) people.appendChild(person(item, "saved"));
    for (const item of unsaved.slice(0, RECENT_MAX)) people.appendChild(person(item, "recent"));
    if (people.childElementCount) box.appendChild(people);

    const edit = make("button", "shelf-edit", editing ? "Done" : "Edit");
    edit.type = "button";
    edit.title = editing ? "Hide the ♡, pin and ×" : "Show the ♡ (your profile), pin and × on every one";
    edit.setAttribute("aria-pressed", String(editing));
    edit.addEventListener("click", () => { makeRecent.editing = !editing; redraw(); });
    box.appendChild(edit);
    if (homeAnswer) decorateShelf(box, homeAnswer);   // (redrawn: its place and dots again)
    return box;
  }

  // --- Player ------------------------------------------------------------------------------------------

  async function showProfile(input) {
    const turn = routeTurn;
    clearInterval(viewTimer);   // Refresh shows the profile again without going through route()
    onProgress = null;
    if (typedProfile !== profileKey(input) && await lookupNeedsAsk(input)) {
      if (new URLSearchParams(location.search).get("u") === input) showLookupAsk([input], () => showProfile(input));
      return;
    }
    typedProfile = "";
    profileOpenedAt = Date.now();   // Speedy Delivery: fully loaded from Steam within 5 seconds of this
    app.replaceChildren(makeLoading("Looking up the profile…"));
    setTitle("Loading profile…");   // (a background tab says what it's doing)
    topSearch.elements.profile.value = "";

    let profile;
    try {
      // Another tab is loading this profile from Steam: this one waits, then opens what it saved.
      const onWait = () => {
        if (onPlayerPage()) app.replaceChildren(makeLoading("This profile is loading in another Cheevio tab. It opens here as soon as that's done…"));
      };
      profile = await loadPlayer(input, { onWait });
    } catch (error) {
      if (turn !== routeTurn) return;   // moved on meanwhile
      showProfileError(error, input);
      return;
    }
    if (!onPlayerPage()) return;   // the visitor moved on meanwhile

    setTitle(profile.name);
    rememberProfile(profile);
    if (autoRefreshDue(profile)) {
      autoRefreshed.add(profile.steamid);
      loadPlayer(input, { fresh: true });
      showProfile(input);   // shows the load as it happens, as the Refresh button does
      return;
    }
    if (!profile.public || !profile.games.length) {
      const message = subMessage(
        !profile.public ? "This profile is private" : "No games to show",
        !profile.public
          ? "Cheevio can only see public Steam profiles. If it's yours, set your profile to Public in Steam's privacy settings."
          : "Either the profile's game details are private, or it owns no games with achievements. Set \"Game details\" to Public in Steam's privacy settings.",
        makeButtonLink("Steam privacy settings ↗", STEAM_PRIVACY_URL, true),
      );
      if (!profile.public) message.classList.add("message--private");   // Press F to Pay Respects
      app.replaceChildren(makePlayerHeader(profile), message);
      return;
    }

    if (player.checked < profile.games.length) {
      showPlayerLoading(profile, makePlayerHeader(profile), onPlayerPage, () => showLoadedProfile(input, profile));
    } else {
      showLoadedProfile(input, profile);
    }
  }

  /**
   * The visitor's own profile (the heart) keeps itself up to date: the day's first visit refreshes
   * it, as pressing Refresh would (a quick one: the games played since), but only when that's free (opened
   * today already, or no limit): a Refresh counts as a new profile, and lookups aren't spent unasked. Only for libraries under
   * AUTO_REFRESH_GAMES, which load in moments; bigger ones get the "Updated … ago" nudge instead.
   * Once per visit at most, so a refresh that fails isn't tried again and again.
   */
  const AUTO_REFRESH_GAMES = 300;
  const autoRefreshed = new Set();   // steamids refreshed by themselves this visit
  function autoRefreshDue(profile) {
    return myProfile()?.steamid === profile.steamid
      && !autoRefreshed.has(profile.steamid)
      && profile.public && profile.games.length > 0 && profile.games.length < AUTO_REFRESH_GAMES
      && player.savedAt > 0 && player.checked >= profile.games.length
      && utcDay(new Date(player.savedAt * 1000)) !== utcDay(new Date())
      && !refreshWait() && (lookups?.unlimited || openedToday().includes(profile.steamid));   // never spends a lookup unasked
  }

  // Cheevio's loading animation, everywhere (makeLoading, the profile loader): the ring (the logo's "o",
  // assets/mark/) on its grey track, its crimson arc stretching and shrinking while it spins (css/styles.css,
  // .loader-ring and .loader-arc). The arc's own tilt on an inner group: a CSS transform would replace it.
  const LOADER_MARK = '<svg viewBox="0 0 32 32" width="64" height="64" aria-hidden="true">'
    + '<circle class="loader-track" cx="16" cy="16" r="11.25" fill="none" stroke-width="7.5"/>'
    + '<g class="loader-ring"><g transform="rotate(-70.901 16 16)"><circle class="loader-arc" cx="16" cy="16" r="11.25" fill="none" '
    + 'stroke="currentColor" stroke-width="7.5" stroke-linecap="round" stroke-dasharray="45.514 70.686"/></g></g></svg>';

  /**
   * The profile loader's progress: the loading mark in a corona of CORONA_RAYS rays, lit clockwise from the top
   * as the games are checked, with a shimmer running round the lit ones. `set(share)` takes 0–1; the box is the
   * progressbar. One animation loop draws every ray each frame: the share it shows glides toward the one it was
   * given (the leading ray grows in part way), and the shimmer runs on one clock, so it stays in step. At 25%,
   * 50% and 75% shown a shockwave rings out and the mark pops; `burst()`, once every game is in, lights the rest,
   * throws the rays out and sends a spark off every third one. (Web Animations on HTML elements, not SVG
   * geometry, so they play in every browser.) With reduced motion: no shimmer, glide, shockwaves or burst.
   */
  const CORONA_RAYS = 72;
  const CORONA_LAP_S = 1.6;      // one lap of the shimmer (as one cycle of the mark's spin: .loader-ring)
  const CORONA_GLIDE_S = 0.35;   // how fast the shown share closes on the real one (the time constant)
  function makeCorona() {
    const box = make("div", "corona");
    box.setAttribute("role", "progressbar");
    box.setAttribute("aria-label", "Games checked");
    box.setAttribute("aria-valuemin", "0");
    box.setAttribute("aria-valuemax", "100");
    box.setAttribute("aria-valuenow", "0");
    let markup = "";
    for (let i = 0; i < CORONA_RAYS; i++) {
      const angle = (i / CORONA_RAYS) * 2 * Math.PI - Math.PI / 2;
      const x = Math.cos(angle), y = Math.sin(angle);
      markup += `<line class="corona-ray" x1="${(x * 44).toFixed(2)}" y1="${(y * 44).toFixed(2)}" `
        + `x2="${(x * 66).toFixed(2)}" y2="${(y * 66).toFixed(2)}"/>`;
    }
    box.innerHTML = `<svg class="corona-rays" viewBox="-70 -70 140 140" aria-hidden="true">${markup}</svg>`
      + `<div class="loader-mark">${LOADER_MARK}</div>`;   // our own SVG
    const lines = [...box.querySelectorAll(".corona-ray")];
    const rays = box.querySelector(".corona-rays");
    const mark = box.querySelector(".loader-mark");
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const pop = (scale, ms) => mark.animate([{ transform: "scale(1)" }, { transform: `scale(${scale})` }, { transform: "scale(1)" }],
      { duration: ms, easing: "ease-out" });
    const shock = (big) => {
      const ring = make("span", "corona-shock");
      box.append(ring);
      ring.animate([{ width: "60px", height: "60px", opacity: 0.9, borderWidth: big ? "3px" : "2px" },
        { width: big ? "240px" : "190px", height: big ? "240px" : "190px", opacity: 0, borderWidth: "0.5px" }],
      { duration: big ? 1100 : 900, easing: "cubic-bezier(.1,.6,.3,1)" }).onfinish = () => ring.remove();
    };

    // Colours mixed per frame: grey (unlit) → crimson (lit) → pink (the shimmer's crest; all of them in the burst).
    const OFF = [42, 42, 47], LIT = [170, 0, 48], CREST = [255, 138, 166];
    const mix = (a, b, t) => `rgb(${a.map((v, k) => Math.round(v + (b[k] - v) * t)).join(",")})`;
    let target = 0;     // the share set() was given
    let shown = 0;      // the share drawn
    let milestone = 0;  // quarters shown (1–3) that have had their shockwave
    let bursting = false;
    let last = 0;
    let frame = 0;
    const draw = (now) => {
      if (!box.isConnected && last) { frame = 0; return; }   // the panel is gone: stop
      const dt = last ? Math.min(0.1, (now - last) / 1000) : 0;
      last = now;
      shown = calm || bursting ? target : shown + (target - shown) * (1 - Math.exp(-dt / CORONA_GLIDE_S));
      if (target - shown < 0.0005) shown = target;
      const quarter = Math.min(3, Math.floor(shown * 4));
      if (!bursting && shown < 1 && quarter > milestone) {
        milestone = quarter;
        if (!calm) { shock(false); pop(1.12, 260); }
      }
      const head = shown * CORONA_RAYS;   // rays lit, the last one in part
      const wave = (now / 1000 / CORONA_LAP_S) % 1;
      for (let i = 0; i < CORONA_RAYS; i++) {
        const grow = Math.max(0, Math.min(1, head - i));
        let crest = 0;
        if (bursting) crest = 1;
        else if (grow && !calm) {
          const gap = Math.abs(((wave - i / CORONA_RAYS) % 1 + 1.5) % 1 - 0.5);   // 0–0.5 laps from the crest
          crest = gap < 0.125 ? (1 + Math.cos((gap / 0.125) * Math.PI)) / 2 : 0;
        }
        const length = 6 + 8 * grow + 8 * crest * grow;
        lines[i].setAttribute("stroke-dasharray", `${length.toFixed(2)} 30`);
        lines[i].setAttribute("stroke", crest ? mix(LIT, CREST, crest) : mix(OFF, LIT, grow));
      }
      frame = calm && shown === target ? 0 : requestAnimationFrame(draw);
    };
    const wake = () => { if (!frame) frame = requestAnimationFrame(draw); };
    const set = (share) => { target = Math.max(target, Math.min(1, share)); wake(); };
    const burst = () => {
      target = 1;
      milestone = 3;
      if (calm) { wake(); return; }
      bursting = true;
      box.classList.add("corona--burst");   // (its shockwave pink: css/styles.css)
      wake();
      shock(true);
      pop(1.25, 320);
      rays.animate([{ transform: "scale(1)", opacity: 1 }, { transform: "scale(1.6)", opacity: 0 }],
        { duration: 900, easing: "cubic-bezier(.2,.7,.3,1)", fill: "forwards" });
      for (let i = 0; i < CORONA_RAYS; i += 3) {
        const angle = (i / CORONA_RAYS) * 2 * Math.PI - Math.PI / 2;
        const x = Math.cos(angle), y = Math.sin(angle);
        const spark = make("span", "corona-spark");
        box.append(spark);
        spark.animate([{ transform: `translate(${x * 60}px, ${y * 60}px)`, opacity: 1 },
          { transform: `translate(${x * 110}px, ${y * 110}px)`, opacity: 0 }],
        { duration: 900, easing: "cubic-bezier(.2,.7,.3,1)" }).onfinish = () => spark.remove();
      }
    };
    wake();
    return { box, set, burst };
  }

  /** Have `fn` called as `state`'s games arrive (null: stop). */
  const watch = (state, fn) => {
    if (state === player) onProgress = fn;
    else state.onProgress = fn;
  };

  /** "About 3 minutes left", from how fast this load has gone so far; "" while too early to tell. */
  function timeLeft(done, todo, state = player) {
    const elapsed = Date.now() - (state.loadStart?.at ?? Date.now());
    if (done <= 0 || elapsed < 5000) return "";
    const seconds = ((todo - done) * elapsed) / done / 1000;
    if (seconds < 60) return "Less than a minute left.";
    const minutes = Math.ceil(seconds / 60);
    return `About ${minutes} ${minutes === 1 ? "minute" : "minutes"} left.`;
  }

  /**
   * While the games are being checked: `header` and one loading panel, instead of numbers changing
   * all over the page. When every game is in, `done()` shows the whole page at once. `current()`
   * says whether the visitor is still on that page.
   */
  const LOADING_LEAVE_MS = 1600;   // the corona's burst plus the fade (css/styles.css: .profile-loading--done)
  function showPlayerLoading(profile, header, current, done, state = player) {
    const panel = make("section", "profile-loading");
    const titleBefore = document.title;   // (the page's own: a profile's name, or "A vs B" on a compare)
    const corona = makeCorona();
    // A quick refresh or a load carried on from last time checks only some of the games.
    const partly = (state.loadStart?.checked ?? 0) > 0;
    // An expedition (EXPEDITION_LIBRARY+ games, not a VIP): the loader goes through every game, but the
    // helper charts only today's stretch and holds the rest back, and those count as "checked" too. So
    // the panel says what share today covers, and counts charted and held back apart. Only once it shows
    // that Steam is being asked for new games (isExploring): a library the helper has already loads in one go.
    const big = profile.games.length >= EXPEDITION_LIBRARY && lookups?.role !== "vip";   // (the owner has the stretch too)
    let expedition = false;
    const title = make("h2", "profile-loading-title", partly ? "Updating profile" : "Loading profile");
    const share = make("p", "profile-loading-share", `${libraryOf(profile)} has ${format.number(profile.games.length)} games. `
      + "What's on the map already loads in one go.");
    const count = make("p", "profile-loading-count");
    const note = make("p", "profile-loading-note");
    panel.append(corona.box, title);
    if (big) panel.append(share);
    panel.append(count, note);
    app.replaceChildren(header, panel);
    const heldAtStart = state.failed.size;

    // When every game is in: the corona lights fully and bursts, the panel fades away, then the page fades in.
    const finish = () => {
      document.title = titleBefore;   // (it said how far the load was: see update)
      count.replaceChildren(make("span", "profile-loading-percent", "100%"),
        expedition && state.busy === "expedition" ? " · today's stretch is explored" : " · all games checked");
      note.textContent = "";
      corona.box.setAttribute("aria-valuenow", "100");
      corona.set(1);
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) { done(); return; }
      corona.burst();
      panel.classList.add("profile-loading--done");
      setTimeout(() => { if (current()) done(); }, LOADING_LEAVE_MS);
    };

    let shown = 0;   // games the bar shows: only ever grows (an estimate between answers, see estimatedChecked)
    let ticker = 0;
    const update = () => {
      if (!current()) { clearInterval(ticker); unlockSite("videotapes"); return; }   // left before it was done
      const total = profile.games.length;
      if (big && !expedition && isExploring(state)) {
        expedition = true;
        title.textContent = "Exploring today's stretch";
        share.replaceWith(makeStretchShare(profile, state));
      }
      if (state.checked >= total) {
        clearInterval(ticker);
        watch(state, null);
        finish();
        return;
      }
      const start = state.loadStart?.checked ?? 0;
      const todo = total - start;
      const checked = state.checked - start;
      shown = Math.min(todo, Math.max(shown, estimatedChecked(state) - start));
      const percent = Math.min(99, Math.floor((shown / todo) * 100));   // never 100% before it's done
      document.title = `${percent}% · ${titleBefore}`;   // so a background tab shows how far it is
      const held = Math.max(0, state.failed.size - heldAtStart);
      count.replaceChildren(make("span", "profile-loading-percent", `${percent}%`), expedition
        ? ` · ${format.number(Math.max(0, checked - held))} games explored${held ? `, ${format.number(held)} saved for later days` : ""}`
        : ` · ${format.number(checked)} of ${format.number(todo)} games ${start ? "updated" : "checked"}`);
      corona.box.setAttribute("aria-valuenow", String(percent));
      corona.set(shown / todo);
      const left = timeLeft(checked, todo, state);
      note.textContent = state.waitUntil > Date.now()
        ? "Taking a short break so Steam doesn't get overwhelmed. Loading continues in a minute…"
        : left && !left.startsWith("Less")
          ? `${left} You can leave and come back: what's loaded so far is kept.`
          : left;
    };
    update();
    watch(state, throttled(update));
    ticker = setInterval(update, 250);   // the corona moves between answers too (each ray eases in: see .corona-ray)
  }

  /** The whole profile: stats, highlights, "Hunt next" and the games list. */
  /**
   * Game details private: Steam still lists the games, but every playtime is 0 and every achievement locked
   * (it answers GetPlayerAchievements with 403, which the helper reads as "none yet"). Hiding only the playtime
   * (Steam's own checkbox) keeps the achievements: those profiles have something unlocked, so they still show.
   */
  function gameDetailsHidden(profile) {
    if (!profile.games.length || profile.games.some((game) => game.playtime > 0)) return false;
    return !profile.games.some((game) => (player.progress.get(game.appid) ?? []).some((item) => item.achieved));
  }

  function showLoadedProfile(input, profile) {
    if (gameDetailsHidden(profile)) {
      const refresh = makeRefresh(input);
      const message = subMessage("This profile's game details are private",
        "Steam shows its games but not their achievements or play time, so there's nothing for Cheevio to show. "
        + "If it's yours, set \"Game details\" to Public in Steam's privacy settings, then Refresh.",
        makeButtonLink("Steam privacy settings ↗", STEAM_PRIVACY_URL, true));
      message.classList.add("message--private");   // Press F to Pay Respects
      app.replaceChildren(makePlayerHeader(profile, refresh.box), message);
      return;
    }
    const shareButton = makeShareButton(() => shareCardForPlayer(profile));
    shareButton.addEventListener("click", () => {
      if (sawHigherScore && myProfile()?.steamid === profile.steamid) unlockSite("paul-allen");
      // Aura Farming: your own, while #1 among your Steam friends (as the friends board last showed it).
      if (myProfile()?.steamid === profile.steamid && siteState().friendsTop) unlockSite("aura-farming");
    });
    const wrapped = makeNavLink("player-action player-action--wrapped", { u: player.input, wrapped: wrappedYear() });
    wrapped.textContent = `${wrappedYear()} Wrapped`;
    const onThisDay = makeNavLink("player-action player-action--on-this-day", { u: player.input, "on-this-day": "" });
    onThisDay.innerHTML = ON_THIS_DAY_ICON;   // our own constant SVG
    onThisDay.append("On this day");
    onThisDay.title = "Your unlocks on this date in past years";
    const refresh = makeRefresh(input);
    // Your own profile (the heart) gets "Challenge a friend": a link to it with an empty vs=, which opens
    // with the compare form ready, so the friend only types their own profile.
    const own = myProfile()?.steamid === profile.steamid;
    const challenge = own && makeCopyLink(() => `${location.origin}${location.pathname}?${new URLSearchParams({ u: profile.steamid, vs: "" })}`,
      "Challenge a friend", "Copies a link for a friend: it opens your profile ready to compare, so they only type their own",
      "Challenge link copied: send it to a friend");
    if (challenge) {
      challenge.classList.add("player-action--challenge");
      challenge.querySelector("svg").outerHTML = CHALLENGE_ICON;
      challenge.addEventListener("click", () => unlockSite("those-who-come-after"));
    }
    const compare = makeCompareAction(input, profile);
    const header = makePlayerHeader(profile, wrapped, onThisDay, shareButton, compare, ...(challenge ? [challenge] : []), makeCopyLink(), refresh.box);
    // Opened from someone's challenge link (?u=…&vs=): the compare form, open, with a note on who's asking.
    const params = new URLSearchParams(location.search);
    if (!own && params.has("vs") && !params.get("vs")) {
      const form = makeCompareForm(input, profile);
      form.prepend(make("p", "compare-invite", `${profile.name || "This player"} challenged you. Enter your Steam profile to see how you compare.`));
      header.querySelector(".player-text").appendChild(form);
      compare.setAttribute("aria-expanded", "true");
    }
    const stats = make("section", "stats");
    const status = make("div", "status");
    const since = make("section", "since");
    const spotlight = make("section", "spotlight");
    const playing = make("section", "playing");
    const highlights = make("div", "highlights");
    const calendar = make("section", "calendar");
    const nearly = make("section", "nearly");
    const hunt = makeHuntSection();
    const games = makeGamesSection(profile);
    const isMine = makeMineQuestion(profile, header);
    app.replaceChildren(header, ...(isMine ? [isMine] : []), stats, status, since, playing, spotlight, highlights, calendar, nearly, hunt.section, games.section);
    fadeIn(app);

    const render = () => {
      const summaries = profile.games.map(summarize);
      countLibraryValue(profile);
      announceProfile(profile.steamid);
      renderStats(stats, summaries, () => games.showFilter("perfect"), libraryValues.get(profile.steamid));
      checkOwnProfile(profile, summaries);
      checkOtherProfile(profile);
      if (player.checked >= profile.games.length) noteFullHouse(profile.steamid, summaries.some((game) => game.perfect));
      // Speedy Delivery: 50+ games loaded from Steam (from none: not this browser's saved copy, not a refresh
      // of a few), none failed, all in within 5 seconds of opening the profile (not counting the loading bar's fade).
      {
        const load = player.loadStart;
        if (profile.games.length >= 50 && player.checked >= profile.games.length && !player.failed.size && load?.checked === 0
          && load.at >= profileOpenedAt && load.done && load.done - profileOpenedAt < 5000) unlockSite("speedy-delivery");
      }
      renderStatus(status, profile);
      renderSince(since, profile, summaries);
      renderPlaying(playing, profile, summaries);
      renderSpotlight(spotlight, summaries);
      renderHighlights(highlights, profile);
      renderCalendar(calendar, profile);
      renderNearlyPerfect(nearly, summaries);
      hunt.render(summaries);
      games.render(summaries);
      updateShareButton(shareButton, profile);
      refresh.update();
    };
    render();
    onProgress = throttled(render);
    viewTimer = setInterval(refresh.update, 1000);   // the countdown and "Updated … ago"
    wishlistDeal(profile).then((deal) => { if (deal && onPlayerPage()) hunt.setWish({ ...deal, steamid: profile.steamid, name: profile.name }); });
  }

  // --- Wishlist deal (from Dealium) -------------------------------------------------------------------

  const DEALIUM = "https://dealium.sylent.eu";
  const wishDeals = new Map();   // steamid → the promise of its pick, asked once per visit
  const wishLists = new Map();   // steamid → every game on its wishlist on sale (as the pick), once wishlistDeal is done

  /**
   * A game on the player's Steam wishlist that's on sale on Dealium right now and has achievements,
   * the easiest to complete (then the cheapest): { appid, title, image, eur, discount, endsAt,
   * achievements, median }; { none: true, count } when the wishlist was checked and nothing on it is on
   * sale (count: the games on it, 0 also when it's private); null when it couldn't be asked. Dealium's
   * deals come from its data.json; the Worker checks the wishlist and how easy each game's achievements are.
   */
  function wishlistDeal(profile) {
    if (!wishDeals.has(profile.steamid)) wishDeals.set(profile.steamid, (async () => {
      try {
        const response = await fetch(`${DEALIUM}/data.json`);
        if (!response.ok) return null;
        const data = await response.json();
        const owned = new Set(profile.games.map((game) => game.appid));
        const deals = new Map();
        for (const group of [...(data.dealTiers ?? []), ...(data.historicalDeals ?? []), ...(data.priceGroups ?? [])]) {
          for (const game of group.games ?? []) {
            const appid = Number(game.appid);
            if (!appid || owned.has(appid) || deals.has(appid) || game.achievements === 0) continue;
            if (game.endsAt && Date.parse(game.endsAt) < Date.now()) continue;   // the sale is over
            deals.set(appid, { ...game, appid });
          }
        }
        if (!deals.size) return { none: true, count: null };
        const cheapest = [...deals.values()].sort((a, b) => (a.eur ?? Infinity) - (b.eur ?? Infinity));
        const { games: found, count } = await api.wishlist(profile.steamid, cheapest.map((game) => game.appid));
        if (myProfile()?.steamid === profile.steamid) {
          noteOwnStats(profile.steamid, { wishlist: Number(count) || 0 });
          if (count >= 50) unlockSite("window-shopper");
        }
        wishLists.set(profile.steamid, found.map((game) => ({ ...deals.get(game.appid), achievements: game.achievements, median: game.median,
          name: deals.get(game.appid).title, steamid: profile.steamid })));
        const best = found.sort((a, b) => b.median - a.median
          || (deals.get(a.appid).eur ?? Infinity) - (deals.get(b.appid).eur ?? Infinity))[0];
        return best ? { ...deals.get(best.appid), achievements: best.achievements, median: best.median } : { none: true, count: Number(count) || 0 };
      } catch (error) {
        console.warn("Cheevio: no wishlist deal", error);
        return null;
      }
    })());
    return wishDeals.get(profile.steamid);
  }

  /** How easy a game's achievements are, by the share of players who have a typical one. */
  const ease = (median) => (median >= 30 ? "Easy" : median >= 10 ? "Fair" : "Tough");

  /** The wishlist card when nothing on it is on sale: says so, so an empty spot doesn't look broken. */
  function makeWishNone(wish) {
    const item = make("li");
    const card = make("div", "hunt-card hunt-card--wish hunt-card--wish-none");
    const whose = wish.steamid === myProfile()?.steamid ? "your" : `${wish.name || "their"}'s`;
    card.append(make("span", "hunt-tag hunt-tag--wish", "Wishlist deals"), make("span", "hunt-left",
      wish.count === null ? "Dealium has no sales on games with achievements right now."
        : wish.count === 0 ? `Nothing to check: ${whose} wishlist is empty, or its game details are private.`
          : `Nothing on ${whose} wishlist (${counted(wish.count, "game")}) is on sale on Dealium right now. Check back during the next sale.`));
    item.appendChild(card);
    return item;
  }

  /** The wishlist card in "Hunt next": opens the game on Dealium. */
  function makeWishCard(deal) {
    const item = make("li");
    const card = make("a", "hunt-card hunt-card--wish");
    card.href = `${DEALIUM}/game.html?app=${deal.appid}`;
    // What Do You Desire?: only on your own profile (the ♡).
    card.addEventListener("click", () => { if (deal.steamid && deal.steamid === myProfile()?.steamid) unlockSite("desire"); });
    card.target = "_blank";
    card.rel = "noopener";
    const head = make("span", "hunt-head");
    head.appendChild(makeImage("hunt-icon hunt-icon--wide", deal.image));
    const text = make("span", "hunt-text");
    const title = make("span", "hunt-title");
    const tag = make("span", "hunt-tag hunt-tag--wish", "Wishlist · on sale");
    const until = deal.endsAt ? ` until ${format.date(Date.parse(deal.endsAt) / 1000)}` : "";
    tag.title = `On your Steam wishlist and on sale${until}. Opens it on Dealium.`;
    const name = make("span", "hunt-name", deal.title);
    name.title = deal.title;
    title.append(name, tag);
    const line = make("span", "hunt-left");
    const price = Number.isFinite(deal.eur) ? (deal.eur === 0 ? "Free" : `€${deal.eur.toFixed(2)}`) : "";
    line.append(make("span", "hunt-left-count", format.number(deal.achievements)), ` ${deal.achievements === 1 ? "achievement" : "achievements"} · `,
      make("span", `hunt-ease hunt-ease--${ease(deal.median).toLowerCase()}`, ease(deal.median)));
    if (price) line.append(" · ", make("span", "hunt-price", price), deal.discount ? ` −${deal.discount}%` : "");
    line.title = `A typical achievement here is unlocked by ${deal.median}% of players.`;
    text.append(title, line);
    head.appendChild(text);
    const bar = makeProgressBar(Math.min(100, deal.median), "bar--wish");
    bar.title = line.title;
    card.append(head, bar);
    item.appendChild(card);
    return item;
  }

  // --- Refresh ---------------------------------------------------------------------------------------

  /** "m:ss" for a number of seconds. */
  // "m:ss", or "h:mm:ss" from an hour up (a big library's day-long Refresh cooldown).
  const clock = (seconds) => {
    const pad = (n) => String(n).padStart(2, "0");
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    return hours ? `${hours}:${pad(minutes)}:${pad(seconds % 60)}` : `${minutes}:${pad(seconds % 60)}`;
  };
  /** "2 minutes", "1 hour", "24 hours": a cooldown in words. */
  const span = (seconds) => (seconds >= 3600
    ? `${seconds / 3600} hour${seconds === 3600 ? "" : "s"}`
    : `${seconds / 60} minute${seconds === 60 ? "" : "s"}`);

  /**
   * "Updated 3 minutes ago" and Refresh (a circular-arrow icon): loads the player again from Steam. Then it waits out
   * refreshCooldown(), counting down on the button ("Refresh in 4:32"), except for the owner and VIPs.
   */
  // The icons before "Updated …": a clock, and a clock with a tick for a moment after it was updated.
  const CLOCK_ICON = '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" '
    + 'stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="8" r="6.25"/><path d="M8 4.5V8l2.25 1.5"/></svg>';
  const CLOCK_DONE_ICON = '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" '
    + 'stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M14.2 7.2A6.25 6.25 0 1 0 8.8 14.2"/>'
    + '<path d="M8 4.5V8l1.75 1.15"/><path d="M10.4 12.6l1.6 1.6 3.2-3.4"/></svg>';
  // The icon on the Refresh button itself: a circular arrow.
  const REFRESH_ICON = '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" '
    + 'stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="23 4 23 10 17 10"/>'
    + '<path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg>';
  const JUST_NOW_SECONDS = 60;   // "Updated just now", with the tick, for this long
  const STALE_SECONDS = 24 * 3600;   // older stats than this: "Updated … ago" in amber, and Refresh stands out

  function makeRefresh(input) {
    const box = make("span", "refresh");
    const when = make("span", "refresh-when");
    const icon = make("span", "refresh-icon");
    const whenText = make("span");   // "Updated … ago" always shows in full, like Refresh
    when.append(icon, whenText);
    let shownIcon = "";
    const button = make("button", "player-action player-action--refresh");
    button.type = "button";
    const buttonIcon = make("span", "refresh-icon");
    buttonIcon.innerHTML = REFRESH_ICON;   // our own SVG
    const buttonLabel = make("span");   // always in full: "Refresh", or the countdown
    button.append(buttonIcon, buttonLabel);
    box.append(when, button);
    button.addEventListener("click", () => {
      if (refreshWait() || !player.savedAt || player.retrying || lookupWaitsFor(player.profile?.steamid)) return;
      loadPlayer(input, { fresh: true });
      showProfile(input);   // shows the load as it happens (it picks up the load just started)
    });

    function update() {
      const loading = !player.savedAt;
      const wait = refreshWait();
      const justNow = !loading && Date.now() / 1000 - player.savedAt < JUST_NOW_SECONDS;
      whenText.textContent = loading ? "Updating…" : justNow ? "Updated just now" : `Updated ${format.ago(player.savedAt)}`;
      const iconNow = justNow ? CLOCK_DONE_ICON : CLOCK_ICON;
      if (shownIcon !== iconNow) icon.innerHTML = shownIcon = iconNow;   // our own SVG; only when it changes
      const out = lookupWaitsFor(player.profile?.steamid);
      const stale = !loading && Date.now() / 1000 - player.savedAt > STALE_SECONDS;
      // Its colour says how old the stats are: green under an hour, yellow up to 6 hours, orange within the
      // day, red past it (STALE_SECONDS).
      const age = loading ? 0 : Date.now() / 1000 - player.savedAt;
      when.classList.toggle("refresh-when--now", justNow);
      when.classList.toggle("refresh-when--fresh", !loading && !justNow && age < 3600);
      when.classList.toggle("refresh-when--hours", !loading && age >= 3600 && age < 6 * 3600);
      when.classList.toggle("refresh-when--day", !loading && age >= 6 * 3600 && !stale);
      when.classList.toggle("refresh-when--stale", stale);
      when.title = loading ? "" : stale
        ? `These stats are from ${format.date(player.savedAt)}: press Refresh for the latest`
        : format.date(player.savedAt);
      button.disabled = loading || wait > 0 || out || player.retrying;
      button.classList.toggle("player-action--nudge", stale && !button.disabled);
      buttonLabel.textContent = wait > 0 ? `Refresh in ${clock(wait)}` : "Refresh";
      const full = fullRefreshDue(player.fullAt);
      button.title = out
        ? `Not opened today, so a Refresh counts as a new profile: you can open one in ${clock(lookupsWait())}`
        : wait > 0
        ? (full
          ? `This refresh loads every game: this profile can do that every ${span(refreshCooldown(player.profile))} (bigger libraries wait longer)`
          : `Refreshes check the games played since, every ${span(nextRefreshCooldown())}`)
        : (full
          ? "Load every game from Steam (just this once; later refreshes only check the games played since)"
          : "Check the games played since the last update");
    }
    return { box, update };
  }

  // --- Hunt Score (js/score.js) -------------------------------------------------------------------------

  /** The Hunt Score, first and biggest of the stats: the points, then (scorePlace) the place on the scoreboard and
   *  how far the next one is. The tooltip says how it's counted. */
  function makeScoreTile(summaries) {
    const total = summaries.reduce((sum, game) => {
      const list = player.progress.get(game.appid);
      return list ? sum + score.game(list).total : sum;
    }, 0);
    const item = make("div", "stat stat--score");
    const top = make("span", "score-top");
    const points = make("span", "score-points");
    points.append(make("span", "stat-value", format.number(total)), make("span", "stat-label", "Hunt Score"));
    top.appendChild(points);
    item.appendChild(top);
    item.title = SCORE_RULES;
    const profile = player.profile;
    if (!api.enabled || !profile?.steamid) return item;
    const done = player.checked >= profile.games.length;
    const answer = scorePlace(profile.steamid, done);
    // (Known already: drawn at once, so the tile doesn't blink each time more games come in.)
    if (answer.known) drawScorePlace(item, top, answer.known, done ? total : 0);
    else answer.then((known) => { if (item.isConnected && known) drawScorePlace(item, top, known, done ? total : 0); });
    return item;
  }

  // A player's place on the scoreboard: asked once per page load, and again once all their games are in (someone new
  // is only on it then). `known` on the promise: its answer, once here. Nothing for one who's hidden or not on it.
  const scorePlaces = new Map();   // "steamid|done" → the promise of { me, total } or null
  function scorePlace(steamid, done) {
    const key = `${steamid}|${done}`;
    if (!scorePlaces.has(key)) {
      const asked = api.scoreboard(1, steamid).then(({ me, total }) => (Number.isInteger(me?.rank) ? { me, total } : null))
        .catch(() => { scorePlaces.delete(key); return null; });
      asked.then((known) => { asked.known = known; });
      scorePlaces.set(key, asked);
    }
    return scorePlaces.get(key);
  }

  /** The place, and the points to the next one. `total`: their score as counted here (0: still counting, the board's then). */
  function drawScorePlace(item, top, { me, total: hunters }, total) {
    const place = makeNavLink("score-place", { board: "" });
    place.title = "See the scoreboard";
    place.append(make("strong", "", `#${format.number(me.rank)}`),
      make("span", "stat-label", hunters >= me.rank ? `of ${format.number(hunters)} hunters` : "on the scoreboard"));
    top.appendChild(place);
    const next = (me.above ?? []).find((entry) => entry.rank === me.rank - 1);
    const line = make("span", "score-next");
    if (me.rank === 1) line.append("Top of the scoreboard");
    else if (next?.score > 0) {
      const mine = Math.max(total, me.score ?? 0);
      const left = next.score - mine + 1;
      const bar = makeProgressBar(Math.max(2, Math.min(100, (mine / next.score) * 100)), "score-bar");
      item.appendChild(bar);
      if (left > 0) line.append(make("strong", "", format.number(left)), ` to pass ${next.name || "the next hunter"}`);
      else line.append(`Enough to pass ${next.name || "the next hunter"}`);
    } else return;
    item.appendChild(line);
  }

  /** The player's Hunt Score from the games loaded so far. */
  const playerScore = (profile) => scoreOf(profile, player.progress);

  /** Any player's Hunt Score from their achievements (`progress`: appid → achievements). */
  function scoreOf(profile, progress) {
    let total = 0;
    for (const game of profile.games) {
      const list = progress.get(game.appid);
      if (list) total += score.game(list).total;
    }
    return total;
  }

  const SCORE_RULES = "Each achievement is worth 10 points if everyone has it, up to 70 if 0.1% of players "
    + "or fewer do (20 more for every ten times rarer). A perfect game earns 25% on top, and so does each finished extra set (DLC).";

  // Flairs shown after a player's name (Developer, Friend of Cheevio), by SteamID64 (so they follow the account, not its custom URL).
  const FLAIRS = {
    "76561198236452270": [{ label: "Developer", kind: "developer", about: "Made Cheevio" }],
    "76561198306793291": [{ label: "Friend of Cheevio", kind: "friend", about: "A friend of Cheevio" }],      
    "76561198271599699": [{ label: "Friend of Cheevio", kind: "friend", about: "A friend of Cheevio" }],
    "76561198017636421": [{ label: "Friend of Cheevio", kind: "friend", about: "A friend of Cheevio" }],      // Zillu
    "76561198085092150": [{ label: "Friend of Cheevio", kind: "friend", about: "A friend of Cheevio" }],
  };

  // Friends of Cheevio given in the owner's page (?admin=friends; GET /vips): their Steam IDs, kept in this browser
  // so the flair shows at once, and asked again in the background on every visit.
  const VIPS_KEY = "cheevio.vips";
  let vipIds = new Set(memory.get(VIPS_KEY, []));
  const FRIEND_FLAIR = { label: "Friend of Cheevio", kind: "friend", about: "A friend of Cheevio" };

  /** Every flair a player has: the hand-given ones (FLAIRS), and Friend of Cheevio from the panel. */
  function flairsFor(steamid) {
    const own = FLAIRS[steamid] ?? [];
    return vipIds.has(steamid) && !own.some((flair) => flair.kind === "friend") ? [...own, FRIEND_FLAIR] : own;
  }

  async function fetchVipIds() {
    if (!api.enabled) return;
    try {
      const answer = await api.vips();
      if (!Array.isArray(answer?.ids)) return;
      vipIds = new Set(answer.ids);
      memory.set(VIPS_KEY, answer.ids);
    } catch {
      // The kept list does until next time.
    }
  }

  /**
   * The weekly challenge's honours (see /challenge in worker/cheevio.js): `champion`, last week's winner
   * (for the week after); `medals`, [gold, silver, bronze] top-3 finishes of all weeks.
   */
  // A crown (our own SVG, drawn in currentColor): on the Champion flair and atop the champion's avatar.
  const CROWN_SVG = '<svg viewBox="0 0 24 20" aria-hidden="true"><path fill="currentColor" d="M2 6.5l5 4.2L12 2l5 8.7 5-4.2-2.2 10H4.2z"/>'
    + '<rect fill="currentColor" x="4" y="17.4" width="16" height="2.4" rx="1"/>'
    + '<circle fill="currentColor" cx="2" cy="5.6" r="1.6"/><circle fill="currentColor" cx="12" cy="1.6" r="1.6"/>'
    + '<circle fill="currentColor" cx="22" cy="5.6" r="1.6"/></svg>';
  function makeChampionFlair(won) {
    const flair = make("span", "flair flair--champion");
    flair.innerHTML = CROWN_SVG;   // our own SVG
    flair.append(make("span", "flair-text", "Champion"));
    flair.title = `Won last week's challenge: ${won || "Biggest gains"}`;
    return flair;
  }
  /** The avatar with a crown on its corner (the reigning champion), or the avatar as it is. */
  function crownAvatar(avatar, champion) {
    if (!champion) return avatar;
    const wrap = make("span", "avatar-crowned");
    const crown = make("span", "avatar-crown");
    crown.innerHTML = CROWN_SVG;   // our own SVG
    wrap.append(avatar, crown);
    return wrap;
  }

  // A rosette (our own SVG): a prize ribbon with ruffled edges and two tails, the place on it, in gold, silver or bronze.
  const ROSETTE_METALS = {
    gold: { light: "#fff4b8", mid: "#f5c542", dark: "#a8740a" },
    silver: { light: "#ffffff", mid: "#c9d1d9", dark: "#6e7781" },
    bronze: { light: "#ffd9b5", mid: "#d08a4c", dark: "#7f4520" },
  };
  const ROSETTE_TAILS = "M8 15 5 29l3.5-2 2.2 2.6L12.2 17zM16 15l3 14-3.5-2-2.2 2.6L11.8 17z";
  const rosetteSvg = (metal, place) => {
    const { light, mid, dark } = ROSETTE_METALS[metal];
    const id = `rosette-${metal}`;
    return `<svg viewBox="0 0 24 30" aria-hidden="true"><defs><radialGradient id="${id}" cx="35%" cy="30%" r="75%">`
      + `<stop offset="0" stop-color="${light}"/><stop offset="0.55" stop-color="${mid}"/><stop offset="1" stop-color="${dark}"/>`
      + `</radialGradient></defs>`
      + `<path d="${ROSETTE_TAILS}" fill="${mid}" stroke="${dark}" stroke-width="0.6" stroke-linejoin="round"/>`
      + `<circle cx="12" cy="11" r="8" fill="url(#${id})" stroke="${mid}" stroke-width="3" stroke-dasharray="1.6 1.2"/>`
      + `<circle cx="12" cy="11" r="5.6" fill="${dark}" fill-opacity="0.45" stroke="${light}" stroke-opacity="0.6" stroke-width="0.7"/>`
      + `<text x="12" y="14" text-anchor="middle" font-size="8.5" font-weight="800" font-family="inherit" fill="#fff">${place}</text></svg>`;
  };
  // A rosette not won yet: only its outline, in the line's colour.
  const emptyRosetteSvg = () => '<svg viewBox="0 0 24 30" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1" stroke-linejoin="round">'
    + `<path d="${ROSETTE_TAILS}"/><circle cx="12" cy="11" r="8.6" stroke-dasharray="2 1.4"/></svg>`;
  /**
   * The weekly challenge's rosettes (`medals` in the data), a tag of their own: gold, silver and bronze, each
   * with how many times it was won; one not won yet is an outline. Null when none was won, unless `always`.
   */
  function makeMedals(medals, always = false) {
    const [gold = 0, silver = 0, bronze = 0] = Array.isArray(medals) ? medals : [];
    if (!gold && !silver && !bronze && !always) return null;
    const box = make("span", "medals");
    const said = [];
    for (const [count, metal, place, word] of [[gold, "gold", 1, "win"], [silver, "silver", 2, "second place"], [bronze, "bronze", 3, "third place"]]) {
      const item = make("span", `medal medal--${count ? metal : "empty"}`);
      const icon = make("span", "medal-icon");
      icon.innerHTML = count ? rosetteSvg(metal, place) : emptyRosetteSvg();   // our own SVGs
      item.append(icon);
      if (count > 1) item.append(make("span", "medal-count", `×${format.number(count)}`));
      box.appendChild(item);
      if (count) said.push(`${format.number(count)} ${word}${count === 1 ? "" : "s"}`);
    }
    box.title = `Weekly challenge: ${said.join(", ") || "no rosettes yet"}`;
    return box;
  }

  /** A flair: a small labelled pill, e.g. "Developer". */
  function makeFlair({ label, kind, about }) {
    const flair = make("span", `flair flair--${kind}`, label);
    if (about) flair.title = about;
    return flair;
  }

  // Steam colours a level badge by its tens digit: grey for 0–9, red for 10–19, … (repeating past 100).
  const LEVEL_COLOURS = ["#9b9b9b", "#c02942", "#d95b43", "#fecc23", "#467a3c",
    "#4e8ddb", "#7652c9", "#c252c9", "#9c4a6a", "#997c52"];

  /** "Lv 42" in a pill, its ring in Steam's colour for that level. */
  function makeLevelBadge(level) {
    const badge = make("span", "level-badge", `Lv ${level}`);
    badge.style.setProperty("--level-colour", LEVEL_COLOURS[Math.floor(level / 10) % 10]);
    badge.title = `Steam level ${level}`;
    return badge;
  }

  /** The country on the Steam profile as a pill: its flag and code ("SK"), the name on hover; null when there's none. */
  function makeCountryBadge(code) {
    const flag = makeFlag(code);
    if (!flag) return null;
    flag.removeAttribute("title");   // the pill says it
    flag.alt = "";
    const badge = make("span", "country-badge");
    badge.append(flag, code);
    badge.title = `Country on the Steam profile: ${countryName(code)}`;
    return badge;
  }

  // Country flags: pictures from flagcdn.com (Windows shows flag emoji as two letters), named on hover.
  const regionNames = (() => { try { return new Intl.DisplayNames(["en"], { type: "region" }); } catch { return null; } })();
  const countryName = (code) => { try { return regionNames?.of(code) ?? code; } catch { return code; } };

  /** The flag of `code` ("DE"); null when it isn't a country code. */
  function makeFlag(code, className = "") {
    if (!/^[A-Z]{2}$/.test(code ?? "")) return null;
    const flag = makeImage(`flag ${className}`.trim(), `https://flagcdn.com/${code.toLowerCase()}.svg`, countryName(code));
    flag.title = countryName(code);
    return flag;
  }

  /** Avatar, name, level, country and flairs; under them the Steam link and any `actions` (links, buttons). */
  // Cheevio's ring (the logo's "o", assets/mark/) in the link's colour: a faint track, the arc in full.
  const CHEEVIO_ICON = '<svg viewBox="0 0 32 32" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="7.5"><circle cx="16" cy="16" r="11.25" opacity="0.3"/><circle cx="16" cy="16" r="11.25" stroke-linecap="round" stroke-dasharray="45.514 70.686" transform="rotate(-70.901 16 16)"/></svg>';
  // "On this day": a clock turning back (the day's unlocks in past years).
  const ON_THIS_DAY_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"/><path d="M12 7v5l3 2"/></svg>';
  // Steam's mark (its "steam" logo glyph), drawn in the link's colour.
  const STEAM_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><path d="M11.979 0C5.678 0 .511 4.86.022 11.037l6.432 2.658c.545-.371 1.203-.59 1.912-.59.063 0 .125.004.188.006l2.861-4.142V8.91c0-2.495 2.028-4.524 4.524-4.524 2.494 0 4.524 2.031 4.524 4.527s-2.03 4.525-4.524 4.525h-.105l-4.076 2.911c0 .052.004.105.004.159 0 1.875-1.515 3.396-3.39 3.396-1.635 0-3.016-1.173-3.331-2.727L.436 15.27C1.862 20.307 6.486 24 11.979 24c6.627 0 11.999-5.373 11.999-12S18.605 0 11.979 0zM7.54 18.21l-1.473-.61c.262.543.714.999 1.314 1.25 1.297.539 2.793-.076 3.332-1.375.263-.63.264-1.319.005-1.949s-.75-1.121-1.377-1.383c-.624-.26-1.29-.249-1.878-.03l1.523.63c.956.4 1.409 1.5 1.009 2.455-.397.957-1.497 1.41-2.454 1.012H7.54zm11.415-9.303c0-1.662-1.353-3.015-3.015-3.015-1.665 0-3.015 1.353-3.015 3.015 0 1.665 1.35 3.015 3.015 3.015 1.663 0 3.015-1.35 3.015-3.015zm-5.273-.005c0-1.252 1.013-2.266 2.265-2.266 1.249 0 2.266 1.014 2.266 2.266 0 1.251-1.017 2.265-2.266 2.265-1.253 0-2.265-1.014-2.265-2.265z"/></svg>';

  /** The action bar at rest shows icons only: hovering or keyboard-focusing an icon shows its
   *  label in a small bubble above it (css: .action-label), and touch screens keep every label
   *  inline. Wraps an action's loose text in its label span, leaves its icons (svgs, ::before
   *  glyphs) in place, and moves the element's title into the bubble as a hint line, so no
   *  native tooltip doubles it. Idempotent. */
  function iconizeAction(el) {
    let label = el.querySelector(":scope > .action-label");
    const text = [...el.childNodes].filter((node) => node.nodeType === 3).map((node) => node.textContent).join("").trim();
    if (!label && text) {
      for (const node of [...el.childNodes]) if (node.nodeType === 3) node.remove();
      label = make("span", "action-label", text);
      el.appendChild(label);
    }
    if (!label) return;
    if (el.title) {
      // A title that only repeats the label ("Steam profile" for "Steam") adds nothing.
      if (!el.title.toLowerCase().startsWith(label.textContent.toLowerCase())) {
        label.appendChild(make("span", "action-hint", el.title));
      }
      el.removeAttribute("title");
    }
  }

  function makePlayerHeader(profile, ...actions) {
    const header = make("header", `player${profile.champion ? " player--champion" : ""}`);
    header.appendChild(crownAvatar(makeImage("player-avatar", profile.avatar), profile.champion));
    const text = make("div", "player-text");
    const title = make("div", "player-title");
    title.append(make("h1", "player-name", profile.name || "Steam player"));
    if (profile.steamid) title.appendChild(makeMineHeart(profile));
    // The country first, then the Steam level, then flairs (Developer, VIP).
    const country = makeCountryBadge(profile.country);
    if (country) title.appendChild(country);
    if (Number.isInteger(profile.level)) title.appendChild(makeLevelBadge(profile.level));
    for (const flair of flairsFor(profile.steamid)) title.appendChild(makeFlair(flair));
    text.appendChild(title);
    const links = make("p", "player-links");
    // The Steam profile, with Steam's mark in front.
    const steamLink = makeLink("player-steam", profile.url, "");
    steamLink.innerHTML = STEAM_ICON;   // our own constant SVG
    steamLink.append("Steam");
    steamLink.title = "Steam profile";
    links.append(steamLink, ...actions);
    [...links.children].forEach(iconizeAction);
    text.appendChild(links);
    header.appendChild(text);
    // The weekly challenge's honours (the crown, rosettes) come with the player's history (/history).
    const place = (element) => title.appendChild(element);   // (the rosettes stay at the line's far right: CSS)
    const honour = (data) => {
      checkOwnHonours(profile, data);
      if (data?.now?.games >= EXPEDITION_LIBRARY && !boardCollectors.has(profile.steamid)) {
        boardCollectors.add(profile.steamid);
        syncHoardFlair(profile);
      }
      if (!data) return;
      header.querySelector(".honours-retry")?.remove();
      if (data.failed) {
        // The history didn't come: say so where the rosettes go, and let the visitor ask again.
        const retry = make("button", "honours-retry", "Honours didn't load · Retry");
        retry.type = "button";
        retry.title = "The crown and rosettes couldn't be loaded just now";
        retry.addEventListener("click", () => {
          retry.disabled = true;
          showLoading(retry, "Loading honours…");
          climbs.delete(profile.steamid);
          askHonours();
        });
        title.appendChild(retry);   // at the line's far right, as the rosettes (CSS)
        return;
      }
      if (data.champion && !header.classList.contains("player--champion")) {
        header.classList.add("player--champion");
        const avatar = header.querySelector(".player-avatar");
        if (avatar && !avatar.parentElement.classList.contains("avatar-crowned")) {
          const parent = avatar.parentElement, next = avatar.nextSibling;
          parent.insertBefore(crownAvatar(avatar, true), next);   // the same picture, moved into the crowned frame
        }
        place(makeChampionFlair(data.championFor));
      }
      // (The history says null for no rosettes: all three empty. The profile itself doesn't say.)
      const medals = data.medals !== undefined && !title.querySelector(".medals") && makeMedals(data.medals, true);
      if (medals) title.appendChild(medals);   // at the line's far right, apart from the flairs (CSS)
    };
    honour(profile);
    if (api.enabled && profile.steamid) showCheevioOwner(header, profile.steamid);
    // (Only on the typed profile's own page: on a compare, ?u= may be the other side; not over an error either.)
    if (api.enabled && profile.steamid && profile.public && profile.games?.length
      && !new URLSearchParams(location.search).get("vs")) showNameHint(header, profile.steamid);
    // (A history that failed is forgotten, so the next header, or the Retry, asks again.)
    const askHonours = () => {
      if (!climbs.has(profile.steamid)) {
        climbs.set(profile.steamid, api.history(profile.steamid).catch(() => {
          climbs.delete(profile.steamid);
          return { failed: true };
        }));
      }
      climbs.get(profile.steamid).then(honour);
    };
    if (api.enabled && profile.public && profile.steamid) askHonours();
    return header;
  }

  // The Cheevio account a Steam profile is proven to (worker/social.js: by-steam): a strip under the
  // player's header, so their Stats lead to their Profile (and you can follow them from there).
  const cheevioOwners = new Map();   // steamid → the promise of its answer, asked once per page load

  // The Cheevio level on a Steam profile's page: a ring around the avatar, its level on a badge on the
  // ring, the parts on hover or tap (js/xp.js adds them up; the worker sends them with by-steam).
  function placeLevelRing(header, xp) {
    const avatar = header.querySelector(".player-avatar");
    if (!avatar) return null;
    const existing = header.querySelector(".xp-ring-wrap");
    if (existing) return existing;   // (already placed: still the anchor a level-up burst hangs on)
    const summed = window.cheevio.xp.sum(xp);
    if (!summed) return null;
    const seen = window.cheevio.xp.level(summed.total);
    const wrap = make("span", "xp-ring-wrap");
    avatar.parentElement.insertBefore(wrap, avatar);
    wrap.appendChild(avatar);
    const size = Math.round(avatar.getBoundingClientRect().width) || 80;   // (5rem, 4rem on phones)
    wrap.appendChild(window.cheevio.xp.ring(seen.fraction, size + 18));
    const badge = make("span", "xp-ring-badge", String(seen.level));
    badge.title = `Cheevio level ${seen.level}`;
    wrap.appendChild(badge);
    window.cheevio.xp.tip(wrap, summed, seen);
    return wrap;
  }

  function showCheevioOwner(header, steamid) {
    if (!cheevioOwners.has(steamid)) cheevioOwners.set(steamid, api.account("by-steam", { steamid }).catch(() => null));
    cheevioOwners.get(steamid).then((answer) => {
      if (!answer?.account || !header.isConnected || header.nextElementSibling?.classList.contains("cheevio-owner")) return;
      const { name } = answer.account;
      // A verified mark after the name (the Steam profile is proven theirs), and their profile next to Steam's.
      const title = header.querySelector(".player-name");
      if (title && !header.querySelector(".player-verified")) {
        const mark = makeNavLink("player-verified", hunterTo(name));
        mark.title = `Verified: ${name}'s Cheevio profile`;
        mark.setAttribute("aria-label", mark.title);
        mark.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><defs><linearGradient id="verified-fill" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#aa0030"/><stop offset="1" stop-color="#ff5c86"/></linearGradient></defs><circle cx="12" cy="12" r="9.25" fill="none" stroke="url(#verified-fill)" stroke-width="3.5"/><path d="M8.2 12.2l2.5 2.5 5.1-5.3" fill="none" stroke="url(#verified-fill)" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';   // our own SVG: the logo's "o" ring with a check, in Cheevio's crimson
        title.after(mark);
      }
      const links = header.querySelector(".player-links");
      if (links && !links.querySelector(".player-cheevio")) {
        const link = makeNavLink("player-cheevio", hunterTo(name));
        link.innerHTML = CHEEVIO_ICON;   // our own constant SVG
        link.append("Cheevio");
        link.title = `${name} on Cheevio`;
        iconizeAction(link);
        links.firstChild ? links.firstChild.after(link) : links.appendChild(link);
      }
      header.after(makeOwnerStrip(answer.account, answer.viewer, steamid));
      if (answer.account.xp) {
        const wrap = placeLevelRing(header, answer.account.xp);
        if (answer.viewer?.self) noteOwnLevel(answer.account.xp, name, wrap);   // (own level: the moment it goes up)
      }
    });
  }

  // --- The level-up moment (own level only) -----------------------------------------------------------------
  // Where the site sees your own level (your ?p= page, your ?u= page with the ring), it keeps the level this
  // browser last saw (memory, per account name). A higher one pops: the ring bursts where the big ring is
  // (?u=), the strip at the top everywhere else. First sight is kept silently. The pop-ups' switch
  // (TOASTS_KEY) applies. The milestones reached unlock either way (unlockSite is idempotent).
  function noteOwnLevel(xp, name, ringWrap) {
    const summed = window.cheevio.xp.sum(xp);
    if (!summed) return;
    const seen = window.cheevio.xp.level(summed.total);
    const key = `cheevio.level.${String(name).toLowerCase()}`;
    const was = memory.get(key, null);
    memory.set(key, seen.level);
    for (const n of LEVEL_MILESTONES) if (n <= seen.level) unlockSite(`level-${n}`);
    if (was == null || seen.level <= was || memory.get(TOASTS_KEY) === "off") return;
    if (ringWrap && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) showLevelBurst(ringWrap, seen);
    else showLevelStrip(seen);
  }

  /** The burst on the big ring (?u=): an expanding crimson ring, the badge pops, a label rises above it. */
  function showLevelBurst(wrap, seen) {
    const burst = make("span", "levelup-burst");
    const label = make("span", "levelup-label");
    label.append(make("span", "levelup-kicker", "Level up"), make("strong", "levelup-name", `Cheevio level ${seen.level}`));
    const badge = wrap.querySelector(".xp-ring-badge");
    wrap.append(burst, label);
    badge?.classList.add("levelup-pop");
    setTimeout(() => { burst.remove(); label.remove(); badge?.classList.remove("levelup-pop"); }, 3600);
  }

  /** The strip at the top (everywhere else): the ring, the level, the way to the next, a line along its edge. */
  function showLevelStrip(seen) {
    const strip = make("div", "levelup-strip");
    strip.setAttribute("role", "status");
    strip.title = "Click to close";
    const badge = make("span", "levelup-strip-badge");
    badge.appendChild(window.cheevio.xp.ring(seen.fraction, 26, 9));
    badge.appendChild(make("span", "levelup-strip-number", String(seen.level)));
    const fill = make("span", "levelup-strip-fill");
    fill.style.width = `${(seen.fraction * 100).toFixed(1)}%`;   // (CSSOM: the CSP allows no style attributes)
    const bar = make("span", "levelup-strip-bar");
    bar.appendChild(fill);
    strip.append(badge, make("span", "levelup-kicker", "Level up"),
      make("strong", "levelup-name", `Cheevio level ${seen.level}`),
      make("span", "levelup-next", `${format.number(seen.into)} / ${format.number(seen.needed)} XP to level ${seen.level + 1}`),
      bar);
    const leave = () => { strip.classList.add("levelup-out"); setTimeout(() => strip.remove(), 600); };
    strip.addEventListener("click", leave);
    document.body.appendChild(strip);
    setTimeout(leave, 6000);
  }

  /**
   * A name typed in the search box goes to the Steam profile with that custom address
   * (steamcommunity.com/id/<name>), which may be someone else entirely than the Cheevio hunter of the
   * same name. When such a hunter exists and this Steam profile isn't proven theirs: a line saying so,
   * with their Cheevio page.
   */
  const hunterByName = new Map();   // name (lower case) → the promise of the profile answer
  function showNameHint(header, steamid) {
    const typed = new URLSearchParams(location.search).get("u")?.trim() ?? "";
    if (!/^[a-z0-9_-]{2,32}$/i.test(typed) || /^\d+$/.test(typed)) return;
    const key = typed.toLowerCase();
    if (!hunterByName.has(key)) hunterByName.set(key, api.account("profile", { name: typed }).catch(() => null));
    if (!cheevioOwners.has(steamid)) cheevioOwners.set(steamid, api.account("by-steam", { steamid }).catch(() => null));
    Promise.all([hunterByName.get(key), cheevioOwners.get(steamid)]).then(([found, owner]) => {
      const name = found?.profile?.name;
      if (!name || name.toLowerCase() !== key || owner?.account?.name?.toLowerCase() === key) return;
      if (!header.isConnected || header.parentNode.querySelector(".name-hint")) return;
      const hint = make("p", "name-hint");
      const link = makeNavLink("", hunterTo(name));
      link.textContent = `${name}'s Cheevio page →`;
      hint.append(`Looking for ${name} the Cheevio hunter? This is the Steam profile at steamcommunity.com/id/${typed}, someone else. `, link);
      header.after(hint);
    });
  }

  function makeOwnerStrip(account, viewer, steamid) {
    const strip = make("div", "cheevio-owner");
    const who = makeNavLink("cheevio-owner-who", hunterTo(account.name));
    const words = make("span", "cheevio-owner-words");
    const facts = make("span", "cheevio-owner-facts");
    const drawFacts = () => {
      facts.textContent = [counted(account.cheevos, "cheevo"),
        `${format.number(account.followers)} ${account.followers === 1 ? "follower" : "followers"}`,
        `${format.number(account.friends)} ${account.friends === 1 ? "friend" : "friends"}`].join(" · ");
    };
    drawFacts();
    words.append(make("strong", "", viewer?.self ? "This is you on Cheevio" : `${account.name} on Cheevio`), facts);
    who.appendChild(words);
    const actions = make("div", "cheevio-owner-actions");
    if (viewer && !viewer.self && !viewer.blocked && !viewer.blockedBy) {
      const follow = make("button", "button button--small");
      follow.type = "button";
      const draw = () => {
        follow.textContent = viewer.following ? "Following ✓" : "Follow";
        follow.classList.toggle("button--primary", !viewer.following);
      };
      draw();
      follow.addEventListener("click", async () => {
        follow.disabled = true;
        try {
          await api.account(viewer.following ? "unfollow" : "follow", { name: account.name });
          account.followers += viewer.following ? -1 : 1;
          viewer.following = !viewer.following;
          cheevioOwners.delete(steamid);
          draw();
          drawFacts();
        } catch { /* as it was */ }
        follow.disabled = false;
      });
      actions.appendChild(follow);
    } else if (!viewer) {
      const join = makeNavLink("button button--small button--primary", { account: "" });   // (the sign-in popup)
      join.textContent = "Follow";
      actions.appendChild(join);
    }
    const open = makeNavLink("button button--small", hunterTo(account.name));
    open.textContent = "Profile →";
    actions.appendChild(open);
    strip.append(who, actions);
    return strip;
  }

  /** Whether the address still shows a player's overview (not a game or their Wrapped). */
  function onPlayerPage() {
    const params = new URLSearchParams(location.search);
    return !params.get("app") && !params.has("wrapped") && !params.get("vs");
  }

  // --- Share image ------------------------------------------------------------------------------------

  /** "Copy link": puts a link to this player's Cheevio page (or `address()`) on the clipboard, and says so for a moment. */
  function makeCopyLink(address = () => `${location.origin}${location.pathname}?${new URLSearchParams({ u: player.input })}`,
    text = "Copy link", hint = "Copy a link to this page", copied = "Copied!") {
    const button = make("button", "player-action player-action--copy");
    button.type = "button";
    const label = make("span", "action-label", text);   // slides out on hover in the action bar (css: .action-label)
    // A chain link.
    button.innerHTML = '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" '
      + 'stroke-width="1.5" stroke-linecap="round"><path d="M6.8 9.2a2.8 2.8 0 0 0 4 0l2-2a2.8 2.8 0 0 0-4-4l-.7.7"/>'
      + '<path d="M9.2 6.8a2.8 2.8 0 0 0-4 0l-2 2a2.8 2.8 0 0 0 4 4l.7-.7"/></svg>';
    button.appendChild(label);
    button.title = hint;
    let timer = 0;
    button.addEventListener("click", async () => {
      const url = address();
      let done = false;
      try {
        await navigator.clipboard.writeText(url);
        done = true;
      } catch {
        // No clipboard access (an old browser, or not allowed): the old way, through a hidden text box.
        const box = Object.assign(document.createElement("textarea"), { value: url });
        box.style.cssText = "position:fixed;opacity:0";
        document.body.appendChild(box);
        box.select();
        try { done = document.execCommand("copy"); } catch { /* nothing more to try */ }
        box.remove();
      }
      label.textContent = done ? copied : "Couldn't copy";
      button.classList.toggle("player-action--copied", done);
      clearTimeout(timer);
      timer = setTimeout(() => {
        label.textContent = text;
        button.classList.remove("player-action--copied");
      }, copied.length > 12 ? 3500 : 1800);
    });
    return button;
  }

  /** "Share image": opens js/share.js's dialog with what `card()` gives. Enabled once every game is checked. */
  function makeShareButton(card) {
    const button = make("button", "player-action player-action--share");
    button.type = "button";
    // A camera: "take a picture of this".
    button.innerHTML = '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" '
      + 'stroke-width="1.5" stroke-linejoin="round"><path d="M2 5.5A1.5 1.5 0 0 1 3.5 4h1.8l1.1-1.5h3.2L10.7 4h1.8A1.5 1.5 0 0 1 14 5.5v6a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 2 11.5z"/>'
      + '<circle cx="8" cy="8.5" r="2.4"/></svg>';
    button.append("Share");
    button.title = "Share an image of these stats";
    button.addEventListener("click", () => {
      share.show(card());
      unlockSite("show-off");
      const state = siteState();
      state.shares = (state.shares || 0) + 1;
      memory.set(SITE_KEY, state);
      if (state.shares >= 5) unlockSite("business-card");
    });
    return button;
  }

  function updateShareButton(button, profile) {
    const done = player.checked >= profile.games.length;
    button.disabled = !done;
    const text = done ? "A picture of these numbers, to post anywhere" : "Available once all your games are checked";
    const label = button.querySelector(":scope > .action-label");
    if (label) {   // in the icon bar: the bubble's hint line carries it, no native tooltip
      let hint = label.querySelector(".action-hint");
      if (!hint) hint = label.appendChild(make("span", "action-hint"));
      hint.textContent = text;
    } else {
      button.title = text;   // outside the bar (Wrapped's big button): the native tooltip
    }
  }

  const fileName = (name, extra = "") =>
    `cheevio-${String(name || "player").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "player"}${extra}.png`;

  // --perfect-gradient from css/styles.css, for the canvas.
  const PERFECT_GRADIENT = ["#aa0030", "#ff5c86"];

  const playerCard = (profile) => ({
    name: profile.name,
    avatar: profile.avatar,
    level: profile.level,
    levelColour: Number.isInteger(profile.level) ? LEVEL_COLOURS[Math.floor(profile.level / 10) % 10] : null,
  });

  function shareCardForPlayer(profile) {
    const summaries = profile.games.map(summarize).filter((game) => game.loaded && game.total);
    const started = summaries.filter((game) => game.unlocked);
    const perfect = summaries.filter((game) => game.perfect);
    const unlocked = summaries.reduce((sum, game) => sum + game.unlocked, 0);
    const average = started.length ? started.reduce((sum, game) => sum + game.completion, 0) / started.length : 0;
    const total = playerScore(profile);
    return {
      ...playerCard(profile),
      kicker: `${format.number(total)} Hunt Score`,   // if the pill can't be drawn
      score: { value: format.number(total) },
      stats: [
        [format.number(perfect.length), perfect.length === 1 ? "Perfect game" : "Perfect games", PERFECT_GRADIENT],
        [format.number(unlocked), unlocked === 1 ? "Achievement" : "Achievements"],
        [format.completion(average), "Avg. completion"],
        [format.number(started.length), started.length === 1 ? "Game started" : "Games started"],
      ],
      highlight: null,
      playtime: (() => {
        const minutes = (games) => games.reduce((sum, game) => sum + (Number(game.playtime) || 0), 0);
        const total = minutes(profile.games);
        const onPerfect = minutes(perfect);
        const fraction = total ? onPerfect / total : 0;
        return {
          total: format.playtime(total) || "0 h",
          perfect: format.playtime(onPerfect) || "0 h",
          share: total ? `${Math.round(fraction * 100)}%` : "",
          fraction,
        };
      })(),
      filename: fileName(profile.name),
    };
  }

  /** The numbers at the top. "Perfect games" is a button: `onPerfect` shows those games in the list. */
  function renderStats(box, summaries, onPerfect, value) {
    const withAchievements = summaries.filter((game) => game.loaded && game.total);
    const started = withAchievements.filter((game) => game.unlocked);
    const perfect = withAchievements.filter((game) => game.perfect);
    const unlocked = withAchievements.reduce((sum, game) => sum + game.unlocked, 0);
    const average = started.length ? started.reduce((sum, game) => sum + game.completion, 0) / started.length : 0;

    const tile = (value, label, note, className = "") => {
      const item = make("div", `stat ${className}`.trim());
      item.append(make("span", "stat-value", value), make("span", "stat-label", label));
      if (note) item.title = note;
      return item;
    };
    // Perfect as Steam counts it (the base set done); "3 with extra sets left": how many of those still have
    // extra sets (DLC, or the developer's bonus ones) to finish for every achievement. Said in words, not "(3)".
    const extrasLeft = perfect.filter((game) => game.unlocked < game.total).length;
    const perfectTile = tile(format.number(perfect.length), perfect.length === 1 ? "Perfect game" : "Perfect games", "Show the perfect games", "stat--perfect");
    if (extrasLeft) {
      perfectTile.appendChild(make("span", "stat-extra", `${format.number(extrasLeft)} with extra sets left`));
      perfectTile.title = `Show the perfect games. Like Steam, a game counts once its base achievements are done; `
        + `${format.number(extrasLeft)} of them still have extra sets (DLC or bonus achievements) to finish.`;
    }
    const perfectButton = make("button", perfectTile.className + " stat--link");
    perfectButton.type = "button";
    perfectButton.title = perfectTile.title;
    perfectButton.append(...perfectTile.childNodes);
    perfectButton.addEventListener("click", onPerfect);
    box.classList.add("stats--profile");   // (its first tile, the Hunt Score, is a wide one)
    box.replaceChildren(
      makeScoreTile(summaries),
      perfectButton,
      tile(format.number(unlocked), unlocked === 1 ? "Achievement" : "Achievements"),
      tile(format.completion(average), "Avg. completion", "Average completion of the games you've started"),
      tile(format.number(started.length), started.length === 1 ? "Game started" : "Games started", "Games with at least one achievement"),
      makeValueTile(value, summaries, perfect),
      makePlaytimeBar(summaries, perfect),
    );
  }

  // Under the Library value: facts about the library (libraryFacts), then what it comes to in something else (coffees,
  // pizzas…), in a new order each visit, so every one gets its turn; a click shows the next, round and round, and which
  // one stays for this visit. [cents each, one, many], rough prices.
  const VALUE_AS = [
    [300, "coffee", "coffees"],
    [1000, "pizza", "pizzas"],
    [1200, "cinema ticket", "cinema tickets"],
    [7000, "new game", "new games"],
    [56900, "Steam Deck", "Steam Decks"],
    [30, "banana", "bananas"],
    [100, "pack of gum", "packs of gum"],
    [75, "AA battery", "AA batteries"],
    [220, "cheeseburger", "cheeseburgers"],
    [4350000, "bitcoin", "bitcoin"],   // about €43,500 (December 2026): a fraction, shown with decimals
    [10980000, "gold bar (1 kg)", "gold bars (1 kg)"],   // about €109,800 (December 2026): decimals too
    [800, "döner kebab", "döner kebabs"],
    [120, "can of cola", "cans of cola"],
    [180, "croissant", "croissants"],
    [120, "Kinder egg", "Kinder eggs"],
    [79999, "PS5 Pro", "PS5 Pros"],
    [236900, "RTX 5090", "RTX 5090s"],
    [7999, "copy of GTA VI", "copies of GTA VI"],
    [999, "month of Nitro", "months of Nitro"],   // Discord Nitro
    [1099, "month of Spotify", "months of Spotify"],   // Premium
    [50000000, "Lambo Revuelto", "Lambo Revueltos"],   // a Lamborghini Revuelto, about €500,000
    [300, "fidget spinner", "fidget spinners"],
    [10, "LEGO brick", "LEGO bricks"],   // a single brick
    [10, "potato", "potatoes"],
    [2995, "WinRAR license", "WinRAR licenses"],   // one user, before tax (December 2026)
    [1700000, "honey badger", "honey badgers"],   // a $20,000 listing (exoticanimalsforsale.net, November 2026)
    [600000, "otter", "otters"],   // a pet otter in Japan, about ¥1 million
    // Games and gear
    [235, "CS2 case key", "CS2 case keys"],
    [25000, "gaming chair", "gaming chairs"],
    [5999, "Nokia 3310", "Nokia 3310s"],
    [170, "energy drink", "energy drinks"],
    // Food
    [35, "chicken nugget", "chicken nuggets"],
    [80, "instant ramen", "instant ramens"],
    [30, "egg", "eggs"],
    [60000, "wheel of Parmesan", "wheels of Parmesan"],
    // Animals
    [15000, "goat", "goats"],
    [100000, "llama", "llamas"],
    [180000, "cow", "cows"],
    [300, "goldfish", "goldfish"],
    [200, "rubber duck", "rubber ducks"],
    // The rest
    [160, "litre of petrol", "litres of petrol"],
    [51500000, "trip to space", "trips to space"],   // Virgin Galactic, about $600,000
    [7000000000, "F-35 fighter jet", "F-35 fighter jets"],   // about $80 million
  ];
  for (let i = VALUE_AS.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [VALUE_AS[i], VALUE_AS[j]] = [VALUE_AS[j], VALUE_AS[i]];
  }
  let valueView = "";   // the line shown: a fact's name, or an item's ("": the first)

  /** Cents as euros: "€0.87", "€59.99", from €100 on whole ("€2,140"), under a cent "€0.008". */
  function euro(cents) {
    if (cents > 0 && cents < 1) return cents < 0.1 ? "<€0.001" : `€${(cents / 100).toFixed(3)}`;
    return cents >= 10000 ? `€${format.number(Math.round(cents / 100))}` : `€${(cents / 100).toFixed(2)}`;
  }

  /**
   * Facts about a library for its value's tile, from its games' full prices: [{ id, text, title, label, name }].
   * With a `name` (a game's): the label says what it is, and the line is the name with `text` after it.
   * One that can't be said (no play time shown, nothing perfect…) is left out.
   */
  function libraryFacts(value, summaries, perfect) {
    const price = (game) => storeFacts.get(game.appid)?.price ?? 0;
    const sum = (games) => games.reduce((total, game) => total + price(game), 0);
    const hours = summaries.reduce((total, game) => total + (Number(game.playtime) || 0), 0) / 60;
    const facts = [];
    if (hours >= 1) {
      facts.push({ id: "per-hour", text: `${euro(value / hours)} per hour played`,
        title: `The library's value, shared out over the ${format.number(Math.round(hours))} hours played in it.` });
      // (Without any play time Steam keeps it hidden, and every game would look never played.)
      const unplayed = summaries.filter((game) => !game.playtime && price(game) > 0);
      if (unplayed.length) facts.push({ id: "unplayed", text: `${euro(sum(unplayed))} never played`, title: `${counted(unplayed.length, "paid game")} never started, at full price.` });
    }
    const done = perfect.filter((game) => price(game) > 0);
    if (done.length) facts.push({ id: "perfected", text: `${euro(sum(done))} perfected`, title: `What the ${counted(done.length, "perfect game")} that cost money come to, at full price.` });
    const dearest = summaries.reduce((best, game) => (price(game) > (best ? price(best) : 0) ? game : best), null);
    if (dearest) facts.push({ id: "dearest", label: "Library value · priciest", name: dearest.name, text: euro(price(dearest)),
      title: `The most expensive game: ${dearest.name}, ${euro(price(dearest))} at full price.` });
    const perHour = (game) => price(game) / (game.playtime / 60);
    const deal = summaries.filter((game) => price(game) > 0 && game.playtime >= 60)
      .reduce((best, game) => (!best || perHour(game) < perHour(best) ? game : best), null);
    if (deal) facts.push({ id: "deal", label: "Library value · best deal", name: deal.name, text: `${euro(perHour(deal))}/h`,
      title: `The best deal: ${deal.name}, ${euro(price(deal))} for ${format.playtime(deal.playtime)} of play: ${euro(perHour(deal))} an hour.` });
    return facts;
  }

  function makeValueTile(value, summaries, perfect) {
    const about = "What the whole library costs at full price on the Steam store today, in euros: each game's cheapest edition "
      + "sold on its own, before any sale. Free games and games no longer sold count as nothing.";
    const known = api.enabled && typeof value === "number" && value >= 0;
    if (!known || !value) {   // (€0: nothing to turn into anything)
      const item = make("div", "stat stat--value");
      item.append(make("span", "stat-value", known ? "€0" : !api.enabled || value < 0 ? "—" : "…"), make("span", "stat-label", "Library value"));
      item.title = about;
      return item;
    }
    const euros = `€${format.number(Math.round(value / 100))}`;
    const item = make("button", "stat stat--value stat--link");
    item.type = "button";
    const views = [...libraryFacts(value, summaries, perfect),
      ...VALUE_AS.filter(([cents]) => value / cents >= 0.0001)];   // (less would show as 0.0000: no jets for small libraries)
    const idOf = (view) => view.id ?? view[1];
    const at = () => Math.max(0, views.findIndex((view) => idOf(view) === valueView));
    const show = () => {
      const view = views[at()];
      if (view.id) {
        const line = make("span", "stat-extra", view.name ? "" : view.text);
        if (view.name) {
          line.classList.add("stat-extra--game");
          line.append(make("span", "stat-extra-name", view.name.trim()), make("span", "", view.text));
        }
        item.replaceChildren(make("span", "stat-value", euros), make("span", "stat-label", view.label ?? "Library value"), line);
        item.title = `${about}\n\n${view.title} Click for something else.`;
        return;
      }
      const [cents, one, many] = view;
      // Under 1 (bitcoin): decimals instead of 0.
      const exact = value / cents;
      const count = exact >= 1 ? Math.floor(exact) : exact;
      const shown = exact >= 1 ? format.number(count) : exact.toFixed(exact < 0.01 ? 4 : 3);
      item.replaceChildren(make("span", "stat-value", euros), make("span", "stat-label", "Library value"),
        make("span", "stat-extra", `≈ ${shown} ${count === 1 ? one : many}`));
      item.title = `${about}\n\n${many[0].toUpperCase()}${many.slice(1)}: at about ${euro(cents)} each. Click for something else.`;
    };
    // The tile keeps its size whatever it shows: text too wide for it is drawn smaller instead (not under
    // 60%; past that, cut with "…"). Again when the tile itself changes size.
    const fit = () => {
      for (const text of item.children) {
        text.style.fontSize = "";
        const wide = text.scrollWidth, room = text.clientWidth;
        if (!room || wide <= room) continue;
        const size = parseFloat(getComputedStyle(text).fontSize);
        text.style.fontSize = `${Math.max(size * 0.6, Math.floor(size * room / wide * 10) / 10)}px`;
      }
    };
    new ResizeObserver(fit).observe(item);
    item.addEventListener("click", () => { valueView = idOf(views[(at() + 1) % views.length]); show(); fit(); });
    show();
    return item;
  }

  /** Under the tiles: hours played across every game, how many went into perfect games, and that share as a bar. */
  function makePlaytimeBar(summaries, perfect) {
    const minutes = (games) => games.reduce((sum, game) => sum + (Number(game.playtime) || 0), 0);
    const total = minutes(summaries);
    const onPerfect = minutes(perfect);
    const share = total ? (onPerfect / total) * 100 : 0;
    const hours = (value) => format.playtime(value) || "0 h";
    const box = make("div", "playtime");
    const column = (label, value, className, extra) => {
      const part = make("div", "playtime-part");
      const line = make("div", "playtime-line");
      line.append(make("span", `playtime-value ${className}`.trim(), value));
      if (typeof extra === "string" && extra) line.append(make("span", "playtime-share", extra));
      else if (extra) line.append(extra);   // an element: the calendar time
      part.append(make("span", "playtime-label", label), line);
      return part;
    };
    const span = lifeTime(total);
    box.append(
      column("Total playtime", hours(total), "", makeLifeTime(span.parts)),
      column("In perfect games", hours(onPerfect), "playtime-value--perfect", total ? `${Math.round(share)}%` : ""),
      makeProgressBar(share, "playtime-bar"),
    );
    box.title = `${hours(total)}${span.long ? ` (${span.long} of play, day and night)` : ""} across all `
      + `${counted(summaries.length, "game")}; ${hours(onPerfect)} in your ${counted(perfect.length, "perfect game")}.`;
    return box;
  }

  /** The calendar time beside the hours: each unit in its own box, its number big and its word under it. */
  function makeLifeTime(parts) {
    if (!parts.length) return null;
    const box = make("span", "lifetime");
    for (const part of parts) {
      const unit = make("span", "lifetime-unit");
      unit.append(make("span", "lifetime-count", String(part.count)), make("span", "lifetime-word", part.word));
      box.appendChild(unit);
    }
    return box;
  }

  /**
   * Minutes of play as calendar time, from the biggest unit there is down to days, without the ones at 0:
   * { parts, short: "1y 11mo 5d", long: "1 year, 11 months and 5 days" }; all empty under a day.
   * A year is 365 days, a month 30.44 (a year's average), a week 7.
   */
  function lifeTime(minutes) {
    let days = Math.floor((Number(minutes) || 0) / 1440);
    const parts = [];
    for (const [size, short, one, many] of [[365, "y", "year", "years"], [30.44, "mo", "month", "months"], [7, "w", "week", "weeks"], [1, "d", "day", "days"]]) {
      const count = Math.floor(days / size);
      if (!count) continue;
      days -= Math.round(count * size);
      parts.push({ count, word: count === 1 ? one : many, short: `${count}${short}`, long: `${count} ${count === 1 ? one : many}` });
    }
    const longs = parts.map((part) => part.long);
    return {
      parts,
      short: parts.map((part) => part.short).join(" "),
      long: longs.length > 1 ? `${longs.slice(0, -1).join(", ")} and ${longs.at(-1)}` : (longs[0] ?? ""),
    };
  }

  const FAILED_SHOWN = 50;   // failed games listed under the warning, at most

  /** "↻ Try again": loads only the games that failed (no lookup used, no cooldown). */
  function makeRetryButton() {
    const count = player.failed.size;
    const button = make("button", "player-action player-action--retry",
      `↻ Try ${count === 1 ? "it" : `these ${format.number(count)}`} again`);
    button.type = "button";
    button.title = "Asks Steam again for just these games. Doesn't use a lookup.";
    button.addEventListener("click", () => retryFailed(player));
    return button;
  }

  // --- The expedition: a library of 2,500+ games, charted a stretch a day ---------------------------
  // (EXPEDITION_LIBRARY and EXPEDITION_DAILY_CALLS in worker/cheevio.js: the helper holds the rest back
  // as busy "expedition"; this card says why, how far it is, and how to say hi.)

  const EXPEDITION_LIBRARY = 2500;   // as worker/cheevio.js
  let librarySplit = null;   // the helper's /libraries answer, once asked: { players, split, median }
  let librarySplitAsked = false;

  // Players the scoreboard has fully counted with a 2,500+ library (/history's "now"): Grand Collectors
  // already, and every game is kept by the helper, so they load in one go, no stretch a day.
  const boardCollectors = new Set();
  /** "Your library" on your own ♡ profile, "Zillu's library" on anyone else's. */
  const libraryOf = (profile) => (myProfile()?.steamid === profile.steamid ? "Your library" : `${profile.name || "This player"}'s library`);

  /** Whether the player's expedition is over: every game charted (a few Steam always errors for don't count). */
  const expeditionDone = (state, profile) => profile.games.length >= EXPEDITION_LIBRARY
    && state.checked >= profile.games.length && state.busy !== "expedition";

  /**
   * Whether a 2,500+ library's load really is a stretch: the helper held games back for later days, or it's asking
   * Steam for new ones (more than the few played since). Games it has already cost no call, whatever this browser
   * has saved. Known from the answers only, so not before the first few are in.
   */
  const EXPLORING_CALLS = 40;
  const isExploring = (state) => state.busy === "expedition"
    || (state.loadStart?.usedTo ?? 0) - (state.loadStart?.usedFrom ?? 0) >= EXPLORING_CALLS;

  /**
   * For the loading panel of an expedition: how much of the library today's stretch covers, about.
   * Games never played chart without a call (worker/cheevio.js: neverPlayed), so they all fit; played
   * ones take what's left of today's EXPEDITION_DAILY_CALLS. (A game with no achievements is free too:
   * the share can come out a little bigger.)
   */
  function makeStretchShare(profile, state) {
    const total = profile.games.length;
    const info = state.expedition;
    const limit = info?.limit || 1000;
    const room = Math.max(0, limit - (info?.at === utcDay(new Date()) ? info.used || 0 : 0));
    const waiting = profile.games.filter((game) => !state.progress.has(game.appid));
    const played = waiting.filter((game) => (Number(game.playtime) || 0) > 0 || game.lastPlayed > 0).length;
    const today = Math.min(waiting.length, waiting.length - played + Math.min(played, room));
    const done = total - waiting.length;
    const percent = (value) => `${Math.max(value > 0 ? 1 : 0, Math.round((value / total) * 100))}%`;
    const text = make("p", "profile-loading-share");
    text.append(`${libraryOf(profile)} has ${format.number(total)} games, too many for one go, so it's explored a stretch a day. `);
    if (done) text.append(`${format.number(done)} (${percent(done)}) are on the map already; `);
    text.append(done ? "today adds " : "Today covers ", make("b", "", `about ${format.number(today)} (${percent(today)})`),
      waiting.length > today ? ", and the rest follow on the next days." : ": that should finish it.");
    return text;
  }

  /** The headline for a day of the expedition. */
  function expeditionHeadline(day, share, last) {
    if (day <= 1) return "This one needs an expedition.";
    if (last) return "The final stretch.";
    if (day === 2) return "Welcome back, explorer.";
    if (share >= 0.4 && share <= 0.65) return "Halfway. This backlog has a backlog.";
    return day % 2 ? "Still exploring. Somebody really does own all of them." : "Deep in the library now.";
  }

  const COMPASS_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" '
    + 'stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-2 5-5 2 2-5z"/></svg>';
  const FLAG_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" '
    + 'stroke-linecap="round" stroke-linejoin="round"><path d="M5 21V4M5 4h11l-2 4 2 4H5"/></svg>';
  const GEM_SVG = '<svg viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M4.5 2h7L15 6l-7 8-7-8z"/>'
    + '<path d="M1 6h14M5.5 2 8 14M10.5 2 8 14" stroke="#0b2a1e" stroke-width="0.8" fill="none"/></svg>';

  /** "Grand Collector": a lasting flair for charting a library of 2,500+ games. */
  function makeHoardFlair() {
    const flair = make("span", "flair flair--hoard");
    flair.innerHTML = GEM_SVG;   // our own SVG
    flair.append(make("span", "flair-text", "Grand Collector"));
    flair.title = "Explored a library of 2,500+ games";
    return flair;
  }

  /** "12.5%", "0.4%", "83%": a share of the scoreboard. */
  const percent = (part, whole) => {
    const value = whole ? (part / whole) * 100 : 0;
    return `${value >= 10 || value === 0 ? Math.round(value) : value < 0.1 ? "<0.1" : value.toFixed(1)}%`;
  };

  /** Why the expedition: how big the libraries on Cheevio are, and where this one stands. */
  function makeExpeditionWhy(total, open) {
    const box = make("details", "exp-why");
    box.open = open;
    const summary = make("summary", "exp-why-head");
    summary.append(make("span", "exp-why-title", "Why the expedition?"));
    box.appendChild(summary);
    const body = make("div", "exp-why-body");
    box.appendChild(body);
    // The honest part: the limit is Steam's (STEAM_DAILY_CALLS in worker/cheevio.js), not a choice to make big libraries wait.
    const honest = () => make("p", "exp-why-note exp-why-honest", "To be honest: the limit is Steam's, not mine. Steam only lets "
      + "Cheevio ask so many questions a day, for every player together, so a library this size can't come in all at once. "
      + "A stretch a day is the fairest way I've found to get every game in without anyone else waiting. Thanks for your "
      + "patience, and for bringing a library worth exploring.");
    const fill = () => {
      const data = librarySplit;
      if (!data?.players) {
        body.replaceChildren(make("p", "exp-why-note", "Every game is its own question to Steam, and Cheevio shares one daily "
          + "allowance between everyone: a library this big is explored a stretch a day, so everyone else keeps loading quickly."), honest());
        return;
      }
      const labels = ["under 300 games", "300 – 999", "1,000 – 2,499", "2,500 or more"];
      const bar = make("div", "exp-split");
      bar.setAttribute("role", "img");
      bar.setAttribute("aria-label", data.split.map((n, i) => `${percent(n, data.players)} ${labels[i]}`).join(", "));
      const key = make("div", "exp-key");
      data.split.forEach((n, i) => {
        const part = make("span", `exp-split-part s${i + 1}`);
        part.style.width = `${(n / data.players) * 100}%`;
        bar.appendChild(part);
        const item = make("div", `k${i + 1}`);
        const label = make("span");
        label.append(make("i", `exp-swatch s${i + 1}`), labels[i]);
        item.append(make("b", "", percent(n, data.players)), label);
        key.appendChild(item);
      });
      const top = percent(data.split[3], data.players);
      summary.replaceChildren(make("span", "exp-why-title", "Why the expedition? Libraries on Cheevio, by size"),
        make("span", "exp-why-you", `You're in the top ${top}`));
      const note = make("p", "exp-why-note");
      const times = data.median ? Math.round(total / data.median) : 0;
      note.append("Every game is its own question to Steam, and Cheevio shares one daily allowance between everyone. ");
      if (times >= 2) {
        note.append(`A library of ${format.number(total)} games asks as much as `, make("b", "", `about ${format.number(times)} typical players`),
          " put together, so it's explored a stretch a day: that way everyone else keeps loading quickly.");
      } else {
        note.append("A library this big is explored a stretch a day: that way everyone else keeps loading quickly.");
      }
      body.replaceChildren(bar, key, note, honest());
    };
    fill();
    if (!librarySplitAsked) {
      librarySplitAsked = true;
      api.libraries().then((data) => { librarySplit = data; fill(); }).catch(() => {});
    } else if (!librarySplit) {
      // asked already, the answer still on its way: fill in when it comes
      const wait = setInterval(() => { if (librarySplit || !box.isConnected) { clearInterval(wait); if (librarySplit) fill(); } }, 500);
    }
    return box;
  }

  /**
   * The expedition card (a library of 2,500+ games): which day it is, the trail of days, today's stretch,
   * why, and "Say hi". `ready`: a new day, the next stretch can start (with a button for it). Null when
   * there's nothing to show.
   */
  function makeExpedition(profile, ready) {
    const total = profile.games.length;
    const info = player.expedition ?? { day: 1, used: 0, limit: 1000 };
    const today = info.at === utcDay(new Date());
    const left = player.failed.size;
    const charted = total - left;
    const card = make("section", "expedition");

    if (expeditionDone(player, profile)) {
      // Only for a library that really was on an expedition, and only on the day it was finished.
      if (!info.tripped) return null;
      info.finishedOn ??= utcDay(new Date());
      if (info.finishedOn !== utcDay(new Date())) return null;
      card.classList.add("exp-done");
      const top = make("div", "exp-top");
      const icon = make("span", "exp-icon");
      icon.innerHTML = FLAG_SVG;   // our own SVG
      const heading = make("div");
      heading.append(make("p", "exp-kicker", "Expedition complete"), make("p", "exp-title", "The whole library is on the map."));
      const days = make("div", "exp-day");
      days.append(make("b", "", `${format.number(info.day)} ${info.day === 1 ? "day" : "days"}`), make("span", "", counted(total, "game")));
      top.append(icon, heading, days);
      const text = make("p", "exp-text");
      const own = myProfile()?.steamid === profile.steamid;
      text.append(own ? "Every game explored. You've earned the " : `Every game explored. ${profile.name || "This player"} earned the `, make("em", "", "Grand Collector"),
        ` badge: it stays on ${own ? "your" : "their"} profile and the scoreboard, a mark of one of the biggest libraries on Cheevio. `
        + "From here on, only what you play gets checked again.");
      card.append(top, text);
      return card;
    }

    // Which day: a new day that hasn't started its stretch yet is the next one.
    const day = ready && today ? info.day : ready ? info.day + 1 : info.day;
    const limit = info.limit || 1000;   // EXPEDITION_DAILY_CALLS (the helper says)
    const usedToday = ready ? 0 : Math.min(limit, info.used || 0);
    // How many days in all: only the games still to chart that were ever played cost a call (a game never
    // played is charted from its public list, worker/cheevio.js: neverPlayed), so those set the pace:
    // what's left of today's stretch takes the first ones, then `limit` a day. (Played games load first,
    // so a big library's tail is mostly free.) A game with no achievements is free too: at most this many.
    const byApp = new Map(profile.games.map((game) => [game.appid, game]));
    const calls = [...player.failed].filter((appid) => {
      const game = byApp.get(appid);
      return game && ((Number(game.playtime) || 0) > 0 || game.lastPlayed > 0);
    }).length;
    const roomToday = ready ? limit : Math.max(0, limit - usedToday);
    const about = left === 0 ? day
      : roomToday === 0 ? day + Math.max(1, Math.ceil(calls / limit))   // today's done: the rest from tomorrow
      : day + Math.ceil(Math.max(0, calls - roomToday) / limit);
    const last = ready && calls <= limit;   // today's stretch can finish it
    const top = make("div", "exp-top");
    const icon = make("span", "exp-icon");
    icon.innerHTML = COMPASS_SVG;   // our own SVG
    const heading = make("div");
    heading.append(make("p", "exp-kicker", "Expedition"), make("p", "exp-title", expeditionHeadline(day, charted / total, last)));
    const days = make("div", "exp-day");
    days.append(make("b", "", `Day ${format.number(day)}`), make("span", "", `of ${format.number(Math.max(day, about))}`));
    top.append(icon, heading, days);

    const text = make("p", "exp-text");
    if (day <= 1) {
      text.append(make("em", "", `${format.number(total)} games.`), " A library this size can't be explored in one sitting, so we'll take it on "
        + "together: a stretch every day, until every game is mapped. Come back tomorrow and the trail goes on.");
    } else if (last) {
      text.append(`Only ${format.number(left)} ${left === 1 ? "game is" : "games are"} left to explore: `, make("em", "", "today's stretch can finish the map."));
    } else {
      text.append("Welcome back. ", make("em", "", `${format.number(charted)} games`),
        ` mapped so far, and ${myProfile()?.steamid === profile.steamid ? "your" : "the"} Hunt Score grows with every stretch.`);
    }

    // The trail: one leg per day (at most 14 drawn), today's filling as its stretch is used.
    const legs = Math.min(14, Math.max(day, about));
    const trail = make("div", "exp-trail");
    const names = make("div", "exp-legs-label");
    trail.style.setProperty("--days", legs);
    names.style.setProperty("--days", legs);
    for (let i = 1; i <= legs; i++) {
      const leg = make("span", "exp-leg");
      if (i < day) leg.classList.add("exp-leg--done");
      if (i === day) {
        leg.classList.add("exp-leg--today");
        leg.style.setProperty("--fill", `${(usedToday / limit) * 100}%`);
      }
      trail.appendChild(leg);
      names.appendChild(make("span", i === day ? "on" : "", i === day ? "Today" : `Day ${i}`));
    }

    const stats = make("p", "exp-stats");
    const stat = (...parts) => { const item = make("span"); item.append(...parts); return item; };
    stats.append(stat(make("b", "", format.number(charted)), ` of ${format.number(total)} games explored`));
    // Charted by the overnight run (worker/cheevio.js: nightExpeditions): nobody had to open the profile.
    if (today && info.night) stats.append(stat(make("b", "", `+${format.number(info.night)}`), " explored overnight"));
    if (ready) stats.append(stat("Today's stretch is ", make("b", "", "starting…")));
    else stats.append(stat("Today's stretch is done · next after ", make("b", "", lookupsResetTime(true))));

    card.append(top, text, trail, names, stats);
    if (ready) {
      const go = make("button", "button button--primary exp-go", "Continue the expedition");
      go.type = "button";
      go.addEventListener("click", () => retryFailed(player));
      card.appendChild(go);
    }
    card.appendChild(makeExpeditionWhy(total, day <= 1));
    const foot = make("div", "exp-foot");
    const hi = make("p");
    hi.textContent = day <= 1
      ? "Libraries this big usually belong to the most dedicated hunters. Come say hi in Cheevio's Steam group: "
        + "I'd love to meet you."
      : "Welcome back, explorer. Come say hi in Cheevio's Steam group while the next stretch gets ready.";
    foot.append(hi, makeLink("button button--primary", GROUP_URL, "Say hi"));
    card.appendChild(foot);
    return card;
  }

  /**
   * The expedition goes on by itself: on a new day, opening the profile starts that day's stretch at
   * once (once per visit: the button stays, in case); a page left open waits for the reset (midnight
   * UTC) and then does the same.
   */
  let expeditionTimer = 0;
  function continueExpedition(box, profile, onTrip, ready) {
    clearTimeout(expeditionTimer);
    if (!onTrip) return;
    if (ready) {
      if (player.expeditionGo === player.run) return;   // started once already in this visit
      player.expeditionGo = player.run;
      setTimeout(() => { if (box.isConnected && canRetry()) retryFailed(player); }, 600);
      return;
    }
    const now = new Date();
    const midnight = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
    const run = player.run;
    expeditionTimer = setTimeout(() => {
      if (box.isConnected && player.run === run) renderStatus(box, profile);   // now a new day: ready, so it starts
    }, midnight - now.getTime() + 5000);
  }

  /** The Grand Collector flair in the player's header: there once their expedition is done. */
  function syncHoardFlair(profile) {
    const title = document.querySelector(".player .player-title");
    if (!title) return;
    const has = title.querySelector(".flair--hoard");
    const done = expeditionDone(player, profile) || boardCollectors.has(profile.steamid);   // (the board's: not lost while it loads)
    if (done && !has) {
      const flair = makeHoardFlair();
      const score = title.querySelector(".medals");
      score ? title.insertBefore(flair, score) : title.appendChild(flair);
    } else if (!done && has) {
      has.remove();
    }
  }

  function renderStatus(box, profile) {
    const total = profile.games.length;
    syncHoardFlair(profile);
    if (player.checked >= total) {
      box.replaceChildren();
      // A library of 2,500+ games on its expedition: the card says it all (held back by its stretch, or
      // a new day with the next stretch ready, or finished today).
      if (total >= EXPEDITION_LIBRARY && !player.refreshFailed && player.outForToday !== "steam") {
        const onTrip = player.busy === "expedition" && player.failed.size;
        const ready = onTrip && canRetry();
        const card = onTrip ? makeExpedition(profile, ready) : expeditionDone(player, profile) ? makeExpedition(profile, false) : null;
        if (card) {
          box.append(card);
          continueExpedition(box, profile, onTrip, ready);
          return;
        }
      }
      if (achievementsHidden(profile, player.progress)) {
        const note = make("p", "status-text status-text--warn", "Steam doesn't share this player's achievements, so there's nothing to show yet. Is this you? Set \"Game details\" to Public in your ");
        note.append(makeLink("", STEAM_PRIVACY_URL, "Steam privacy settings ↗"), ", wait about 10 minutes, then press Refresh.");
        box.append(note);
      }
      if (player.refreshFailed) {
        box.append(make("p", "status-text status-text--warn",
          `Couldn't refresh just now: ${player.refreshFailed} Showing what was loaded before.`));
      }
      // Games held back that still show their last progress (a refresh): "to update", not "to check".
      const kept = [...player.failed].every((appid) => player.progress.has(appid));
      const check = kept ? "update" : "check";
      const held = (n) => `${format.number(n)} ${n === 1 ? "game" : "games"}`;
      const showing = kept ? ` (${player.failed.size === 1 ? "it shows its" : "they show their"} last progress meanwhile)` : "";
      if (player.failed.size && (player.outForToday || player.busy) && player.outForToday !== "steam" && canRetry()) {
        // Held back yesterday (the daily cap or Cheevio being busy): a new day, so they can load now.
        box.append(make("p", "status-text status-text--warn",
          `It's a new day: ${held(player.failed.size)} ${player.failed.size === 1 ? "is" : "are"} still to ${check}.`));
      } else if (player.outForToday) {
        box.append(make("p", "status-text status-text--warn",
          player.outForToday === "steam"
            ? `Steam isn't answering right now, so ${held(player.failed.size)} ${player.failed.size === 1 ? "is" : "are"} still to ${check}${showing}. Try again in a little while for the rest.`
            : player.outForToday === "blocked"
            ? `Cheevio got far too many requests from your connection, so it's paused for you until ${lookupsResetTime()}. ${held(player.failed.size)} ${player.failed.size === 1 ? "is" : "are"} still to ${check}${showing}: try again after that.`
            : player.outForToday === "big"
            ? `What a library! Libraries of 1,000+ games load fully once a day, since every game is its own question to Steam. ${held(player.failed.size)} ${player.failed.size === 1 ? "is" : "are"} still to ${check}${showing}: come back tomorrow and try again for the rest.`
            : `You've reached today's limit, so ${held(player.failed.size)} couldn't be ${check}ed${showing}. It resets at ${lookupsResetTime()}: try again then for the rest.`));
      } else if (player.busy && player.failed.size) {
        // Held back for today (see worker/cheevio.js): why, so it's clear whose limit it is.
        const later = `${held(player.failed.size)} will ${kept ? "update" : "load"} after ${lookupsResetTime()}${showing}.`;
        box.append(player.busy === "you"
          ? warnLine("user", `You've loaded a lot today! ${later} Each visitor can load about 1,000 games a day (2,000 for big libraries), so there's enough for everyone.`)
          : player.busy === "big"
          ? warnLine("library", `What a library! ${later} Only a few players have libraries this big, so they share their own slice of Cheevio's daily capacity: that way one huge library can't slow things down for everyone else.`)
          : warnLine("bolt", `Cheevio's busy today! ${later} Everyone shares one daily allowance from Steam, and today's is used up.`));
      } else if (player.failed.size) {
        // Which ones, on request: usually a few games Steam always errors for, not Cheevio.
        const details = make("details", "failed-games");
        const summary = make("summary", "status-text status-text--warn",
          `${format.number(player.failed.size)} ${player.failed.size === 1 ? "game" : "games"} couldn't be loaded from Steam, even on a second try.`);
        const names = profile.games.filter((game) => player.failed.has(game.appid))
          .sort((a, b) => a.name.localeCompare(b.name));
        const list = make("ul", "failed-games-list");
        for (const game of names.slice(0, FAILED_SHOWN)) {
          const item = make("li");
          item.appendChild(makeLink("", `https://store.steampowered.com/app/${game.appid}/`, game.name.trim() || `App ${game.appid}`));
          list.appendChild(item);
        }
        if (names.length > FAILED_SHOWN) list.appendChild(make("li", "failed-games-more", `and ${format.number(names.length - FAILED_SHOWN)} more`));
        details.append(summary, list);
        box.append(details);
      }
      if (canRetry()) box.append(makeRetryButton());
      return;
    }
    // An expedition's next stretch: the games held back for later days count as checked too, so say them apart.
    const stretching = player.retrying && total >= EXPEDITION_LIBRARY && lookups?.role !== "vip" && isExploring(player);
    const counted = stretching
      ? `Exploring today's stretch: ${format.number(Math.max(0, player.checked - (player.loadStart?.checked ?? 0) - player.failed.size))} games explored`
        + (player.failed.size ? `, ${format.number(player.failed.size)} saved for later days` : "")
      : player.retrying
      ? `Trying again: ${format.number(player.checked - (player.loadStart?.checked ?? 0))} of ${format.number(total - (player.loadStart?.checked ?? 0))} games`
      : `Checking your games: ${format.number(player.checked)} of ${format.number(total)}`;
    const text = make("p", "status-text", player.waitUntil > Date.now()
      ? `${counted}. Taking a short break so Steam doesn't get overwhelmed. Loading continues in a minute…`
      : `${counted}…`);
    box.replaceChildren(text, makeProgressBar((player.checked / total) * 100, "bar--status"));
  }

  /** Every unlocked achievement, with its game. */
  function unlockedAchievements(profile) {
    const all = [];
    for (const game of profile.games) {
      for (const item of player.progress.get(game.appid) ?? []) {
        if (item.achieved) all.push({ ...item, game });
      }
    }
    return all;
  }

  function renderHighlights(box, profile) {
    const all = unlockedAchievements(profile);
    if (!all.length) return box.replaceChildren();
    const rarest = all.filter((item) => item.percent != null).sort((a, b) => a.percent - b.percent || b.time - a.time).slice(0, 8);
    const recent = all.filter((item) => item.time).sort((a, b) => b.time - a.time).slice(0, 8);

    const column = (title, items, showWhen) => {
      const part = make("section", "highlight");
      part.appendChild(make("h2", "section-title", title));
      const list = make("ol", "mini-list");
      for (const item of items) list.appendChild(makeMiniAchievement(item, showWhen));
      part.appendChild(list);
      return part;
    };
    box.replaceChildren(column("Rarest unlocks", rarest, false), column("Recent unlocks", recent, true));
  }

  // --- Player: since your last visit -------------------------------------------------------------------

  // What each profile looked like when it was last fully loaded here, to show what's new since:
  // { steamid: { base, latest } }, each { at, games: { appid: unlocked } (games with any), perfect:
  // [appid], failed: [appid] }. `latest` is the newest look; `base` the one before this visit (a look
  // more than SEEN_VISIT_GAP after the last starts a new visit). At most SEEN_MAX profiles are kept.
  const SEEN_KEY = "cheevio.seen";
  const SEEN_MAX = 8;
  const SEEN_VISIT_GAP = 6 * 3600;
  const SINCE_GAMES_SHOWN = 4;
  let sinceShown = null;   // { steamid, savedAt, gains }: worked out once per load, not per redraw

  /** What's new since the last visit: once all the games are in, and only when something is. */
  function renderSince(box, profile, summaries) {
    if (player.checked < profile.games.length || !player.savedAt) return box.replaceChildren();
    if (sinceShown?.steamid !== profile.steamid || sinceShown.savedAt !== player.savedAt) {
      sinceShown = { steamid: profile.steamid, savedAt: player.savedAt, gains: noteSeen(profile.steamid, summaries) };
    }
    const gains = sinceShown.gains;
    if (!gains || (!gains.achievements && !gains.perfect.length)) return box.replaceChildren();
    if (box.dataset.shown === `${profile.steamid}:${gains.since}`) return;   // already on screen
    box.dataset.shown = `${profile.steamid}:${gains.since}`;

    const own = myProfile()?.steamid === profile.steamid;
    const card = make("div", "since-card");
    const head = make("p", "since-head");
    head.append(make("span", "since-title", own ? "Since your last visit" : "Since you last looked"),
      make("span", "since-when", format.ago(gains.since)));
    const numbers = make("div", "since-numbers");
    const number = (value, label, className = "") => {
      const item = make("span", `since-number ${className}`.trim());
      item.append(make("strong", "", `+${format.number(value)}`), ` ${label}`);
      return item;
    };
    if (gains.achievements) numbers.append(number(gains.achievements, gains.achievements === 1 ? "achievement" : "achievements"));
    if (gains.perfect.length) numbers.append(number(gains.perfect.length, gains.perfect.length === 1 ? "perfect game" : "perfect games", "since-number--perfect"));
    card.append(head, numbers);
    if (gains.perfect.length) {
      const list = make("ul", "since-games");
      for (const game of gains.perfect.slice(0, SINCE_GAMES_SHOWN)) {
        const item = make("li");
        const link = makeNavLink("since-game", { u: player.input, app: game.appid });
        link.append(makePerfectStar(), make("span", "since-game-name", game.name));
        item.appendChild(link);
        list.appendChild(item);
      }
      if (gains.perfect.length > SINCE_GAMES_SHOWN) list.appendChild(make("li", "since-more", `and ${format.number(gains.perfect.length - SINCE_GAMES_SHOWN)} more`));
      card.appendChild(list);
    }
    box.replaceChildren(card);
    if (gains.perfect.length && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) celebrate(card);
  }

  /** Keep this look at the profile; what's gained since the visit before ({ since, achievements, perfect: [game] }), or null the first time. */
  function noteSeen(steamid, summaries) {
    const now = Math.floor(Date.now() / 1000);
    const look = { at: now, games: {}, perfect: [], failed: [...player.failed] };
    for (const game of summaries) {
      if (!game.loaded) continue;
      if (game.unlocked) look.games[game.appid] = game.unlocked;
      if (game.perfect) look.perfect.push(game.appid);
    }
    const all = memory.get(SEEN_KEY, {}) || {};
    const entry = all[steamid];
    if (!entry?.latest) {
      all[steamid] = { base: look, latest: look };
    } else {
      if (now - entry.latest.at > SEEN_VISIT_GAP) entry.base = entry.latest;   // a new visit: compare with the last one
      entry.latest = look;
    }
    // The most recently seen SEEN_MAX profiles.
    const kept = Object.entries(all).sort((a, b) => b[1].latest.at - a[1].latest.at).slice(0, SEEN_MAX);
    memory.set(SEEN_KEY, Object.fromEntries(kept));
    if (!entry?.latest) return null;

    // Games Steam didn't answer for last time aren't compared (their unlocks aren't new).
    const base = entry.base;
    const failed = new Set(base.failed ?? []);
    const wasPerfect = new Set(base.perfect ?? []);
    let achievements = 0;
    const perfect = [];
    for (const game of summaries) {
      if (!game.loaded || failed.has(game.appid)) continue;
      achievements += Math.max(0, game.unlocked - (base.games?.[game.appid] ?? 0));
      if (game.perfect && !wasPerfect.has(game.appid)) perfect.push(game);
    }
    perfect.sort((a, b) => b.lastUnlock - a.lastUnlock);
    return { since: base.at, achievements, perfect };
  }

  /** A little burst of confetti from the card: a new perfect game. */
  function celebrate(card) {
    const burst = make("span", "confetti");
    burst.setAttribute("aria-hidden", "true");
    const colours = ["#ff5c86", "#aa0030", "#f5c542", "#09bc8a", "#60a5fa", "#ffffff"];
    for (let i = 0; i < 28; i++) {
      const bit = make("i");
      const angle = Math.random() * Math.PI * 2;
      const reach = 60 + Math.random() * 90;
      bit.style.setProperty("--x", `${Math.cos(angle) * reach}px`);
      bit.style.setProperty("--y", `${Math.sin(angle) * reach - 40}px`);
      bit.style.setProperty("--r", `${Math.round(Math.random() * 720 - 360)}deg`);
      bit.style.background = colours[i % colours.length];
      bit.style.animationDelay = `${Math.random() * 0.15}s`;
      burst.appendChild(bit);
    }
    card.appendChild(burst);
    setTimeout(() => burst.remove(), 1800);
  }

  // --- Player: unlock calendar --------------------------------------------------------------------------

  const CALENDAR_WEEKS = 53;
  const CALENDAR_LEVELS = [1, 3, 6, 11];   // unlocks a day from which a square gets brighter

  /** The past year, a square a day coloured by unlocks (weeks run Monday to Sunday), with streaks. */
  function renderCalendar(box, profile) {
    const days = new Map();
    for (const item of unlockedAchievements(profile)) {
      if (!item.time) continue;
      const key = dayKey(item.time);
      days.set(key, (days.get(key) ?? 0) + 1);
    }
    if (!days.size) return box.replaceChildren();

    const today = new Date();
    today.setHours(12, 0, 0, 0);
    const start = new Date(today);
    start.setDate(start.getDate() - ((today.getDay() + 6) % 7) - (CALENDAR_WEEKS - 1) * 7);   // a Monday, 52 weeks back
    const keyOf = (date) => dayKey(date.getTime() / 1000);
    const dayFormat = new Intl.DateTimeFormat(undefined, { weekday: "short", day: "numeric", month: "short", year: "numeric" });

    const grid = make("div", "calendar-grid");
    const months = make("div", "calendar-months");
    let unlocks = 0;
    let active = 0;
    let run = 0;
    let longest = 0;
    let lastMonth = -1;
    for (let date = new Date(start), i = 0; date <= today; date.setDate(date.getDate() + 1), i++) {
      const count = days.get(keyOf(date)) ?? 0;
      const level = CALENDAR_LEVELS.filter((from) => count >= from).length;
      const cell = make("span", `calendar-day calendar-day--${level}`);
      cell.title = `${count ? format.number(count) : "No"} ${count === 1 ? "achievement" : "achievements"} · ${dayFormat.format(date)}`;
      grid.appendChild(cell);
      unlocks += count;
      if (count) active++;
      run = count ? run + 1 : 0;
      longest = Math.max(longest, run);
      // The month's name over the first week that starts in it.
      if (i % 7 === 0 && date.getMonth() !== lastMonth) {
        lastMonth = date.getMonth();
        const label = make("span", "calendar-month", date.toLocaleString("en", { month: "short" }));
        const before = months.lastElementChild;
        if (before && i / 7 + 1 - Number(before.dataset.week) < 4) before.classList.add("calendar-month--tight");   // (no room for both on a phone)
        label.dataset.week = label.style.gridColumn = String(i / 7 + 1);
        months.appendChild(label);
      }
    }
    // The current streak: days in a row up to today (or yesterday, if today has none yet).
    let current = 0;
    const back = new Date(today);
    if (!days.has(keyOf(back))) back.setDate(back.getDate() - 1);
    while (days.has(keyOf(back))) { current++; back.setDate(back.getDate() - 1); }

    const facts = make("p", "calendar-facts");
    const fact = (value, label) => {
      const item = make("span", "calendar-fact");
      item.append(make("strong", "", value), ` ${label}`);
      return item;
    };
    // The squares shown, not a calendar year: Wrapped counts Jan 1 to Dec 31, so its total differs. Said so.
    const counted12 = fact(format.number(unlocks), unlocks === 1 ? "achievement in the last 52 weeks" : "achievements in the last 52 weeks");
    counted12.title = `Since ${dayFormat.format(start)}: the squares below. Wrapped counts a calendar year (Jan 1 to Dec 31) instead.`;
    facts.append(
      counted12,
      fact(format.number(active), active === 1 ? "active day" : "active days"),
      fact(`${format.number(current)}`, `day${current === 1 ? "" : "s"} current streak`),
      fact(`${format.number(longest)}`, `day${longest === 1 ? "" : "s"} longest streak`),
    );
    const scroll = make("div", "calendar-scroll");
    const inner = make("div", "calendar-inner");
    inner.append(months, grid);
    // One picture to a screen reader, with what it shows (not 365 squares). The facts above it say the rest.
    inner.setAttribute("role", "img");
    inner.setAttribute("aria-label", `${counted(unlocks, "achievement")} in the last 52 weeks, on ${counted(active, "active day")}`);
    scroll.appendChild(inner);
    const legend = make("p", "calendar-legend");
    legend.setAttribute("aria-hidden", "true");
    legend.append("Less", ...[0, 1, 2, 3, 4].map((level) => make("span", `calendar-day calendar-day--${level}`)), "More");
    box.replaceChildren(make("h2", "section-title", "Hunting calendar"), facts, scroll, legend);
    scroll.scrollLeft = scroll.scrollWidth;   // on a narrow screen: the latest weeks in view
  }

  const climbs = new Map();   // steamid → the promise of its history (honours for the header), asked once per visit

  // --- Player: most played right now ------------------------------------------------------------------

  const PLAYING_SHOWN = 5;   // games in "Most played right now"

  /** The games played most in the last two weeks (Steam's playtime_2weeks): cards like the perfect games', with how far each one is. */
  function renderPlaying(box, profile, summaries) {
    const recent = profile.games.filter((game) => Number(game.recent) > 0)
      .sort((a, b) => b.recent - a.recent).slice(0, PLAYING_SHOWN);
    if (!recent.length) return box.replaceChildren();
    const byId = new Map(summaries.map((game) => [game.appid, game]));
    const list = make("ol", "playing-list");
    for (const game of recent) {
      const summary = byId.get(game.appid);
      const known = summary?.loaded && summary.total > 0;
      const item = make("li");
      const card = makeNavLink("spotlight-card playing-card", { u: player.input, app: game.appid });
      const art = make("div", "spotlight-art");
      art.appendChild(makeArt("spotlight-image", game.appid));
      // The hours played in the last two weeks, on the picture: the card's headline number.
      const hours = make("span", "playing-hours", format.playtime(game.recent));
      hours.title = "Played in the last 2 weeks";
      art.appendChild(hours);
      if (known) {
        if (summary.perfect) art.appendChild(makePerfectStar());
        const bar = make("span", `playing-bar${summary.perfect ? " playing-bar--perfect" : ""}`);
        bar.style.setProperty("--done", `${Math.min(100, summary.completion)}%`);
        art.appendChild(bar);
      }
      const text = make("div", "spotlight-text");
      const done = known
        ? make("span", `playing-done${summary.perfect ? " playing-done--perfect" : ""}`, summary.perfect ? "Perfect" : `${Math.floor(summary.completion)}% complete`)
        : make("span", "playing-done playing-done--unknown", summary?.loaded ? (achievementsHidden(profile, player.progress) ? "Achievements hidden" : "No achievements")
          : player.failed.has(game.appid) ? "Couldn't load" : "");
      if (!known && !summary?.loaded && !player.failed.has(game.appid)) showLoading(done);
      text.append(make("span", "spotlight-name", game.name), done);
      if (known) text.appendChild(make("span", "spotlight-facts", `${format.number(summary.unlocked)}/${format.number(summary.total)} achievements`));
      card.append(art, text);
      item.appendChild(card);
      list.appendChild(item);
    }
    const title = make("h2", "section-title", "Most played right now ");
    title.appendChild(make("span", "playing-when", "· last 2 weeks"));
    box.replaceChildren(title, list);
  }

  // --- Player: perfect games, the latest ----------------------------------------------------------------------

  const SPOTLIGHT_SHOWN = 4;   // perfect games in the spotlight

  /** When a perfect game was perfected: its last unlock (Unix seconds); 0 when not perfect or unknown. */
  function perfectedAt(game) {
    if (!game.loaded || !game.perfect) return 0;
    return game.lastUnlock;
  }

  /** The last SPOTLIGHT_SHOWN games perfected, newest first: big cards with the game's art. Only one: just a line. */
  function renderSpotlight(box, summaries) {
    const recent = summaries.filter((game) => perfectedAt(game) > 0)
      .sort((a, b) => perfectedAt(b) - perfectedAt(a))
      .slice(0, SPOTLIGHT_SHOWN);
    if (!recent.length) return box.replaceChildren();
    if (recent.length === 1) {
      const [game] = recent;
      const line = makeNavLink("spotlight-line", { u: player.input, app: game.appid });
      const when = make("span", "spotlight-when", `perfected ${format.ago(perfectedAt(game))}`);
      when.title = format.date(perfectedAt(game));
      line.append(makePerfectStar(), make("span", "spotlight-name", game.name), when);
      return box.replaceChildren(line);
    }
    const list = make("ol", "spotlight-list");
    for (const game of recent) {
      const item = make("li");
      const card = makeNavLink("spotlight-card", { u: player.input, app: game.appid });
      const art = make("div", "spotlight-art");
      art.append(makeArt("spotlight-image", game.appid), makePerfectStar());
      const text = make("div", "spotlight-text");
      const when = make("span", "spotlight-when", `Perfected ${format.ago(perfectedAt(game))}`);
      when.title = format.date(perfectedAt(game));
      const facts = [counted(game.total, "achievement")];
      if (game.playtime) facts.push(format.playtime(game.playtime));
      text.append(make("span", "spotlight-name", game.name), when, make("span", "spotlight-facts", facts.join(" · ")));
      card.append(art, text);
      item.appendChild(card);
      list.appendChild(item);
    }
    const title = make("h2", "section-title", "Perfect games ");
    title.appendChild(make("span", "playing-when", "· most recent first"));
    box.replaceChildren(title, list);
  }

  // --- Player: closest to perfect --------------------------------------------------------------------

  const NEARLY_FROM = 80;     // % complete from which a game counts as "close"
  const NEARLY_SHOWN = 6;     // games shown
  const MISSING_SHOWN = 3;    // missing achievements listed per game

  /** Games at NEARLY_FROM% or more but not perfect, fewest achievements left first, with what's missing. */
  // Each game's achievement list (names, pictures, how rare), asked of the helper once per visit:
  // the game page, "Closest to perfect" and Wrapped share it. A failed answer is asked again next time.
  const gameLists = new Map();
  function gameList(appid) {
    if (!gameLists.has(appid)) {
      gameLists.set(appid, api.game(appid).catch((error) => { gameLists.delete(appid); throw error; }));
    }
    return gameLists.get(appid);
  }

  /**
   * An achievement's picture in its rarity frame (css: .achievement-icon--legendary …), greyed while
   * locked as on the game page. The progress lists have no pictures, so it arrives with the game's list.
   */
  // fallback: shown until then (and kept if the list can't be had), e.g. the game's icon.
  function makeFramedPicture(className, appid, achievement, fallback = "") {
    const tier = rarity(achievement.percent);
    const image = makeImage(`${className}${tier ? ` achievement-icon--${tier.id}` : ""}`, fallback);
    gameList(appid).then((info) => {
      const found = info.achievements.find((item) => item.id === achievement.id);
      const src = achievement.achieved ? found?.icon : (found?.iconGray || found?.icon);
      if (!src) return;
      image.classList.remove("is-broken");   // the fallback may have failed
      image.src = safeUrl(src);
    }).catch(() => {});
    return image;
  }

  /** The games closest to perfect (the fewest achievements left), as "Closest to perfect" shows them. */
  const nearlyPerfect = (summaries) => summaries
    .filter((game) => game.loaded && game.total && game.completion >= NEARLY_FROM && !game.perfect)
    .sort((a, b) => (a.total - a.unlocked) - (b.total - b.unlocked) || b.completion - a.completion)
    .slice(0, NEARLY_SHOWN);

  function renderNearlyPerfect(box, summaries) {
    const close = nearlyPerfect(summaries);
    if (!close.length) return box.replaceChildren();

    const list = make("ol", "nearly-list");
    for (const game of close) list.appendChild(makeNearlyCard(game));
    box.replaceChildren(make("h2", "section-title", "Closest to perfect"), list);
  }

  /** Steam's guides for a game, searched for one achievement's name, top rated first. */
  const steamGuideUrl = (appid, achievement) =>
    `https://steamcommunity.com/app/${appid}/guides/?${new URLSearchParams({ searchText: achievement, browsefilter: "toprated" })}`;

  /** "Guide": Steam's guides for one achievement, in a new tab. */
  function makeGuideLink(appid, achievement) {
    const guide = makeLink("nearly-guide", steamGuideUrl(appid, achievement), "Guide");
    guide.title = `Guides for "${achievement}" on Steam`;
    return guide;
  }

  /**
   * A card: the top (icon, name, progress) opens the game in Cheevio; each missing achievement
   * below has a link to its guides on Steam (new tab).
   */
  function makeNearlyCard(game) {
    const item = make("li", "nearly-card");
    const top = makeNavLink("nearly-top", { u: player.input, app: game.appid });
    const head = make("span", "nearly-head");
    head.appendChild(makeArt("nearly-icon", game.appid));   // the wide header: Steam's square icon squashes the logo
    const text = make("span", "nearly-text");
    const left = game.total - game.unlocked;
    text.append(make("span", "nearly-name", game.name),
      make("span", "nearly-left", `${left} left · ${format.completion(game.completion)}`));
    head.appendChild(text);
    top.append(head, makeProgressBar(game.completion));
    item.append(top, makeMissingRows(game));
    return item;
  }

  /** A game's locked achievements, easiest (most players have it) first. */
  const missingOf = (game) => (player.progress.get(game.appid) ?? [])
    .filter((achievement) => !achievement.achieved)
    .sort((a, b) => (b.percent ?? -1) - (a.percent ?? -1));

  /** The first MISSING_SHOWN missing achievements, each with a Steam guides link, then "+N more". */
  function makeMissingRows(game) {
    const missing = missingOf(game);
    const rows = make("ul", "nearly-missing");
    for (const achievement of missing.slice(0, MISSING_SHOWN)) {
      const row = make("li", "nearly-missing-row");
      const guide = makeGuideLink(game.appid, achievement.name);
      row.append(makeFramedPicture("nearly-missing-icon", game.appid, achievement),
        make("span", "nearly-missing-name", achievement.name), makeRarity(achievement.percent), guide);
      rows.appendChild(row);
    }
    if (missing.length > MISSING_SHOWN) {
      const more = make("li");
      const all = makeNavLink("nearly-more", { u: player.input, app: game.appid });
      all.textContent = `+${missing.length - MISSING_SHOWN} more`;
      more.appendChild(all);
      rows.appendChild(more);
    }
    return rows;
  }

  // --- Player: what to hunt next --------------------------------------------------------------------

  const PAST_AFTER = 180;     // days since the last unlock from which a started game counts as "the past"
  const DAY = 86400;

  const HUNT_QUICK = 30;      // achievements: up to this many is a "Quick one", more a "Big one"…
  const HUNT_MOST = 150;      // …and a game with more than this is never suggested
  const HUNT_RAREST = 0.1;    // nor one with a locked achievement under this % of players have (as good as unobtainable)

  /**
   * The three cards, in order: a big game not started yet, a quick one not started yet (see HUNT_QUICK),
   * and a started, unfinished one left alone a while. Each has its tag (after the name) and tooltip.
   */
  const HUNT_KINDS = {
    big: {
      label: "Big one · not hunted yet",
      about: (game) => `You haven't tried hunting this game yet. A big one (${HUNT_QUICK + 1} to ${HUNT_MOST} achievements): ${size(game)}.`,
      tag: "fresh",
    },
    small: {
      label: "Quick one · not hunted yet",
      about: (game) => `You haven't tried hunting this game yet. A quick one (up to ${HUNT_QUICK} achievements): ${size(game)}.`,
      tag: "fresh",
    },
    past: {
      label: "Blast from the past",
      about: (game) => `You started hunting this one a while ago (last unlock ${format.ago(game.lastUnlock)}): time to pick it back up?`,
      tag: "past",
    },
  };
  const HUNT_ORDER = ["big", "small", "past"];
  // (Only the wheel's: a game never played, picked by its "Not played yet" choice.)
  HUNT_KINDS.unplayed = {
    label: "Not played yet",
    about: (game) => `In the library and never played: ${size(game)}.`,
    tag: "unplayed",
  };
  HUNT_KINDS.started = { label: "Started", about: (game) => `Started, not finished: ${size(game)}.`, tag: "unplayed" };
  HUNT_KINDS.close = { label: "Close to perfect", about: (game) => `Nearly there: ${size(game)}.`, tag: "unplayed" };
  HUNT_KINDS.pick = { label: "The wheel's pick", about: (game) => `The wheel picked it and you accepted: ${size(game)}.`, tag: "unplayed" };

  /** "120 achievements, 15 h played" (play time only when there is some). */
  const size = (game) =>
    `${counted(game.total, "achievement")}${game.playtime ? `, ${format.playtime(game.playtime)} played` : ""}`;

  /** `count` items picked at random from `items`, none twice. */
  function pickRandom(items, count) {
    const left = [...items];
    const chosen = [];
    while (chosen.length < count && left.length) chosen.push(left.splice(Math.floor(Math.random() * left.length), 1)[0]);
    return chosen;
  }

  /**
   * The pools the three cards are drawn from (appid → game), all without endless lists and as good as
   * unobtainable achievements (HUNT_MOST, HUNT_RAREST):
   *   big    not started, more than HUNT_QUICK achievements
   *   small  not started, up to HUNT_QUICK
   *   past   started, unfinished, last unlock PAST_AFTER days ago or more (any started one if none is)
   */
  function huntPools(summaries) {
    const sensible = summaries.filter((game) => game.loaded && game.total && !game.perfect && game.total <= HUNT_MOST
      && !missingOf(game).some((item) => item.percent != null && item.percent < HUNT_RAREST));
    const fresh = sensible.filter((game) => !game.unlocked);
    const started = sensible.filter((game) => game.unlocked);
    const before = Date.now() / 1000 - PAST_AFTER * DAY;
    const old = started.filter((game) => game.lastUnlock && game.lastUnlock < before);
    const byId = (games) => new Map(games.map((game) => [game.appid, game]));
    return { big: byId(fresh.filter((game) => game.total > HUNT_QUICK)), small: byId(fresh.filter((game) => game.total <= HUNT_QUICK)),
      past: byId(old.length ? old : started) };
  }

  // Today's picks, so they're the same on every load until tomorrow (or Shuffle): { day, picks: { steamid: { kind: appid } } }.
  const HUNT_KEY = "cheevio.huntPicks";
  const huntPicks = () => {
    const kept = memory.get(HUNT_KEY);
    return kept?.day === new Date().toDateString() && kept.picks ? kept.picks : {};
  };

  /**
   * "Hunt next", in a small grid under "Closest to perfect": one card of each kind in HUNT_KINDS,
   * picked at random from its pool, for the day (huntPicks). The picks stay put while more games load (unless
   * one no longer fits its kind); "Shuffle" draws new ones, avoiding those on screen when it can.
   */
  function makeHuntSection() {
    const section = make("section", "hunt");
    let pools = { big: new Map(), small: new Map(), past: new Map() };
    const steamid = player.profile?.steamid ?? "";
    let picked = { ...huntPicks()[steamid] };   // kind → appid on screen
    let wish = null;        // a wishlist deal from Dealium (setWish), shown after the others
    let games = [];         // the summaries, as loaded so far (for the wheel)
    let rendered = false;   // (drawn only once there are summaries)
    const wheel = makeHuntWheel(() => games, () => draw());

    const shuffle = make("button", "button button--small", "Shuffle");
    shuffle.type = "button";
    shuffle.addEventListener("click", () => {
      const avoid = new Set(Object.values(picked));
      picked = {};
      fill(avoid);
      fill(new Set());      // a kind with no other games: allow the same one again
      draw();
    });

    /** Give every kind without a pick a random game from its pool, skipping `avoid` and games already shown. */
    function fill(avoid) {
      for (const kind of HUNT_ORDER) {
        if (picked[kind]) continue;
        const taken = new Set([...avoid, ...Object.values(picked)]);
        const [appid] = pickRandom([...pools[kind].keys()].filter((id) => !taken.has(id)), 1);
        if (appid) picked[kind] = appid;
      }
      memory.set(HUNT_KEY, { day: new Date().toDateString(), picks: { ...huntPicks(), [steamid]: picked } });
    }

    function draw() {
      if (!rendered) return;
      const kinds = HUNT_ORDER.filter((kind) => picked[kind]);
      const pick = wheel.pinned();   // the wheel's accepted pick, pinned above the cards
      // Nothing to hunt in the library: still the wheel (the store and friends' games), once the library's all in.
      const nothing = !kinds.length && !wish && !pick;
      const loaded = player.checked >= (player.profile?.games?.length ?? 0);
      if (nothing && !loaded) return section.replaceChildren();
      shuffle.hidden = HUNT_ORDER.every((kind) => pools[kind].size <= 1);
      const head = make("div", "games-head");
      const actions = make("div", "hunt-actions");
      actions.append(wheel.toggle, shuffle);
      head.append(make("h2", "section-title", "Hunt next"), actions);
      const list = make("ol", `hunt-list${wish ? " hunt-list--wish" : ""}`);
      for (const kind of kinds) list.appendChild(makeHuntCard(pools[kind].get(picked[kind]), kind));
      if (wish) list.appendChild(wish.none ? makeWishNone(wish) : makeWishCard(wish));
      const note = make("p", "hunt-note", `Quick: up to ${HUNT_QUICK} achievements. Big: ${HUNT_QUICK + 1} to ${HUNT_MOST}. New picks every day.`);
      // (The wheel stays put, not taken out and back: that would cut a spin short.)
      for (const child of [...section.children]) if (child !== wheel.panel) child.remove();
      if (wheel.panel.parentNode !== section) section.append(wheel.panel);
      const empty = make("p", "hunt-note", "Nothing in this library to hunt right now. Spin the wheel for something new.");
      wheel.panel.before(head, ...(pick ? [pick] : []), ...(kinds.length ? [note] : []), ...(list.children.length ? [list] : nothing ? [empty] : []));
    }
    redrawHunt = () => { if (section.isConnected) draw(); };

    function render(summaries) {
      rendered = true;
      games = summaries;
      pools = huntPools(summaries);
      // Keep the picks that still fit their kind (sizes shift a little as games load), fill the rest.
      for (const kind of HUNT_ORDER) if (!pools[kind].has(picked[kind])) delete picked[kind];
      fill(new Set());
      draw();
    }

    /** Show a wishlist deal as the last card. */
    function setWish(deal) {
      wish = deal;
      draw();
    }

    return { section, render, setWish };
  }

  /** "12 achievements left · 85%": the number in mint, the words in grey, the percentage in the progress bar's green. */
  function makeHuntLeft(left, completion) {
    const line = make("span", "hunt-left");
    line.append(make("span", "hunt-left-count", format.number(left)), ` ${left === 1 ? "achievement" : "achievements"} left · `,
      make("span", "hunt-left-percent", format.completion(completion)));
    return line;
  }

  /** A compact card that opens the game: icon, name, achievements left, progress. */
  function makeHuntCard(game, kind) {
    const item = make("li");
    const card = makeNavLink("hunt-card", { u: player.input, app: game.appid });
    const head = make("span", "hunt-head");
    head.appendChild(makeImage("hunt-icon", game.icon));
    const text = make("span", "hunt-text");
    const title = make("span", "hunt-title");
    const info = HUNT_KINDS[kind];
    const tag = make("span", `hunt-tag hunt-tag--${info.tag}`, info.label);
    tag.title = info.about(game);
    const name = make("span", "hunt-name", game.name);
    name.title = game.name;   // a long name is cut short with "…"
    title.append(name, tag);
    text.append(title, makeHuntLeft(game.total - game.unlocked, game.completion));
    head.appendChild(text);
    card.append(head, makeProgressBar(game.completion));
    item.appendChild(card);
    return item;
  }

  // --- Hunt next: the wheel ---------------------------------------------------------------------------

  /**
   * Where the wheel's games come from, each a choice in its popup: [id, label, what the legend says].
   *   unplayed  in the library, never played, with achievements (sensible ones, as huntPools)
   *   started   in the library, started and not finished
   *   close     in the library, WHEEL_CLOSE % done or more, not finished
   *   wishlist  on the Steam wishlist and on sale on Dealium (wishlistDeal's list)
   *   store     games with achievements from the Steam store, at random (/store-games), not owned
   *   friends   games a friend on Cheevio has unlocked something in, not owned (/friend-games)
   * Up to WHEEL_MOST_SOURCES at once: more would crowd the wheel. The chosen ones take the wheel's three tones in
   * this order (dark, middle, light), so the slices stay easy to tell apart.
   */
  const WHEEL_SOURCES = [
    ["unplayed", "Not played yet", "Never played"],
    ["started", "Started, not finished", "Started"],
    ["close", "Close to perfect", "Close to perfect"],
    ["wishlist", "Wishlist on sale", "Wishlist on sale"],
    ["store", "From the Steam store", "Steam store"],
    ["friends", "Friends' games you don't own", "Friends' games"],
  ];
  const WHEEL_DEFAULT = ["unplayed", "store"];
  const WHEEL_MOST_SOURCES = 3;
  const WHEEL_KEY = "cheevio.wheelSources";   // the choices (synced: SYNC_SETTINGS)
  // { sound, hardcore, most (the most achievements; 0: any), easy } (synced: SYNC_SETTINGS)
  const WHEEL_PREFS_KEY = "cheevio.wheelPrefs";
  const WHEEL_SKIP_KEY = "cheevio.wheelSkip";   // [appid]: "Never show this" (synced: SYNC_SETTINGS)
  const WHEEL_SKIP_MAX = 300;
  // This browser's, per profile: { steamid: { accepted, history: [...], spins: { day, count } } } (see wheelData).
  const WHEEL_DATA_KEY = "cheevio.wheelData";
  const WHEEL_DATA_PROFILES = 20;
  const WHEEL_HISTORY = 10;   // spins remembered per profile
  const WHEEL_TAKEN = 30;     // accepted picks remembered per profile (the wheel's cheevos: checkWheelFeats)
  const WHEEL_EACH = 5;       // games from each chosen source…
  const WHEEL_ALONE = 10;     // …or this many when only one is chosen
  const WHEEL_TURNS = 6;      // whole turns before it settles
  const WHEEL_SECONDS = 5;
  const WHEEL_CLOSE = 80;     // "Close to perfect": this % done or more
  const WHEEL_EASY = 30;      // "Easy only": a typical achievement still to get is unlocked by this % of players or more
  const WHEEL_HARDCORE_SPINS = 2;   // Hardcore: the day's spin and one re-spin
  const WHEEL_GAMBLER = 6;    // spins in a row without accepting (5 re-spins): Gambler
  const WHEEL_MOST_CHOICES = [[0, "Any number of achievements"], [30, "Up to 30 achievements"], [50, "Up to 50 achievements"], [100, "Up to 100 achievements"]];
  const friendGamesOf = new Map();   // steamid → the promise of its friends' games, asked once per visit
  let storeGamesAsked = null;        // the promise of the store's games, asked once per visit

  const wheelPrefs = () => ({ sound: false, hardcore: false, most: 0, easy: false, ...memory.get(WHEEL_PREFS_KEY, {}) });
  const wheelSkips = () => new Set((memory.get(WHEEL_SKIP_KEY, []) ?? []).map(Number));

  /** One profile's wheel data in this browser: { accepted: { source, game, at } | null, history: [{ source, game, at, accepted? }], spins }. */
  function wheelData(steamid) {
    const all = memory.get(WHEEL_DATA_KEY, {}) ?? {};
    return { accepted: null, history: [], spins: { day: "", count: 0 }, ...all[steamid] };
  }
  function saveWheelData(steamid, data) {
    const all = { ...memory.get(WHEEL_DATA_KEY, {}), [steamid]: { ...data, touched: Date.now() } };
    const kept = Object.entries(all).sort(([, a], [, b]) => (b.touched ?? 0) - (a.touched ?? 0)).slice(0, WHEEL_DATA_PROFILES);
    memory.set(WHEEL_DATA_KEY, Object.fromEntries(kept));
    if (steamid === memory.get(ACCOUNT_STEAM_KEY)) syncSoon();   // (the linked profile's follows the account: localWheel)
  }

  /** The library's games worth a spin: with achievements, not endless, nothing as good as unobtainable (as huntPools). */
  const wheelSensible = (game) => game.loaded && game.total && !game.perfect && game.total <= HUNT_MOST
    && !missingOf(game).some((item) => item.percent != null && item.percent < HUNT_RAREST);
  const WHEEL_PICKERS = {
    unplayed: (games) => games.filter((game) => wheelSensible(game) && !game.playtime && !game.unlocked),
    started: (games) => games.filter((game) => wheelSensible(game) && game.unlocked),
    close: (games) => games.filter((game) => wheelSensible(game) && game.completion >= WHEEL_CLOSE),
  };

  /** How easy what's left of a game is: the middle global % of its locked achievements (null: not known). */
  function leftEase(game) {
    const percents = missingOf(game).map((item) => item.percent).filter(Number.isFinite).sort((a, b) => a - b);
    if (!percents.length) return null;
    const middle = percents.length >> 1;
    return percents.length % 2 ? percents[middle] : (percents[middle - 1] + percents[middle]) / 2;
  }

  /** The wheel's sounds (WebAudio, made here): a tick as a slice passes the pointer, a chime on the pick. */
  let wheelAudio = null;
  function wheelSound(kind) {
    try {
      wheelAudio ??= new (window.AudioContext || window.webkitAudioContext)();
      if (wheelAudio.state === "suspended") wheelAudio.resume();
      const now = wheelAudio.currentTime;
      const notes = kind === "tick" ? [[1500, 0, 0.035, 0.05]] : [[880, 0, 0.6, 0.14], [1320, 0.11, 0.7, 0.12], [1760, 0.22, 0.9, 0.1]];
      for (const [frequency, at, length, volume] of notes) {
        const tone = wheelAudio.createOscillator();
        const gain = wheelAudio.createGain();
        tone.type = kind === "tick" ? "triangle" : "sine";
        tone.frequency.value = frequency;
        gain.gain.setValueAtTime(0.0001, now + at);
        gain.gain.exponentialRampToValueAtTime(volume, now + at + 0.005);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + at + length);
        tone.connect(gain).connect(wheelAudio.destination);
        tone.start(now + at);
        tone.stop(now + at + length + 0.02);
      }
    } catch { /* no sound in this browser */ }
  }

  /**
   * "Spin the wheel" in Hunt next, a popup: games from the chosen sources (WHEEL_SOURCES), taken in turn round the
   * wheel, filtered (WHEEL_PREFS_KEY, WHEEL_SKIP_KEY), and a spin that picks one. The pick can be accepted (then
   * pinned on Hunt next: pinned()), shared, or never shown again; the last spins are listed with how each went.
   * `getGames`: the library's summaries as loaded so far; `redraw`: draws Hunt next again (a pick accepted or dropped).
   */
  function makeHuntWheel(getGames, redraw) {
    const toggle = make("button", "button button--small hunt-wheel-toggle", "Spin the wheel");
    toggle.type = "button";
    toggle.setAttribute("aria-haspopup", "dialog");
    // A popup (kept in the section while closed, so the wheel and its games stay as they were for the next open).
    const panel = make("dialog", "hunt-wheel-dialog");
    panel.setAttribute("aria-labelledby", "hunt-wheel-title");
    const title = make("h2", "hunt-wheel-title", "Spin the wheel");
    title.id = "hunt-wheel-title";
    const shut = make("button", "account-dialog-close hunt-wheel-close", "×");
    shut.type = "button";
    shut.setAttribute("aria-label", "Close");
    shut.addEventListener("click", () => panel.close());
    // A click on the dimmed page around it closes it too (not one that started inside, e.g. selecting text).
    let downOutside = false;
    panel.addEventListener("pointerdown", (event) => { downOutside = event.target === panel; });
    panel.addEventListener("click", (event) => { if (event.target === panel && downOutside) panel.close(); });
    // Space spins (unless a control has the focus: there it does what it always does).
    panel.addEventListener("keydown", (event) => {
      if (event.key !== " " || event.target.closest("button, a, input, select, summary, label")) return;
      event.preventDefault();
      spinIt();
    });
    const body = make("div", "hunt-wheel");
    const profile = player.profile;
    const steamid = profile?.steamid ?? "";
    const own = Boolean(steamid) && steamid === myProfile()?.steamid;
    const whose = own ? "your" : `${profile?.name ?? "their"}'s`;
    // Verified: signed in to Cheevio, with this Steam profile linked to the account. Only then can a pick be accepted and pinned.
    const verified = () => Boolean(steamid) && api.signedIn() && memory.get(ACCOUNT_STEAM_KEY) === steamid;

    const kept = memory.get(WHEEL_KEY);
    const known = (id) => WHEEL_SOURCES.some(([source]) => source === id);
    const chosen = new Set(Array.isArray(kept) && kept.some(known) ? kept.filter(known).slice(0, WHEEL_MOST_SOURCES) : WHEEL_DEFAULT);
    const answers = { friends: null, store: null, wishlist: null };   // what the helper said (false: failed)
    let slices = [];          // [{ source, game, tone }]
    let turned = 0;           // the disc's rotation now (degrees)
    let spinning = false;
    let run = 0;              // spins in a row without accepting, since the popup opened (Gambler)
    let picked = null;        // the last pick: { source, game, hardcore }
    let pending = false;      // games came in while a spin or its pick was on: they join on the next spin (or New games)

    // Sound on or off: a small button by the title.
    const sound = make("button", "hunt-wheel-sound");
    sound.type = "button";
    const drawSound = () => {
      const on = wheelPrefs().sound;
      sound.setAttribute("aria-pressed", String(on));
      sound.setAttribute("aria-label", on ? "Sound on" : "Sound off");
      sound.title = on ? "Sound on: click to mute" : "Sound off: click for ticks and a chime";
      sound.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" '
        + 'stroke-linecap="round" stroke-linejoin="round"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/>'
        + (on ? '<path d="M15.5 9a4.5 4.5 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11"/>' : '<path d="M16 9.5l5 5M21 9.5l-5 5"/>') + "</svg>";
    };
    sound.addEventListener("click", () => {
      setSetting(WHEEL_PREFS_KEY, { ...wheelPrefs(), sound: !wheelPrefs().sound });
      drawSound();
      if (wheelPrefs().sound) wheelSound("tick");
    });
    drawSound();

    // The choices: one checkbox each (at least one stays chosen, at most WHEEL_MOST_SOURCES).
    const sources = make("fieldset", "hunt-wheel-sources");
    sources.appendChild(make("legend", "hunt-wheel-sources-title", `On the wheel · up to ${WHEEL_MOST_SOURCES}`));
    const boxes = new Map(WHEEL_SOURCES.map(([id, label]) => {
      const choice = make("label", `hunt-wheel-source hunt-wheel-source--${id}`);
      const box = make("input");
      box.type = "checkbox";
      box.checked = chosen.has(id);
      box.addEventListener("change", () => {
        if (box.checked) chosen.add(id); else chosen.delete(id);
        setSetting(WHEEL_KEY, WHEEL_SOURCES.map(([source]) => source).filter((source) => chosen.has(source)));
        lockBoxes();
        ask();
        if (!spinning) fill();
      });
      choice.append(box, make("span", "hunt-wheel-swatch"), label);
      sources.appendChild(choice);
      return [id, box];
    }));
    /** The last chosen source can't be unchosen, and none can be added past WHEEL_MOST_SOURCES; each chosen one shows its tone. */
    function lockBoxes() {
      const ids = chosenIds();
      for (const [id, box] of boxes) {
        box.disabled = spinning || (box.checked ? chosen.size === 1 : chosen.size >= WHEEL_MOST_SOURCES);
        const swatch = box.parentElement.querySelector(".hunt-wheel-swatch");
        swatch.className = `hunt-wheel-swatch${box.checked ? ` hunt-wheel-swatch--tone-${ids.indexOf(id) + 1}` : ""}`;
      }
    }
    const chosenIds = () => WHEEL_SOURCES.map(([id]) => id).filter((id) => chosen.has(id));

    // Filters: the most achievements, easy only, and Hardcore (WHEEL_HARDCORE_SPINS a day).
    const filters = make("div", "hunt-wheel-filters");
    const most = make("select", "hunt-wheel-most");
    most.setAttribute("aria-label", "The most achievements");
    for (const [value, label] of WHEEL_MOST_CHOICES) {
      const option = make("option", null, label);
      option.value = String(value);
      most.appendChild(option);
    }
    most.value = String(wheelPrefs().most);
    most.addEventListener("change", () => { setSetting(WHEEL_PREFS_KEY, { ...wheelPrefs(), most: Number(most.value) }); if (!spinning) fill(); });
    const flag = (key, label, about) => {
      const choice = make("label", "hunt-wheel-source hunt-wheel-flag");
      const box = make("input");
      box.type = "checkbox";
      box.checked = Boolean(wheelPrefs()[key]);
      box.addEventListener("change", () => { setSetting(WHEEL_PREFS_KEY, { ...wheelPrefs(), [key]: box.checked }); if (!spinning) fill(); });
      choice.title = about;
      choice.append(box, label);
      return choice;
    };
    filters.append(most, flag("easy", "Easy only", `Only games whose achievements still to get are easy: a typical one unlocked by ${WHEEL_EASY}% of players or more.`),
      flag("hardcore", "Hardcore", `One spin a day and one re-spin (${WHEEL_HARDCORE_SPINS} a day, per profile). The wheel has spoken.`));

    const disc = make("div", "hunt-wheel-disc");
    const stage = make("div", "hunt-wheel-stage");
    stage.append(disc, make("span", "hunt-wheel-pointer"));
    stage.setAttribute("aria-hidden", "true");
    const legend = make("ul", "hunt-wheel-legend");
    const note = make("p", "hunt-wheel-note");
    const spin = make("button", "button hunt-wheel-spin", "Spin");
    spin.type = "button";
    const again = make("button", "button button--small", "New games");
    again.type = "button";
    const hint = make("span", "hunt-wheel-hint");
    hint.append(make("kbd", null, "Space"), " to spin");
    const buttons = make("div", "hunt-wheel-buttons");
    buttons.append(spin, again, hint);
    const result = make("div", "hunt-wheel-result");
    result.setAttribute("role", "status");
    const history = make("details", "hunt-wheel-history");
    const side = make("div", "hunt-wheel-side");
    side.append(sources, filters, legend, buttons, note, result, history);
    body.append(stage, side);
    const head = make("div", "hunt-wheel-head");
    head.append(title, sound);
    panel.append(shut, head, body);
    // Opening the game the wheel picked: the popup closes as the page moves on.
    result.addEventListener("click", (event) => { if (event.target.closest("a")) panel.close(); });
    lockBoxes();

    toggle.addEventListener("click", () => {
      if (panel.open) return;
      run = 0;
      ask();
      if (!slices.length || pending) fill();
      drawHistory();
      drawSpinState();
      panel.showModal();
      spin.focus();
    });
    again.addEventListener("click", () => { if (!spinning) fill(); });
    spin.addEventListener("click", spinIt);

    /** Ask for the chosen sources that come from the helper or Dealium (once a visit each), then fill the wheel again. */
    function ask() {
      // (Not while the wheel turns or shows its pick: filling now would leave them out, or wipe the pick.)
      const settle = (source) => (answer) => {
        answers[source] = answer ?? false;
        if (!chosen.has(source)) return;
        if (!spinning && !result.childElementCount) return fill();
        pending = true;
        note.replaceChildren(make("span", "hunt-wheel-note-line", "More games are in: they join the wheel on the next spin."));
      };
      if (chosen.has("store") && answers.store === null) {
        storeGamesAsked ??= api.storeGames().catch(() => null);
        storeGamesAsked.then(settle("store"));
      }
      if (chosen.has("friends") && answers.friends === null && steamid) {
        if (!friendGamesOf.has(steamid)) friendGamesOf.set(steamid, api.friendGames(steamid).catch(() => null));
        friendGamesOf.get(steamid).then(settle("friends"));
      }
      if (chosen.has("wishlist") && answers.wishlist === null && profile) {
        wishlistDeal(profile).then((deal) => settle("wishlist")(deal ? { games: wishLists.get(steamid) ?? [], deal } : null));
      }
    }

    /** A source's games before the filters: [{ source, game }], or null while it's still being asked. */
    function candidates(source) {
      const owned = new Set((profile?.games ?? []).map((game) => game.appid));
      if (WHEEL_PICKERS[source]) return WHEEL_PICKERS[source](getGames()).map((game) => ({ source, game }));
      if (!answers[source]) return answers[source] === false ? [] : null;
      const games = source === "store" ? answers.store : answers[source].games;
      return games.filter((game) => !owned.has(game.appid)).map((game) => ({ source, game }));
    }

    /** The filters: never shown, the most achievements, easy only (each where it's known; see filterNote). */
    function passes({ source, game }) {
      const prefs = wheelPrefs();
      if (wheelSkips().has(Number(game.appid))) return false;
      const total = WHEEL_PICKERS[source] || source === "friends" ? game.total : source === "wishlist" ? game.achievements : null;
      if (prefs.most && total != null && total > prefs.most) return false;
      if (prefs.easy) {
        const easy = WHEEL_PICKERS[source] ? leftEase(game) : source === "wishlist" ? game.median : null;
        if (easy != null && easy < WHEEL_EASY) return false;
      }
      return true;
    }

    /** Pick new games for the wheel and draw it. */
    function fill() {
      pending = false;
      const ids = chosenIds();
      const each = ids.length === 1 ? WHEEL_ALONE : WHEEL_EACH;
      const used = new Set();   // (a game in two sources, e.g. started and close to perfect: once)
      const lists = {};
      for (const id of ids) {
        const all = candidates(id);
        lists[id] = all === null ? null : all.filter(passes);
      }
      const picks = {};
      for (const id of ids) {
        picks[id] = pickRandom((lists[id] ?? []).filter((item) => !used.has(item.game.appid)), each);
        for (const item of picks[id]) used.add(item.game.appid);
      }
      // A source short of games: the others fill its places (when they can).
      let short = ids.length * each - ids.reduce((sum, id) => sum + picks[id].length, 0);
      for (const id of ids) {
        if (short <= 0) break;
        const more = pickRandom((lists[id] ?? []).filter((item) => !used.has(item.game.appid)), short);
        for (const item of more) used.add(item.game.appid);
        picks[id].push(...more);
        short -= more.length;
      }
      // In turn round the wheel, so no source bunches up; each source in its tone (its place among the chosen).
      slices = [];
      for (let i = 0; i < Math.max(0, ...ids.map((id) => picks[id].length)); i++) {
        ids.forEach((id, index) => { if (picks[id][i]) slices.push({ ...picks[id][i], tone: index + 1 }); });
      }
      result.replaceChildren();
      drawWheel();
      drawLegend();
      drawSpinState();
      const lines = [...ids.map((id) => sourceNote(id, lists[id], each)), filterNote(ids)].filter(Boolean);
      note.replaceChildren(...lines.map((text) => make("span", "hunt-wheel-note-line", text)));
    }

    /** Why a source has fewer games than it should (nothing when it has enough). */
    function sourceNote(source, list, each) {
      if (list === null) {
        return { store: "Picking games from the Steam store…", wishlist: `Checking ${whose} wishlist for sales…` }[source] ?? `Looking through ${whose} friends' games…`;
      }
      if (list.length >= each) return "";
      const filtered = wheelPrefs().most || wheelPrefs().easy || wheelSkips().size ? " (with these filters)" : "";
      const only = (what) => (list.length ? `Only ${counted(list.length, "game")} ${what}${filtered}.` : `No games ${what}${filtered}.`);
      switch (source) {
        case "unplayed": return only("with achievements never played");
        case "started": return only("started and not finished");
        case "close": return only(`${WHEEL_CLOSE}% done or more and not finished`);
        case "wishlist": return answers.wishlist === false ? "Couldn't check the wishlist on Dealium just now." : only(`on ${whose} wishlist on sale right now`);
        case "store": return answers.store === false ? "Couldn't reach the Steam store just now." : list.length ? "" : only("from the store");
      }
      const friends = answers.friends;
      if (friends === false) return "Couldn't look through the friends' games just now.";
      if (friends.private) return `${own ? "Your" : `${profile.name}'s`} Steam friends list is private, so there are no friends' games.`;
      if (!friends.friends) return `None of ${whose} Steam friends are on Cheevio yet, so there are no friends' games.`;
      return only(`from friends that ${own ? "you don't" : "they don't"} own`);
    }

    /** What the filters can't see: store games' achievement counts and rarity, friends' games' rarity. */
    function filterNote(ids) {
      const prefs = wheelPrefs();
      const blind = [];
      if (ids.includes("store") && (prefs.most || prefs.easy)) blind.push("store games");
      if (ids.includes("friends") && prefs.easy) blind.push("friends' games (for Easy only)");
      return blind.length ? `Not filtered: ${blind.join(" and ")}, as their achievements aren't known here.` : "";
    }

    function drawLegend() {
      legend.replaceChildren();
      chosenIds().forEach((id, index) => {
        const count = slices.filter((slice) => slice.source === id).length;
        if (!count) return;
        const item = make("li", "hunt-wheel-key");
        item.append(make("span", `hunt-wheel-swatch hunt-wheel-swatch--tone-${index + 1}`), `${WHEEL_SOURCES.find(([source]) => source === id)[2]} · ${count}`);
        legend.appendChild(item);
      });
      lockBoxes();
    }

    /** The disc: one slice per game, its name along the slice. */
    function drawWheel() {
      const ns = "http://www.w3.org/2000/svg";
      const svg = document.createElementNS(ns, "svg");
      svg.setAttribute("viewBox", "-100 -100 200 200");
      const count = slices.length;
      const step = 360 / Math.max(count, 1);
      const point = (deg, r) => {
        const rad = (deg - 90) * Math.PI / 180;
        return `${(Math.cos(rad) * r).toFixed(2)} ${(Math.sin(rad) * r).toFixed(2)}`;
      };
      if (!count) {
        const empty = document.createElementNS(ns, "circle");
        empty.setAttribute("r", "96");
        empty.setAttribute("class", "hunt-wheel-slice hunt-wheel-slice--empty");
        svg.appendChild(empty);
      }
      slices.forEach((slice, index) => {
        const from = index * step, to = from + step;
        const path = document.createElementNS(ns, count === 1 ? "circle" : "path");
        if (count === 1) path.setAttribute("r", "96");
        else path.setAttribute("d", `M 0 0 L ${point(from, 96)} A 96 96 0 ${step > 180 ? 1 : 0} 1 ${point(to, 96)} Z`);
        path.setAttribute("class", `hunt-wheel-slice hunt-wheel-slice--tone-${slice.tone}`);
        path.dataset.slice = String(index);
        svg.appendChild(path);
        // The name: from near the rim towards the middle, read from the outside in (dark on the light tone).
        const label = document.createElementNS(ns, "text");
        label.setAttribute("class", `hunt-wheel-label${slice.tone === 3 ? " hunt-wheel-label--dark" : ""}`);
        label.setAttribute("transform", `rotate(${from + step / 2 - 90}) translate(88 0)`);
        label.setAttribute("text-anchor", "end");
        label.setAttribute("dominant-baseline", "central");
        const name = slice.game.name ?? "";
        label.textContent = name.length > 17 ? `${name.slice(0, 16).trimEnd()}…` : name;
        label.dataset.slice = String(index);
        svg.appendChild(label);
      });
      const hub = document.createElementNS(ns, "circle");
      hub.setAttribute("r", "14");
      hub.setAttribute("class", "hunt-wheel-hub");
      svg.appendChild(hub);
      disc.replaceChildren(svg);
    }

    /** Spins left today: Infinity, or under Hardcore what's left of WHEEL_HARDCORE_SPINS. */
    function spinsLeft() {
      if (!wheelPrefs().hardcore) return Infinity;
      const { spins } = wheelData(steamid);
      return Math.max(0, WHEEL_HARDCORE_SPINS - (spins.day === new Date().toDateString() ? spins.count : 0));
    }

    /** The Spin button: its words and whether it can be pressed (Hardcore's count included). */
    function drawSpinState() {
      const left = spinsLeft();
      spin.disabled = spinning || slices.length < 2 || left === 0;
      spin.textContent = left === 0 ? "No spins left today" : picked ? "Spin again" : "Spin";
      spin.title = Number.isFinite(left) ? `Hardcore: ${left === 0 ? "the wheel has spoken. Come back tomorrow." : `${counted(left, "spin")} left today.`}` : "";
      again.disabled = spinning;
    }

    /** The winning slice lit up (and pulsing), the rest dimmed; null: none (a spin under way). */
    function markWinner(index) {
      const svg = disc.querySelector("svg");
      svg?.classList.toggle("has-winner", index != null);
      for (const part of svg?.querySelectorAll("[data-slice]") ?? []) part.classList.toggle("is-winner", Number(part.dataset.slice) === index);
    }

    /** Spin: the winner is drawn first, then the disc turns to bring it under the pointer (at the top). */
    function spinIt() {
      if (spinning) return;
      if (pending && spinsLeft() > 0) fill();   // (the games that came in since)
      if (slices.length < 2 || spinsLeft() === 0) return;
      const hardcore = Boolean(wheelPrefs().hardcore);   // (what this spin was: switching Hardcore on later doesn't make it one)
      spinning = true;
      result.replaceChildren();
      markWinner(null);
      lockBoxes();
      drawSpinState();
      const step = 360 / slices.length;
      const winner = Math.floor(Math.random() * slices.length);
      const jitter = (Math.random() - 0.5) * step * 0.7;   // not always dead centre
      const target = (360 - (winner * step + step / 2) + jitter + 360) % 360;
      const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
      turned += (still ? 0 : WHEEL_TURNS * 360) + ((target - (turned % 360)) + 360) % 360;
      disc.style.transitionDuration = still ? "0.3s" : `${WHEEL_SECONDS}s`;
      disc.style.transform = `rotate(${turned}deg)`;
      // Counted now: this profile's Hardcore spins today (only those), and yours (Wheel of Fortune, Spin Doctor, Gambler).
      if (hardcore) {
        const data = wheelData(steamid);
        const today = new Date().toDateString();
        data.spins = { day: today, count: (data.spins.day === today ? data.spins.count : 0) + 1 };
        saveWheelData(steamid, data);
      }
      const state = siteState();
      state.wheelSpins = (state.wheelSpins || 0) + 1;
      memory.set(SITE_KEY, state);
      unlockSite("wheel-of-fortune");
      if (state.wheelSpins >= 25) unlockSite("spin-doctor");
      if (++run >= WHEEL_GAMBLER) unlockSite("gambler");
      if (wheelPrefs().sound) {
        const fresh = siteState();   // (read again: the unlocks above saved theirs)
        fresh.wheelSoundSpins = (fresh.wheelSoundSpins || 0) + 1;   // DJ
        memory.set(SITE_KEY, fresh);
        if (fresh.wheelSoundSpins >= 10) unlockSite("dj");
      }
      // Sound: a tick each time a slice passes the pointer (read off the turning disc), a chime on the pick.
      if (wheelPrefs().sound && !still) {
        let last = null;
        const follow = () => {
          if (!spinning) return;
          try {
            const matrix = new DOMMatrixReadOnly(getComputedStyle(disc).transform);
            const angle = (Math.atan2(matrix.b, matrix.a) * 180 / Math.PI + 360) % 360;
            const under = Math.floor(((360 - angle) % 360) / step);
            if (last !== null && under !== last) wheelSound("tick");
            last = under;
          } catch { return; }
          requestAnimationFrame(follow);
        };
        requestAnimationFrame(follow);
      }
      let done = false;
      // Only the disc's own turn: the slices' fades (the last winner's dimming going) end long before it, and bubble up.
      const turnedOver = (event) => { if (event.target === disc && event.propertyName === "transform") land(); };
      const land = () => {
        if (done) return;
        done = true;
        disc.removeEventListener("transitionend", turnedOver);
        spinning = false;
        picked = { ...slices[winner], hardcore };
        lockBoxes();
        drawSpinState();
        markWinner(winner);
        if (wheelPrefs().sound) wheelSound("chime");
        // Remembered: the last WHEEL_HISTORY spins of this profile.
        const after = wheelData(steamid);
        after.history = [{ source: picked.source, game: wheelSnapshot(picked.game), at: Math.floor(Date.now() / 1000) }, ...after.history].slice(0, WHEEL_HISTORY);
        saveWheelData(steamid, after);
        showResult(picked);
        drawHistory();
      };
      disc.addEventListener("transitionend", turnedOver);
      setTimeout(land, (still ? 0.3 : WHEEL_SECONDS) * 1000 + 300);   // (in case transitionend never comes)
    }

    /** The pick: a heading, its card popping in with a glow, confetti (none with reduced motion), and what to do with it. */
    function showResult(slice) {
      const list = make("ol", "hunt-list hunt-wheel-picked");
      list.appendChild(wheelCard(slice.source, slice.game, getGames()));
      const reveal = make("div", "hunt-wheel-reveal");
      reveal.append(make("p", "hunt-wheel-says", "The wheel picked"), list, makeResultActions(slice));
      if (!matchMedia("(prefers-reduced-motion: reduce)").matches) reveal.appendChild(makeWheelBurst());
      result.replaceChildren(reveal);
    }

    /** Accept the challenge (pinned on Hunt next), Share, Never show this. */
    function makeResultActions(slice) {
      const actions = make("div", "hunt-wheel-actions");
      const accepted = wheelData(steamid).accepted;
      const isAccepted = accepted && accepted.game.appid === slice.game.appid;
      const accept = make("button", "button button--primary hunt-wheel-accept", isAccepted ? "Accepted ✓" : "Accept the challenge");
      accept.type = "button";
      accept.disabled = isAccepted;
      accept.title = "Pins this game at the top of Hunt next until it's perfect, or until you accept another.";
      accept.addEventListener("click", () => {
        const data = wheelData(steamid);
        const at = Math.floor(Date.now() / 1000);
        const hardcore = Boolean(slice.hardcore);   // (spun under Hardcore, not just Hardcore on now)
        data.accepted = { source: slice.source, game: wheelSnapshot(slice.game), at, hardcore };
        data.acceptedAt = at;
        if (data.history[0]?.game.appid === slice.game.appid) data.history[0].accepted = true;
        // Every pick accepted (not only the pinned one): what the wheel's cheevos are checked against (checkWheelFeats).
        data.taken = [{ source: slice.source, appid: slice.game.appid, at, hardcore }, ...(data.taken ?? [])].slice(0, WHEEL_TAKEN);
        saveWheelData(steamid, data);
        if (slice.source === "wishlist") unlockSite("window-shopping");
        run = 0;
        accept.textContent = "Accepted ✓";
        accept.disabled = true;
        drawHistory();
        redraw();
      });
      const shareIt = make("button", "button button--small", "Share");
      shareIt.type = "button";
      shareIt.addEventListener("click", () => {
        share.show(wheelShareCard(profile, slice, getGames(), slices.length));
        unlockSite("show-off");
      });
      const skip = make("button", "button button--small hunt-wheel-skip", "Never show this");
      skip.type = "button";
      skip.title = "Leaves this game off the wheel from now on (on every device you're signed in on).";
      skip.addEventListener("click", () => {
        const skips = wheelSkips();
        const appid = Number(slice.game.appid);
        if (skips.has(appid)) skips.delete(appid); else skips.add(appid);
        setSetting(WHEEL_SKIP_KEY, [...skips].slice(-WHEEL_SKIP_MAX));
        skip.textContent = skips.has(appid) ? "Hidden from the wheel · Undo" : "Never show this";
        drawHistory();
      });
      // Accepting (and the pin on Hunt next) only on a verified profile: your Cheevio account with this Steam profile linked.
      if (verified()) actions.append(accept);
      actions.append(shareIt, skip);
      if (!verified() && own) {
        const why = make("p", "hunt-wheel-verify");
        const link = make("a", null, api.signedIn() ? "Link this Steam profile" : "Sign in and link this Steam profile");
        link.href = "?account";
        why.append(link, " to accept picks: they're pinned on Hunt next until you perfect them.");
        actions.appendChild(why);
      }
      return actions;
    }

    /** The last spins, each with how it went since: perfected, started, not started, not owned. */
    function drawHistory() {
      const { history: spins } = wheelData(steamid);
      const skips = wheelSkips();
      history.hidden = !spins.length && !skips.size;
      const summary = make("summary", null, `Last spins · ${spins.length}`);
      const list = make("ol", "hunt-wheel-spins");
      const games = new Map(getGames().map((game) => [game.appid, game]));
      for (const entry of spins) {
        const item = make("li", "hunt-wheel-spin-row");
        const game = games.get(entry.game.appid);
        const status = !game ? make("span", "hunt-wheel-spin-status", "Not owned")
          : game.perfect ? make("span", "hunt-wheel-spin-status is-perfect", game.lastUnlock > entry.at ? `Perfected ${format.date(game.lastUnlock)}` : "Perfect")
            : game.unlocked ? make("span", "hunt-wheel-spin-status is-started", `Started · ${format.completion(game.completion)}`)
              : make("span", "hunt-wheel-spin-status", "Not started");
        const name = make("span", "hunt-wheel-spin-name", entry.game.name);
        name.title = entry.game.name;
        const when = make("span", "hunt-wheel-spin-when", `Spun ${format.date(entry.at)}${entry.accepted ? " · accepted" : ""}`);
        item.append(name, when, status);
        list.appendChild(item);
      }
      const parts = [summary, spins.length ? list : make("p", "hunt-wheel-note", "No spins yet.")];
      if (skips.size) {
        const clear = make("button", "hunt-wheel-unskip", `${counted(skips.size, "game")} never shown · Show them again`);
        clear.type = "button";
        clear.addEventListener("click", () => {
          setSetting(WHEEL_SKIP_KEY, []);
          drawHistory();
          if (!spinning) fill();
        });
        parts.push(clear);
      }
      const open = history.open;
      history.replaceChildren(...parts);
      history.open = open;
    }

    /**
     * The wheel's cheevos for accepted picks (`data.taken`, and the pinned one), checked as the library loads:
     *   Fate Accepted, Last Mile, Iron Will  perfected since accepting: any pick, a "Close to perfect" one, one under Hardcore
     *   Peer Pressure                        a friend's game, now in the library
     *   Blind Date                           a store game, with an unlock since accepting
     */
    function checkWheelFeats(data) {
      const games = new Map(getGames().map((game) => [game.appid, game]));
      const owned = new Set((profile?.games ?? []).map((game) => game.appid));
      const picks = [...(data.taken ?? [])];
      if (data.accepted) picks.push({ source: data.accepted.source, appid: data.accepted.game.appid, at: data.accepted.at, hardcore: data.accepted.hardcore });
      for (const pick of picks) {
        const game = games.get(pick.appid);
        if (game?.perfect && game.lastUnlock >= pick.at) {
          unlockSite("fate-accepted");
          if (pick.source === "close") unlockSite("last-mile");
          if (pick.hardcore) unlockSite("iron-will");
        }
        if (pick.source === "friends" && owned.has(pick.appid)) unlockSite("peer-pressure");
        if (pick.source === "store" && game?.unlocked && game.lastUnlock >= pick.at) unlockSite("blind-date");
      }
    }

    /**
     * The accepted pick, pinned at the top of Hunt next: "The wheel's pick", since when, its card and "Drop".
     * Only on a verified profile (verified()). Done when it's perfect: then it's let go. null: none.
     */
    function pinned() {
      if (!verified()) return null;
      const data = wheelData(steamid);
      checkWheelFeats(data);
      if (!data.accepted) return null;
      const { source, game: kept, at } = data.accepted;
      const game = getGames().find((item) => item.appid === kept.appid);
      if (game?.perfect) {
        data.accepted = null;
        data.acceptedAt = Math.floor(Date.now() / 1000);
        saveWheelData(steamid, data);
        return null;
      }
      const box = make("div", "hunt-pick");
      const top = make("div", "hunt-pick-head");
      const days = Math.max(1, Math.ceil((Date.now() / 1000 - at) / 86400));
      top.append(make("span", "hunt-pick-label", "The wheel's pick"), make("span", "hunt-pick-when", `Day ${days} · accepted ${format.date(at)}`));
      const drop = make("button", "hunt-pick-drop", "Drop");
      drop.type = "button";
      drop.title = "Unpin it: the wheel's pick no longer";
      drop.addEventListener("click", () => {
        const now = wheelData(steamid);
        now.accepted = null;
        now.acceptedAt = Math.floor(Date.now() / 1000);
        saveWheelData(steamid, now);
        redraw();
      });
      top.appendChild(drop);
      const list = make("ol", "hunt-list hunt-pick-list");
      list.appendChild(game ? makeHuntCard(game, "pick") : wheelCard(source, kept, getGames()));
      box.append(top, list);
      return box;
    }

    return { toggle, panel, pinned };
  }

  /** What's kept of a wheel game (history, the accepted pick): enough to show its card again. */
  function wheelSnapshot(game) {
    const keep = ["appid", "name", "title", "image", "header", "icon", "total", "price", "discount", "eur", "achievements", "median", "endsAt", "steamid"];
    const out = Object.fromEntries(keep.filter((key) => game[key] != null).map((key) => [key, game[key]]));
    if (game.friends) out.friends = game.friends.slice(0, 3);
    return out;
  }

  /** A wheel game's card, by where it came from (a library game as it is now, when it's in `games`). */
  function wheelCard(source, game, games) {
    const mine = games.find((item) => item.appid === game.appid);
    if (WHEEL_PICKERS[source]) return makeHuntCard(mine ?? game, source);
    if (source === "wishlist") return makeWishCard(game);
    if (source === "store") return makeStoreGameCard(game);
    return makeFriendGameCard(game);
  }

  /**
   * The share image of a pick: the player, a few numbers, and the game as its highlight. Its achievements when
   * they're known; for a store game (the store doesn't say how many) the games on the wheel and its price.
   */
  function wheelShareCard(profile, slice, games, onWheel) {
    const game = games.find((item) => item.appid === slice.game.appid) ?? slice.game;
    const label = WHEEL_SOURCES.find(([id]) => id === slice.source)?.[1] ?? "";
    const total = game.total ?? game.achievements ?? null;
    const spins = siteState().wheelSpins || 0;
    const subtitle = [label, total ? counted(total, "achievement") : "", game.unlocked ? `${format.completion(game.completion)} done` : ""].filter(Boolean).join(" · ");
    const cents = Number.isFinite(game.price) ? game.price : Number.isFinite(game.eur) ? Math.round(game.eur * 100) : null;
    const price = cents == null ? null : cents === 0 ? "Free" : `€${(cents / 100).toFixed(2)}`;
    const numbers = total
      ? [[format.number(total), "Achievements"], [format.number(game.unlocked ? total - game.unlocked : total), "Left to unlock"]]
      : [[format.number(onWheel), "Games on the wheel"], ...(price ? [[price, "Price now"]] : [])];
    return {
      ...playerCard(profile),
      kicker: "Spun the Cheevio wheel",
      stats: [...numbers, [format.number(spins), spins === 1 ? "Wheel spin" : "Wheel spins"]],
      highlight: { label: "The wheel chose", title: game.name ?? game.title ?? "", subtitle, value: "", image: game.icon || game.header || game.image || headerImage(game.appid) },
      filename: `cheevio-wheel-${String(game.name ?? "pick").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}.png`,
    };
  }

  const BURST_COLOURS = ["#ff4d6d", "#ff758f", "#ff8fa3", "#ffb3c1", "#ffccd5", "#c9184a"];
  const BURST_PIECES = 18;

  /**
   * Confetti for the wheel's pick: pieces flying out from the card in the wheel's pinks, then gone. Only up and
   * to the sides (a fan of 200°), so none falls past the popup's bottom and makes it scroll.
   */
  function makeWheelBurst() {
    const burst = make("span", "hunt-wheel-burst");
    burst.setAttribute("aria-hidden", "true");
    for (let i = 0; i < BURST_PIECES; i++) {
      const piece = make("span", "hunt-wheel-piece");
      piece.style.setProperty("--angle", `${(i / (BURST_PIECES - 1)) * 200 - 100 + (Math.random() - 0.5) * 8}deg`);
      piece.style.setProperty("--distance", `${3.5 + Math.random() * 3.5}rem`);
      piece.style.setProperty("--spin", `${Math.round(Math.random() * 540 - 270)}deg`);
      piece.style.background = BURST_COLOURS[i % BURST_COLOURS.length];
      piece.style.animationDelay = `${(Math.random() * 0.12).toFixed(2)}s`;
      burst.appendChild(piece);
    }
    setTimeout(() => burst.remove(), 1600);   // (after the pieces have faded)
    return burst;
  }

  /** A store game on the wheel: opens it (not owned: every achievement, to size it up), with its price. */
  function makeStoreGameCard(game) {
    const item = make("li");
    const card = makeNavLink("hunt-card hunt-card--store", { u: player.input, app: game.appid });
    const head = make("span", "hunt-head");
    head.appendChild(makeImage("hunt-icon hunt-icon--wide", game.image || headerImage(game.appid)));
    const text = make("span", "hunt-text");
    const title = make("span", "hunt-title");
    const tag = make("span", "hunt-tag hunt-tag--store", "Steam store");
    tag.title = "Not in this library: a game with achievements from the Steam store, picked at random. Opens its achievements, to size it up before buying.";
    const name = make("span", "hunt-name", game.name);
    name.title = game.name;
    title.append(name, tag);
    const line = make("span", "hunt-left");
    const price = game.price == null ? "" : game.price === 0 ? "Free" : `€${(game.price / 100).toFixed(2)}`;
    line.append(price ? make("span", "hunt-price", price) : "Not for sale right now", game.discount ? ` −${game.discount}%` : "", " · has achievements");
    text.append(title, line);
    head.appendChild(text);
    card.appendChild(head);
    item.appendChild(card);
    return item;
  }

  /** A friend's game on the wheel: opens it (not owned: every achievement, to size it up), with who hunted it. */
  function makeFriendGameCard(game) {
    const item = make("li");
    const card = makeNavLink("hunt-card hunt-card--friend", { u: player.input, app: game.appid });
    const head = make("span", "hunt-head");
    head.appendChild(makeImage("hunt-icon hunt-icon--wide", game.header || headerImage(game.appid)));
    const text = make("span", "hunt-text");
    const title = make("span", "hunt-title");
    const tag = make("span", "hunt-tag hunt-tag--friend", "Friend's game");
    tag.title = "Not in this library: a friend on Cheevio has hunted it. Opens its achievements, to size it up before buying.";
    const name = make("span", "hunt-name", game.name);
    name.title = game.name;
    title.append(name, tag);
    const best = [...game.friends].sort((a, b) => b.got - a.got)[0];
    const line = make("span", "hunt-left");
    const faces = make("span", "hunt-friend-faces");
    for (const friend of game.friends.slice(0, 3)) faces.appendChild(makeImage("hunt-friend-face", friend.avatar, ""));
    const others = game.friends.length - 1;
    line.append(faces, `${best.name}: `, make("span", "hunt-left-count", `${format.number(best.got)}/${format.number(game.total)}`),
      best.got >= game.total ? " · perfect" : "", others ? ` · +${others} ${others === 1 ? "friend" : "friends"}` : "");
    line.title = game.friends.map((friend) => `${friend.name}: ${friend.got}/${game.total}`).join("\n");
    text.append(title, line);
    head.appendChild(text);
    card.append(head, makeProgressBar(Math.round(best.got / game.total * 1000) / 10));
    item.appendChild(card);
    return item;
  }

  /** A row in "Rarest" or "Recent": the game's icon, achievement and game name, rarity, date. */
  function makeMiniAchievement(item, showWhen) {
    const row = make("li");
    const link = makeNavLink("mini", { u: player.input, app: item.game.appid });
    link.appendChild(makeFramedPicture("mini-icon", item.game.appid, item, item.game.icon));
    const text = make("span", "mini-text");
    text.append(make("span", "mini-name", item.name), make("span", "mini-game", item.game.name));
    link.appendChild(text);
    const side = make("span", "mini-side");
    side.appendChild(makeRarity(item.percent));
    if (showWhen && item.time) {
      const when = make("span", "mini-when", format.ago(item.time));
      when.title = format.date(item.time);
      side.appendChild(when);
    }
    link.appendChild(side);
    row.appendChild(link);
    return row;
  }

  // --- Player: the games list ---------------------------------------------------------------------

  const FILTERS = [
    ["all", "All"],
    ["perfect", "Perfect"],
    // Perfect games (the base set done, as Steam counts them) with extra sets still to finish.
    ["sets", "Missing sets"],
    ["progress", "In progress"],
    ["none", "Not started"],
  ];
  const SORTS = [
    ["completion", "Completion"],
    ["recent", "Recently unlocked"],
    ["played", "Recently played"],
    ["playtime", "Play time"],
    ["efficiency", "Time per achievement"],
    ["achievements", "Most achievements"],
    ["points", "Points left"],
    ["name", "Name"],
  ];
  const SORTERS = {
    completion: (a, b) => b.completion - a.completion || b.unlocked - a.unlocked,
    recent: (a, b) => b.lastUnlock - a.lastUnlock,
    played: (a, b) => b.lastPlayed - a.lastPlayed,
    playtime: (a, b) => b.playtime - a.playtime,
    efficiency: (a, b) => (a.minutesPer ?? Infinity) - (b.minutesPer ?? Infinity),   // quickest first, unplayed last
    achievements: (a, b) => b.total - a.total,
    points: (a, b) => pointsLeft(b).left - pointsLeft(a).left,   // the most to gain first, finished ones last
    name: (a, b) => a.name.localeCompare(b.name),
  };

  /** The Hunt Score still to gain in a game by finishing it: { left, bonus } (bonus: the bonuses in it). Kept per achievement list. */
  const pointsLeftOf = new WeakMap();
  function pointsLeft(game) {
    const list = player.progress.get(game.appid);
    if (!list?.length) return { left: 0, bonus: 0 };
    if (!pointsLeftOf.has(list)) {
      const { possible, total, bonus, most } = score.game(list);
      pointsLeftOf.set(list, { left: most - total, bonus: most - possible - bonus });
    }
    return pointsLeftOf.get(list);
  }

  const GAMES_PAGE = 100;   // games list rows shown at first, and added by "Show more"
  // How far "Show more" went on each profile's list this visit (steamid → rows), so Back from a game finds its row again.
  const gamesShown = new Map();

  function makeGamesSection() {
    const settings = { filter: "all", sort: "completion", ...memory.get(LIST_KEY, {}), search: "" };
    if (!SORTERS[settings.sort]) settings.sort = "completion";
    if (!FILTERS.some(([id]) => id === settings.filter)) settings.filter = "all";
    let latest = [];

    const section = make("section", "games");
    const head = make("div", "games-head");
    const title = make("h2", "section-title", "Games");
    const controls = make("div", "games-controls");

    const filterGroup = make("div", "segmented");
    filterGroup.setAttribute("role", "group");
    filterGroup.setAttribute("aria-label", "Show");
    const filterButtons = FILTERS.map(([id, label]) => {
      const button = make("button", "segmented-button", label);
      button.type = "button";
      button.dataset.filter = id;
      button.addEventListener("click", () => { settings.filter = id; limit = GAMES_PAGE; save(); render(latest); });
      filterGroup.appendChild(button);
      return button;
    });

    const search = make("input", "games-search");
    search.type = "search";
    search.placeholder = "Find a game";
    search.setAttribute("aria-label", "Find a game");
    search.addEventListener("input", () => { settings.search = search.value.trim().toLowerCase(); limit = GAMES_PAGE; render(latest); });

    const sort = make("select", "games-sort");
    sort.setAttribute("aria-label", "Sort by");
    for (const [id, label] of SORTS) {
      const option = make("option", "", label);
      option.value = id;
      sort.appendChild(option);
    }
    sort.value = settings.sort;
    sort.addEventListener("change", () => { settings.sort = sort.value; limit = GAMES_PAGE; save(); render(latest); });

    controls.append(filterGroup, search, sort);
    head.append(title, controls);
    const list = make("ol", "game-list");
    const empty = make("p", "games-empty");
    // Big libraries: the first GAMES_PAGE rows, then more on request (thousands of rows at once is slow).
    const shownKey = player.profile?.steamid ?? player.input;
    let limit = gamesShown.get(shownKey) ?? GAMES_PAGE;
    const more = make("button", "button games-more");
    more.type = "button";
    more.addEventListener("click", () => { limit += GAMES_PAGE; render(latest); });
    section.append(head, list, more, empty);   // a new filter, sort or search starts from GAMES_PAGE again

    function save() {
      setSetting(LIST_KEY, { filter: settings.filter, sort: settings.sort });
    }

    function render(summaries) {
      latest = summaries;
      const games = summaries.filter((game) => game.loaded && game.total);
      // Only games with achievements are listed: said so when that's fewer than the header's count.
      const without = summaries.filter((game) => game.loaded && !game.total).length;
      title.textContent = without ? "Games with achievements" : "Games";
      title.title = without ? `${counted(games.length, "game")} of ${format.number(summaries.length)} have achievements; ${counted(without, "game")} without any aren't listed.` : "";
      // The filters' numbers are of the games the search matches.
      const matches = settings.search ? games.filter((game) => game.name.toLowerCase().includes(settings.search)) : games;
      const missesSets = (game) => game.perfect && game.unlocked < game.total;
      const counts = {
        all: matches.length,
        perfect: matches.filter((game) => game.perfect).length,
        sets: matches.filter(missesSets).length,
        progress: matches.filter((game) => game.unlocked && !game.perfect).length,
        none: matches.filter((game) => !game.unlocked).length,
      };
      for (const button of filterButtons) {
        const id = button.dataset.filter;
        button.setAttribute("aria-pressed", String(id === settings.filter));
        button.textContent = `${FILTERS.find(([key]) => key === id)[1]} ${format.number(counts[id])}`;
        // Only when some game has extra sets left (or while it's the one picked).
        if (id === "sets") button.hidden = !games.some(missesSets) && settings.filter !== "sets";
      }

      const shown = matches
        .filter((game) => settings.filter === "all"
          || (settings.filter === "perfect" && game.perfect)
          || (settings.filter === "sets" && missesSets(game))
          || (settings.filter === "progress" && game.unlocked && !game.perfect)
          || (settings.filter === "none" && !game.unlocked))
        .sort((a, b) => SORTERS[settings.sort](a, b) || a.name.localeCompare(b.name));

      gamesShown.set(shownKey, limit);
      list.replaceChildren(...shown.slice(0, limit).map(makeGameRow));
      const hidden = shown.length - limit;
      more.hidden = hidden <= 0;
      more.textContent = `Show ${format.number(Math.min(GAMES_PAGE, hidden))} more (${format.number(hidden)} left)`;
      empty.textContent = shown.length ? "" : games.length ? "No games match." : "";
    }

    /** Show one filter (e.g. "perfect") and scroll the list into view. */
    function showFilter(id) {
      settings.filter = id;
      limit = GAMES_PAGE;
      save();
      render(latest);
      const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      section.scrollIntoView({ behavior: smooth ? "smooth" : "auto", block: "start" });
    }

    return { section, render, showFilter };
  }

  /** The gold star in front of a perfect game's name (every achievement unlocked). */
  function makePerfectStar() {
    const star = make("span", "perfect-star", "★");
    star.title = "Perfect game: every achievement unlocked";
    star.setAttribute("aria-label", "Perfect game");
    return star;
  }

  function makeGameRow(game) {
    const row = make("li");
    const state = game.perfect ? " game-row--perfect" : game.unlocked ? " game-row--progress" : "";
    const link = makeNavLink(`game-row${state}`, { u: player.input, app: game.appid });
    link.appendChild(makeImage("game-row-icon", game.icon));
    const main = make("span", "game-row-main");
    const top = make("span", "game-row-top");
    const name = make("span", "game-row-name");
    if (game.perfect) name.appendChild(makePerfectStar());
    name.append(game.name);
    top.append(name);
    const { left, bonus } = pointsLeft(game);
    if (left) {
      const points = make("span", "game-row-points", `${format.number(left)} pts left`);
      points.title = `${format.number(left)} more Hunt Score points if ${game.unlocked ? `the ${format.number(game.total - game.unlocked)} left are` : "everything's"} unlocked`
        + `, ${format.number(bonus)} of them ${game.perfect ? "for finishing the extra sets" : "bonus"}`;
      top.append(points);
    }
    // A perfect or in-progress game: the date of its last unlock (for a perfect one, when it was
    // completed), before the play time.
    const lastDate = game.unlocked && game.lastUnlock;
    if (game.playtime || lastDate) {
      const time = make("span", "game-row-playtime");
      if (lastDate) {
        const perfect = game.perfect;
        const when = make("span", perfect ? "game-row-perfected" : "game-row-last", `${perfect ? "perfected" : "last unlock"} ${format.date(game.lastUnlock)}`);
        when.title = `Last achievement unlocked ${format.date(game.lastUnlock)} (${format.ago(game.lastUnlock)})`;
        time.append(when);
        if (game.playtime) time.append(" · ");
      }
      if (game.playtime) {
        time.append(`${format.playtime(game.playtime)} played`);
        if (game.minutesPer) {
          const per = format.perAchievement(game.minutesPer);   // "2.3 h", "<1 min"
          time.append(` · ${per.startsWith("<") ? "" : "~"}${per}/achievement`);
          time.title = `${format.playtime(game.playtime)} played: about ${per} for each achievement unlocked`;
        }
      }
      top.append(time);
    }
    main.append(top, makeProgressBar(game.completion, "", game.perfect));
    const side = make("span", "game-row-side");
    side.append(
      make("span", "game-row-percent", format.completion(game.completion)),
      make("span", "game-row-count", `${format.number(game.unlocked)} / ${format.number(game.total)}`),
    );
    link.append(main, side);
    row.appendChild(link);
    return row;
  }

  // --- One game ---------------------------------------------------------------------------------------

  const GAME_SORTS = [
    ["missing", "Missing first"],   // the default: what's left, the easiest first (the most players have it), then what you have
    ["unlocked", "Unlocked first"],
    ["rarest", "Rarest first"],
    ["common", "Most common first"],
  ];
  // [id, label, icon]: the icon is drawn in the button's text colour.
  const filterIcon = (body) => `<svg class="segmented-button-icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" `
    + `stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
  const GAME_FILTERS = [
    ["all", "All", filterIcon('<rect x="4" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5"/>'
      + '<rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5"/>')],
    ["unlocked", "Unlocked", filterIcon('<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 7.6-1.7"/>')],
    ["locked", "Locked", filterIcon('<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>')],
    ["hidden", "Hidden", filterIcon('<path d="M3 3l18 18"/><path d="M10.6 6.1A10 10 0 0 1 12 6c5 0 8.5 4 9.5 6a12.6 12.6 0 0 1-2.9 3.6"/>'
      + '<path d="M6.6 7.6A12.4 12.4 0 0 0 2.5 12c1 2 4.5 6 9.5 6a9.7 9.7 0 0 0 4.4-1"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>')],
  ];

  async function showGame(input, appid) {
    countSite("games", appid, "detective", 25);
    const turn = routeTurn;
    app.replaceChildren(makeLoading());

    let profile;
    try {
      profile = await loadPlayer(input);
    } catch (error) {
      if (turn !== routeTurn) return;   // moved on meanwhile
      showProfileError(error, input);
      return;
    }
    const owned = profile.games.find((item) => item.appid === appid);
    if (!owned) return showUnownedGame(profile, appid);
    const game = owned;
    setTitle(`${game.name} · ${profile.name}`);
    noteRecentGame(input, profile, appid, game.name);
    // Time Traveller: one of your own games, last played 5 or more years ago.
    if (myProfile()?.steamid === profile.steamid && game.lastPlayed > 0 && Date.now() / 1000 - game.lastPlayed >= 5 * 365 * 86400) unlockSite("time-traveller");

    // This game first, even when the background load hasn't reached it yet.
    const [mine, info] = await Promise.all([
      player.progress.has(appid)
        ? player.progress.get(appid)
        // (Not in the answer: it failed or was held back, not "no achievements": "Couldn't load", and nothing kept.)
        : api.progress(profile.steamid, [appid], { played: [game.lastPlayed], playtime: [game.playtime] }).then(({ games }) => games[0]?.achievements ?? null).catch(() => null),
      gameList(appid).catch(() => ({ achievements: [] })),
    ]);
    const schema = info.achievements;
    if (Number(new URLSearchParams(location.search).get("app")) !== appid) return;   // moved on meanwhile
    if (mine && !player.progress.has(appid)) player.progress.set(appid, mine);

    if (!mine) {
      app.replaceChildren(makeBack(), makeMessage("Couldn't load this game", "Steam did not answer. Try again in a minute."));
      return;
    }

    const icons = new Map(schema.map((item) => [item.id, item]));
    const achievements = mine.map((item) => ({ ...item, ...pick(icons.get(item.id)), description: describe(item, icons.get(item.id)) }));
    const summary = summarize(game);
    app.replaceChildren(makeBack(), makeGameHeader(profile, summary), makeAchievementsSection(achievements));
    showFastest(appid);
    showLinkedAchievement();
  }

  /** Opened from a link to one achievement (&ach=<its id>, see makeAchievementLink): scrolled to it, and lit up for a moment. */
  function showLinkedAchievement() {
    const wanted = new URLSearchParams(location.search).get("ach");
    const row = wanted && [...app.querySelectorAll(".achievement")].find((item) => item.dataset.id === wanted);
    if (!row) return;
    row.classList.add("achievement--linked");
    row.scrollIntoView({ block: "center" });
  }

  /** "Fastest hunters" under a game's achievements: who finished it first (the helper's /fastest).
   *  Hidden when nobody Cheevio has seen finish it has. */
  function showFastest(appid) {
    const section = make("section", "fastest");
    section.hidden = true;
    app.appendChild(section);
    api.fastest(appid).then(({ players }) => {
      if (!players?.length || !section.isConnected) return;
      section.appendChild(make("h2", "section-title", "Fastest hunters"));
      const list = make("ol", "fastest-list");
      for (const [index, person] of players.entries()) {
        const row = make("li", "fastest-row");
        const link = makeNavLink("fastest-person", { u: person.steamid });
        if (person.avatar) {
          const avatar = make("img", "fastest-avatar");
          avatar.src = person.avatar;
          avatar.alt = "";
          avatar.loading = "lazy";
          link.appendChild(avatar);
        }
        link.appendChild(make("span", "fastest-name", person.name || "Hunter"));
        row.append(make("span", "fastest-place", `${index + 1}.`), link, make("span", "fastest-when", format.date(person.at)));
        row.title = `${person.name || "Hunter"} finished this game ${format.ago(person.at)}`;
        list.appendChild(row);
      }
      section.appendChild(list);
      section.hidden = false;
    }).catch(() => section.remove());
  }

  /** The chain link at the end of an achievement's row: copies a link that opens this game at it. */
  function makeAchievementLink(item) {
    const button = makeCopyLink(() => `${location.origin}${location.pathname}?${new URLSearchParams({ u: player.input,
      app: new URLSearchParams(location.search).get("app"), ach: item.id })}`, "Copy link", "Copy a link to this achievement");
    button.className = "achievement-link";
    button.querySelector("span").classList.add("achievement-link-text");
    button.querySelector("span").setAttribute("role", "status");
    return button;
  }

  /**
   * A game the player doesn't own (e.g. opened from Dealium): its name and every achievement, all
   * locked, with how many players have each, so it can be sized up before buying.
   */
  async function showUnownedGame(profile, appid) {
    const turn = routeTurn;
    let info;
    try {
      info = await gameList(appid);
    } catch (error) {
      if (turn === routeTurn) app.replaceChildren(makeBack(), makeMessage("Couldn't load this game", error.message));
      return;
    }
    if (Number(new URLSearchParams(location.search).get("app")) !== appid) return;   // moved on meanwhile
    const name = info.name || `App ${appid}`;
    setTitle(`${name} · ${profile.name}`);
    noteRecentGame(player.input, profile, appid, name);
    const achievements = info.achievements.map((item) => ({
      ...item, achieved: false, time: 0, percent: item.percent ?? undefined,
    }));
    const header = makeGameHeader(profile, { appid, name, total: 0, unlocked: 0, completion: 0, playtime: 0 }, {
      note: achievements.length
        ? `Not in ${profile.name || "this player"}'s Steam library · ${counted(achievements.length, "achievement")}`
        : `Not in ${profile.name || "this player"}'s Steam library · no achievements`,
    });
    app.replaceChildren(makeBack(), header, makeAchievementsSection(achievements));
    showFastest(appid);
    showLinkedAchievement();
  }

  /** A game opened: first among the recent ones (on the home page, and on your other devices). */
  function noteRecentGame(input, profile, appid, name) {
    const item = { appid, name: String(name ?? ""), input, owner: profile.name || "", at: Math.floor(Date.now() / 1000) };
    const rest = memory.get(RECENT_GAMES_KEY, []).filter((other) => other && recentGameKey(other) !== recentGameKey(item));
    memory.set(RECENT_GAMES_KEY, [item, ...rest].slice(0, RECENT_GAMES_MAX));
    syncSoon();
  }

  const pick = (schemaItem) => schemaItem
    ? { icon: schemaItem.icon, iconGray: schemaItem.iconGray, hidden: schemaItem.hidden }
    : { icon: "", iconGray: "", hidden: false };
  // (A hidden one's description: the player's own list leaves it out, the game's list has it.)
  const describe = (item, schemaItem) => item.description || schemaItem?.description || "";

  function makeBack() {
    const back = makeNavLink("back", { u: player.input });
    back.textContent = `← ${player.profile?.name || "Back"}`;
    return back;
  }

  /**
   * Roughly what share of the game's players have as many achievements as this player (`unlocked`),
   * from Steam's global unlock rates: players mostly unlock the common ones first, so about as many
   * players have `unlocked` or more as have the unlocked-th most common achievement. (Steam counts
   * everyone who owns the game, so the share is of owners.) Null when it can't be told.
   */
  function shareWithAsMany(list, unlocked) {
    if (!list?.length || !unlocked) return null;
    const rates = list.map((item) => item.percent).filter(Number.isFinite).sort((a, b) => b - a);
    if (rates.length < list.length * 0.8) return null;   // too many rates unknown to say
    return rates[Math.min(unlocked, rates.length) - 1];
  }

  /** "~11% of owners got this far" under a game's numbers; null when it can't be told. */
  function makeGameRank(list, unlocked, total) {
    const share = shareWithAsMany(list, unlocked);
    if (share == null) return null;
    const line = make("p", "game-rank");
    line.append(make("strong", "", `~${format.percent(Math.max(share, 0.1)).replace("<", "")}`),
      unlocked >= total ? " of owners have every achievement" : " of owners got this far");
    line.title = unlocked >= total
      ? `About ${format.percent(share)} of the game's owners have every achievement, going by Steam's rarest one.`
      : `An estimate from Steam's global unlock rates: about ${format.percent(share)} of the game's owners have unlocked ${format.number(unlocked)} or more achievements. Not a ranking.`;
    return line;
  }

  function makeGameHeader(profile, game, { note = "" } = {}) {
    const header = make("header", "game");
    header.appendChild(makeArt("game-art", game.appid));
    const info = make("div", "game-info");
    const name = make("h1", "game-name");
    if (game.perfect) name.appendChild(makePerfectStar());
    name.append(game.name);
    info.appendChild(name);

    if (game.total) {
      const numbers = make("p", "game-numbers");
      numbers.append(
        make("strong", game.perfect ? "game-perfect" : "", format.completion(game.completion)),
        ` · ${format.number(game.unlocked)} of ${counted(game.total, "achievement")}`,
      );
      if (game.playtime) numbers.append(` · ${format.playtime(game.playtime)} played`);
      const points = score.game(player.progress.get(game.appid));
      const pointsLine = make("p", "game-points");
      pointsLine.append(make("strong", "", `${format.number(points.total)} pts`),
        ` of ${format.number(points.most)} possible`);
      if (points.bonus) pointsLine.append(make("span", "game-points-bonus", ` · incl. +${format.number(points.bonus)} ${
        !points.setBonus ? "perfect bonus" : !points.perfectBonus ? "set bonus" : "perfect and set bonus"}`));
      pointsLine.title = `Hunt Score points from this game. ${SCORE_RULES}`;
      info.append(numbers, makeProgressBar(game.completion, "bar--big", game.perfect), pointsLine);
      const rank = makeGameRank(player.progress.get(game.appid), game.unlocked, game.total);
      if (rank) info.appendChild(rank);
    } else {
      info.appendChild(make("p", "game-numbers", note || "This game has no achievements."));
    }

    const links = make("p", "game-links");
    links.append(makeButtonLink("Steam store ↗", `https://store.steampowered.com/app/${game.appid}/`));
    // Not for a game outside the library (`note`): there's no such page on the profile.
    if (!note) links.append(makeButtonLink("On Steam profile ↗", `https://steamcommunity.com/profiles/${profile.steamid}/stats/${game.appid}/achievements/`));
    links.append(makeButtonLink("Deals on Dealium ↗", `https://dealium.sylent.eu/game.html?app=${game.appid}`));
    // A certificate for a perfected game: a shareable image of the completion.
    if (game.perfect && !note) {
      const cert = make("button", "button button--small game-cert-button", "Certificate");
      cert.type = "button";
      cert.style.borderColor = "var(--perfect)";
      cert.style.color = "var(--perfect)";
      cert.title = "A certificate of completion for this game, as an image";
      cert.addEventListener("click", () => {
        const points = score.game(player.progress.get(game.appid));
        const lastUnlock = Math.max(0, ...(player.progress.get(game.appid) ?? []).map((a) => Number(a.time) || 0));
        share.certificate({
          name: profile.name || "Steam player",
          avatar: profile.avatar,
          game: game.name,
          achievements: format.number(game.unlocked),
          total: format.number(game.total),
          open: game.unlocked < game.total,   // (perfect, with DLC still to do)
          playtime: game.playtime ? format.playtime(game.playtime) : "—",
          score: format.number(points.total),
          date: lastUnlock ? format.date(lastUnlock) : format.date(Math.floor(Date.now() / 1000)),
          filename: `cheevio-certificate-${game.appid}-${new Date().toISOString().slice(0, 10)}.png`,
        });
      });
      links.appendChild(cert);
    }
    info.appendChild(links);
    header.appendChild(info);
    return header;
  }

  function makeAchievementsSection(achievements) {
    // How many comments each achievement has, on its button from the start (worker/social.js: ach-counts).
    const commentsApp = Number(new URLSearchParams(location.search).get("app")) || 0;
    achCounts = { appid: commentsApp, counts: {} };
    if (commentsApp && api.enabled) {
      const mine = achCounts;
      api.account("ach-counts", { appid: commentsApp }).then((answer) => {
        mine.counts = answer.counts ?? {};
        if (mine === achCounts) for (const button of document.querySelectorAll(".ach-comment-btn")) showAchCount(button);
      }).catch(() => {});
    }
    const section = make("section", "achievements");
    if (!achievements.length) return section;
    let sortBy = memory.get(GAME_SORT_KEY, "missing");
    if (!GAME_SORTS.some(([id]) => id === sortBy)) sortBy = "missing";

    // Show (all, unlocked, locked, hidden), a search over names and descriptions, and the sort, as on
    // the games list. A filter with nothing in it isn't offered (a game not owned has nothing unlocked).
    let show = "all";
    let query = "";
    const counts = {
      all: achievements.length,
      unlocked: achievements.filter((item) => item.achieved).length,
      locked: achievements.filter((item) => !item.achieved).length,
      hidden: achievements.filter((item) => item.hidden).length,
    };
    const shows = { all: () => true, unlocked: (item) => item.achieved, locked: (item) => !item.achieved, hidden: (item) => item.hidden };

    const head = make("div", "games-head");
    const title = make("h2", "section-title");
    const controls = make("div", "games-controls");
    const group = make("div", "segmented");
    group.setAttribute("role", "group");
    group.setAttribute("aria-label", "Show");
    const showButtons = GAME_FILTERS.filter(([id]) => id === "all" || counts[id]).map(([id, label, icon]) => {
      const button = make("button", "segmented-button");
      button.innerHTML = icon;
      button.append(`${label} ${format.number(counts[id])}`);
      button.type = "button";
      button.addEventListener("click", () => { show = id; render(); });
      group.appendChild(button);
      return [id, button];
    });
    if (showButtons.length > 2) controls.appendChild(group);   // "All" and one other would show the same list

    const search = make("input", "games-search");
    search.type = "search";
    search.placeholder = "Find an achievement";
    search.setAttribute("aria-label", "Find an achievement");
    search.addEventListener("input", () => { query = search.value.trim().toLowerCase(); render(); });

    const sort = make("select", "games-sort");
    sort.setAttribute("aria-label", "Sort");
    for (const [id, label] of GAME_SORTS) {
      const option = make("option", "", label);
      option.value = id;
      sort.appendChild(option);
    }
    sort.value = sortBy;
    sort.addEventListener("change", () => { sortBy = sort.value; setSetting(GAME_SORT_KEY, sortBy); render(); });
    controls.append(search, sort);
    head.append(title, controls);

    const legend = make("p", "legend");
    for (const tier of RARITIES) {
      const item = make("span", `legend-item rarity--${tier.id}`, tier.label);
      item.title = Number.isFinite(tier.max) ? `${tier.max}% of players or fewer` : "More than 25% of players";
      legend.appendChild(item);
    }

    const list = make("ol", "achievement-list");
    const empty = make("p", "games-empty");
    section.append(head, legend, list, empty);

    const byPercent = (a, b) => (b.percent ?? -1) - (a.percent ?? -1);
    function render() {
      for (const [id, button] of showButtons) button.setAttribute("aria-pressed", String(id === show));
      const sorted = achievements.filter((item) => shows[show](item)
        && (!query || `${item.name} ${isSecret(item) ? "" : item.description ?? ""}`.toLowerCase().includes(query)));
      title.textContent = sorted.length === achievements.length
        ? `Achievements (${format.number(achievements.length)})`
        : `Achievements (${format.number(sorted.length)} of ${format.number(achievements.length)})`;
      empty.textContent = sorted.length ? "" : "No achievements match.";
      if (sortBy === "rarest") sorted.sort((a, b) => -byPercent(a, b));
      else if (sortBy === "common") sorted.sort(byPercent);
      else if (sortBy === "missing") sorted.sort((a, b) => (a.achieved - b.achieved) || (a.achieved ? b.time - a.time : byPercent(a, b)));
      else {
        sorted.sort((a, b) => (b.achieved - a.achieved)
          || (a.achieved ? b.time - a.time : byPercent(a, b)));
      }
      list.replaceChildren(...sorted.map((item) => makeAchievementRow(item)));
    }
    render();
    return section;
  }

  /** The comments on this game's achievements ({ <achievement id>: how many }), and one put on its button. */
  let achCounts = { appid: 0, counts: {} };
  function showAchCount(button) {
    const count = achCounts.counts[button.dataset.ach] ?? 0;
    const badge = button.querySelector(".ach-comment-count");
    badge.textContent = count ? format.number(count) : "";
    badge.hidden = !count;
    button.classList.toggle("has-comments", count > 0);
    button.setAttribute("aria-label", count ? `${counted(count, "comment")} on this achievement` : "Comments on this achievement");
  }

  /**
   * "Report" on someone else's comment: a flag that opens one line under it (`host`) to say yes or no, so a slip
   * of the finger reports nobody. The owner sees it on their page (worker/social.js: comment-report).
   */
  function makeReport(comment, host) {
    const button = make("button", "comment-tool");
    button.type = "button";
    button.title = "Report";
    button.setAttribute("aria-label", "Report");
    button.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 21V4h13l-3 4.5L18 13H5"/></svg>';
    let ask = null;
    button.addEventListener("click", () => {
      if (ask) { ask.remove(); ask = null; return; }
      ask = make("div", "comment-report");
      ask.setAttribute("role", "status");
      const yes = make("button", "button button--small button--primary", "Report");
      const no = make("button", "button button--small", "Cancel");
      yes.type = no.type = "button";
      const text = make("span", "", "Report this comment to Cheevio? They won't know it was you.");
      no.addEventListener("click", () => { ask.remove(); ask = null; button.focus(); });
      yes.addEventListener("click", async () => {
        yes.disabled = true;
        try {
          await api.account("comment-report", { id: comment.id });
          ask.replaceChildren(make("span", "", "Reported. Thank you, it'll be looked at."));
          button.disabled = true;
        } catch (error) {
          text.textContent = error.message;
          yes.disabled = false;
        }
      });
      ask.append(text, yes, no);
      host.appendChild(ask);
      yes.focus();
    });
    return button;
  }

  /** A hidden achievement not unlocked, and not revealed on this page yet. */
  const isSecret = (item) => item.hidden && !item.achieved && !item.revealed;

  /**
   * One achievement: an <li>. A secret one is blurred, with a "click to reveal" button over it, and what it is
   * (name, description, guide) isn't in the page at all until then: screen readers and "find in page" would spoil it.
   */
  function makeAchievementRow(item) {
    const secret = isSecret(item);
    const row = make("li", `achievement${item.achieved ? " achievement--unlocked" : ""}${secret ? " achievement--secret" : ""}`);
    row.dataset.id = item.id;
    // Framed in its rarity's colour (css: .achievement-icon--legendary …).
    const tier = rarity(item.percent);
    row.appendChild(makeImage(`achievement-icon${tier ? ` achievement-icon--${tier.id}` : ""}`,
      item.achieved ? item.icon : (item.iconGray || item.icon)));

    const text = make("div", "achievement-text");
    text.append(make("span", "achievement-name", secret ? "Hidden achievement" : item.name),
      make("span", "achievement-description", secret ? "Click to see what it is"
        : item.description || (item.hidden ? "Steam doesn't share a description for this one." : "")));
    row.appendChild(text);

    // Said in words, not only in tooltips (a phone has no hover): the points, how many players have it, when you got it.
    const side = make("div", "achievement-side");
    const worth = score.points(item.percent);
    const points = make("span", "achievement-points");
    points.append(make("strong", "achievement-points-value", `${item.achieved ? "+" : ""}${format.number(worth)}`), " pts");
    points.title = item.achieved ? `${worth} Hunt Score points you earned with this` : `${worth} Hunt Score points this is worth`;
    const share = make("span", "achievement-share");
    if (item.percent != null) share.append(makeRarity(item.percent), " of players");
    else share.append(makeRarity(item.percent));
    side.append(points, share);
    if (item.achieved) {
      const when = make("span", "achievement-when", item.time ? `Unlocked ${format.date(item.time)}` : "Unlocked");
      if (item.time) when.title = `Unlocked ${format.ago(item.time)}`;
      side.appendChild(when);
    } else if (!secret) {
      side.appendChild(makeGuideLink(Number(new URLSearchParams(location.search).get("app")), item.name));
    }
    // The row's end: the copy-link icon, and next to it the achievement's comment button.
    const tools = make("div", "achievement-tools");
    tools.appendChild(makeAchievementLink(item));

    // Achievement comments: one global thread per achievement, shared by everyone who views this game.
    const appid = Number(new URLSearchParams(location.search).get("app")) || 0;
    if (appid && !secret) {
      const commentBtn = make("button", "ach-comment-btn");
      commentBtn.type = "button";
      commentBtn.title = "Comments on this achievement";
      commentBtn.setAttribute("aria-label", "Comments on this achievement");
      commentBtn.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 5H4v11h4v4l5-4h7Z"/><path d="M8 9h8M8 12h5"/></svg>';
      const badge = make("span", "ach-comment-count");
      badge.hidden = true;
      commentBtn.appendChild(badge);
      commentBtn.dataset.ach = item.id;
      showAchCount(commentBtn);
      let thread = null;
      commentBtn.addEventListener("click", async () => {
        if (thread) { thread.remove(); thread = null; return; }
        thread = make("div", "ach-thread");
        thread.style.gridColumn = "1 / -1";
        thread.appendChild(make("p", "loading", "Loading comments…"));
        row.appendChild(thread);
        try {
          const { comments, count } = await api.account("ach-comments", { appid, ach_id: item.id });
          achCounts.counts[item.id] = count;
          showAchCount(commentBtn);
          if (!thread) return;   // closed while loading
          drawAchThread(thread, appid, item.id, comments);
        } catch (error) {
          if (thread) thread.replaceChildren(make("p", "social-error", error.message || "Couldn't load comments."));
        }
      });
      tools.appendChild(commentBtn);
    }
    row.append(side, tools);

    if (!secret) return row;

    for (const part of [text, side]) part.setAttribute("aria-hidden", "true");   // (only there to be blurred)
    const reveal = make("button", "achievement-reveal", "Hidden achievement · click to reveal");
    reveal.type = "button";
    reveal.addEventListener("click", () => {
      unlockSite("spoiler");
      const state = siteState();
      state.reveals = (state.reveals || 0) + 1;
      memory.set(SITE_KEY, state);
      if (state.reveals >= 25) unlockSite("dark-passenger");
      item.revealed = true;   // (stays so when the list is sorted or filtered)
      const shown = makeAchievementRow(item);
      shown.classList.toggle("achievement--linked", row.classList.contains("achievement--linked"));
      row.replaceWith(shown);
      // The button is gone: focus goes to what it revealed, so it's read out and Tab carries on from there.
      const words = shown.querySelector(".achievement-text");
      words.tabIndex = -1;
      words.focus({ preventScroll: true });
    });
    row.appendChild(reveal);
    return row;
  }

  // --- Achievement comments: one global thread per achievement ----------------------------------------

  /** Draw an achievement's comment thread into `box`: the comments, reactions, and a reply form. */
  function drawAchThread(box, appid, achId, comments) {
    const signedIn = api.signedIn();
    const parts = [];

    const title = make("div", "ach-thread-title");
    parts.push(title);

    // The best first (the ones that helped most, then the newest), or the newest first.
    let order = "best";
    const helpful = (comment) => comment.helped?.count ?? 0;
    const list = make("ul", "social-comments ach-comment-list");
    const sorter = make("div", "comment-order");
    for (const [id, name] of [["best", "Best"], ["new", "Newest"]]) {
      const button = make("button", "comment-order-button", name);
      button.type = "button";
      button.dataset.order = id;
      button.addEventListener("click", () => { order = id; drawList(); });
      sorter.appendChild(button);
    }
    const head = make("div", "ach-thread-head");
    title.replaceWith(head);
    head.append(title, sorter);
    parts[0] = head;
    const drawList = () => {
      const sorted = [...comments].sort((x, y) => (order === "best" ? helpful(y) - helpful(x) : 0) || y.created - x.created || y.id - x.id);
      list.replaceChildren(...sorted.map((comment) => makeAchComment(comment, appid, achId, comments, drawList)));
      sorter.hidden = comments.length < 2;
      for (const button of sorter.children) button.setAttribute("aria-pressed", String(button.dataset.order === order));
      // How many, replies included: above them, and on the achievement's button.
      const count = comments.reduce((sum, comment) => sum + 1 + (comment.replies?.length ?? 0), 0);
      title.textContent = count ? counted(count, "comment") : "No comments yet";
      achCounts.counts[achId] = count;
      for (const button of document.querySelectorAll(".ach-comment-btn")) if (button.dataset.ach === achId) showAchCount(button);
    };
    drawList();
    parts.push(list);

    if (signedIn) {
      parts.push(makeComposer({ label: "Write a comment", placeholder: "Share a tip…", max: ACH_COMMENT_MAX, onSend: async (text) => {
        const { comment } = await api.account("ach-comment", { appid, ach_id: achId, text });
        comments.push(comment);
        drawList();
      } }));
    } else {
      const note = make("p", "social-empty");
      const link = makeNavLink("", { account: "" });
      link.textContent = "Sign in";
      note.append(link, " to write a comment.");
      parts.push(note);
    }

    box.replaceChildren(...parts);
  }

  /**
   * A comment's text as it reads: **bold**, *italic*, ~~struck~~, \`code\`, ||a spoiler|| (hidden until clicked), "> " a
   * quote, our own emojis, and @names as links. Made of elements, never HTML from the text.
   */
  function makeCommentText(text, className = "social-comment-text") {
    const source = String(text ?? "");
    const element = make("div", `${className}${onlyEmojis(source) ? " is-emoji-only" : ""}`);
    let quote = null;
    let lines = [];
    const flush = () => {
      if (!lines.length) return;
      const part = make(quote ? "blockquote" : "p", quote ? "comment-quote" : "comment-line");
      addFormatted(part, lines.join("\n"));
      element.appendChild(part);
      lines = [];
    };
    for (const line of source.split("\n")) {
      const quoted = /^>\s?/.test(line);
      if (quoted !== quote) { flush(); quote = quoted; }
      lines.push(quoted ? line.replace(/^>\s?/, "") : line);
    }
    flush();
    return element;
  }
  // (A link comes first: a * or ~ inside an address isn't formatting.)
  const FORMAT = /((?:https?:\/\/|www\.)[^\s<>|`"]+)|\*\*([^]+?)\*\*|~~([^]+?)~~|\|\|([^]+?)\|\||`([^`\n]+)`|\*([^*\n]+)\*/;
  const isFormatted = (text) => FORMAT.test(text) || /^>/m.test(text);
  function addFormatted(parent, text) {
    let rest = text;
    let before = "";
    for (let found = FORMAT.exec(rest); found; found = FORMAT.exec(rest)) {
      let [whole, address, bold, strike, spoiler, code, italic] = found;
      if (address) whole = address = trimAddress(address);
      const url = address ? readAddress(address) : null;
      const inner = address ?? bold ?? strike ?? spoiler ?? code ?? italic;
      const last = found.index ? rest[found.index - 1] : before;
      // (Not a mark: 5*3*2, or a space just inside, as in "a * b * c".)
      if (!inner.trim() || (address && (!url || /\w/.test(last))) || (italic && (/\w/.test(last) || /^\s|\s$/.test(italic)))) {
        addPlain(parent, rest.slice(0, found.index + 1));
        before = rest[found.index];
        rest = rest.slice(found.index + 1);
        continue;
      }
      addPlain(parent, rest.slice(0, found.index));
      if (url) parent.appendChild(makeCommentLink(url));
      else if (code) parent.appendChild(make("code", "comment-code", code));
      else if (spoiler) parent.appendChild(makeSpoiler(spoiler));
      else {
        const part = make(bold ? "strong" : strike ? "s" : "em");
        addFormatted(part, inner);
        parent.appendChild(part);
      }
      before = whole.at(-1);
      rest = rest.slice(found.index + whole.length);
    }
    addPlain(parent, rest);
  }
  /** An address in a sentence, without the full stop or bracket after it. */
  function trimAddress(text) {
    let address = text.replace(/[.,;:!?'*~\]]+$/, "");
    while (address.endsWith(")") && address.split(")").length > address.split("(").length) address = address.slice(0, -1).replace(/[.,;:!?]+$/, "");
    return address;
  }
  /** A web address as a URL, or null. */
  function readAddress(text) {
    try {
      const url = new URL(/^www\./i.test(text) ? `https://${text}` : text);
      if (url.protocol === "http:" && KNOWN_SITES.includes(url.host)) url.protocol = "https:";   // (they all have it)
      return /^https?:$/.test(url.protocol) && url.hostname.includes(".") ? url : null;
    } catch { return null; }
  }
  // Sites whose links open right away. (Not their pages that send you on to any other site.)
  const KNOWN_SITES = ["steamcommunity.com", "www.steamcommunity.com", "store.steampowered.com", "help.steampowered.com",
    "youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be", "cheevio.sylent.eu", "sylent.eu", "www.sylent.eu"];
  const isKnownSite = (url) => url.protocol === "https:" && !url.username && !url.password && KNOWN_SITES.includes(url.host)
    && !/^\/+(linkfilter|redirect|attribution_link)\b/i.test(url.pathname);
  /** A link in a comment. It shows where it really goes, never other words. A site we don't know: a warning first. */
  function makeCommentLink(url) {
    const known = isKnownSite(url);
    const path = `${url.pathname}${url.search}`;
    const shown = `${url.host.replace(/^www\./, "")}${path === "/" ? "" : path}`;
    const text = shown.length > 48 ? `${shown.slice(0, 47)}…` : shown;
    if (known) {
      const link = makeLink("comment-link", url.href, text);
      link.rel = "noopener noreferrer nofollow ugc";
      link.title = url.href;
      return link;
    }
    // (A button, not a link: a middle click or "open in new tab" can't go around the warning.)
    const button = make("button", "comment-link comment-link--unknown", text);
    button.type = "button";
    button.title = `${url.host}: a site Cheevio doesn't know`;
    button.addEventListener("click", () => openLeaving(url));
    return button;
  }
  /** "You're leaving Cheevio": where the link goes, before it opens. */
  function openLeaving(url) {
    const dialog = make("dialog", "account-dialog leaving");
    dialog.setAttribute("aria-labelledby", "leaving-title");
    const box = make("div", "leaving-box");
    const title = make("h2", "leaving-title", "You're leaving Cheevio");
    title.id = "leaving-title";
    const where = make("div", "leaving-where");
    where.append(make("strong", "leaving-host", url.host), make("span", "leaving-address", url.href));
    const buttons = make("div", "leaving-buttons");
    const stay = make("button", "button button--primary", "Stay here");
    stay.type = "button";
    stay.addEventListener("click", () => dialog.close());
    const leave = makeLink("button", url.href, "Open the link");
    leave.rel = "noopener noreferrer nofollow ugc";
    leave.addEventListener("click", () => dialog.close());
    buttons.append(leave, stay);
    box.append(title, make("p", "leaving-text", "This link goes to a site we don't know:"), where,
      make("p", "leaving-text", "Only open it if you trust it. Never type your Steam password on a site a comment sends you to."), buttons);
    dialog.appendChild(box);
    dialog.addEventListener("click", (event) => { if (event.target === dialog) dialog.close(); });
    dialog.addEventListener("close", () => dialog.remove());
    document.body.appendChild(dialog);
    dialog.showModal();
    stay.focus();
  }
  /** Words with nothing special but our own emojis and @names. */
  function addPlain(parent, text) {
    let last = 0;
    for (const match of text.matchAll(/(^|\s)@([A-Za-z0-9_.-]{3,20})/g)) {
      const start = match.index + match[1].length;   // the @, just after the space before it
      parent.append(...makeEmojiText("span", "", text.slice(last, start)).childNodes);
      const name = match[2].replace(/\.+$/, "");   // ("@name." at the end of a sentence)
      const link = makeNavLink("comment-mention", { p: name });
      link.textContent = `@${name}`;
      parent.append(link);
      last = start + name.length + 1;
    }
    parent.append(...makeEmojiText("span", "", text.slice(last)).childNodes);
  }
  /** Hidden words: blurred until clicked, and not read out before that either. */
  function makeSpoiler(text) {
    const button = make("button", "spoiler");
    button.type = "button";
    const words = make("span", "spoiler-words");
    addFormatted(words, text);
    const draw = (open) => {
      button.classList.toggle("is-open", open);
      button.setAttribute("aria-expanded", String(open));
      if (open) button.removeAttribute("aria-label"); else button.setAttribute("aria-label", "Spoiler: click to show");
      button.title = open ? "Hide it again" : "Spoiler: click to show";
      words.inert = !open;
    };
    draw(false);
    button.addEventListener("click", (event) => { if (!event.target.closest("a, .comment-link")) draw(!button.classList.contains("is-open")); });
    button.appendChild(words);
    return button;
  }

  /** Above a comment: its writer (picture, name, hunter number) and when. */
  function makeCommentTop(entry) {
    const top = make("div", "social-comment-top");
    const author = entry.author?.name ? entry.author : { ...entry.author, name: "" };
    const person = author.name ? makePersonLink(author) : make("span", "social-person", "Hunter");
    person.prepend(makeAvatar(author));
    if (author.number) person.querySelector(".hunter")?.append(make("span", "comment-number", `#${format.number(author.number)}`));
    if (entry.has) {
      const has = make("span", "comment-has", "Has it");
      has.title = "Has unlocked this achievement";
      has.insertAdjacentHTML("afterbegin", '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="m5 13 4 4L19 7"/></svg>');   // our own SVG
      top.append(person, has);
    } else top.append(person);
    top.append(make("span", "social-event-when", `${format.ago(entry.created)}${entry.edited ? " · edited" : ""}`));
    return top;
  }

  /** Someone's round picture: their Steam photo when it shows to you, else their first letter in a colour of their own. */
  function makeAvatar(person, className = "comment-avatar") {
    if (person?.avatar) return makeImage(className, person.avatar);
    const name = person?.name || "?";
    const letter = make("span", `${className} is-letter`, [...name][0].toUpperCase());
    letter.setAttribute("aria-hidden", "true");
    let hue = 0;
    for (const char of name.toLowerCase()) hue = (hue * 31 + char.codePointAt(0)) % 360;
    letter.style.setProperty("--hue", String(hue));
    return letter;
  }

  const TOOL_ICONS = {
    Edit: '<path d="M17 3l4 4L8 20l-5 1 1-5Z"/>',
    Reply: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 6 6v5"/>',
    Delete: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  };
  /** An icon button under a comment, its name for screen readers and on hover. (our own SVGs) */
  function makeCommentTool(label, run) {
    const button = make("button", `comment-tool${label === "Delete" ? " comment-tool--danger" : ""}`);
    button.type = "button";
    button.title = label;
    button.setAttribute("aria-label", label);
    button.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${TOOL_ICONS[label]}</svg>`;
    button.addEventListener("click", async () => {
      button.disabled = true;
      try { await run(button); } finally { button.disabled = false; }
    });
    return button;
  }
  /** "Edit" on your own comment: its words become the writing box, with what it says now in it. */
  function makeEdit(comment, action, words, redraw) {
    // (`editing`: the open box, kept with the comment, so drawing the list again doesn't lose what's in it.)
    const editing = comment.editing ??= { form: null };
    Object.assign(editing, { words, redraw });
    const close = () => { editing.form?.remove(); editing.form = null; editing.words.hidden = false; };
    if (editing.form) queueMicrotask(() => { if (editing.form && editing.words === words) { words.hidden = true; words.after(editing.form); } });
    return makeCommentTool("Edit", () => {
      if (editing.form) return close();
      editing.form = makeComposer({ label: "Edit your comment", value: comment.text, send: "Save", max: action === "ach-comment-edit" ? ACH_COMMENT_MAX : COMMENT_MAX, onCancel: close, onSend: async (text) => {
        const { comment: updated } = await api.account(action, { id: comment.id, text });
        Object.assign(comment, { text: updated.text, edited: updated.edited });
        close();
        editing.redraw();
      } });
      words.hidden = true;
      words.after(editing.form);
      editing.form.querySelector("textarea").focus();
    });
  }

  let friendNames = null;   // { of: whose, list: the promise of their friends }, asked at the first @
  /**
   * Type @ in a writing box and your friends come up: the arrows and Enter (or Tab), or a click, put the name in.
   * The answer takes the box's keys first: true when a key was for the list.
   */
  function addNameList(form, box, changed) {
    const list = make("ul", "name-list");
    list.setAttribute("role", "listbox");
    list.setAttribute("aria-label", "Your friends");
    list.id = `names-${Math.random().toString(36).slice(2)}`;
    list.hidden = true;
    form.appendChild(list);
    box.setAttribute("aria-autocomplete", "list");
    box.setAttribute("aria-controls", list.id);
    let found = [];
    let at = 0;
    const typed = () => (box.selectionStart === box.selectionEnd ? /(^|[\s*~|])@([A-Za-z0-9_.-]{0,20})$/.exec(box.value.slice(0, box.selectionStart)) : null);
    const close = () => { list.hidden = true; found = []; box.removeAttribute("aria-activedescendant"); };
    const mark = () => {
      [...list.children].forEach((row, i) => row.setAttribute("aria-selected", String(i === at)));
      box.setAttribute("aria-activedescendant", `${list.id}-${at}`);
      list.children[at]?.scrollIntoView({ block: "nearest" });
    };
    const pick = (person) => {
      const start = box.selectionStart - (typed()?.[2].length ?? 0);
      const after = /^\s/.test(box.value.slice(box.selectionStart)) ? "" : " ";
      if (box.value.length - (box.selectionStart - start) + person.name.length + after.length <= box.maxLength) {
        box.setRangeText(person.name + after, start, box.selectionStart, "end");
      }
      close();
      box.focus();
      changed();
    };
    const look = async () => {
      if (!typed()) return close();
      const me = memory.get(ACCOUNT_NAME_KEY);
      if (friendNames?.of !== me) friendNames = { of: me, list: api.account("friends").then(({ friends }) => friends) };
      let friends = [];
      try { friends = await friendNames.list; } catch { friendNames = null; }
      const word = typed()?.[2].toLowerCase();   // (what it is by now)
      if (word === undefined || document.activeElement !== box) return close();
      const starts = (person) => person.name.toLowerCase().startsWith(word);
      found = friends.filter((person) => /^[A-Za-z0-9_.-]{3,20}$/.test(person.name) && person.name.toLowerCase().includes(word))
        .sort((x, y) => Number(starts(y)) - Number(starts(x)) || x.name.localeCompare(y.name)).slice(0, 6);
      if (!found.length || (found.length === 1 && found[0].name.toLowerCase() === word)) return close();
      list.replaceChildren(...found.map((person, i) => {
        const row = make("li", "name-option");
        row.id = `${list.id}-${i}`;
        row.setAttribute("role", "option");
        row.append(makeAvatar(person), make("span", "", person.name));
        row.addEventListener("pointerdown", (event) => event.preventDefault());   // (the box keeps the cursor)
        row.addEventListener("click", () => pick(person));
        return row;
      }));
      at = 0;
      list.style.top = `${box.offsetTop + box.offsetHeight}px`;
      list.hidden = false;
      mark();
    };
    box.addEventListener("input", look);
    box.addEventListener("click", look);
    box.addEventListener("blur", close);
    return (event) => {
      if (list.hidden || event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return false;
      if (event.key === "ArrowDown" || event.key === "ArrowUp") { at = (at + (event.key === "ArrowDown" ? 1 : found.length - 1)) % found.length; mark(); }
      else if ((event.key === "Enter" && !event.shiftKey) || (event.key === "Tab" && !event.shiftKey)) pick(found[at]);
      else if (event.key === "Escape") { close(); event.stopPropagation(); }
      else return false;
      event.preventDefault();
      return true;
    };
  }

  // The writing box's buttons: [name, what goes around the words, the icon, its shortcut].
  const FORMAT_TOOLS = [
    ["Bold", "**", '<path d="M7 5h6a3.5 3.5 0 0 1 0 7H7zM7 12h7a3.5 3.5 0 0 1 0 7H7z"/>', "b"],
    ["Italic", "*", '<path d="M10 5h8M6 19h8M14 5l-4 14"/>', "i"],
    ["Strikethrough", "~~", '<path d="M4 12h16M16.5 7.5C16 6 14.300 5 12 5c-2.600 0-4.500 1.300-4.500 3.300M7.500 16.200C8 18 9.700 19 12 19c2.700 0 4.500-1.300 4.500-3.400"/>'],
    ["Code", "`", '<path d="m8 7-5 5 5 5M16 7l5 5-5 5"/>'],
    ["Quote", ">", '<path d="M5 5v14M10 8h9M10 12h9M10 16h5"/>'],
    ["Spoiler", "||", '<path d="M3 3l18 18M10.600 6.200A9.500 9.500 0 0 1 12 6c5 0 8.500 4 9.500 6-.4.900-1.300 2.200-2.600 3.400M6.500 7.600C4.400 9 3 11 2.500 12c1 2 4.500 6 9.500 6 1.600 0 3-.4 4.200-1"/>'],
  ];
  const COMMENT_MAX = 280;       // in a guestbook (worker/social.js has both)
  const ACH_COMMENT_MAX = 600;   // under an achievement
  /**
   * The box to write in, the same for a message, a reply, an achievement's comment and an edit: it grows with the
   * words; under them the formatting, emojis and Send. Ctrl+Enter sends. `onSend(text)`: an Error it throws is shown.
   */
  function makeComposer({ label, placeholder = "", value = "", send = "Post", max = COMMENT_MAX, onSend, onCancel = null }) {
    const form = make("form", "composer");
    const box = make("textarea", "composer-box");
    Object.assign(box, { maxLength: max, rows: 1, placeholder, value });
    box.setAttribute("aria-label", label);
    const preview = make("div", "composer-preview");
    const bar = make("div", "composer-bar");
    const left = make("span", "composer-count");
    const post = make("button", "button button--small button--primary composer-send", send);
    post.type = "submit";
    post.title = `${send} (Ctrl+Enter)`;
    const error = make("p", "social-error composer-error");
    error.setAttribute("role", "status");
    const draw = () => {
      const text = box.value;
      post.disabled = !text.trim();
      left.textContent = text.length > max - 80 ? String(max - text.length) : "";
      // How it will look, once there's something in it that looks different.
      const shows = isFormatted(text);
      preview.hidden = !shows;
      preview.replaceChildren(...(shows ? [make("span", "composer-preview-title", "Preview"), makeCommentText(text)] : []));
      box.style.height = "auto";
      if (box.scrollHeight) box.style.height = `${box.scrollHeight}px`;
    };
    const wrap = (mark) => {
      const { selectionStart: from, selectionEnd: to } = box;
      const picked = box.value.slice(from, to);
      if (mark === ">") {
        const start = box.value.lastIndexOf("\n", from - 1) + 1;
        if (box.value.length + 2 <= max) box.setRangeText("> ", start, start, from === start && from === to ? "end" : "preserve");
      } else if (box.value.length + mark.length * 2 <= max) {
        box.setRangeText(mark + picked + mark, from, to, "end");
        box.setSelectionRange(from + mark.length, from + mark.length + picked.length);
      }
      box.focus();
      draw();
    };
    for (const [name, mark, icon, key] of FORMAT_TOOLS) {
      const button = make("button", "composer-tool");
      button.type = "button";
      button.title = key ? `${name} (Ctrl+${key.toUpperCase()})` : name;
      button.setAttribute("aria-label", name);
      button.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${icon}</svg>`;
      button.addEventListener("click", () => wrap(mark));
      bar.appendChild(button);
    }
    const emoji = makeEmojiInsert(box);
    emoji.addEventListener("click", draw);
    bar.append(emoji, left);
    if (onCancel) {
      const cancel = make("button", "button button--small", "Cancel");
      cancel.type = "button";
      cancel.addEventListener("click", onCancel);
      bar.appendChild(cancel);
    }
    bar.appendChild(post);
    box.addEventListener("input", draw);
    const names = addNameList(form, box, draw);
    box.addEventListener("keydown", (event) => {
      if (names(event)) return;
      if (event.key === "Escape" && onCancel) { event.stopPropagation(); return onCancel(); }
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
      const tool = FORMAT_TOOLS.find(([, , , key]) => key && key === event.key.toLowerCase());
      if (tool) { event.preventDefault(); wrap(tool[1]); }
      else if (event.key === "Enter") { event.preventDefault(); form.requestSubmit(post); }
    });
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (!box.value.trim()) return;
      post.disabled = true;
      error.textContent = "";
      try {
        await onSend(box.value);
        box.value = "";
      } catch (failed) { error.textContent = failed.message; }
      draw();
    });
    form.append(box, preview, bar, error);
    draw();
    requestAnimationFrame(draw);   // (its height, once it's on the page)
    return form;
  }

  /** One comment in an achievement thread, with its reactions and replies. */
  /** "This helped me" under a tip: a button, or (your own, or signed out) only how many it helped. */
  function makeHelped(comment, canPress, error) {
    const button = make(canPress ? "button" : "span", "helped");
    const draw = () => {
      const { count = 0, mine = false } = comment.helped ?? {};
      button.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18h6M10 21h4M8.500 14.500A6 6 0 1 1 15.500 14.500c-.6.500-.9 1.100-.9 1.800V18H9.400v-1.700c0-.7-.3-1.300-.9-1.800Z"/></svg>';   // our own SVG
      button.append(canPress ? "This helped me" : `Helped ${counted(count, "hunter")}`);
      if (canPress && count) button.append(make("span", "helped-count", format.number(count)));
      button.hidden = !canPress && !count;
      if (canPress) button.setAttribute("aria-pressed", String(mine));
    };
    draw();
    if (!canPress) return button;
    button.type = "button";
    button.addEventListener("click", async () => {
      button.disabled = true;
      error.textContent = "";
      try {
        comment.helped = (await api.account("ach-comment-helped", { id: comment.id, on: !comment.helped?.mine })).helped;
        draw();   // (It keeps its place until the list is drawn again: nothing jumps away under the pointer.)
      } catch (problem) { error.textContent = problem.message; }
      button.disabled = false;
    });
    return button;
  }

  function makeAchComment(comment, appid, achId, comments, redraw) {
    const signedIn = api.signedIn();
    const item = make("li", "social-comment");
    const error = make("p", "social-error comment-error");
    const words = makeCommentText(comment.text);
    const foot = make("div", "comment-foot");
    foot.append(makeHelped(comment, signedIn && !comment.canDelete, error), makeCommentReactions(comment, signedIn, "ach-comment-react"));
    const actions = make("div", "comment-actions");
    foot.appendChild(actions);
    item.append(makeCommentTop(comment), words, foot, error);
    if (!signedIn && !comment.replies?.length) return item;

    const closeReply = () => { comment.replyForm?.remove(); comment.replyForm = null; };   // (kept with the comment: see makeEdit)
    if (signedIn) {
      actions.appendChild(makeCommentTool("Reply", () => {
        if (comment.replyForm) return closeReply();
        comment.replyForm = makeComposer({ label: `Reply to ${comment.author?.name || "hunter"}`, placeholder: `Reply to ${comment.author?.name || "hunter"}…`, send: "Reply", max: ACH_COMMENT_MAX,
          onCancel: closeReply,
          onSend: async (text) => {
            const { comment: reply } = await api.account("ach-comment", { appid, ach_id: achId, text, reply: comment.id });
            (comment.replies ??= []).push(reply);
            closeReply();
            redraw();
          } });
        item.appendChild(comment.replyForm);
        comment.replyForm.querySelector("textarea").focus();
      }));
      if (comment.canDelete) {
        actions.append(makeEdit(comment, "ach-comment-edit", words, redraw), makeCommentTool("Delete", async () => {
          error.textContent = "";
          try { await api.account("ach-comment-delete", { id: comment.id }); } catch (problem) { error.textContent = problem.message; return; }
          comments.splice(comments.indexOf(comment), 1);
          redraw();
        }));
      } else actions.appendChild(makeReport(comment, item));
    }
    if (comment.replies?.length) {
      const replies = make("ul", "comment-replies");
      for (const reply of comment.replies) {
        const row = make("li", "comment-reply");
        const top = makeCommentTop(reply);
        const said = makeCommentText(reply.text);
        if (signedIn && reply.canDelete) {
          top.append(makeEdit(reply, "ach-comment-edit", said, redraw), makeCommentTool("Delete", async () => {
            error.textContent = "";
            try { await api.account("ach-comment-delete", { id: reply.id }); } catch (problem) { error.textContent = problem.message; return; }
            comment.replies.splice(comment.replies.indexOf(reply), 1);
            redraw();
          }));
        } else if (signedIn) top.appendChild(makeReport(reply, row));
        row.append(top, said);
        replies.appendChild(row);
      }
      item.appendChild(replies);
    }
    if (comment.replyForm) item.appendChild(comment.replyForm);
    return item;
  }

  // --- Scoreboard ---------------------------------------------------------------------------------------

  const BOARD_SIZE = 100;

  async function showBoard() {
    unlockSite("lurker");
    // ?board&country=DE: only that country's players (ranked among themselves); without it, everyone.
    // ?board&among=friends / group: only your Steam friends, or the members of Cheevio's Steam group.
    const params = new URLSearchParams(location.search);
    const among = ["friends", "group", "challenge"].includes(params.get("among")) ? params.get("among") : "";
    const country = !among && /^[A-Z]{2}$/i.test(params.get("country") ?? "") ? params.get("country").toUpperCase() : "";
    setTitle(among ? `Scoreboard · ${BOARD_CIRCLES[among]}` : country ? `Scoreboard · ${countryName(country)}` : "Scoreboard");
    const mine = myProfile();   // "My profile" (the heart on the home page)
    const myCountry = siteState().myCountry;   // from your own profile (checkOwnProfile)
    if (country && myCountry && country !== myCountry.toUpperCase()) unlockSite("tourist");
    if (online === 1) unlockSite("ghost-town");
    const tabs = makeBoardTabs(among);
    if (among === "challenge") return showChallenge(tabs, mine);

    // Friends: whose? Your own profile's (the heart), kept in this browser only. Not marked here yet: the
    // profiles opened in this browser, to pick yours from in one click (it's marked as the heart would).
    if (among === "friends" && !mine?.steamid) {
      const intro = make("header", "board-intro");
      intro.append(makeBoardHeading(among, null), tabs);
      const seen = new Map();
      for (const item of [...memory.get(SAVED_KEY, []), ...memory.get(RECENT_KEY, [])]) {
        if (item?.steamid && item.input && !seen.has(item.steamid)) seen.set(item.steamid, item);
      }
      const shown = [intro];
      if (mine?.input) {
        // Marked, but from an older entry without its Steam ID: opening it once fills that in.
        const again = makeNavLink("again", { u: mine.input });
        if (mine.avatar) again.appendChild(makeImage("again-avatar", mine.avatar));
        again.append(make("span", "again-name", mine.name || mine.input));
        const box = make("div", "recent-profiles");
        box.appendChild(again);
        shown.push(make("p", "games-empty", "Open your profile once more and Cheevio can find your Steam friends."), box);
      } else if (seen.size) {
        shown.push(make("p", "games-empty", "Which one is you? Pick your profile to see how you rank among your Steam friends."));
        const pick = make("div", "recent-profiles board-pick");
        for (const item of seen.values()) {
          const chip = make("button", "again");
          chip.type = "button";
          if (item.avatar) chip.appendChild(makeImage("again-avatar", item.avatar));
          chip.append(make("span", "again-name", item.name || item.input));
          // Asked first: the ♡ is "this is me" everywhere on Cheevio, not just for this board.
          chip.addEventListener("click", () => {
            const ask = make("div", "board-pick-ask");
            const yes = make("button", "button button--primary button--small", "Yes, that's me");
            const no = make("button", "button button--small", "Not me");
            yes.type = no.type = "button";
            ask.append(make("p", "", `Is ${item.name || item.input} you? It becomes your ♡ profile: Cheevio shows your place `
              + "on every board from it, finds your Steam friends with it, and keeps it on your home page."), yes, no);
            yes.addEventListener("click", () => {
              memory.set(MINE_KEY, item);   // as the heart on the home page does
              unlockSite("know-thyself");
              memory.set(SAVED_KEY, memory.get(SAVED_KEY, []).filter((other) => other?.steamid !== item.steamid));
              store.persist();
              notePrefsChanged();
              showBoard();
            });
            no.addEventListener("click", () => ask.remove());
            pick.parentNode.querySelector(".board-pick-ask")?.remove();
            pick.after(ask);
            yes.focus();
          });
          pick.appendChild(chip);
        }
        shown.push(pick, make("p", "games-empty board-pick-note", "Not there? Open your profile first. Cheevio remembers it in this browser only."));
      } else {
        shown.push(make("p", "games-empty",
          "Open your own profile first, then come back here to see how you rank among your Steam friends."));
      }
      app.replaceChildren(...shown);
      return;
    }
    const turn = routeTurn;
    app.replaceChildren(makeLoading("Loading the scoreboard…"));
    let players;
    let me;
    let countries;
    let total;
    let hidden;
    let meHidden;
    try {
      ({ players, me, countries, total, private: hidden, since: boardSince, meHidden } = await api.scoreboard(BOARD_SIZE, mine?.steamid, country, among));
    } catch (error) {
      if (turn === routeTurn) app.replaceChildren(makeMessage("The scoreboard didn't load", error.message));
      return;
    }
    const now = new URLSearchParams(location.search);
    if (!now.has("board") || (now.get("among") ?? "") !== (among || (params.get("among") ?? ""))
      || (!among && (now.get("country") ?? "").toUpperCase() !== country)) return;   // moved on meanwhile

    const intro = make("header", "board-intro");
    if (among) {
      intro.append(makeBoardHeading(among, players.length), tabs);
    } else {
      const titleRow = make("div", "board-title-row");
      titleRow.append(makeBoardTitle(country, countries, total), makeCountryPicker(countries, country));
      intro.append(titleRow, tabs);
    }
    const about = make("p", "board-about");
    if (among === "friends") {
      about.append(`${mine.name || "Your profile"} and their Steam friends who have been looked up on Cheevio, ranked by Hunt Score.`);
    } else if (among === "group") {
      const link = makeLink("", GROUP_URL, "Cheevio's Steam group");
      about.append("Members of ", link, " who have been looked up on Cheevio, ranked by Hunt Score.");
    } else {
      about.append(country
        ? `Public Steam profiles from ${countryName(country)} looked up on Cheevio, ranked by Hunt Score once all their games are counted.`
        : "Public Steam profiles looked up on Cheevio, ranked by Hunt Score once all their games are counted.");
    }
    intro.appendChild(about);
    // Rather not be listed: its own line, the way off (a verified account: worker/social.js, board-hide).
    if (!among) {
      const own = api.signedIn();   // (accountInfo comes later than this page)
      const unlist = make("p", "board-unlist");
      const go = own && myHunter() ? makeNavLink("button button--small board-unlist-go", { p: myHunter() })
        : makeNavLink("button button--small board-unlist-go", { account: "" });
      go.textContent = own ? "Hide me →" : "Make an account →";
      unlist.append(make("strong", "board-unlist-title", "Rather not be listed?"),
        make("span", "board-unlist-text", own
          ? "Hide yourself from your profile's Edit panel (Steam profile linked). You stay counted and keep your rosettes."
          : "Make a free Cheevio account, link your Steam profile, and hide yourself. You stay counted and keep your rosettes."),
        go);
      intro.appendChild(unlist);
    }

    // Only you on your friends board: say why it's lonely, and how to fill it.
    const friendsHint = () => make("p", "board-mine-hint", hidden
      ? "Your Steam friends list is private, so Cheevio can't see who your friends are. Make it public in Steam's privacy settings to compare."
      : "Friends show up here once their profiles have been looked up on Cheevio. Send them your link!");
    if (among === "friends" && players.length <= 1) intro.appendChild(friendsHint());

    if (!players.length) {
      if (among === "group") {
        const empty = make("p", "games-empty");
        empty.append("No group members on the scoreboard yet. ", makeLink("", GROUP_URL, "Join the group"),
          " and look up your profile to be the first.");
        app.replaceChildren(intro, empty);
        return;
      }
      app.replaceChildren(intro, make("p", "games-empty", among === "friends"
        ? `${mine.name || "Your profile"} isn't on the scoreboard yet: open it and let all its games load.`
        : country
        ? `Nobody from ${countryName(country)} is on the scoreboard yet.`
        : "Nobody is on the scoreboard yet. Look up a profile and let it load fully."));
      return;
    }
    if (among) {
      const list = make("ol", "board-list");
      players.forEach((entry, i) => list.appendChild(makeBoardRow(entry, i + 1, entry.steamid === mine?.steamid)));
      const index = players.findIndex((entry) => entry.steamid === mine?.steamid);
      // Your place among your friends: Among Friends; with at least one of them on Cheevio too: We're in This Together.
      if (among === "friends" && index >= 0) unlockSite("among-friends");
      if (among === "friends" && index >= 0 && players.length > 1) unlockSite("together");
      if (among === "friends" && index === 0 && players.length > 1) unlockSite("one-who-knocks");
      // Dethroned: number one among your friends once (seen here), and now someone's above you.
      if (among === "friends" && index >= 0 && players.length > 1) {
        const top = index === 0;
        if (!top && siteState().friendsTop) unlockSite("dethroned");
        if (Boolean(siteState().friendsTop) !== top) memory.set(SITE_KEY, { ...siteState(), friendsTop: top });
      }
      if (among === "friends" && index >= 0 && players.length - 1 >= 5) unlockSite("samcro");
      if (among === "friends" && index >= 0 && players.length >= 9) unlockSite("fellowship");
      if (index === 0 && players.length > 1) unlockSite("place-of-power");   // #1 among friends or in the group
      // Your friends on Cheevio, remembered for Fist My Bump.
      if (among === "friends" && index >= 0) {
        const friends = players.map((entry) => entry.steamid).filter((id) => id !== mine.steamid).slice(0, 500);
        memory.set(SITE_KEY, { ...siteState(), friends });
        // A Friend of a Friend: one of them is on Sylent's friends board too (asked once a visit, in the background).
        if (!siteUnlocked("friend-of-a-friend") && mine.steamid !== OWNER_STEAMID && friends.length) {
          ownerFriends ??= api.scoreboard(BOARD_SIZE, OWNER_STEAMID, "", "friends")
            .then((answer) => new Set((answer?.players ?? []).map((entry) => entry.steamid))).catch(() => new Set());
          ownerFriends.then((theirs) => {
            if (friends.some((id) => id !== OWNER_STEAMID && theirs.has(id))) unlockSite("friend-of-a-friend");
          });
        }
      }
      // On the Steam group's board: a member.
      if (among === "group" && index >= 0) unlockSite("one-of-us");
      if (among === "group" && index >= 0) {
        const friends = new Set(siteState().friends ?? []);
        if (players.filter((entry) => friends.has(entry.steamid)).length >= 3) unlockSite("squad-goals");
      }
      if (index >= 0) intro.appendChild(makeMyPlace(mine, { rank: index + 1, moved: players[index].moved }, true));
      else if (among === "group" && mine?.steamid) {
        const join = make("p", "board-mine-hint");
        join.append(`${mine.name || "Your profile"} isn't here yet: `, makeLink("", GROUP_URL, "join the group"), " to climb this board.");
        intro.appendChild(join);
      }
      app.replaceChildren(intro, list);
      if (index >= 0) stickMyPlace(players[index], index + 1);
      return;
    }
    const list = make("ol", "board-list");
    players.forEach((entry, i) => list.appendChild(makeBoardRow(entry, i + 1, entry.steamid === mine?.steamid)));
    const shown = [intro, list];

    // My place: highlighted in the list, or under it when past the top BOARD_SIZE, with a way to jump to it.
    if (mine?.steamid) {
      const index = players.findIndex((entry) => entry.steamid === mine.steamid);
      const inTop = index >= 0;
      if (inTop) me = { ...players[index], rank: index + 1 };   // from the list itself (also with an older helper)
      if (me && !inTop) {
        // Me with the players just around me (those not already in the list above).
        const around = [
          ...(me.above ?? []).filter((entry) => entry.rank > players.length).map((entry) => [entry, false]),
          [me, true],
          ...(me.below ?? []).map((entry) => [entry, false]),
        ];
        const near = make("ol", "board-list board-list--me");
        for (const [entry, isMe] of around) near.appendChild(makeBoardRow(entry, entry.rank, isMe));
        // "⋯" only when there's a gap between the list and these.
        if (around[0][0].rank > players.length + 1) shown.push(make("p", "board-gap", "⋯"));
        shown.push(near);
      }
      // In one country's list, only when the player is one of them (no "isn't on the scoreboard" otherwise).
      if (me || !country) intro.appendChild(makeMyPlace(mine, me, inTop, meHidden));
      // Your own country's board (the helper only gives `me` there when you're from it): the top 10, and the top.
      if (country && Number.isInteger(me?.rank)) {
        if (me.rank <= 50) unlockSite("prime-asset");
        if (me.rank <= 10) unlockSite("among-the-best");
        if (me.rank === 1) { unlockSite("very-best"); unlockSite("place-of-power"); }
      }
    } else {
      intro.appendChild(make("p", "board-mine-hint",
        "Mark your own profile with the ♡ on the home page to see your place here."));
    }
    app.replaceChildren(...shown);
    if (me) stickMyPlace(me, me.rank);
  }

  /** Your place, kept at the bottom of the window while your own row is off the screen. A click goes to the row. */
  function stickMyPlace(entry, rank) {
    const row = app.querySelector(".board-row--me");
    if (!row || !window.IntersectionObserver) return;
    const bar = make("button", "board-stick");
    bar.type = "button";
    bar.setAttribute("aria-label", `Your place: number ${format.number(rank)}, Hunt Score ${format.number(entry.score)}. Go to your row`);
    const score = make("span", "board-stick-score");
    score.append(make("strong", "", format.number(entry.score)), make("span", "board-score-label", "Hunt Score"));
    bar.append(make("span", "board-stick-rank", `#${format.number(rank)}`), makeImage("board-avatar", entry.avatar),
      make("span", "board-stick-name", entry.name || "Steam player"), make("span", "board-you", "You"), score);
    bar.addEventListener("click", () => jumpToMyRow());
    app.appendChild(bar);
    new IntersectionObserver(([seen], watch) => {
      if (!row.isConnected) return watch.disconnect();   // (another page)
      bar.classList.toggle("board-stick--on", !seen.isIntersecting);
    }, { threshold: 0.5 }).observe(row);
  }

  /** Down (or up) to your own row on the scoreboard. */
  function jumpToMyRow() {
    const row = document.querySelector(".board-row--me");
    const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    row?.scrollIntoView({ behavior: smooth ? "smooth" : "auto", block: "center" });
    row?.focus({ preventScroll: true });
  }

  const BOARD_CIRCLES = { friends: "Friends", group: "Steam group", challenge: "Weekly challenge" };

  /** Everyone · Friends · Steam group: which players the board ranks. */
  function makeBoardTabs(current) {
    const tabs = make("nav", "board-tabs");
    tabs.setAttribute("aria-label", "Which players");
    for (const [among, label] of [["", "Everyone"], ["friends", "Friends"], ["group", "Steam group"], ["challenge", "Weekly challenge"]]) {
      const link = makeNavLink(`board-tab${among === current ? " board-tab--on" : ""}`, among ? { board: "", among } : { board: "" });
      link.textContent = label;
      if (among === current) link.setAttribute("aria-current", "page");
      if (among === "challenge") {
        // How long this week's challenge has left (weeks end Monday 00:00 UTC, as in worker/cheevio.js): "2d 4h".
        const end = challengeWeekEnd();
        const left = make("span", "board-tab-left", shortUntil(end));
        left.title = `This week's challenge ends in ${timeUntil(end)}`;
        link.appendChild(left);
      }
      tabs.appendChild(link);
    }
    return tabs;
  }

  /** When this week's challenge ends: the next Monday, 00:00 UTC (Unix seconds). */
  function challengeWeekEnd() {
    const now = new Date();
    const daysToMonday = (8 - now.getUTCDay()) % 7 || 7;   // (on a Monday: the next one)
    return Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + daysToMonday) / 1000;
  }

  /** "2d 4h", "5h 12m", "12m": how long until `seconds` (Unix), short. */
  function shortUntil(seconds) {
    const left = Math.max(0, Math.round(seconds - Date.now() / 1000));
    const days = Math.floor(left / 86400);
    const hours = Math.floor((left % 86400) / 3600);
    const minutes = Math.floor((left % 3600) / 60);
    if (days) return `${days}d ${hours}h`;
    if (hours) return `${hours}h ${minutes}m`;
    return `${Math.max(1, minutes)}m`;
  }

  /** The title for the friends or group board: the trophy, "Scoreboard", and whose board it is
   *  (`emblem`: the weekly challenge's own, this week's). */
  function makeBoardHeading(among, players, emblem) {
    const heading = makeBoardTitle("", [], null);
    const where = heading.querySelector(".board-where");
    where.replaceChildren(make("span", "board-where-globe", emblem ?? { friends: "👥", group: "🛡️", challenge: "📈" }[among]),
      make("span", "board-where-name", BOARD_CIRCLES[among]));
    if (players) where.append(` · ${format.number(players)} ${players === 1 ? "hunter" : "hunters"}`);
    const row = make("div", "board-title-row");
    row.appendChild(heading);
    return row;
  }

  /** "1st", "2nd", "3rd", "4th", "11th", "22nd". */
  const ordinal = (n) => {
    const tens = n % 100;
    const suffix = tens >= 11 && tens <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th";
    return `${format.number(n)}${suffix}`;
  };

  /** "3 days 4 h", "5 h 12 min", "12 min": how long until `seconds` (Unix). */
  function timeUntil(seconds) {
    const left = Math.max(0, Math.round(seconds - Date.now() / 1000));
    const days = Math.floor(left / 86400);
    const hours = Math.floor((left % 86400) / 3600);
    const minutes = Math.floor((left % 3600) / 60);
    if (days) return `${days} ${days === 1 ? "day" : "days"}${hours ? ` ${hours} h` : ""}`;
    if (hours) return `${hours} h${minutes ? ` ${minutes} min` : ""}`;
    return `${Math.max(1, minutes)} min`;
  }

  /**
   * The weekly challenge (?board&among=challenge): a different one each week ("Biggest gains", "Unlock
   * spree"…: the Worker picks). The members of Cheevio's Steam group ranked by this week's measure, in
   * any game (see /challenge in worker/cheevio.js).
   */
  async function showChallenge(tabs, mine) {
    app.replaceChildren(makeLoading("Loading this week's challenge…"));
    let data;
    try {
      data = await api.challenge(mine?.steamid ?? "");
    } catch (error) {
      const now = new URLSearchParams(location.search);
      if (now.has("board") && now.get("among") === "challenge") app.replaceChildren(makeMessage("This week's board didn't load", error.message));
      return;
    }
    const now = new URLSearchParams(location.search);
    if (!now.has("board") || now.get("among") !== "challenge") return;   // moved on meanwhile

    const { players, last } = data;
    // This week's challenge (an older Worker sends none: "Biggest gains"); a row's value by it.
    const gains = { id: "gains", name: "Biggest gains", emblem: "📈", label: "Gained", unit: ["point", "points"], plus: true,
      rule: "every achievement you unlock adds its Hunt Score points, rarer ones more, and finishing a game or one of its DLC sets adds its bonus" };
    const challenge = data.challenge ?? gains;
    const valueOf = (entry) => Number(entry?.value ?? entry?.points) || 0;
    const shown = (kind, value) => `${kind.plus ? "+" : ""}${format.number(value)}`;
    const units = (kind, value) => `${shown(kind, value)} ${value === 1 ? kind.unit[0] : kind.unit[1]}`;
    const intro = make("header", "board-intro");
    intro.append(makeBoardHeading("challenge", players.length, challenge.emblem), tabs);

    const card = make("div", `challenge-game challenge-game--${challenge.id}`);
    const text = make("div", "challenge-text");
    text.append(make("p", "challenge-kicker", "This week's challenge · Steam group members"),
      make("p", "challenge-name", challenge.name),
      make("p", "challenge-meta", `Any game counts · a new challenge in ${timeUntil(data.week.end)}`));
    card.append(make("span", "challenge-emblem", challenge.emblem), text);
    intro.appendChild(card);

    const about = make("p", "board-about");
    about.append(`Play whatever you like this week (Monday to Sunday, UTC): ${challenge.rule}. Every Monday brings a new challenge, `,
      "picked at random. Open to members of ",
      makeLink("", GROUP_URL, "Cheevio's Steam group"), ": your unlocks count whenever you open your profile on Cheevio.");
    intro.appendChild(about);

    if (last?.players?.length) {
      const winners = make("p", "challenge-last");
      const lastKind = last.challenge ?? gains;
      winners.append(`Last week, ${lastKind.emblem} ${lastKind.name}: `);
      last.players.forEach((entry, i) => {
        if (i) winners.append(" · ");
        const link = makeNavLink("", { u: entry.steamid });
        link.textContent = `${["🥇", "🥈", "🥉"][i]} ${entry.name || "Steam player"} (${units(lastKind, valueOf(entry))})`;
        winners.appendChild(link);
      });
      intro.appendChild(winners);
    }

    const index = players.findIndex((entry) => entry.steamid === mine?.steamid);
    const me = data.me;
    // Group Effort: the members' gains this week add up to 5,000, yours among them.
    if (index >= 0 && players[index].points > 0
      && players.reduce((sum, entry) => sum + (Number(entry.points) || 0), 0) >= 5000) unlockSite("group-effort");
    if (index >= 0) {
      intro.appendChild(makeMyPlace(mine, { rank: index + 1 }, true));
    } else if (me && !me.member && valueOf(me) > 0) {
      // Not in the group, but gaining: where they'd stand among the members. The pull to join.
      const place = players.filter((entry) => valueOf(entry) > valueOf(me)).length + 1;
      const nudge = make("div", "challenge-nudge");
      const text = make("div", "challenge-nudge-text");
      text.append(make("p", "challenge-nudge-title", `You'd be ${ordinal(place)} this week.`),
        make("p", "challenge-nudge-meta", `${challenge.label}: ${units(challenge, valueOf(me))}, from ${format.number(me.unlocks)} `
          + `${me.unlocks === 1 ? "unlock" : "unlocks"} in ${format.number(me.games)} ${me.games === 1 ? "game" : "games"}. `
          + "Join Cheevio's Steam group to enter, and to win the crown and rosettes."));
      nudge.append(make("span", "challenge-nudge-place", `#${format.number(place)}`), text,
        makeLink("button button--primary", GROUP_URL, "Join the group"));
      intro.appendChild(nudge);
    } else {
      const hint = make("p", "board-mine-hint");
      hint.append("Unlock something in any game this week, then open your profile on Cheevio to join in. Not in the group yet? ",
        makeLink("", GROUP_URL, "Join it"), ".");
      intro.appendChild(hint);
    }

    if (!players.length) {
      app.replaceChildren(intro, make("p", "games-empty", "Nobody's on the board this week yet. The first spot is yours!"));
      return;
    }
    const list = make("ol", "board-list");
    players.forEach((entry, i) => {
      const row = makeBoardRow({ ...entry, score: valueOf(entry), games: 0, counted: 0 }, i + 1, entry.steamid === mine?.steamid);
      row.querySelector(".board-score-value").textContent = shown(challenge, valueOf(entry));
      row.querySelector(".board-score-label").textContent = challenge.label;
      row.querySelector(".board-meta").textContent = `${format.number(entry.unlocks)} ${entry.unlocks === 1 ? "unlock" : "unlocks"} in `
        + `${format.number(entry.games)} ${entry.games === 1 ? "game" : "games"} this week`;
      list.appendChild(row);
    });
    app.replaceChildren(intro, list);
  }

  /**
   * The scoreboard's title, the same for everyone and for one country: a crimson trophy beside a big
   * "Scoreboard", with the globe or the country's flag, its name and how many hunters it has under it.
   */
  function makeBoardTitle(country, countries, total) {
    const heading = make("div", "board-heading");
    const badge = make("span", "board-badge");
    badge.innerHTML = trophySvg("");
    const text = make("div", "board-heading-text");
    text.appendChild(make("h1", "board-title", "Scoreboard"));
    const where = make("p", "board-where");
    const flag = country ? makeFlag(country, "board-where-flag") : null;
    if (flag) { flag.alt = ""; flag.removeAttribute("title"); where.appendChild(flag); }
    if (!country) where.appendChild(make("span", "board-where-globe", "🌍"));
    where.appendChild(make("span", "board-where-name", country ? countryName(country) : "Global"));
    const players = country ? (countries ?? []).find((entry) => entry.code === country)?.players : total;
    if (players) {
      where.append(` · ${format.number(players)} ${players === 1 ? "hunter" : "hunters"}`);
      where.title = "Steam profiles looked up on Cheevio, with all their games counted. The cheevos page's \u201c% of hunters\u201d counts "
        + "everyone who has earned cheevos on Cheevio lately instead, so its number differs.";
    }
    text.appendChild(where);
    heading.append(badge, text);
    return heading;
  }

  /**
   * "Global" or one country, each with its flag and how many players it has on the scoreboard: a button and the
   * list of links it opens (a plain <select> can't show pictures, and Windows shows flag emoji as letters).
   * The arrow keys, Home and End go through the list.
   */
  function makeCountryPicker(countries, current) {
    const menu = make("div", "board-country");
    const button = make("button", "board-country-button");
    button.type = "button";
    button.setAttribute("aria-label", `Country: ${current ? countryName(current) : "Global"}`);
    button.setAttribute("aria-expanded", "false");
    button.setAttribute("aria-controls", "board-country-list");
    const label = (code) => {
      const flag = code ? makeFlag(code) : make("span", "board-country-globe", "🌍");
      if (flag) flag.removeAttribute("title");
      return [flag, make("span", "board-country-name", code ? countryName(code) : "Global")];
    };
    button.append(...label(current), make("span", "board-country-caret", "▾"));

    const list = make("ul", "board-country-list");
    list.id = "board-country-list";
    list.hidden = true;
    const open = (on) => {
      list.hidden = !on;
      button.setAttribute("aria-expanded", String(on));
    };
    button.addEventListener("click", () => {
      open(list.hidden);
      if (!list.hidden) (list.querySelector('[aria-current="true"]') ?? list.querySelector("a")).focus();
    });
    const known = [...countries];
    if (current && !known.some((item) => item.code === current)) known.push({ code: current, players: 0 });
    const total = countries.reduce((sum, item) => sum + item.players, 0);
    const entries = [{ code: "", players: null },
      ...known.sort((a, b) => countryName(a.code).localeCompare(countryName(b.code)))];
    for (const { code, players } of entries) {
      const item = make("li");
      const link = makeNavLink(`board-country-option${code === current ? " board-country-option--on" : ""}`,
        code ? { board: "", country: code } : { board: "" });
      if (code === current) link.setAttribute("aria-current", "true");
      link.append(...label(code));
      if (players != null) link.append(make("span", "board-country-count", format.number(players)));
      else if (total) link.title = "Everyone on the scoreboard";
      link.addEventListener("click", () => open(false));
      item.appendChild(link);
      list.appendChild(item);
    }
    menu.append(button, list);
    menu.addEventListener("keydown", (event) => {
      if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
      event.preventDefault();
      if (list.hidden) return button.click();
      const links = [...list.querySelectorAll("a")];
      const at = links.indexOf(document.activeElement);
      const to = { ArrowDown: Math.min(at + 1, links.length - 1), ArrowUp: Math.max(at - 1, 0), Home: 0, End: links.length - 1 }[event.key];
      links[to].focus();
    });

    // Closes on a click elsewhere or Escape (once it's off the page, it stops listening).
    const close = (event) => {
      if (!menu.isConnected) {
        document.removeEventListener("click", close);
        document.removeEventListener("keydown", close);
        return;
      }
      if (list.hidden) return;
      if (event.type === "keydown" ? event.key === "Escape" : !menu.contains(event.target)) {
        open(false);
        if (event.type === "keydown") button.focus();
      }
    };
    document.addEventListener("click", close);
    document.addEventListener("keydown", close);
    return menu;
  }

  /** "You're #12 · Jump to me", or why you aren't on the scoreboard yet. */
  function makeMyPlace(mine, me, inTop, hiddenSelf = false) {
    const line = make("p", "board-mine");
    if (!me && hiddenSelf) {
      // Hidden by its own verified account (worker/social.js: board-hide): still counted, only not shown.
      line.append(`${mine.name || "Your profile"} is hidden from the scoreboard. It's still counted: `,
        myHunter() ? makeNavLink("", { p: myHunter() }) : makeNavLink("", { account: "" }), " to show it again.");
      line.querySelector("a").textContent = myHunter() ? "edit your profile" : "sign in";
      return line;
    }
    if (!me) {
      line.append(`${mine.name || "Your profile"} isn't on the scoreboard yet. `,
        makeNavLink("", { u: mine.input }), " and let all its games load.");
      line.querySelector("a").textContent = "Open it";
      return line;
    }
    const jump = make("button", "button button--small board-jump", "Jump to me");
    jump.type = "button";
    jump.addEventListener("click", jumpToMyRow);
    line.append("You're ", make("strong", "board-mine-rank", `#${format.number(me.rank)}`),
      inTop ? "" : ` (outside the top ${BOARD_SIZE})`, " ", ...(me.moved ? [makeMoved(me.moved), " "] : []), jump);
    return line;
  }

  let boardSince = "";   // the day the board's moves are counted from ("2026-12-10")
  /** How many places a player went up (▲, green) or down (▼) on this board in the last week. */
  function makeMoved(moved) {
    const up = moved > 0;
    const places = counted(Math.abs(moved), "place");
    const mark = make("span", `board-moved board-moved--${up ? "up" : "down"}`, `${up ? "▲" : "▼"}${format.number(Math.abs(moved))}`);
    mark.title = `${up ? "Up" : "Down"} ${places}${boardSince ? ` since ${format.date(Date.parse(boardSince) / 1000)}` : ""}`;
    mark.setAttribute("role", "img");
    mark.setAttribute("aria-label", mark.title);
    return mark;
  }

  const PODIUM = 3;   // the first places get a trophy and a row in their medal's colour

  /** A trophy in the medal's colour (CSS sets it), with the place on the cup. */
  function trophySvg(position) {
    return `<svg viewBox="0 0 64 72" aria-hidden="true">
      <path d="M19 12h-6.5c0 9 3.5 14 9.5 15.5M45 12h6.5c0 9-3.5 14-9.5 15.5" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round"/>
      <path d="M17 6h30v13c0 11-6.5 19-15 19s-15-8-15-19z" fill="currentColor"/>
      <path d="M21 10h4v9c0 6 2 10 5 13-6-1-9-7-9-13z" fill="#fff" opacity="0.3"/>
      <text x="32" y="25" text-anchor="middle" font-size="14" font-weight="800" fill="#000" opacity="0.28" font-family="system-ui, sans-serif">${position}</text>
      <path d="M29 38h6v8c0 2 2 4 4 4H25c2 0 4-2 4-4z" fill="currentColor"/>
      <rect x="23" y="50" width="18" height="4" rx="1" fill="currentColor"/>
      <rect x="18" y="54" width="28" height="12" rx="2" fill="#3b2a20"/>
      <rect x="23" y="57.5" width="18" height="5" rx="1" fill="currentColor" opacity="0.85"/>
    </svg>`;
  }

  /** One row: position (a trophy for the top 3), avatar, name with country and level pills, the Hunt Score. Opens the profile. */
  function makeBoardRow(entry, position, isMe = false) {
    const row = make("li");
    const top = position <= PODIUM;
    const link = makeNavLink(`board-row${top ? ` board-row--top board-row--${position}` : ""}${isMe ? " board-row--me" : ""}`
      + `${entry.champion ? " board-row--champion" : ""}`, { u: entry.steamid });
    link.addEventListener("click", () => { fromBoard = true; });   // Eeny, Meeny, Miny, Moe
    const pos = make("span", "board-pos", top ? "" : String(position));
    if (top) {
      pos.innerHTML = trophySvg(position);   // our own SVG, the number is an integer
      pos.setAttribute("aria-label", `Place ${position}`);
    }
    const place = make("span", "board-place");
    place.appendChild(pos);
    if (entry.moved) place.appendChild(makeMoved(entry.moved));
    link.append(place, crownAvatar(makeImage("board-avatar", entry.avatar), entry.champion));
    const who = make("span", "board-who");
    // The name, then the country and level pills (as on a profile); the name gives way when space is short.
    const line = make("span", "board-line");
    line.appendChild(make("span", "board-name", entry.name || "Steam player"));
    const country = makeCountryBadge(entry.country);
    if (country) line.appendChild(country);
    if (Number.isInteger(entry.level)) line.appendChild(makeLevelBadge(entry.level));
    // Every flair the player has, as on their profile: Developer, Friend of Cheevio, then Grand Collector.
    for (const flair of flairsFor(entry.steamid)) line.appendChild(makeFlair(flair));
    if (entry.games >= EXPEDITION_LIBRARY) line.appendChild(makeHoardFlair());
    if (entry.champion) line.appendChild(makeChampionFlair(entry.championFor));
    if (isMe) line.appendChild(make("span", "board-you", "You"));   // after the flairs, so a long name never hides it
    const medals = makeMedals(entry.medals);
    if (medals) line.appendChild(medals);   // at the line's far right, apart from the flairs (CSS)
    who.append(line);
    const meta = [];
    if (entry.games) meta.push(counted(entry.games, "game"));
    if (entry.counted) meta.push(`counted ${format.ago(entry.counted)}`);
    who.append(make("span", "board-meta", meta.join(" · ")));
    const points = make("span", "board-score");
    points.append(make("span", "board-score-value", format.number(entry.score)), make("span", "board-score-label", "Hunt Score"));
    link.append(who, points);
    row.appendChild(link);
    return row;
  }

  // --- Compare two players (?u=…&vs=…) ---------------------------------------------------------------------

  const COMPARE_GAMES = 12;   // games in common shown before "Show all"
  // Two arrows, one each way.
  const COMPARE_ICON = '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" '
    + 'stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 5.5h10M10 3l2.5 2.5L10 8M13.5 10.5h-10M6 8l-2.5 2.5L6 13"/></svg>';
  // Crossed swords ("Challenge a friend", next to Compare's arrows).
  const CHALLENGE_ICON = '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" '
    + 'stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 2.5l8.5 8.5M13.5 2.5L5 11M8.5 13l4.5-4.5M3 8.5L7.5 13M11 11l2.5 2.5M5 11l-2.5 2.5"/></svg>';

  /** "Compare" on a profile: opens a small form under the links, for a friend's profile (or "With me"). */
  function makeCompareAction(input, profile) {
    const button = make("button", "player-action player-action--compare");
    button.type = "button";
    button.innerHTML = COMPARE_ICON;   // our own SVG
    button.append("Compare");
    button.title = "Compare this profile with a friend's";
    button.setAttribute("aria-expanded", "false");
    button.addEventListener("click", () => {
      const text = button.closest(".player-text");
      const open = text.querySelector(".compare-form");
      button.setAttribute("aria-expanded", String(!open));
      if (open) return open.remove();
      text.appendChild(makeCompareForm(input, profile));
      text.querySelector(".compare-form input")?.focus();
    });
    return button;
  }

  /**
   * Around a compare that can't be shown: "← Back to <profile>" and the compare form again, for the
   * profile at `input`. Without one: a way home. `failed`: the profile that can't be compared (not offered
   * again as "With me"); `typed`: what the form's box starts with.
   */
  function addCompareExit(input, profile, { failed = "", typed = "" } = {}) {
    const back = makeNavLink("back", input ? { u: profileKey(input) } : {});
    back.textContent = input ? `← Back to ${profile?.name || profileKey(input)}` : "← Back to the home page";
    app.prepend(back);
    if (!input) return;
    const again = make("section", "compare-again");
    const form = makeCompareForm(input, profile ?? {}, failed);
    form.querySelector("input").value = typed;
    again.append(make("p", "compare-invite", `Compare ${profile?.name || profileKey(input)} with someone else:`), form);
    app.append(again);
  }

  function makeCompareForm(input, profile, failed = "") {
    const box = make("div", "compare-form");
    const form = make("form", "search search--small compare-search");
    form.setAttribute("role", "search");
    const field = make("input");
    Object.assign(field, { name: "friend", type: "text", autocomplete: "off", spellcheck: false, placeholder: "Friend's profile link or name" });
    field.setAttribute("aria-label", "Friend's Steam profile link or custom name");
    const submit = make("button", "button", "Compare");
    submit.type = "submit";
    form.append(field, submit);
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const friend = profileKey(field.value);
      if (!friend) return field.focus();
      go({ u: profileKey(input), vs: friend });
    });
    box.appendChild(form);
    // "With me": the visitor's own profile (the heart on the home page) on the left.
    const mine = myProfile();
    const isFailed = failed && [mine?.input, mine?.steamid].some((key) => key && profileKey(key).toLowerCase() === profileKey(failed).toLowerCase());
    if (mine?.input && mine.steamid !== profile.steamid && !isFailed) {
      const me = makeNavLink("compare-me", { u: mine.input, vs: profileKey(input) });
      if (mine.avatar) me.appendChild(makeImage("compare-me-avatar", mine.avatar));
      me.append("With me");
      me.title = `Compare with ${mine.name || "your profile"}`;
      box.appendChild(me);
    }
    return box;
  }

  /**
   * Two players side by side: each is loaded in turn (as their own page would, so the second costs
   * a lookup unless it was opened before), then their numbers and the games they both own.
   */
  async function showCompare(inputA, inputB) {
    const seenBefore = { ...siteState().seen };   // the profiles opened before this compare (One Batch, Two Batch)
    clearInterval(viewTimer);
    onProgress = null;
    topSearch.elements.profile.value = "";
    setTitle("Compare");
    const here = () => {
      const params = new URLSearchParams(location.search);
      return params.get("u") === inputA && params.get("vs") === inputB && !params.get("app");
    };
    const same = (profile) => {
      app.replaceChildren(makeMessage("That's the same profile", "Pick someone else to compare with."));
      addCompareExit(inputA, profile);
    };
    const comparable = (profile) => Boolean(profile?.public && profile.games?.length);
    const keyA = profileKey(inputA).toLowerCase();
    if (keyA === profileKey(inputB).toLowerCase()) {
      // Nothing is loaded for this, so Self-Love only counts for a profile that has been opened here.
      const known = player.input === keyA && player.profile ? player.profile : (await store.get(keyA).catch(() => null))?.profile;
      if (!here()) return;
      if (comparable(known)) unlockSite("self-love");
      return same(known);
    }
    const asks = [];
    for (const input of [inputA, inputB]) if (await lookupNeedsAsk(input)) asks.push(input);
    if (!here()) return;
    if (asks.length) return showLookupAsk(asks, () => showCompare(inputA, inputB));

    // Both sides load at the same time: one into `player` (the side already on screen, if either
    // is, so it isn't loaded again), the other into compareLoad.
    const keys = [inputA, inputB].map((input) => profileKey(input).toLowerCase());
    const main = Math.max(0, keys.indexOf(player.input));
    const states = keys.map((_, i) => (i === main ? player : compareLoad));
    const loads = [inputA, inputB].map((input, i) => loadInto(states[i], input));
    for (const load of loads) load.catch(() => {});   // each is awaited (and its error shown) below

    // One side can't be compared (its error is on screen): a way back to the other one, and the form to try
    // someone else with it. `typed`: put in the form's box, to correct.
    const inputs = [inputA, inputB];
    const offerExit = async (failed, typed = "") => {
      const other = sides[0]?.profile ?? await loads[1 - failed].catch(() => null);
      if (!here()) return;
      if (comparable(other)) addCompareExit(inputs[1 - failed], other, { failed: inputs[failed], typed });
      else addCompareExit("", null);
    };

    const sides = [];
    for (const i of [0, 1]) {
      const state = states[i];
      app.replaceChildren(makeLoading(sides.length ? "Looking up the second profile…" : "Looking up the first profile…"));
      let profile;
      try {
        profile = await loads[i];
      } catch (error) {
        if (!here()) return;
        showProfileError(error);
        // (Not over a human check: that one carries on by itself.)
        if (error.status !== 403) await offerExit(i, error.status === 404 ? inputs[i] : "");
        return;
      }
      if (!here()) return;
      if (sides[0]?.profile.steamid === profile.steamid) { unlockSite("self-love"); return same(profile); }
      if (!comparable(profile)) {
        app.replaceChildren(makePlayerHeader(profile), subMessage(
          !profile.public ? "This profile is private" : "No games to compare",
          "Cheevio can only compare public Steam profiles whose game details are public too."));
        await offerExit(i);
        return;
      }
      rememberProfile(profile, state.input);
      if (state.checked < profile.games.length) {
        await new Promise((resolve) => showPlayerLoading(profile, makePlayerHeader(profile), here, resolve, state));
        if (!here()) return;
      }
      sides.push({ input: state.input, profile, progress: state.progress });
    }
    setTitle(`${sides[0].profile.name} vs ${sides[1].profile.name}`);
    unlockSite("rival");   // (and every cheevo below: only once both profiles are in)
    const ids = sides.map((side) => side.profile.steamid);
    if (ids.every((id) => seenBefore[id])) unlockSite("one-batch");
    const me = myProfile()?.steamid;
    if (me && !ids.includes(me)) unlockSite("matchmaker");
    if (me && ids.includes(me)) {
      // Underdog: the other side's Hunt Score at least double yours.
      const [mine, theirs] = (ids[0] === me ? sides : [...sides].reverse()).map((side) => scoreOf(side.profile, side.progress));
      if (mine > 0 && theirs >= 2 * mine) unlockSite("underdog");
      // Nemesis: the same other hunter, compared with on 5 different days (this device's days).
      const other = ids.find((id) => id !== me);
      if (other) {
        const state = siteState();
        const today = new Date().toDateString();
        const rivals = { ...(state.rivals ?? {}) };
        const days = rivals[other] ?? [];
        if (!days.includes(today)) {
          rivals[other] = [...days, today].slice(-5);
          const kept = Object.fromEntries(Object.entries(rivals).sort((a, b) => b[1].length - a[1].length).slice(0, SITE_LIST_MAX));
          memory.set(SITE_KEY, { ...state, rivals: kept });
        }
        if ((rivals[other] ?? []).length >= 5) unlockSite("nemesis");
        // Far Lands: the other hunter's country is on another continent than yours.
        const [where, there] = (ids[0] === me ? sides : [...sides].reverse())
          .map((side) => CONTINENT.get(String(side.profile.country ?? "").toUpperCase()));
        if (where && there && where !== there) unlockSite("far-lands");
        const [meSide, otherSide] = ids[0] === me ? sides : [...sides].reverse();
        // Great Minds Think Alike: the same game played most in the last two weeks.
        const topNow = (side) => side.profile.games.filter((game) => Number(game.recent) > 0)
          .sort((a, b) => b.recent - a.recent)[0]?.appid;
        if (topNow(meSide) && topNow(meSide) === topNow(otherSide)) unlockSite("great-minds");
        // Kindred Spirits: 5+ games both of you have perfect (the base set done, as everywhere else).
        const perfectOf = (side) => new Set(side.profile.games
          .filter((game) => summarizeFrom(side.progress, game).perfect).map((game) => game.appid));
        const theirPerfect = perfectOf(otherSide);
        if ([...perfectOf(meSide)].filter((appid) => theirPerfect.has(appid)).length >= 5) unlockSite("kindred-spirits");
        // Generation Gap: Steam accounts made 10+ years apart.
        const [born, theyBorn] = [meSide, otherSide].map((side) => Number(side.profile.created) || 0);
        if (born && theyBorn && Math.abs(born - theyBorn) >= 10 * 365.25 * 86400) unlockSite("generation-gap");
      }
    }
    const friends = siteState().friends ?? [];
    const friend = me && ids.includes(me) ? ids.find((id) => id !== me && friends.includes(id)) : null;
    if (friend) {
      unlockSite("fist-my-bump");
      const state = siteState();
      const compared = [...new Set([...(state.comparedFriends ?? []), friend])].slice(-SITE_LIST_MAX);
      memory.set(SITE_KEY, { ...state, comparedFriends: compared });
      if (compared.length >= 3) unlockSite("preem-choom");
    }
    app.replaceChildren(makeComparePage(sides, inputA, inputB));
    fadeIn(app);
  }

  /** One player's numbers for Compare. */
  function compareNumbers({ profile, progress }) {
    const summaries = profile.games.map((game) => summarizeFrom(progress, game)).filter((game) => game.loaded && game.total);
    const started = summaries.filter((game) => game.unlocked);
    let rarest = null;
    for (const list of progress.values()) {
      for (const item of list ?? []) {
        if (item.achieved && Number.isFinite(item.percent) && (rarest == null || item.percent < rarest)) rarest = item.percent;
      }
    }
    return {
      games: new Map(summaries.map((game) => [game.appid, game])),
      score: scoreOf(profile, progress),
      perfect: summaries.filter((game) => game.perfect).length,
      achievements: summaries.reduce((sum, game) => sum + game.unlocked, 0),
      average: started.length ? started.reduce((sum, game) => sum + game.completion, 0) / started.length : 0,
      started: started.length,
      playtime: profile.games.reduce((sum, game) => sum + (Number(game.playtime) || 0), 0),
      rarest,
    };
  }

  function makeComparePage(sides, inputA, inputB) {
    const [a, b] = sides.map(compareNumbers);
    const [nameA, nameB] = sides.map((side) => side.profile.name || "Steam player");
    const page = make("section", "compare");

    // Head to head: each player with their Hunt Score, the one ahead marked.
    const head = make("div", "compare-head");
    const lead = a.score - b.score;
    head.append(
      makeCompareSide(sides[0], a.score, lead > 0 ? lead : 0),
      make("span", "compare-vs", "vs"),
      makeCompareSide(sides[1], b.score, lead < 0 ? -lead : 0),
    );
    const links = make("p", "player-links compare-links");
    const swap = makeNavLink("player-action player-action--compare", { u: inputB, vs: inputA });
    swap.innerHTML = COMPARE_ICON;   // our own SVG
    swap.append("Swap sides");
    links.append(swap, makeCopyLink(() => location.href));
    [...links.children].forEach(iconizeAction);
    page.append(head, links);

    // The numbers, row by row: the better one lit up, a bar showing the split.
    const rows = [
      ["Hunt Score", a.score, b.score, format.number],
      ["Perfect games", a.perfect, b.perfect, format.number],
      ["Achievements", a.achievements, b.achievements, format.number],
      ["Avg. completion", a.average, b.average, format.completion],
      ["Games started", a.started, b.started, format.number],
      ["Rarest achievement", a.rarest, b.rarest, (value) => (value == null ? "–" : format.percent(value)), true],
      ["Time played", a.playtime, b.playtime, (value) => format.playtime(value) || "0 h"],
    ];
    let winsA = 0;
    let winsB = 0;
    const stats = make("div", "compare-stats");
    for (const [label, left, right, show, lowerWins] of rows) {
      const known = left != null && right != null;
      const aWins = known && left !== right && (lowerWins ? left < right : left > right);
      const bWins = known && left !== right && !aWins;
      if (aWins) winsA++;
      if (bWins) winsB++;
      const row = make("div", "compare-row");
      const middle = make("div", "compare-row-middle");
      middle.appendChild(make("span", "compare-row-label", label));
      // The split: each side's share (for "rarest", the rarer side gets the bigger share).
      const weight = (value) => (lowerWins ? (value ? 1 / value : 0) : value || 0);
      const sum = weight(left) + weight(right);
      const split = make("div", "compare-split");
      const leftPart = make("span", `compare-split-part compare-split-part--a${aWins ? " is-ahead" : ""}`);
      const rightPart = make("span", `compare-split-part compare-split-part--b${bWins ? " is-ahead" : ""}`);
      leftPart.style.flexGrow = String(sum ? weight(left) / sum : 0.5);
      rightPart.style.flexGrow = String(sum ? weight(right) / sum : 0.5);
      split.append(leftPart, rightPart);
      middle.appendChild(split);
      row.append(
        make("span", `compare-value compare-value--a${aWins ? " is-ahead" : ""}`, show(left)),
        middle,
        make("span", `compare-value compare-value--b${bWins ? " is-ahead" : ""}`, show(right)),
      );
      stats.appendChild(row);
    }
    const verdict = winsA === winsB
      ? `Dead even: ${winsA} each.`
      : `${winsA > winsB ? nameA : nameB} leads ${Math.max(winsA, winsB)} of ${rows.length}.`;
    page.append(make("h2", "compare-heading", verdict), stats);

    // The games both own (with achievements), the ones both have started first.
    const common = [...a.games.values()].filter((game) => b.games.has(game.appid))
      .map((game) => ({ game, mine: game, theirs: b.games.get(game.appid) }));
    const section = make("section", "compare-games");
    section.appendChild(make("h2", "compare-heading", `${counted(common.length, "game")} in common`));
    if (!common.length) {
      section.appendChild(make("p", "compare-note", "No games with achievements that you both own."));
      page.appendChild(section);
      return page;
    }
    const perfect = (game) => game.perfect;
    const both = common.filter((item) => perfect(item.mine) && perfect(item.theirs)).length;
    const onlyA = common.filter((item) => perfect(item.mine) && !perfect(item.theirs)).length;
    const onlyB = common.filter((item) => !perfect(item.mine) && perfect(item.theirs)).length;
    section.appendChild(make("p", "compare-note",
      `Perfect for both: ${format.number(both)} · only ${nameA}: ${format.number(onlyA)} · only ${nameB}: ${format.number(onlyB)}`));
    const startedBoth = (item) => (item.mine.unlocked > 0) + (item.theirs.unlocked > 0);
    common.sort((x, y) => startedBoth(y) - startedBoth(x)
      || Math.max(y.mine.completion, y.theirs.completion) - Math.max(x.mine.completion, x.theirs.completion)
      || x.game.name.localeCompare(y.game.name));

    const list = make("div", "compare-list");
    const labels = make("div", "compare-game compare-game--labels");
    labels.append(make("span", ""), make("span", ""), make("span", "compare-who", nameA), make("span", "compare-who", nameB));
    list.appendChild(labels);
    const addRows = (items) => {
      for (const { game, mine, theirs } of items) {
        const row = make("div", "compare-game");
        const link = makeNavLink("compare-game-name", { u: inputA, app: game.appid });
        link.textContent = game.name;
        row.append(makeArt("compare-game-art", game.appid), link,
          makeCompareProgress(mine, mine.completion > theirs.completion),
          makeCompareProgress(theirs, theirs.completion > mine.completion));
        list.appendChild(row);
      }
    };
    addRows(common.slice(0, COMPARE_GAMES));
    section.appendChild(list);
    if (common.length > COMPARE_GAMES) {
      const more = make("button", "button compare-more", `Show all ${format.number(common.length)}`);
      more.type = "button";
      more.addEventListener("click", () => {
        addRows(common.slice(COMPARE_GAMES));
        more.remove();
      });
      section.appendChild(more);
    }
    page.appendChild(section);
    return page;
  }

  /** One side of the head to head: avatar, name and Hunt Score; "Ahead by …" for the leader. */
  function makeCompareSide(side, total, ahead) {
    const box = makeNavLink(`compare-side${ahead ? " compare-side--ahead" : ""}`, { u: side.input });
    box.appendChild(makeImage("compare-avatar", side.profile.avatar));
    box.appendChild(make("span", "compare-name", side.profile.name || "Steam player"));
    box.append(make("span", "compare-score", format.number(total)), make("span", "compare-score-label", "Hunt Score"));
    box.appendChild(make("span", "compare-ahead", ahead ? `Ahead by ${format.number(ahead)}` : ""));
    return box;
  }

  /** A game's completion for one side: a small bar and the percent (lit up when ahead). */
  function makeCompareProgress(game, ahead) {
    const box = make("div", `compare-progress${ahead ? " is-ahead" : ""}`);
    box.append(makeProgressBar(game.completion, "", game.perfect),
      make("span", "compare-percent", `${format.completion(game.completion)} · ${game.unlocked}/${game.total}`));
    return box;
  }

  // --- Wrapped: a player's year in review ----------------------------------------------------------------

  const MONTHS = Array.from({ length: 12 }, (_, month) =>
    new Intl.DateTimeFormat(undefined, { month: "short" }).format(new Date(2000, month, 1)));
  const WRAPPED_TOP = 5;   // games in "Most unlocks"

  /** The year Wrapped opens on: this one, or last year's during January (when it's just finished). */
  function wrappedYear() {
    const now = new Date();
    return now.getMonth() === 0 ? now.getFullYear() - 1 : now.getFullYear();
  }

  /** "2026-12-06" for a Unix time, in the visitor's own time zone. */
  function dayKey(seconds) {
    const date = new Date(seconds * 1000);
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  }

  /** Everything Wrapped shows for one year, from the achievements loaded so far. */
  function wrappedNumbers(profile, year) {
    const from = new Date(year, 0, 1).getTime() / 1000;
    const to = new Date(year + 1, 0, 1).getTime() / 1000;
    const lastFrom = new Date(year - 1, 0, 1).getTime() / 1000;
    // A year still running is compared with the same stretch of the one before (Jan 1 to today's date),
    // not all of it: a part year against a whole one always looks like a drop.
    const today = new Date();
    const running = today.getFullYear() === year;
    const lastTo = running ? new Date(year - 1, today.getMonth(), today.getDate() + 1).getTime() / 1000 : from;
    const until = running ? today.toLocaleDateString(undefined, { month: "short", day: "numeric" }) : null;
    const all = unlockedAchievements(profile).filter((item) => item.time);
    const unlocks = all.filter((item) => item.time >= from && item.time < to).sort((a, b) => a.time - b.time);
    const lastYearUnlocks = all.filter((item) => item.time >= lastFrom && item.time < lastTo).length;

    const months = new Array(12).fill(0);
    const days = new Map();
    const perGame = new Map();
    for (const item of unlocks) {
      months[new Date(item.time * 1000).getMonth()]++;
      const key = dayKey(item.time);
      days.set(key, (days.get(key) ?? 0) + 1);
      const entry = perGame.get(item.game.appid) ?? { game: item.game, count: 0 };
      entry.count++;
      perGame.set(item.game.appid, entry);
    }

    // The longest run of days in a row with at least one unlock.
    let streak = 0;
    let run = 0;
    let previous = null;
    for (const key of [...days.keys()].sort()) {
      const date = new Date(`${key}T12:00:00`);
      run = previous && Math.round((date - previous) / (DAY * 1000)) === 1 ? run + 1 : 1;
      streak = Math.max(streak, run);
      previous = date;
    }
    const busiestDay = [...days.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0] ?? null;

    // Games whose last missing achievement was unlocked this year (and last year, to compare).
    const perfect = profile.games.map(summarize).filter((game) => game.loaded && game.perfect);
    const perfected = perfect.filter((game) => game.lastUnlock >= from && game.lastUnlock < to)
      .sort((a, b) => a.lastUnlock - b.lastUnlock);
    const lastYearPerfected = perfect.filter((game) => game.lastUnlock >= lastFrom && game.lastUnlock < lastTo).length;

    return {
      year,
      unlocks,
      lastYear: { unlocks: lastYearUnlocks, perfected: lastYearPerfected, until },
      months,
      activeDays: days.size,
      streak,
      busiestDay,
      games: [...perGame.values()].sort((a, b) => b.count - a.count || a.game.name.localeCompare(b.game.name)),
      perfected,
      legendary: unlocks.filter((item) => rarity(item.percent)?.id === "legendary").length,
    };
  }

  /** The years with unlocks (newest first), always with this year's Wrapped year. */
  function wrappedYears(profile, current) {
    const years = new Set([wrappedYear(), current]);
    for (const item of unlockedAchievements(profile)) {
      if (item.time) years.add(new Date(item.time * 1000).getFullYear());
    }
    return [...years].sort((a, b) => b - a);
  }

  async function showWrapped(input, year) {
    unlockSite("look-back");
    const turn = routeTurn;
    app.replaceChildren(makeLoading("Looking up the profile…"));
    let profile;
    try {
      profile = await loadPlayer(input);
    } catch (error) {
      if (turn !== routeTurn) return;   // moved on meanwhile
      showProfileError(error);
      return;
    }
    const params = new URLSearchParams(location.search);
    if (!params.has("wrapped") || params.get("app") || (Number(params.get("wrapped")) || wrappedYear()) !== year) return;   // moved on meanwhile
    setTitle(`${year} Wrapped · ${profile.name}`);
    if (!profile.public || !profile.games.length) {
      app.replaceChildren(makeBack(), makeMessage("Nothing to wrap", "Cheevio can only see public profiles with public game details."));
      return;
    }
    if (player.checked < profile.games.length) {
      const stillHere = () => {
        const now = new URLSearchParams(location.search);
        return now.has("wrapped") && !now.get("app") && (Number(now.get("wrapped")) || wrappedYear()) === year;
      };
      showPlayerLoading(profile, makeBack(), stillHere, () => showWrapped(input, year));
      return;
    }

    const shareButton = makeShareButton(() => shareCardForWrapped(profile, wrappedNumbers(profile, year)));
    shareButton.classList.add("button", "button--primary");
    shareButton.classList.remove("player-action");

    const intro = make("header", "wrapped-intro");
    const years = make("nav", "segmented wrapped-years");
    years.setAttribute("aria-label", "Year");
    const status = make("div", "status");
    const body = make("div", "wrapped");
    app.replaceChildren(makeBack(), intro, status, body);

    const render = () => {
      const numbers = wrappedNumbers(profile, year);
      const done = player.checked >= profile.games.length;

      const kicker = make("p", "wrapped-kicker");
      kicker.append(makeImage("wrapped-avatar", profile.avatar), `${profile.name || "Steam player"}'s year in achievements`);
      years.replaceChildren(...wrappedYears(profile, year).map((option) => {
        const link = makeNavLink("segmented-button", { u: player.input, wrapped: option });
        link.textContent = String(option);
        if (option === year) link.setAttribute("aria-current", "page");
        return link;
      }));
      intro.replaceChildren(kicker, make("h1", "wrapped-title", `${year} Wrapped`), years, shareButton);
      updateShareButton(shareButton, profile);
      renderStatus(status, profile);
      renderWrapped(body, numbers, done);
    };
    render();
    onProgress = throttled(render);
  }

  function renderWrapped(box, numbers, done) {
    if (!numbers.unlocks.length) {
      box.replaceChildren(make("p", "games-empty", done
        ? `No achievements unlocked in ${numbers.year}.`
        : `No achievements from ${numbers.year} found yet…`));
      return;
    }

    // The big numbers. "Achievements" and "Games perfected" show the change on the year before,
    // once every game is checked (until then this year's count is still growing).
    const stats = make("section", "stats stats--wrapped");
    const tile = (value, label, note, className = "") => {
      const item = make("div", `stat ${className}`.trim());
      item.append(make("span", "stat-value", value), make("span", "stat-label", label));
      if (typeof note === "string" && note) item.append(make("span", "stat-note", note));
      else if (note) item.append(note);
      return item;
    };
    const versus = (now, before) => (done ? makeYearChange(now, before, numbers.year - 1, numbers.lastYear.until) : null);
    const achievementsTile = tile(format.number(numbers.unlocks.length), "Achievements", versus(numbers.unlocks.length, numbers.lastYear.unlocks));
    achievementsTile.title = `Unlocked from Jan 1 to ${numbers.lastYear.until ? `today (${numbers.lastYear.until})` : "Dec 31"}, ${numbers.year}. `
      + "The profile's calendar counts the last 52 weeks instead, so its total differs.";
    stats.append(
      achievementsTile,
      tile(format.number(numbers.perfected.length), numbers.perfected.length === 1 ? "Game perfected" : "Games perfected",
        versus(numbers.perfected.length, numbers.lastYear.perfected), "stat--perfect"),
      tile(format.number(numbers.games.length), "Games with unlocks"),
      tile(format.number(numbers.legendary), "Legendary unlocks", "1% of players or fewer", "stat--legendary"),
      tile(format.number(numbers.activeDays), "Days hunting"),
      tile(format.number(numbers.streak), numbers.streak === 1 ? "Day streak" : "Days in a row", "Longest streak"),
    );

    // Two feature cards: the rarest unlock and the game with the most.
    const features = make("section", "wrapped-features");
    const rarest = numbers.unlocks.filter((item) => item.percent != null).sort((a, b) => a.percent - b.percent)[0];
    if (rarest) {
      features.appendChild(makeWrappedFeature("Rarest unlock", rarest.game, rarest.name,
        `${rarest.game.name} · ${format.date(rarest.time)}`, makeRarity(rarest.percent),
        makeFramedPicture("wrapped-feature-picture", rarest.game.appid, rarest)));
    }
    const top = numbers.games[0];
    features.appendChild(makeWrappedFeature("Game of the year", top.game, top.game.name,
      `${format.number(top.count)} of your ${format.number(numbers.unlocks.length)} unlocks`, null));

    box.replaceChildren(stats, features, makeWrappedMonths(numbers), makeWrappedGames(numbers));
    if (numbers.perfected.length) box.appendChild(makeWrappedPerfected(numbers));

    const bookends = make("div", "highlights");
    const column = (title, item) => {
      const part = make("section", "highlight");
      const list = make("ol", "mini-list");
      list.appendChild(makeMiniAchievement(item, true));
      part.append(make("h2", "section-title", title), list);
      return part;
    };
    bookends.append(column(`First unlock of ${numbers.year}`, numbers.unlocks[0]),
      column("Latest unlock", numbers.unlocks[numbers.unlocks.length - 1]));
    box.appendChild(bookends);
  }

  /**
   * The change on last year: "▲ 120 (+15%) vs 2025" in green, "▼ 30 (−12%) vs 2025" in red,
   * "= Same as 2025" in grey; nothing when both years are zero. `until` ("Dec 16"): this year is still
   * running, and `before` counts last year only up to the same date ("vs 2025 to Dec 16").
   */
  function makeYearChange(now, before, lastYear, until = null) {
    if (!now && !before) return null;
    const diff = now - before;
    const when = until ? `${lastYear} to ${until}` : String(lastYear);
    const title = `${format.number(before)} in ${until ? `${lastYear}, Jan 1 to ${until}` : lastYear}`;
    if (!diff) return Object.assign(make("span", "stat-change stat-change--same", `= Same as ${when}`), { title });
    const percent = before ? ` (${diff > 0 ? "+" : "−"}${format.number(Math.abs(Math.round((diff / before) * 100)))}%)` : "";
    const change = make("span", `stat-change stat-change--${diff > 0 ? "up" : "down"}`,
      `${diff > 0 ? "▲" : "▼"} ${format.number(Math.abs(diff))}${percent} vs ${when}`);
    change.title = title;
    return change;
  }

  // picture: an achievement's framed picture, set on the corner of the game's art.
  function makeWrappedFeature(label, game, title, subtitle, badge, picture = null) {
    const card = makeNavLink("wrapped-feature", { u: player.input, app: game.appid });
    const media = make("span", "wrapped-feature-media");
    media.appendChild(makeArt("wrapped-feature-art", game.appid, game.name));
    if (picture) media.appendChild(picture);
    card.appendChild(media);
    const text = make("span", "wrapped-feature-text");
    text.append(make("span", "wrapped-feature-label", label), make("span", "wrapped-feature-title", title),
      make("span", "wrapped-feature-sub", subtitle));
    card.appendChild(text);
    if (badge) {
      badge.classList.add("wrapped-feature-badge");
      card.appendChild(badge);
    }
    return card;
  }

  /** Unlocks per month as bars, the busiest one highlighted. */
  function makeWrappedMonths(numbers) {
    const section = make("section", "wrapped-months");
    const most = Math.max(...numbers.months);
    const busiest = numbers.months.indexOf(most);
    let note = `Busiest month: ${new Intl.DateTimeFormat(undefined, { month: "long" }).format(new Date(numbers.year, busiest, 1))}`;
    if (numbers.busiestDay) {
      const [key, count] = numbers.busiestDay;
      note += ` · Best day: ${format.date(new Date(`${key}T12:00:00`).getTime() / 1000)} with ${format.number(count)}`;
    }
    section.append(make("h2", "section-title", "Month by month"), make("p", "wrapped-note", note));
    const chart = make("ol", "month-chart");
    numbers.months.forEach((count, month) => {
      const item = make("li", `month${month === busiest ? " month--busiest" : ""}`);
      item.title = `${MONTHS[month]}: ${counted(count, "achievement")}`;
      const bar = make("span", "month-bar");
      bar.style.height = `${most ? Math.max(count ? 3 : 0, (count / most) * 100) : 0}%`;
      item.append(make("span", "month-count", count ? format.number(count) : ""), make("span", "month-track"), make("span", "month-label", MONTHS[month]));
      item.querySelector(".month-track").appendChild(bar);
      chart.appendChild(item);
    });
    section.appendChild(chart);
    return section;
  }

  /** The games with the most unlocks this year, with a bar relative to the first. */
  function makeWrappedGames(numbers) {
    const section = make("section", "wrapped-games");
    section.appendChild(make("h2", "section-title", "Most unlocks"));
    const list = make("ol", "mini-list");
    const most = numbers.games[0]?.count || 1;
    for (const { game, count } of numbers.games.slice(0, WRAPPED_TOP)) {
      const row = make("li");
      const link = makeNavLink("mini wrapped-game", { u: player.input, app: game.appid });
      link.appendChild(makeImage("mini-icon", game.icon));
      const text = make("span", "mini-text");
      text.append(make("span", "mini-name", game.name), makeProgressBar((count / most) * 100, "bar--wrapped"));
      link.append(text, make("span", "wrapped-game-count", format.number(count)));
      row.appendChild(link);
      list.appendChild(row);
    }
    section.appendChild(list);
    return section;
  }

  function makeWrappedPerfected(numbers) {
    const section = make("section", "wrapped-perfected");
    section.appendChild(make("h2", "section-title", `Perfected in ${numbers.year} (${numbers.perfected.length})`));
    const list = make("ol", "game-list");
    list.append(...numbers.perfected.map(makeGameRow));   // each row shows when it was perfected
    section.appendChild(list);
    return section;
  }

  function shareCardForWrapped(profile, numbers) {
    return {
      ...playerCard(profile),
      kicker: `${numbers.year} Wrapped · my year in achievements`,
      stats: [
        [format.number(numbers.perfected.length), numbers.perfected.length === 1 ? "Game perfected" : "Games perfected", PERFECT_GRADIENT],
        [format.number(numbers.unlocks.length), "Achievements"],
        [format.number(numbers.legendary), "Legendary unlocks", "#f5c542"],
        [format.number(numbers.streak), numbers.streak === 1 ? "Day streak" : "Days in a row"],
      ],
      highlight: null,
      filename: fileName(profile.name, `-${numbers.year}-wrapped`),
    };
  }

  // --- Player: on this day ----------------------------------------------------------------------------

  /** The profile's unlocks on this month and day in past years, newest year first, and the games
   *  perfected on this day. From the achievements loaded: every game, once the load has finished. */
  function onThisDayNumbers(profile) {
    const today = new Date();
    const month = today.getMonth();
    const day = today.getDate();
    const year = today.getFullYear();
    // This month and day, but a past year (this year's unlocks today are in "Recent unlocks" already).
    const onThisDay = (seconds) => {
      const date = new Date(seconds * 1000);
      return date.getMonth() === month && date.getDate() === day && date.getFullYear() < year;
    };
    const byYear = new Map();
    for (const item of unlockedAchievements(profile)) {
      if (!item.time || !onThisDay(item.time)) continue;
      const when = new Date(item.time * 1000).getFullYear();
      const entry = byYear.get(when) ?? { year: when, unlocks: [] };
      entry.unlocks.push(item);
      byYear.set(when, entry);
    }
    const years = [...byYear.values()].sort((a, b) => b.year - a.year);
    for (const entry of years) entry.unlocks.sort((a, b) => a.time - b.time);
    // Games whose last missing achievement came on this day in a past year (that final unlock is in
    // its year's list too, as in Wrapped).
    const perfected = profile.games.map(summarize)
      .filter((game) => game.loaded && game.perfect && game.lastUnlock && onThisDay(game.lastUnlock))
      .sort((a, b) => b.lastUnlock - a.lastUnlock);
    const total = years.reduce((sum, entry) => sum + entry.unlocks.length, 0);
    return { years, perfected, total };
  }

  async function showOnThisDay(input) {
    const turn = routeTurn;
    app.replaceChildren(makeLoading("Looking up the profile…"));
    let profile;
    try {
      profile = await loadPlayer(input);
    } catch (error) {
      if (turn !== routeTurn) return;   // moved on meanwhile
      showProfileError(error);
      return;
    }
    const params = new URLSearchParams(location.search);
    if (!params.has("on-this-day") || params.get("app")) return;   // moved on meanwhile
    setTitle(`On this day · ${profile.name || "Steam player"}`);
    if (!profile.public || !profile.games.length) {
      app.replaceChildren(makeBack(), makeMessage("Nothing to look back on",
        "Cheevio can only see public profiles with public game details."));
      return;
    }
    if (player.checked < profile.games.length) {
      // Every game checked first: a day only means something once the whole library is in (as Wrapped).
      const stillHere = () => {
        const now = new URLSearchParams(location.search);
        return now.has("on-this-day") && !now.get("app");
      };
      showPlayerLoading(profile, makeBack(), stillHere, () => showOnThisDay(input));
      return;
    }

    const when = new Intl.DateTimeFormat(undefined, { month: "long", day: "numeric" }).format(new Date());
    const numbers = onThisDayNumbers(profile);
    const intro = make("header", "onthisday-intro");
    intro.appendChild(make("h1", "section-title", `On this day · ${when}`));
    const status = make("div", "status");
    const body = make("div", "onthisday");
    app.replaceChildren(makeBack(), intro, status, body);
    renderStatus(status, profile);

    if (!numbers.total && !numbers.perfected.length) {
      body.appendChild(make("p", "games-empty", `Nothing unlocked on ${when} in past years.`));
      return;
    }

    // The big numbers.
    const stats = make("section", "stats stats--onthisday");
    const tile = (value, label) => {
      const item = make("div", "stat");
      item.append(make("span", "stat-value", value), make("span", "stat-label", label));
      return item;
    };
    stats.append(
      tile(format.number(numbers.total), numbers.total === 1 ? "Unlock on this day" : "Unlocks on this day"),
      tile(format.number(numbers.years.length), numbers.years.length === 1 ? "Year with unlocks" : "Years with unlocks"),
      tile(format.number(numbers.perfected.length), numbers.perfected.length === 1 ? "Game perfected that day" : "Games perfected that day"),
    );
    body.appendChild(stats);

    // One section per year, newest first.
    for (const entry of numbers.years) {
      const section = make("section", "onthisday-year");
      section.appendChild(make("h2", "section-title", `${entry.year} · ${counted(entry.unlocks.length, "unlock")}`));
      const list = make("ol", "mini-list");
      for (const item of entry.unlocks) list.appendChild(makeMiniAchievement(item, false));
      section.appendChild(list);
      body.appendChild(section);
    }

    if (numbers.perfected.length) {
      const section = make("section", "onthisday-perfected");
      section.appendChild(make("h2", "section-title", `Perfected on this day (${format.number(numbers.perfected.length)})`));
      const list = make("ol", "game-list");
      list.append(...numbers.perfected.map(makeGameRow));
      section.appendChild(list);
      body.appendChild(section);
    }
  }

  // --- Start --------------------------------------------------------------------------------------------

  wireSearch(topSearch);
  route();
  fetchLookups();
  startPulse();
  noteSiteVisit();
  renderProfileNav();
  syncAccount();   // signed in: the latest from the account's other devices
  greetNetrunner();
  fetchVipIds();
})();
