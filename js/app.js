/* Cheevio: app.js
   The whole page, in three views picked by the address:
     ./                        home: paste a Steam profile link
     ./?u=<profile>            a player: overview, rarest and recent unlocks, every game with achievements
     ./?u=<profile>&app=<id>   one game: every achievement, unlocked or not, with how rare it is

   A player's games are checked in the background, 10 at a time (most recently played first), and
   the overview fills in as they arrive. Going from a game back to the player reuses what is loaded. */

(() => {
  "use strict";
  const {
    make, makeLink, makeNavLink, makeImage, memory, format, RARITIES, rarity, headerImage, api,
  } = window.cheevio;

  const app = document.getElementById("app");
  const topSearch = document.getElementById("top-search");

  const CONCURRENT = 4;          // /progress requests running at once
  const LIST_KEY = "cheevio.list";
  const LAST_KEY = "cheevio.last";
  const STEAM_PRIVACY_URL = "https://steamcommunity.com/my/edit/settings";

  /** Everything known about the player being looked at. */
  const player = {
    input: null,          // as typed in the address (?u=)
    profile: null,        // the helper's /profile answer
    loading: null,        // the promise of that answer
    progress: new Map(),  // appid → achievements
    failed: new Set(),    // appids that could not be loaded
    checked: 0,           // games answered so far (with or without achievements)
    waitUntil: 0,         // while the helper's limit per visitor is reached: when to carry on
    outForToday: false,   // the helper's daily cap is reached: the rest waits until tomorrow
    run: 0,               // which background load is current (a new player stops the old one)
  };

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
    const query = new URLSearchParams(params).toString();
    history[replace ? "replaceState" : "pushState"](null, "", query ? `?${query}` : location.pathname);
    route();
    window.scrollTo(0, 0);
  }

  function route() {
    const params = new URLSearchParams(location.search);
    const input = params.get("u");
    const appid = Number(params.get("app"));
    onProgress = null;
    topSearch.hidden = !input;
    if (!input) return showHome();
    if (Number.isInteger(appid) && appid > 0) return showGame(input, appid);
    return showProfile(input);
  }

  // Links inside Cheevio change the view without a reload (a new tab still works as usual).
  document.addEventListener("click", (event) => {
    const link = event.target.closest("a[data-nav]");
    if (!link || event.defaultPrevented || event.button !== 0) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    go(Object.fromEntries(new URL(link.href).searchParams));
  });
  window.addEventListener("popstate", route);

  // --- Loading a player -------------------------------------------------------------------------------

  /** The player's profile (loaded once per player), and their games' progress in the background. */
  function loadPlayer(input) {
    const key = profileKey(input).toLowerCase();
    if (player.input === key && player.loading) return player.loading;

    player.input = key;
    player.profile = null;
    player.progress = new Map();
    player.failed = new Set();
    player.checked = 0;
    player.waitUntil = 0;
    player.outForToday = false;
    const run = ++player.run;

    player.loading = api.profile(input).then((profile) => {
      if (run !== player.run) return profile;
      player.profile = profile;
      if (profile.public && profile.games.length) {
        memory.set(LAST_KEY, { input: profileKey(input), name: profile.name, avatar: profile.avatar });
        loadProgress(profile, run);
      }
      return profile;
    });
    player.loading.catch(() => { if (run === player.run) player.loading = null; });
    return player.loading;
  }

  /** Every game's achievements, CONCURRENT requests at a time, most recently played first. */
  async function loadProgress(profile, run) {
    const order = [...profile.games].sort((a, b) => b.lastPlayed - a.lastPlayed || b.playtime - a.playtime);
    const batches = [];
    for (let i = 0; i < order.length; i += api.BATCH) batches.push(order.slice(i, i + api.BATCH).map((g) => g.appid));

    const worker = async () => {
      while (batches.length && run === player.run) {
        if (player.outForToday) {
          // Today's cap is reached: the rest can't be checked until tomorrow.
          const skipped = batches.flat();
          for (const appid of skipped) player.failed.add(appid);
          player.checked += skipped.length;
          batches.length = 0;
          onProgress?.();
          return;
        }
        const batch = batches.shift();
        const answer = await fetchBatch(profile.steamid, batch);
        if (run !== player.run) return;
        if (answer) {
          for (const game of answer) player.progress.set(game.appid, game.achievements);
        } else {
          for (const appid of batch) player.failed.add(appid);
        }
        player.checked += batch.length;
        onProgress?.();
      }
    };
    await Promise.all(Array.from({ length: CONCURRENT }, worker));
  }

  /**
   * One /progress request, tried a second time after a short wait. When the helper says "too many
   * requests" (its limit per visitor), wait as long as it asks and carry on: that isn't a failure.
   */
  async function fetchBatch(steamid, appids) {
    let failures = 0;
    for (let waits = 0; waits < 10 && failures < 2; ) {
      try {
        return await api.progress(steamid, appids);
      } catch (error) {
        if (error.status === 429 && error.retryAfter > 120) {
          // The daily cap, not the limit per minute: no point waiting for hours.
          player.outForToday = true;
          return null;
        }
        if (error.status === 429) {
          waits++;
          player.waitUntil = Date.now() + error.retryAfter * 1000;
          onProgress?.();
          await new Promise((resolve) => setTimeout(resolve, error.retryAfter * 1000));
          player.waitUntil = 0;
        } else {
          failures++;
          await new Promise((resolve) => setTimeout(resolve, 1500));
        }
      }
    }
    return null;
  }

  /** One game of the player, with its numbers worked out (null fields while not loaded yet). */
  function summarize(game) {
    const list = player.progress.get(game.appid);
    if (!list) return { ...game, loaded: false, total: 0, unlocked: 0, completion: 0, lastUnlock: 0, minutesPer: null };
    let unlocked = 0;
    let lastUnlock = 0;
    for (const item of list) {
      if (!item.achieved) continue;
      unlocked++;
      if (item.time > lastUnlock) lastUnlock = item.time;
    }
    const total = list.length;
    const minutesPer = unlocked && game.playtime ? game.playtime / unlocked : null;   // play time per achievement
    return { ...game, loaded: true, total, unlocked, completion: total ? (unlocked / total) * 100 : 0, lastUnlock, minutesPer };
  }

  /** Re-run `render` at most once per animation frame (progress arrives in quick bursts). */
  function throttled(render) {
    let queued = false;
    return () => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => { queued = false; render(); });
    };
  }

  // --- Shared pieces ---------------------------------------------------------------------------------

  function setTitle(text) {
    document.title = text ? `${text} | Cheevio` : "Cheevio | Your Steam achievements";
  }

  function makeProgressBar(completion, className = "") {
    const bar = make("div", `bar ${className}`.trim());
    bar.setAttribute("role", "progressbar");
    bar.setAttribute("aria-valuemin", "0");
    bar.setAttribute("aria-valuemax", "100");
    bar.setAttribute("aria-valuenow", String(Math.round(completion)));
    const fill = make("span", "bar-fill");
    fill.style.width = `${Math.min(100, Math.max(0, completion))}%`;
    if (completion >= 100) bar.classList.add("bar--perfect");
    bar.appendChild(fill);
    return bar;
  }

  /** "2.1%" coloured by rarity, with the tier in its tooltip. */
  function makeRarity(percent) {
    const tier = rarity(percent);
    const badge = make("span", `rarity${tier ? ` rarity--${tier.id}` : ""}`, format.percent(percent));
    if (tier) badge.title = `${tier.label}: ${percent.toFixed(2)}% of players have this`;
    return badge;
  }

  function makeMessage(title, text, ...extra) {
    const box = make("section", "message");
    box.append(make("h1", "message-title", title));
    if (text) box.append(make("p", "message-text", text));
    box.append(...extra);
    return box;
  }

  function makeButtonLink(text, href, primary = false) {
    return makeLink(`button${primary ? " button--primary" : ""}`, href, text);
  }

  function makeLoading(text = "Loading…") {
    return make("p", "loading", text);
  }

  /** The "Paste your Steam profile link" form, on the home page and in the top bar. */
  function wireSearch(form) {
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const input = form.elements.profile.value.trim();
      if (!input) return form.elements.profile.focus();
      form.elements.profile.blur();
      go({ u: profileKey(input) });
    });
  }

  // --- Home -------------------------------------------------------------------------------------------

  /** The big logo on the home page: the lockup picture (assets/cheevio-lockup.png). */
  function makeHeroTitle() {
    const title = make("h1", "hero-title");
    const lockup = make("img", "hero-lockup");
    lockup.src = "assets/cheevio-lockup.png";
    lockup.alt = "Cheevio";
    lockup.width = 2849;
    lockup.height = 558;
    title.appendChild(lockup);
    return title;
  }

  function makeTagline() {
    const tagline = make("p", "hero-tagline");
    tagline.append(make("strong", "hero-tagline-lead", "Achievement hunting, on your own terms."),
      "No boundaries on how you play. No limits on what you pursue. Just games, achievements, and the freedom to make every completion your own.");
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
      <button class="button button--primary" type="submit">Show achievements</button>`;
    wireSearch(form);
    hero.appendChild(form);

    const last = memory.get(LAST_KEY);
    if (last?.input) {
      const again = makeNavLink("again", { u: last.input });
      if (last.avatar) again.appendChild(makeImage("again-avatar", last.avatar));
      again.append(make("span", "", `Continue as ${last.name || last.input}`));
      hero.appendChild(again);
    }

    const note = make("p", "hero-note");
    note.append("Your Steam profile and its game details need to be public: ");
    note.appendChild(makeLink("", STEAM_PRIVACY_URL, "privacy settings ↗"));
    hero.appendChild(note);

    if (!api.enabled) hero.appendChild(make("p", "hero-note hero-note--warn", "Cheevio's Steam helper is not set up yet (js/config.js)."));
    app.replaceChildren(hero);
    if (!last?.input) form.elements.profile.focus();
  }

  // --- Player ------------------------------------------------------------------------------------------

  async function showProfile(input) {
    app.replaceChildren(makeLoading("Looking up the profile…"));
    topSearch.elements.profile.value = "";

    let profile;
    try {
      profile = await loadPlayer(input);
    } catch (error) {
      setTitle("Profile not found");
      app.replaceChildren(makeMessage(error.status === 404 ? "No such Steam profile" : "Something went wrong", error.message));
      return;
    }
    if (new URLSearchParams(location.search).get("app")) return;   // the visitor moved on meanwhile

    setTitle(profile.name);
    if (!profile.public || !profile.games.length) {
      app.replaceChildren(makePlayerHeader(profile), makeMessage(
        !profile.public ? "This profile is private" : "No games to show",
        !profile.public
          ? "Cheevio can only see public Steam profiles. If it's yours, set your profile to Public in Steam's privacy settings."
          : "Either the profile's game details are private, or it owns no games with achievements. Set \"Game details\" to Public in Steam's privacy settings.",
        makeButtonLink("Steam privacy settings ↗", STEAM_PRIVACY_URL, true),
      ));
      return;
    }

    const header = makePlayerHeader(profile);
    const stats = make("section", "stats");
    const status = make("div", "status");
    const highlights = make("div", "highlights");
    const nearly = make("section", "nearly");
    const games = makeGamesSection(profile);
    app.replaceChildren(header, stats, status, highlights, nearly, games.section);

    const render = () => {
      const summaries = profile.games.map(summarize);
      renderStats(stats, summaries);
      renderStatus(status, profile);
      renderHighlights(highlights, profile);
      renderNearlyPerfect(nearly, summaries);
      games.render(summaries);
    };
    render();
    onProgress = throttled(render);
  }

  // Flairs shown after a player's name, by SteamID64 (so they follow the account, not its custom URL).
  const FLAIRS = {
    "76561198236452270": [{ label: "Developer", kind: "developer", about: "Made Cheevio" }],
    "76561198306793291": [{ label: "VIP", kind: "vip", about: "Friend of Cheevio" }],      
    "76561198271599699": [{ label: "VIP", kind: "vip", about: "Friend of Cheevio" }],      
  };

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

  function makePlayerHeader(profile) {
    const header = make("header", "player");
    header.appendChild(makeImage("player-avatar", profile.avatar));
    const text = make("div", "player-text");
    const title = make("div", "player-title");
    title.append(make("h1", "player-name", profile.name || "Steam player"));
    if (Number.isInteger(profile.level)) title.appendChild(makeLevelBadge(profile.level));
    for (const flair of FLAIRS[profile.steamid] ?? []) title.appendChild(makeFlair(flair));
    text.appendChild(title);
    const links = make("p", "player-links");
    links.append(makeLink("", profile.url, "Steam profile ↗"));
    text.appendChild(links);
    header.appendChild(text);
    return header;
  }

  function renderStats(box, summaries) {
    const withAchievements = summaries.filter((game) => game.loaded && game.total);
    const started = withAchievements.filter((game) => game.unlocked);
    const perfect = withAchievements.filter((game) => game.unlocked === game.total);
    const unlocked = withAchievements.reduce((sum, game) => sum + game.unlocked, 0);
    const average = started.length ? started.reduce((sum, game) => sum + game.completion, 0) / started.length : 0;

    const tile = (value, label, note, className = "") => {
      const item = make("div", `stat ${className}`.trim());
      item.append(make("span", "stat-value", value), make("span", "stat-label", label));
      if (note) item.title = note;
      return item;
    };
    box.replaceChildren(
      tile(format.number(unlocked), "Achievements"),
      tile(format.number(perfect.length), "Perfect games", "Games with every achievement unlocked", "stat--perfect"),
      tile(format.completion(average), "Avg. completion", "Average completion of the games you've started"),
      tile(format.number(started.length), "Games started", "Games with at least one achievement"),
      tile(format.number(withAchievements.length), "With achievements"),
    );
  }

  function renderStatus(box, profile) {
    const total = profile.games.length;
    if (player.checked >= total) {
      box.replaceChildren();
      if (player.outForToday) {
        box.append(make("p", "status-text status-text--warn",
          `You've reached today's limit, so ${format.number(player.failed.size)} games couldn't be checked. Come back tomorrow for the rest.`));
      } else if (player.failed.size) {
        box.append(make("p", "status-text status-text--warn",
          `${format.number(player.failed.size)} games couldn't be loaded from Steam. Reload the page to try them again.`));
      }
      return;
    }
    const counted = `Checking your games: ${format.number(player.checked)} of ${format.number(total)}`;
    const text = make("p", "status-text", player.waitUntil > Date.now()
      ? `${counted}. Pausing for a minute to stay within the request limit…`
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

  // --- Player: closest to perfect --------------------------------------------------------------------

  const NEARLY_FROM = 80;     // % complete from which a game counts as "close"
  const NEARLY_SHOWN = 6;     // games shown
  const MISSING_SHOWN = 3;    // missing achievements listed per game

  /** Games at NEARLY_FROM% or more but not perfect, fewest achievements left first, with what's missing. */
  function renderNearlyPerfect(box, summaries) {
    const close = summaries
      .filter((game) => game.loaded && game.total && game.completion >= NEARLY_FROM && game.unlocked < game.total)
      .sort((a, b) => (a.total - a.unlocked) - (b.total - b.unlocked) || b.completion - a.completion)
      .slice(0, NEARLY_SHOWN);
    if (!close.length) return box.replaceChildren();

    const list = make("ol", "nearly-list");
    for (const game of close) list.appendChild(makeNearlyCard(game));
    box.replaceChildren(make("h2", "section-title", "Closest to perfect"), list);
  }

  /** Steam's guides for a game, searched for one achievement's name, top rated first. */
  const steamGuideUrl = (appid, achievement) =>
    `https://steamcommunity.com/app/${appid}/guides/?${new URLSearchParams({ searchText: achievement, browsefilter: "toprated" })}`;

  /**
   * A card: the top (icon, name, progress) opens the game in Cheevio; each missing achievement
   * below has a link to its guides on Steam (new tab).
   */
  function makeNearlyCard(game) {
    const item = make("li", "nearly-card");
    const top = makeNavLink("nearly-top", { u: player.input, app: game.appid });
    const head = make("span", "nearly-head");
    head.appendChild(makeImage("nearly-icon", game.icon));
    const text = make("span", "nearly-text");
    const left = game.total - game.unlocked;
    text.append(make("span", "nearly-name", game.name),
      make("span", "nearly-left", `${left} left · ${format.completion(game.completion)}`));
    head.appendChild(text);
    top.append(head, makeProgressBar(game.completion));

    // What's missing, easiest (most players have it) first.
    const missing = (player.progress.get(game.appid) ?? [])
      .filter((achievement) => !achievement.achieved)
      .sort((a, b) => (b.percent ?? -1) - (a.percent ?? -1));
    const rows = make("ul", "nearly-missing");
    for (const achievement of missing.slice(0, MISSING_SHOWN)) {
      const row = make("li", "nearly-missing-row");
      const guide = makeLink("nearly-guide", steamGuideUrl(game.appid, achievement.name), "Guide");
      guide.title = `Guides for "${achievement.name}" on Steam`;
      row.append(make("span", "nearly-missing-name", achievement.name), makeRarity(achievement.percent), guide);
      rows.appendChild(row);
    }
    if (missing.length > MISSING_SHOWN) {
      const more = make("li");
      const all = makeNavLink("nearly-more", { u: player.input, app: game.appid });
      all.textContent = `+${missing.length - MISSING_SHOWN} more`;
      more.appendChild(all);
      rows.appendChild(more);
    }
    item.append(top, rows);
    return item;
  }


  /** A row in "Rarest" or "Recent": the game's icon, achievement and game name, rarity, date. */
  function makeMiniAchievement(item, showWhen) {
    const row = make("li");
    const link = makeNavLink("mini", { u: player.input, app: item.game.appid });
    link.appendChild(makeImage("mini-icon", item.game.icon));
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
    ["name", "Name"],
  ];
  const SORTERS = {
    completion: (a, b) => b.completion - a.completion || b.unlocked - a.unlocked,
    recent: (a, b) => b.lastUnlock - a.lastUnlock,
    played: (a, b) => b.lastPlayed - a.lastPlayed,
    playtime: (a, b) => b.playtime - a.playtime,
    efficiency: (a, b) => (a.minutesPer ?? Infinity) - (b.minutesPer ?? Infinity),   // quickest first, unplayed last
    achievements: (a, b) => b.total - a.total,
    name: (a, b) => a.name.localeCompare(b.name),
  };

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
      button.addEventListener("click", () => { settings.filter = id; save(); render(latest); });
      filterGroup.appendChild(button);
      return button;
    });

    const search = make("input", "games-search");
    search.type = "search";
    search.placeholder = "Find a game";
    search.setAttribute("aria-label", "Find a game");
    search.addEventListener("input", () => { settings.search = search.value.trim().toLowerCase(); render(latest); });

    const sort = make("select", "games-sort");
    sort.setAttribute("aria-label", "Sort by");
    for (const [id, label] of SORTS) {
      const option = make("option", "", label);
      option.value = id;
      sort.appendChild(option);
    }
    sort.value = settings.sort;
    sort.addEventListener("change", () => { settings.sort = sort.value; save(); render(latest); });

    controls.append(filterGroup, search, sort);
    head.append(title, controls);
    const list = make("ol", "game-list");
    const empty = make("p", "games-empty");
    section.append(head, list, empty);

    function save() {
      memory.set(LIST_KEY, { filter: settings.filter, sort: settings.sort });
    }

    function render(summaries) {
      latest = summaries;
      const games = summaries.filter((game) => game.loaded && game.total);
      const counts = {
        all: games.length,
        perfect: games.filter((game) => game.unlocked === game.total).length,
        progress: games.filter((game) => game.unlocked && game.unlocked < game.total).length,
        none: games.filter((game) => !game.unlocked).length,
      };
      for (const button of filterButtons) {
        const id = button.dataset.filter;
        button.setAttribute("aria-pressed", String(id === settings.filter));
        button.textContent = `${FILTERS.find(([key]) => key === id)[1]} ${format.number(counts[id])}`;
      }

      const shown = games
        .filter((game) => settings.filter === "all"
          || (settings.filter === "perfect" && game.unlocked === game.total)
          || (settings.filter === "progress" && game.unlocked && game.unlocked < game.total)
          || (settings.filter === "none" && !game.unlocked))
        .filter((game) => !settings.search || game.name.toLowerCase().includes(settings.search))
        .sort((a, b) => SORTERS[settings.sort](a, b) || a.name.localeCompare(b.name));

      list.replaceChildren(...shown.map(makeGameRow));
      empty.textContent = shown.length ? "" : games.length ? "No games match." : "";
    }

    return { section, render };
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
    const state = game.unlocked === game.total ? " game-row--perfect" : game.unlocked ? " game-row--progress" : "";
    const link = makeNavLink(`game-row${state}`, { u: player.input, app: game.appid });
    link.appendChild(makeImage("game-row-icon", game.icon));
    const main = make("span", "game-row-main");
    const top = make("span", "game-row-top");
    const name = make("span", "game-row-name");
    if (game.total && game.unlocked === game.total) name.appendChild(makePerfectStar());
    name.append(game.name);
    top.append(name);
    if (game.playtime) {
      const time = make("span", "game-row-playtime", format.playtime(game.playtime));
      if (game.minutesPer) {
        time.append(` · ${format.perAchievement(game.minutesPer)}`);
        time.title = `${format.playtime(game.playtime)} played: about ${format.perAchievement(game.minutesPer).replace(" each", "")} per achievement unlocked`;
      }
      top.append(time);
    }
    main.append(top, makeProgressBar(game.completion));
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
    ["unlocked", "Unlocked first"],
    ["rarest", "Rarest first"],
    ["common", "Most common first"],
  ];

  async function showGame(input, appid) {
    app.replaceChildren(makeLoading());

    let profile;
    try {
      profile = await loadPlayer(input);
    } catch (error) {
      setTitle("Profile not found");
      app.replaceChildren(makeMessage("No such Steam profile", error.message));
      return;
    }
    const game = profile.games.find((item) => item.appid === appid) ?? { appid, name: `App ${appid}`, icon: "", playtime: 0, lastPlayed: 0 };
    setTitle(`${game.name} · ${profile.name}`);

    // This game first, even when the background load hasn't reached it yet.
    const [mine, schema] = await Promise.all([
      player.progress.has(appid)
        ? player.progress.get(appid)
        : api.progress(profile.steamid, [appid]).then((games) => games[0]?.achievements ?? []).catch(() => null),
      api.game(appid).catch(() => []),
    ]);
    if (Number(new URLSearchParams(location.search).get("app")) !== appid) return;   // moved on meanwhile
    if (mine && !player.progress.has(appid)) player.progress.set(appid, mine);

    if (!mine) {
      app.replaceChildren(makeBack(), makeMessage("Couldn't load this game", "Steam did not answer. Try again in a minute."));
      return;
    }

    const icons = new Map(schema.map((item) => [item.id, item]));
    const achievements = mine.map((item) => ({ ...item, ...pick(icons.get(item.id)) }));
    const summary = summarize(game);
    app.replaceChildren(makeBack(), makeGameHeader(profile, summary), makeAchievementsSection(achievements));
  }

  const pick = (schemaItem) => schemaItem
    ? { icon: schemaItem.icon, iconGray: schemaItem.iconGray, hidden: schemaItem.hidden }
    : { icon: "", iconGray: "", hidden: false };

  function makeBack() {
    const back = makeNavLink("back", { u: player.input });
    back.textContent = `← ${player.profile?.name || "Back"}`;
    return back;
  }

  function makeGameHeader(profile, game) {
    const header = make("header", "game");
    header.appendChild(makeImage("game-art", headerImage(game.appid)));
    const info = make("div", "game-info");
    const name = make("h1", "game-name");
    if (game.total && game.unlocked === game.total) name.appendChild(makePerfectStar());
    name.append(game.name);
    info.appendChild(name);

    if (game.total) {
      const numbers = make("p", "game-numbers");
      numbers.append(
        make("strong", game.unlocked === game.total ? "game-perfect" : "", format.completion(game.completion)),
        ` · ${format.number(game.unlocked)} of ${format.number(game.total)} achievements`,
      );
      if (game.playtime) numbers.append(` · ${format.playtime(game.playtime)} played`);
      info.append(numbers, makeProgressBar(game.completion, "bar--big"));
    } else {
      info.appendChild(make("p", "game-numbers", "This game has no achievements."));
    }

    const links = make("p", "game-links");
    links.append(
      makeButtonLink("Steam store ↗", `https://store.steampowered.com/app/${game.appid}/`),
      makeButtonLink("On Steam profile ↗", `https://steamcommunity.com/profiles/${profile.steamid}/stats/${game.appid}/achievements/`),
      makeButtonLink("Deals on Dealium ↗", `https://dealium.sylent.eu/game.html?app=${game.appid}`),
    );
    info.appendChild(links);
    header.appendChild(info);
    return header;
  }

  function makeAchievementsSection(achievements) {
    const section = make("section", "achievements");
    if (!achievements.length) return section;
    let sortBy = memory.get("cheevio.gameSort", "unlocked");
    if (!GAME_SORTS.some(([id]) => id === sortBy)) sortBy = "unlocked";

    const head = make("div", "games-head");
    head.appendChild(make("h2", "section-title", `Achievements (${achievements.length})`));
    const group = make("div", "segmented");
    group.setAttribute("role", "group");
    group.setAttribute("aria-label", "Sort");
    const buttons = GAME_SORTS.map(([id, label]) => {
      const button = make("button", "segmented-button", label);
      button.type = "button";
      button.addEventListener("click", () => { sortBy = id; memory.set("cheevio.gameSort", id); render(); });
      group.appendChild(button);
      return [id, button];
    });
    head.appendChild(group);

    const legend = make("p", "legend");
    for (const tier of RARITIES) {
      const item = make("span", `legend-item rarity--${tier.id}`, tier.label);
      item.title = Number.isFinite(tier.max) ? `Under ${tier.max}% of players` : "25% of players or more";
      legend.appendChild(item);
    }

    const list = make("ol", "achievement-list");
    section.append(head, legend, list);

    const byPercent = (a, b) => (b.percent ?? -1) - (a.percent ?? -1);
    function render() {
      for (const [id, button] of buttons) button.setAttribute("aria-pressed", String(id === sortBy));
      const sorted = [...achievements];
      if (sortBy === "rarest") sorted.sort((a, b) => -byPercent(a, b));
      else if (sortBy === "common") sorted.sort(byPercent);
      else {
        sorted.sort((a, b) => (b.achieved - a.achieved)
          || (a.achieved ? b.time - a.time : byPercent(a, b)));
      }
      list.replaceChildren(...sorted.map(makeAchievementRow));
    }
    render();
    return section;
  }

  function makeAchievementRow(item) {
    const row = make("li", `achievement${item.achieved ? " achievement--unlocked" : ""}`);
    row.appendChild(makeImage("achievement-icon", item.achieved ? item.icon : (item.iconGray || item.icon)));

    const text = make("div", "achievement-text");
    text.append(make("span", "achievement-name", item.name),
      make("span", "achievement-description", item.description || (item.hidden ? "Hidden achievement" : "")));
    row.appendChild(text);

    const side = make("div", "achievement-side");
    side.appendChild(makeRarity(item.percent));
    if (item.achieved) {
      const when = make("span", "achievement-when", item.time ? format.date(item.time) : "Unlocked");
      if (item.time) when.title = format.ago(item.time);
      side.appendChild(when);
    }
    row.appendChild(side);

    // A hidden one not unlocked yet: blurred until clicked, so it isn't spoiled by accident.
    if (item.hidden && !item.achieved) {
      row.classList.add("achievement--secret");
      row.tabIndex = 0;
      row.setAttribute("role", "button");
      row.setAttribute("aria-label", "Hidden achievement, click to reveal");
      const reveal = () => {
        row.classList.remove("achievement--secret");
        row.removeAttribute("role");
        row.removeAttribute("aria-label");
        row.removeAttribute("tabindex");
      };
      row.addEventListener("click", reveal, { once: true });
      row.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") { event.preventDefault(); reveal(); }
      });
    }
    return row;
  }

  // --- Start --------------------------------------------------------------------------------------------

  wireSearch(topSearch);
  route();
})();
