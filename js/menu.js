/* Cheevio: menu.js
   The side menu's own parts (css/menu.css): the button that shrinks it, "My stats", the games closest to perfect, your
   people, the dot on Play; the Friends button in the top bar; and on the main page "Keep hunting" and "Show all". All from what this
   browser has saved, but the friends: signed in, asked every FRIENDS_SECONDS while the page is in view. In the head, so a small menu starts small. */

(() => {
  "use strict";
  const SLIM = "cheevio.sideSlim", root = document.documentElement;
  if (window.cheevioApp) return addEventListener("DOMContentLoaded", () => document.querySelector('link[href*="css/menu.css"]')?.remove());   // (the desktop app has its own sidebar)
  try { root.classList.toggle("side-slim", localStorage.getItem(SLIM) === "1"); } catch {}
  addEventListener("DOMContentLoaded", () => {
    const { memory, store, api } = window.cheevio, bar = document.querySelector(".topbar"), phone = matchMedia("(max-width: 1060px)");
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
    face.alt = ""; mineLink.href = "./"; mineLink.dataset.nav = "";   // (an address from the start: app.js reads every menu link's)
    mineLink.append(face, "My stats"); mineLink.hidden = box.hidden = true;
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
      const hero = document.querySelector("#app > .hero"), mine = window.cheevio.myProfile();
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
    /**
     * Your Cheevio friends: requests waiting on you first, then who's online (a green dot), then the others with when they
     * were last here (nothing for one who hides it). "+" asks someone by their Cheevio name. In a box under the top bar's
     * Friends button (signed in only), which has how many are online on it.
     */
    const FRIENDS_SECONDS = 120, OLD_SECONDS = 20;   // (OLD: coming back to the tab asks again only when the list is older than this)
    const friends = el("section", "friends-box"), friendsHead = el("div", "side-friends-head"), friendsName = el("a", "side-close-title", "Friends"),
      friendsOnline = el("span", "side-friends-online"), adding = el("button", "side-friends-add"), form = el("form", "side-friends-form"), field = el("input", "side-friends-field"),
      ask = el("button", "side-friends-ask", "Ask"), said = el("p", "side-people-none side-friends-said"), rows = el("ul", "side-friends-list");
    friends.setAttribute("aria-label", "Friends");
    friendsName.dataset.nav = "";
    adding.type = "button"; adding.title = "Add a friend";
    adding.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>';
    adding.setAttribute("aria-label", "Add a friend"); adding.setAttribute("aria-expanded", "false");
    Object.assign(field, { type: "text", placeholder: "Their Cheevio name", maxLength: 40, autocomplete: "off", spellcheck: false });
    field.setAttribute("aria-label", "Their Cheevio name");
    ask.type = "submit"; form.hidden = said.hidden = true; said.setAttribute("role", "status");
    form.append(field, ask); friendsHead.append(friendsName, friendsOnline, adding); friends.append(friendsHead, form, said, rows);
    const friendsMini = el("button", "friends-button"), miniCount = el("span", "friends-count");
    friendsMini.type = "button"; friendsMini.title = "Friends"; friendsMini.setAttribute("aria-label", "Friends"); friendsMini.setAttribute("aria-expanded", "false");
    friendsMini.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.500 6.500 0 0 1 13 0M16 4.800a3.500 3.500 0 0 1 0 6.400M18 14.500a6.500 6.500 0 0 1 3.500 5.500"/></svg>';
    friendsMini.append(el("span", "friends-word", "Friends"), miniCount); friendsMini.hidden = friends.hidden = miniCount.hidden = true;
    document.querySelector("[data-bell]").before(friendsMini, friends);
    const openFriends = (open) => { friends.hidden = !open; friendsMini.setAttribute("aria-expanded", String(open)); if (open) loadFriends(); };
    friendsMini.addEventListener("click", () => { openFriends(friends.hidden); document.querySelector(".bottom-bar .topbar-more.is-open .topbar-more-button")?.click(); });   // (phones: it's in that menu, which makes room)
    document.addEventListener("pointerdown", (event) => { if (!friends.hidden && !friends.contains(event.target) && !friendsMini.contains(event.target)) openFriends(false); }, true);
    document.addEventListener("keydown", (event) => { if (event.key === "Escape" && !friends.hidden && form.hidden) { openFriends(false); friendsMini.focus(); } });
    friends.addEventListener("click", (event) => { if (event.target.closest("a")) setTimeout(() => openFriends(false), 0); });

    let friendsAt = 0, friendsBusy = false, friendsFor = null;
    const myName = () => (api.enabled && api.signedIn() ? String(memory.get("cheevio.accountName", "") || "") : "");
    const say2 = (text) => { said.textContent = text; said.hidden = !text; };
    const since = (at) => { const m = Math.max(1, Math.round((Date.now() / 1000 - at) / 60)); return m < 60 ? `${m}m` : m < 1440 ? `${Math.round(m / 60)}h` : m < 10080 ? `${Math.round(m / 1440)}d` : m < 525600 ? `${Math.round(m / 10080)}w` : `${Math.round(m / 525600)}y`; };
    const hunterPage = (name) => { const number = /#(\d+)$/.exec(name)?.[1]; return `?${new URLSearchParams(number ? { hunter: number } : { p: name })}`; };   // (as hunterTo in app.js)
    /** Asks for something and shows the list again; what went wrong is said under the title. */
    async function friendDo(action, name, buttons = []) {
      for (const button of buttons) button.disabled = true;
      say2("");
      try { const { viewer } = await api.account(action, { name }); await loadFriends(true); return viewer ?? {}; }
      catch (error) { say2(error.message); for (const button of buttons) button.disabled = false; return null; }
    }
    function friendRow(person, extra) {
      const row = el("li", "side-friend"), link = el("a", "side-person"), name = String(person.name), ring = el("span", "side-friend-ring");
      const letter = () => el("span", "side-person-face", name.replace(/^Hunter #/, "").charAt(0).toUpperCase() || "?");
      let art = letter();
      if (person.photo || person.avatar) { art = el("img", "side-person-face"); art.alt = ""; art.addEventListener("error", () => art.replaceWith(letter()), { once: true }); art.src = person.photo ? api.photo(person.photo) : person.avatar; }
      ring.append(art);
      link.href = hunterPage(name); link.dataset.nav = "";
      link.append(ring, el("span", "side-game-name", name));
      row.append(link); extra(row, link, ring);
      return row;
    }
    function drawFriends(incoming, list) {
      const online = list.filter((person) => person.online?.now).length;
      const order = [...list].sort((a, b) => Boolean(b.online?.now) - Boolean(a.online?.now) || (b.online?.last ?? 0) - (a.online?.last ?? 0) || a.name.localeCompare(b.name));
      friendsOnline.textContent = online ? `${online} online` : "";
      miniCount.textContent = online; miniCount.hidden = !online; friendsMini.title = `${online} ${online === 1 ? "friend" : "friends"} online`; friendsMini.setAttribute("aria-label", friendsMini.title);
      rows.replaceChildren(...incoming.map((person) => friendRow(person, (row, link) => {
        row.classList.add("side-friend--asks"); link.title = `${person.name} wants to be your friend`;
        const yes = el("button", "side-friend-yes", "✓"), no = el("button", "side-friend-no", "×");
        for (const [button, label, action] of [[yes, "Accept", "friend-add"], [no, "Decline", "friend-remove"]]) {
          button.type = "button"; button.title = label; button.setAttribute("aria-label", `${label} ${person.name}`);
          button.addEventListener("click", () => friendDo(action, person.name, [yes, no]));
        }
        row.append(yes, no);
      })), ...order.map((person) => friendRow(person, (row, link, ring) => {
        const now = Boolean(person.online?.now), last = person.online?.last;
        row.classList.toggle("is-online", now);
        if (now) ring.append(el("i", "side-friend-dot"));
        link.title = now ? `${person.name} is online` : last ? `${person.name}, last online ${window.cheevio.format.ago(last)}` : person.name;
        const write = el("button", "side-friend-write");
        write.type = "button"; write.title = "Message"; write.setAttribute("aria-label", `Message ${person.name}`);
        write.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5h16v11H9l-5 4Z"/></svg>';
        write.addEventListener("click", () => { openFriends(false); window.cheevio.chats.open({ name: person.name }); });
        row.append(write);
        if (now) link.append(el("span", "side-friend-when", "Online")); else if (last) link.append(el("span", "side-friend-when", since(last)));
      })));
      if (!incoming.length && !list.length) rows.append(el("li", "side-people-none", "No friends yet. Press + and type their Cheevio name."));
    }
    async function loadFriends(now = false) {
      const name = myName();
      if (name !== friendsFor) {   // signed in or out since
        friendsFor = name; friendsAt = 0; rows.replaceChildren(); friendsOnline.textContent = ""; say2("");
        friendsMini.hidden = !name; form.hidden = miniCount.hidden = true; adding.setAttribute("aria-expanded", "false");
        if (name) friendsName.href = `${hunterPage(name)}&tab=people`; else openFriends(false);
      }
      if (!name || (friendsBusy && !now) || (!now && Date.now() - friendsAt < OLD_SECONDS * 1000)) return;
      friendsBusy = true;
      try {
        const [{ incoming }, { people: list }] = await Promise.all([api.account("friends"), api.account("people", { name, kind: "friends" })]);
        if (name !== myName()) return;
        friendsAt = Date.now();
        drawFriends(incoming, list);
      } catch { if (!friendsAt) rows.replaceChildren(el("li", "side-people-none", "Your friends didn't load. It tries again in a moment.")); }   // (else: the list as it was)
      finally { friendsBusy = false; }
    }
    adding.addEventListener("click", () => { form.hidden = !form.hidden; adding.setAttribute("aria-expanded", String(!form.hidden)); say2(""); if (!form.hidden) field.focus(); });
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const name = field.value.trim();
      if (!name) return;
      const viewer = await friendDo("friend-add", name, [ask]);
      ask.disabled = false;
      if (!viewer) return field.focus();
      field.value = ""; form.hidden = true; adding.setAttribute("aria-expanded", "false");
      say2(viewer.friend === "friends" ? `You and ${name} are friends.` : `Asked ${name}. They see it in their notifications.`);
    });
    form.addEventListener("keydown", (event) => { if (event.key === "Escape") { form.hidden = true; adding.setAttribute("aria-expanded", "false"); adding.focus(); } });
    const friendsTurn = () => { if (!document.hidden) loadFriends(); };
    setInterval(friendsTurn, FRIENDS_SECONDS * 1000);
    document.addEventListener("visibilitychange", friendsTurn);

    // Phones and small windows: a bar at the bottom with the main pages. "More" is the top bar's own menu, moved here with Friends in it.
    const low = el("nav", "bottom-bar"), more = document.querySelector(".topbar-more"), moreSpot = document.createComment(""), friendsSpot = document.createComment("");
    const icon = (body) => `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
    const lowLink = (href, name, art) => { const link = el("a", "bottom-link"); link.href = href; link.dataset.nav = ""; link.innerHTML = art; link.append(el("span", "", name)); return link; };
    const lowHome = lowLink("./", "Home", icon('<path d="M4 11 12 4l8 7v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1Z"/>')),
      lowMine = lowLink("./", "My stats", icon('<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>')),
      lowBoard = lowLink("?board", "Scoreboard", bar.querySelector('.topbar-nav[href="?board"] svg').outerHTML),
      lowPlay = lowLink("?play", "Play", bar.querySelector('.topbar-nav[href="?play"] svg').outerHTML);
    low.setAttribute("aria-label", "Main pages");
    low.append(lowHome, lowMine, lowBoard, lowPlay);
    more.querySelector(".topbar-more-button").append(el("span", "bottom-word", "More"));
    more.before(moreSpot); friendsMini.before(friendsSpot);
    document.body.append(low);
    function placeMenu() {
      if (phone.matches) { low.append(more, friends); more.querySelector(".topbar-more-panel").prepend(friendsMini); }
      else { moreSpot.after(more); friendsSpot.after(friendsMini, friends); }
    }
    phone.addEventListener("change", placeMenu);
    placeMenu();

    /** Your people: the pinned, then the recent profiles, as on the home page's shelf. */
    const people = el("section", "side-close side-people");
    people.setAttribute("aria-label", "Your people");
    bar.append(people);
    let peopleDrawn = "";
    function drawPeople() {
      const mine = window.cheevio.myProfile(), same = (a, b) => Boolean(a && b) && (a.steamid && b.steamid ? a.steamid === b.steamid : a.input === b.input);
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
      on(document.querySelector('.news-pill[href="?news"]'), at.has("news"));
      on(document.querySelector("[data-feats]"), at.has("achievements"));
      on(lowHome, ![...at.keys()].length); on(lowBoard, at.has("board")); on(lowPlay, at.has("play"));
      on(pill, at.has("account") || at.has("settings") || at.has("p"));
      const play = bar.querySelector('.topbar-nav[href="?play"]'), saved = memory.get("cheevio.guess", null), now = new Date();
      for (const link of [play, lowPlay]) link.classList.toggle("has-game", !(saved?.day === Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86400000 && saved.guesses?.length));
    }
    document.addEventListener("click", () => setTimeout(() => { drawPeople(); mark(); }, 60));   // (a pin or a guess changes them without a new page)
    async function draw() {
      friendsTurn(); drawPeople(); mark();
      const mine = window.cheevio.myProfile(), input = mine && String(mine.input ?? mine.steamid), at = new URLSearchParams(location.search);
      mineLink.hidden = lowMine.hidden = !input;
      if (!input) { box.hidden = true; drawn = ""; return; }
      mineLink.href = lowMine.href = `?${new URLSearchParams({ u: input })}`;
      face.style.display = mine.avatar ? "" : "none"; if (!mine.avatar) face.removeAttribute("src"); else if (face.getAttribute("src") !== mine.avatar) face.src = mine.avatar;
      const here = at.get("u") === input;
      for (const link of [mineLink, lowMine]) if (here && !at.has("app")) link.setAttribute("aria-current", "page"); else link.removeAttribute("aria-current");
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
    // Main page: its logo (the one with the secrets: clicks, the flame's wink) stands in the top bar in place of the
    // small one, not in the welcome.
    function placeLogo() {
      const title = document.querySelector("#app > .hero .hero-title"), up = bar.querySelector(".hero-logo");
      if (!title) return up?.remove();
      const own = title.querySelector(".hero-logo");
      if (own) { up?.remove(); title.append(el("span", "hero-title-words", "Cheevio")); bar.append(own); }
    }
    // The small menu shows bare numbers: "1 member" is 1, "172/333" is 172 (css: data-n).
    const numbers = () => { for (const x of bar.querySelectorAll(".online-count, .feats-count, .energy-value")) x.dataset.n = x.matches(".energy-value") ? x.textContent.trim().slice(0, 3) : x.textContent.match(/[\d.,\s]*\d/)?.[0].trim() ?? ""; };
    new MutationObserver(numbers).observe(bar, { childList: true, subtree: true, characterData: true });
    numbers();
    let timer = 0;
    new MutationObserver(() => { clearTimeout(timer); timer = setTimeout(draw, 250); liveMore(); placeLogo(); keepHunting(); }).observe(document.getElementById("app"), { childList: true });
    addEventListener("popstate", () => setTimeout(mark, 60));
    document.addEventListener("cheevio-me", draw);   // (signed in or out, or a Steam profile verified)
    draw();
    liveMore();
    placeLogo();
    keepHunting();
  });
})();
