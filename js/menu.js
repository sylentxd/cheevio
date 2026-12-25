/* Cheevio: menu.js
   The side menu's own parts (css/menu.css): the button that shrinks it, "My stats", the games closest to perfect, your
   people, the dot on Play; and on the main page "Keep hunting" and "Show all". All from what this browser has saved: it
   asks Cheevio's helper nothing (only a missing game picture's address). In the head, so a small menu starts small. */

(() => {
  "use strict";
  const SLIM = "cheevio.sideSlim", root = document.documentElement;
  if (window.cheevioApp) return addEventListener("DOMContentLoaded", () => document.querySelector('link[href*="css/menu.css"]')?.remove());   // (the desktop app has its own sidebar)
  try { root.classList.toggle("side-slim", localStorage.getItem(SLIM) === "1"); } catch {}
  addEventListener("DOMContentLoaded", () => {
    const { memory, store, api } = window.cheevio, bar = document.querySelector(".topbar");
    const el = (tag, name, text = "") => { const x = document.createElement(tag); x.className = name; x.textContent = text; return x; };

    const toggle = el("button", "side-toggle");
    toggle.type = "button";
    toggle.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M2.5 6h19M2.5 12h19M2.5 18h19"/></svg>';
    const say = () => { const slim = root.classList.contains("side-slim"); toggle.title = slim ? "Make the menu wide" : "Make the menu small"; toggle.setAttribute("aria-label", toggle.title);
      for (const x of bar.querySelectorAll(".topbar-nav")) x.title = slim ? x.textContent.trim() : ""; };   // (icons only: names on hover)
    let moving = 0;
    toggle.addEventListener("click", () => { root.classList.add("side-moving"); clearTimeout(moving); moving = setTimeout(() => root.classList.remove("side-moving"), 300);
      const slim = root.classList.toggle("side-slim"); try { localStorage.setItem(SLIM, slim ? "1" : "0"); } catch {} say(); });
    bar.prepend(toggle);

    // Icons only in the strip: their names on hover.
    for (const x of bar.querySelectorAll('.topbar-menu-link[href="?settings"], .news-pill')) x.title = x.textContent.trim();

    // The bell sits left of the name, however long that is.
    const pill = document.querySelector("[data-profile-pill]");
    new ResizeObserver(() => root.style.setProperty("--pill", `${pill.offsetWidth / parseFloat(getComputedStyle(root).fontSize)}rem`)).observe(pill);

    const mineLink = el("a", "topbar-nav side-mine"), face = el("img", "side-mine-face"), box = el("section", "side-close");
    face.alt = ""; mineLink.dataset.nav = ""; mineLink.append(face, "My stats"); mineLink.hidden = box.hidden = true;
    box.setAttribute("aria-label", "Closest to perfect");
    bar.querySelector(".logo").after(mineLink); bar.append(box); say();

    let drawn = "";
    /** Your games with achievements, from what this browser has saved (no question to the server). */
    async function games(input) {
      const saved = await store.get(input.toLowerCase());
      const owned = new Map((saved?.profile?.games ?? []).map((game) => [game.appid, game]));
      return (saved?.progress ?? []).map(([appid, all]) => {
        const list = all ?? [], base = list.filter((item) => !item.set && !item.archived), game = owned.get(appid);   // (perfect: the base set, as summarizeFrom)
        return { appid, name: game?.name, recent: game?.recent || 0, last: game?.lastPlayed || Math.max(0, ...list.map((item) => (item.achieved && item.time) || 0)),
          total: list.length, got: list.filter((item) => item.achieved).length, perfect: (base.length ? base : list).every((item) => item.achieved) };
      }).filter((game) => game.name && game.total && !game.perfect);
    }
    const closest = (all) => all.filter((game) => game.got / game.total >= 0.8)
      .sort((a, b) => (a.total - a.got) - (b.total - b.got) || b.got / b.total - a.got / a.total).slice(0, 3);
    /** A game's picture; Steam keeps newer games' elsewhere: then the store's own address, as makeArt does. */
    function picture(appid) {
      const art = el("img", "");
      art.alt = "";
      art.addEventListener("error", async () => {
        art.classList.add("is-missing");
        const found = (await api.art([appid]).catch(() => null))?.[appid]?.header;
        if (!found) return;
        art.addEventListener("load", () => art.classList.remove("is-missing"), { once: true });
        art.src = found;
      }, { once: true });
      art.src = `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${appid}/header.jpg`;
      return art;
    }
    function gameLink(name, input, game) {
      const link = el("a", name), meter = el("progress", "");
      link.href = `?${new URLSearchParams({ u: input, app: game.appid })}`; link.dataset.nav = "";
      meter.max = game.total; meter.value = game.got;
      return [link, meter];
    }

    /** Main page: "Keep hunting", the unfinished games you played last (not the ones in the menu already). */
    async function keepHunting() {
      const hero = document.querySelector("#app > .hero"), mine = memory.get("cheevio.mine");
      if (!hero || !mine || hero.querySelector(".keep")) return;
      const input = String(mine.input ?? mine.steamid), all = await games(input).catch(() => []), near = new Set(closest(all).map((game) => game.appid));
      const next = all.filter((game) => !near.has(game.appid) && (game.recent || game.last)).sort((a, b) => b.recent - a.recent || b.last - a.last).slice(0, 3);
      if (!next.length || !hero.isConnected || hero.querySelector(".keep")) return;
      const keep = el("section", "keep"), row = el("div", "keep-games");
      for (const game of next) {
        const [link, meter] = gameLink("keep-game", input, game), words = el("span", "keep-words");
        words.append(el("b", "", game.name), meter, el("small", "", `${game.got} of ${game.total} achievements`));
        link.append(picture(game.appid), words);
        row.append(link);
      }
      keep.append(el("h2", "keep-title", "Keep hunting"), row);
      hero.append(keep);
    }
    /** Your people: the pinned, then the recent profiles, as on the home page's shelf. */
    const people = el("section", "side-close side-people");
    people.setAttribute("aria-label", "Your people");
    bar.append(people);
    let peopleDrawn = "";
    function drawPeople() {
      const mine = memory.get("cheevio.mine"), same = (a, b) => Boolean(a && b) && (a.steamid && b.steamid ? a.steamid === b.steamid : a.input === b.input);
      const pinned = memory.get("cheevio.saved", []).filter((item) => item?.input && !same(item, mine));
      const recent = memory.get("cheevio.recent", []).filter((item) => item?.input && !same(item, mine) && !pinned.some((other) => same(other, item)));
      const list = [...pinned, ...recent].slice(0, 5), at = new URLSearchParams(location.search).get("u"), key = JSON.stringify([list, pinned.length, at]);
      if (key === peopleDrawn) return;
      peopleDrawn = key;
      people.hidden = false;
      people.replaceChildren(el("p", "side-close-title", "Your people"), ...(list.length ? [] : [el("p", "side-people-none", "Look someone up and they show here.")]), ...list.map((item, i) => {
        const link = el("a", "side-person"), name = String(item.name || item.input), letter = () => el("span", "side-person-face", name.trim().charAt(0).toUpperCase() || "?");
        link.href = `?${new URLSearchParams({ u: item.input })}`; link.dataset.nav = "";
        if (item.input === at) link.setAttribute("aria-current", "page");
        let art = letter();
        if (item.avatar) { art = el("img", "side-person-face"); art.alt = ""; art.addEventListener("error", () => art.replaceWith(letter()), { once: true }); art.src = item.avatar; }
        link.append(art, el("span", "side-game-name", name));
        if (i < pinned.length) { const pin = el("span", "side-person-pin", "📌"); pin.title = "Pinned"; link.append(pin); }
        return link;
      }));
    }

    /** Lights the button of the page you're on, for the pages that aren't in the menu's list; and the dot on Play until you've guessed today. */
    function mark() {
      const at = new URLSearchParams(location.search), on = (link, yes) => { if (yes) link.setAttribute("aria-current", "page"); else link.removeAttribute("aria-current"); };
      on(bar.querySelector('.news-pill[href="?news"]'), at.has("news"));
      on(bar.querySelector("[data-feats]"), at.has("achievements"));
      on(pill, at.has("account") || at.has("settings") || at.has("p"));
      const play = bar.querySelector('.topbar-nav[href="?play"]'), saved = memory.get("cheevio.guess", null), now = new Date();
      play.classList.toggle("has-game", !(saved?.day === Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86400000 && saved.guesses?.length));
    }
    document.addEventListener("click", () => setTimeout(() => { drawPeople(); mark(); }, 60));   // (a pin or a guess changes them without a new page)
    async function draw() {
      drawPeople(); mark();
      const mine = memory.get("cheevio.mine"), input = mine && String(mine.input ?? mine.steamid), at = new URLSearchParams(location.search);
      mineLink.hidden = !input;
      if (!input) { box.hidden = true; drawn = ""; return; }
      mineLink.href = `?${new URLSearchParams({ u: input })}`;
      if (mine.avatar && face.getAttribute("src") !== mine.avatar) face.src = mine.avatar;
      const here = at.get("u") === input;
      if (here && !at.has("app")) mineLink.setAttribute("aria-current", "page"); else mineLink.removeAttribute("aria-current");
      if (drawn === input && !here) return;   // (only your own page can have changed it)
      drawn = input;
      const close = closest(await games(input).catch(() => []));
      box.hidden = !close.length;
      box.replaceChildren(el("p", "side-close-title", "Closest to perfect"), ...close.map((game) => {
        const [link, meter] = gameLink("side-game", input, game), line = el("span", "side-game-line"), left = `${game.total - game.got} left`;
        link.title = `${game.name}: ${left}`;
        line.append(meter, el("span", "", left)); link.append(picture(game.appid), el("span", "side-game-name", game.name), line);
        return link;
      }));
    }
    // Main page: "Show all" under the live list, while a group has more than the two rows shown (css: .live-more).
    function liveMore() {
      const live = document.querySelector("#app > .live");
      if (!live) return;
      let more = live.querySelector(".live-more");
      if (!more) {
        more = el("button", "live-more", "Show all");
        more.type = "button";
        more.setAttribute("aria-expanded", "false");
        more.addEventListener("click", () => {
          const all = live.classList.toggle("live--all");
          more.textContent = all ? "Show less" : "Show all";
          more.setAttribute("aria-expanded", String(all));
        });
        new MutationObserver(liveMore).observe(live, { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden"] });
        live.append(more);
      }
      const hidden = ![...live.querySelectorAll(".live-col")].some((col) => col.querySelectorAll(".live-row:not([hidden])").length > 2);
      if (more.hidden !== hidden) more.hidden = hidden;
      if (more !== live.lastElementChild) live.append(more);
    }
    // Main page on a wide window: its logo (the one with the secrets: clicks, the flame's wink) stands in the top
    // strip in place of the small one, not in the welcome. Back in the welcome on a phone.
    const wide = matchMedia("(min-width: 1061px)");
    function placeLogo() {
      const title = document.querySelector("#app > .hero .hero-title"), up = bar.querySelector(".hero-logo");
      if (!title) return up?.remove();
      const own = title.querySelector(".hero-logo");
      if (own && wide.matches) { up?.remove(); title.append(el("span", "hero-title-words", "Cheevio")); bar.append(own); }
      else if (up && !wide.matches) title.replaceChildren(up);
    }
    wide.addEventListener("change", placeLogo);
    // The small menu shows bare numbers: "1 member" is 1, "172/333" is 172 (css: data-n).
    const numbers = () => { for (const x of bar.querySelectorAll(".online-count, .feats-count, .energy-value")) x.dataset.n = x.matches(".energy-value") ? x.textContent.trim().slice(0, 3) : x.textContent.match(/[\d.,\s]*\d/)?.[0].trim() ?? ""; };
    new MutationObserver(numbers).observe(bar, { childList: true, subtree: true, characterData: true });
    numbers();
    let timer = 0;
    new MutationObserver(() => { clearTimeout(timer); timer = setTimeout(draw, 250); liveMore(); placeLogo(); keepHunting(); }).observe(document.getElementById("app"), { childList: true });
    addEventListener("popstate", () => setTimeout(mark, 60));
    draw();
    liveMore();
    placeLogo();
    keepHunting();
  });
})();
