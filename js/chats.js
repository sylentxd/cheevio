/* Cheevio: chats.js
   Chats between hunters (worker/rooms.js): the Chats button beside the bell with its list, and one small chat window in the
   corner that stays while you go from page to page (phones: the whole screen). Help chats (worker/social.js: about one
   game, no sharing or reactions) are in the list and the window too. js/app.js calls count(), open() and back(); what it lends is in window.cheevio.parts. */

(() => {
  "use strict";
  const { make, api, format, memory } = window.cheevio;
  const { makeArt, makeAvatar, makeCommentText, makeEmojiText, makeGamePicker, makeLoading, makePersonLink, makeNavLink, makeEmojiPop, makeReactPop, COMMENT_EMOJIS, makeLink, unlockSite, myHunter, hunterTo, go, appBridgeChats } = window.cheevio.parts;
  const { sound } = window.cheevio;
  const MESSAGE_MAX = 500;    // characters (worker/rooms.js has it too)
  const GROUP_FRIENDS = 5;
  const EVERY = 5000, IDLE = 20000, QUIET = 3 * 60000;   // ms between two looks for new messages; the longer one once nothing new came for QUIET, or the window is small
  const WHOLE = 12;           // every so many looks the whole chat is asked for: who's online, and whether you can still write
  const KEPT = "cheevio.chatOpen";   // the open chat, for a reload: { id or name, small }
  const DRAFTS = "cheevio.chatDrafts";   // words not sent yet: { a friend's name or a group's id: words }, in this tab only
  const RUNG = "cheevio.chatRung";       // how many were new when the sound last played (kept: once for all tabs)
  const MANY = 8;   // friends, for a search box over them
  // A help chat: the words its buttons put in the box, and its own actions on the server.
  const HELP_SAYS = [["I'm free tonight", "I'm free tonight."], ["This weekend?", "How about this weekend?"], ["Add me on Steam", ""], ["Thanks, got it!", "Thanks, got it! 🎉"]];
  const HELP_ACTIONS = { room: "chat", "room-say": "chat-say", "room-done": "chat-done", "room-hide": "chat-hide", "room-report": "chat-report" };
  const ICONS = {
    out: '<path d="M4 5h16v11H9l-5 4Z"/><path d="M9 10.500h6"/>', open: '<path d="M8 16L16 8M9 8h7v7"/>',
    chat: '<path d="M4 5h16v11H9l-5 4Z"/>', small: '<path d="M6 12h12"/>', big: '<path d="M6 14l6-6 6 6"/>', more: '<path d="M5 12h.01M12 12h.01M19 12h.01"/>', close: '<path d="M6 6l12 12M18 6L6 18"/>',
    plus: '<path d="M12 5v14M5 12h14"/>', send: '<path d="M12 19V5M6 11l6-6 6 6"/>', back: '<path d="M15 5l-7 7 7 7"/>', smile: '<circle cx="12" cy="12" r="9"/><path d="M8.5 14a4 4 0 0 0 7 0M9 9.500h.01M15 9.500h.01"/>',
    game: '<rect x="3" y="7" width="18" height="11" rx="5"/><path d="M8 11v3M6.500 12.500h3M15.500 12h.01M17.500 14h.01"/>', ach: '<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0z"/>',
    plan: '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M9 3v4M15 3v4"/>', mute: '<path d="M6 16V11a6 6 0 0 1 9-5M18 11v5h2H4M10 20h4M4 4l16 16"/>', bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5h2H4h2M10 20h4"/>',
    flag: '<path d="M5 21V4h12l-2 4 2 4H5"/>', ban: '<circle cx="12" cy="12" r="9"/><path d="M6 6l12 12"/>', people: '<circle cx="9" cy="8" r="3.500"/><path d="M2.500 20a6.500 6.500 0 0 1 13 0M19 8v6M16 11h6"/>',
    reply: '<path d="M9 7l-5 5 5 5M4 12h10a6 6 0 0 1 6 6v1"/>', trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>', down: '<path d="M12 5v14M6 13l6 6 6-6"/>',
    name: '<path d="M4 20l1-4L16 5l3 3L8 19z"/>', leave: '<path d="M14 4h5v16h-5M10 8l-4 4 4 4M6 12h9"/>',
  };
  const phone = matchMedia("(max-width: 760px)"), touch = matchMedia("(hover: none)");
  const icon = (name) => `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICONS[name]}</svg>`;   // our own SVGs
  const pressable = (className, text, run) => { const it = make("button", className, text); it.type = "button"; it.addEventListener("click", run); return it; };
  const iconButton = (className, art, label, run) => { const it = pressable(className, "", run); it.innerHTML = icon(art); it.title = label; it.setAttribute("aria-label", label); return it; };
  const face = (person) => { const box = make("span", `cface${person.online?.now ? " is-online" : ""}`); box.appendChild(makeAvatar(person, "cface-in")); return box; };
  /** A chat's picture: theirs, or a group's first two. */
  const facesOf = (people, group) => {
    if (!group || people.length < 2) return face(people[0] ?? { name: "?" });
    const box = make("span", "cstack");
    box.append(...people.slice(0, 2).map((person) => face({ ...person, online: null })));
    return box;
  };
  // Comedy Gold: the reactions that are a laugh (ids as in js/app.js: COMMENT_EMOJIS).
  const LAUGHS = new Set(["laugh", "skull", "🤣", "😅", "😜", "🤡", ...["laugh", "lol", "tongue", "dead", "skull", "clown", "kappa"].map((name) => `own-${name}`)]);
  /** The cheevos this chat shows you've earned (js/app.js: "Chats"). */
  function earned(room) {
    const ids = [], me = myHunter(), DAY = 86400, LONG = 200;   // (LONG: a very long message)
    if (room.group && room.people.length >= GROUP_FRIENDS) ids.push("avengers-assemble");
    let before = null;   // the message before this one
    // Crickets: yours in a group, without an answer or a reaction a whole day later.
    const crickets = (at) => { if (room.group && room.people.length && before?.mine && !["plan", "gone"].includes(before.kind) && !before.reactions && at - before.at >= DAY) ids.push("crickets"); };
    for (const message of room.messages) {
      const { mine, kind = "", data, text = "" } = message;
      if (mine && kind === "start" && room.group) ids.push("group-chat");
      if (!["", "game", "ach", "plan", "gone"].includes(kind)) continue;   // (what someone did, not wrote)
      crickets(message.at);
      if (mine && kind !== "gone") {
        ids.push("you-there");
        if (kind === "plan" && !data.off && message.in.some((name) => name !== me)) ids.push("its-a-date");
        if (kind === "ach" && message.progress?.some(({ name, has }) => name === me && has) && message.progress.some(({ name, has }) => name !== me && !has)) ids.push("show-and-tell");
        const laughed = (message.reactions ?? []).filter(({ emoji }) => LAUGHS.has(emoji)).flatMap(({ names }) => names).filter((name) => name !== me);
        if (room.group && new Set(laughed).size >= 3) ids.push("comedy-gold");
        // (A plan gets its answers in the plan, so it isn't waiting for one.)
        if (!room.group && before?.mine && !["plan", "gone"].includes(before.kind) && message.at - before.at >= DAY) ids.push("gentle-reminder");
        if (before && message.at - before.at >= 14 * DAY) ids.push("long-time-no-see");
        // (Keys held down to walk: "wwww", "wwwaad", "wasd"; not a word like "dada".)
        if (!kind && /^(?=.*(www|wasd))[wasd]{4,}$/i.test(text.trim())) ids.push("wasd");
        if (!kind && /^[?？]+$/.test(text.trim())) ids.push("question-mark");
        // (20 letters or more, and not one small one.)
        if (!kind && (text.match(/\p{Lu}/gu) ?? []).length >= 20 && !/\p{Ll}/u.test(text.replace(/:[a-z0-9]+:/g, ""))) ids.push("yelling");
        // ("*you're" or "you're*", after a message of yours; "*waves*" isn't one.)
        if (!kind && before?.mine && !before.kind && /^(\*\p{L}[\p{L}'’ ]{0,30}|\p{L}[\p{L}'’ ]{0,30}\*)$/u.test(text.trim())) ids.push("grammar-police");
        if (!room.group && !kind && /^we need to talk[.!…]*$/i.test(text.trim())) ids.push("need-to-talk");
        if (/^k[.!]?$/i.test(text.trim()) && before && !before.mine && !before.kind && before.text.length >= LONG) ids.push("one-letter");
      }
      before = message;
    }
    crickets(Date.now() / 1000);
    return new Set(ids);
  }
  /** A help chat's picture: the game, with their face in the corner. */
  const gameFace = (room) => { const box = make("span", "cgame"); box.append(makeArt("cgame-art", room.help), face({ ...room.people[0], online: null })); return box; };
  /** A game's name as a link: its page on Cheevio (ach: that achievement), or on Steam while no profile here is yours. */
  function gameLink(className, { appid, name, ach }) {
    const mine = window.cheevio.myProfile(), input = mine?.input || mine?.steamid;
    const link = input ? makeNavLink(className, { u: input, app: appid, ...(ach?.id ? { ach: ach.id } : {}) }) : makeLink(className, `https://store.steampowered.com/app/${Number(appid)}/`, "");
    link.textContent = ach?.name ?? name;
    link.title = `Open ${ach?.name ?? name}${input ? "" : " on Steam"}`;
    return link;
  }
  const since = format.since;
  const dayTime = (at) => { const when = new Date(at * 1000); return `${when.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" })}, ${format.time(when)}`; };
  const drafts = () => { try { return JSON.parse(sessionStorage.getItem(DRAFTS) || "{}"); } catch { return {}; } };
  const keepDraft = (key, text) => { const all = drafts(); if (text.trim()) all[key] = text; else delete all[key]; try { sessionStorage.setItem(DRAFTS, JSON.stringify(all)); } catch {} };
  const signedIn = () => api.enabled && api.signedIn() && Boolean(memory.get("cheevio.accountName"));

  // --- The button and the list ------------------------------------------------------------------------------
  const chats = iconButton("chats-button", "chat", "Chats", () => showList(list.hidden));
  const fresh = make("span", "chats-new"), list = make("section", "chats-box");
  chats.hidden = fresh.hidden = list.hidden = true;
  chats.setAttribute("aria-expanded", "false");
  chats.appendChild(fresh);
  list.setAttribute("aria-label", "Chats");
  document.querySelector("[data-bell]")?.before(chats);   // (the desktop app: in its side menu)
  document.body.appendChild(list);

  let total = 0, counted = false;   // (counted: once from the server; what was new before the page opened isn't told to the app)
  /** How many new messages there are (js/app.js, once a minute); without a number: as it was, for signing in or out. ring: a soft sound when there are more. */
  function count(n = total, ring = false) {
    if (n !== total || ring) {
      if (ring && n > (Number(memory.get(RUNG, 0)) || 0)) sound.play("message");
      if (ring && n > total && counted) appBridgeChats(n - total);
      if (ring) counted = true;
      memory.set(RUNG, n);
    }
    chats.hidden = !signedIn();
    if (chats.hidden) { showList(false); win?.close(); n = 0; try { sessionStorage.removeItem(DRAFTS); } catch {} }
    total = n;
    fresh.textContent = n > 99 ? "99+" : String(n || 0);
    fresh.hidden = !n;
    chats.title = n ? `Chats: ${format.number(n)} new` : "Chats";
    chats.setAttribute("aria-label", chats.title);
  }
  const recount = (rooms, ring) => count(rooms.reduce((sum, room) => sum + (room.muted ? 0 : room.unread), 0), ring);
  function showList(on) {
    list.hidden = !on;
    chats.setAttribute("aria-expanded", String(on));
    if (on) drawList();
  }
  document.addEventListener("pointerdown", (event) => { if (!list.hidden && !list.contains(event.target) && !chats.contains(event.target)) showList(false); }, true);
  document.addEventListener("keydown", (event) => { if (event.key === "Escape" && !list.hidden) { showList(false); chats.focus(); } });

  function lineOf(room) {
    const { last } = room;
    if (!last) return "";
    const who = last.mine ? "You" : last.who;
    const by = last.mine || room.group ? `${who}: ` : "";
    if (last.kind === "start") return `${who} made this group`;
    if (last.kind === "join") return `${who} added ${last.text}`;
    if (last.kind === "leave") return `${who} left`;
    if (last.kind === "title") return last.text ? `${who} named the group` : `${who} took the name off`;
    if (last.kind === "gone") return `${who} deleted a message`;
    if (last.kind === "moved") return `${who} moved ${last.name} to ${dayTime(last.planned)}`;
    if (last.kind === "off") return `${who} cancelled ${last.name}`;
    if (last.kind === "plan") return `${by}📅 ${last.name}`;
    if (last.kind) return `${by}🎮 ${last.name}`;
    return by + last.text.replace(/\|\|.*?\|\|/g, "(spoiler)");
  }
  function makeRow(room) {
    const row = pressable(`chats-row${room.unread ? " is-new" : ""}`, "", () => {
      showList(false);
      open(room.help ? { help: room.help, name: room.title } : { id: room.id });
    });
    const words = make("span", "chats-words"), side = make("span", "chats-side");
    words.append(make("b", "", room.help ? `Help with ${room.game}` : room.title), makeEmojiText("span", "chats-line", room.help ? `${room.title} · ${lineOf(room)}` : lineOf(room)));
    side.append(make("span", "chats-when", since(room.at)));
    if (room.muted) side.insertAdjacentHTML("beforeend", icon("mute")); else if (room.unread) side.append(make("span", "chats-count", room.unread > 99 ? "99+" : String(room.unread)));
    row.append(room.help ? gameFace(room) : facesOf(room.people, room.group), words, side);
    return row;
  }
  async function drawList(asksOnly = false) {
    const head = make("div", "chats-head"), rows = make("div", "chats-rows");
    head.append(make("strong", "", asksOnly ? "Message requests" : "Chats"), asksOnly ? pressable("chats-add", "All chats", () => drawList()) : pressable("chats-add", "New chat", newChat));
    rows.appendChild(makeLoading());
    list.replaceChildren(head, rows);
    try {
      const { rooms, asks } = await api.account("rooms");
      if (!rows.isConnected) return;
      recount(rooms);
      const waiting = rooms.filter((room) => room.request);
      const shown = asksOnly ? waiting : rooms.filter((room) => !room.request);
      rows.replaceChildren(...shown.map(makeRow));
      if (asks && !asksOnly) {
        const ask = pressable("chats-ask", "", () => (asks === 1 ? (showList(false), open({ id: waiting[0].id })) : drawList(true)));
        ask.append(make("b", "", `${asks} message ${asks === 1 ? "request" : "requests"}`), make("span", "", asks === 1 ? "See it" : "See them"));
        rows.prepend(ask);
      }
      if (!shown.length && !asks) rows.append(make("p", "chats-none", "No chats yet. Press New chat and say hi to a friend."));
    } catch (error) { rows.replaceChildren(make("p", "chats-none", error.message)); }
  }
  /** With many friends: a search box over `rows`. Enter takes the first one. */
  function addFinder(rows, n) {
    if (n < MANY) return;
    const find = make("input", "account-input chats-find"), none = make("p", "chats-none", "No friend with that name.");
    Object.assign(find, { type: "search", placeholder: "Search friends", autocomplete: "off", spellcheck: false });
    find.setAttribute("aria-label", find.placeholder);
    none.hidden = true;
    const all = [...rows.querySelectorAll("button")];
    find.addEventListener("input", () => {
      const text = find.value.trim().toLowerCase();
      for (const row of all) row.hidden = !row.querySelector("b").textContent.toLowerCase().includes(text);
      none.hidden = all.some((row) => !row.hidden);
    });
    find.addEventListener("keydown", (event) => { if (event.key === "Enter") { event.preventDefault(); all.find((row) => !row.hidden)?.click(); } });
    rows.before(find);
    rows.append(none);
    if (!touch.matches) find.focus();
  }
  const friendsOf = async () => (await api.account("people", { name: myHunter(), kind: "friends" })).people;
  async function newChat() {
    const head = make("div", "chats-head"), rows = make("div", "chats-rows");
    head.append(iconButton("cwin-tool", "back", "Back", () => drawList()), make("strong", "", "New chat"), pressable("chats-add", "New group", () => { showList(false); open({ group: true }); }));
    rows.appendChild(makeLoading());
    list.replaceChildren(head, rows);
    try {
      const friends = (await friendsOf()).sort((a, b) => Boolean(b.online?.now) - Boolean(a.online?.now) || a.name.localeCompare(b.name));
      rows.replaceChildren(...friends.map((person) => {
        const row = pressable("chats-row", "", () => { showList(false); open({ name: person.name }); });
        const words = make("span", "chats-words");
        words.append(make("b", "", person.name), ...(person.online?.now ? [make("span", "chats-line is-on", "Online")] : []));
        row.append(face(person), words);
        return row;
      }));
      if (!friends.length) rows.append(make("p", "chats-none", "You have no friends on Cheevio yet. Open a hunter's profile and press Add friend."));
      addFinder(rows, friends.length);
    } catch (error) { rows.replaceChildren(make("p", "chats-none", error.message)); }
  }

  // --- The window -------------------------------------------------------------------------------------------
  let win = null;   // the open one: { close, back }
  // Phones: the chat covers the page, so Back closes it. An entry in the history for that (marked), taken out again when it's closed another way (skip: that Back is ours).
  let marked = false, skip = 0, after = null;
  const mark = () => { if (phone.matches && !marked) { marked = true; history.pushState({ ...history.state, chat: true }, ""); } };
  const unmark = () => { if (marked) { marked = false; skip += 1; history.back(); } else { after?.(); after = null; } };
  /** Back was pressed (js/app.js): true when it was for the chat, and the page stays. */
  function back() {
    if (skip) { skip -= 1; const then = after; after = null; if (then) setTimeout(then); return true; }
    if (!marked) return false;
    marked = false;
    if (win?.back()) mark(); else win?.close();
    return true;
  }
  /** Opens a chat: { id }, { name } (the one with them), { group: true } (a new group) or { help: a game's appid, name, onDone } (the help chat with them about it). */
  function open(what, { small = false } = {}) {
    win?.close(true);
    win = makeWindow(what, small);
    mark();
  }

  function makeWindow(what, startSmall) {
    const box = make("section", "cwin"), head = make("header", "cwin-head"), body = make("div", "cwin-body"), foot = make("div", "cwin-foot");
    let room = null, timer = 0, newest = Date.now(), looks = 0, small = false, drawnFoot = "", deleting = 0, replying = null, panel = null, menu = null, gone = false, away = true, newFrom = 0;   // away: not looked at just now; newFrom: the first message that was new then
    box.setAttribute("role", "dialog");
    const fresh = pressable("cwin-fresh", "", () => { toEnd(); fresh.hidden = true; });   // (something new came while reading further up)
    fresh.innerHTML = icon("down"); fresh.append("New messages"); fresh.hidden = true;
    body.addEventListener("scroll", () => { if (atEnd()) fresh.hidden = true; }, { passive: true });
    box.append(head, body, fresh, foot);
    const close = (another = false) => { gone = true; if (another !== true) unmark(); clearTimeout(timer); box.remove(); if (win?.close === close) win = null; try { sessionStorage.removeItem(KEPT); } catch {} };
    const keep = () => { try { if (room) sessionStorage.setItem(KEPT, JSON.stringify(what.help ? { help: what.help, name: room.title, small } : room.id ? { id: room.id, small } : { name: room.title, small })); } catch {} };
    const where = () => (what.help ? { name: what.name, appid: what.help } : room?.id ? { id: room.id } : { name: room?.title ?? what.name });
    /** A help chat in the shape of the others. */
    const asRoom = (chat) => ({ ...chat, id: 0, help: what.help, title: chat.who.name, people: [{ ...chat.who, online: chat.online }], can: !chat.closed, why: chat.closed,
      messages: chat.messages.map((message) => ({ ...message, who: message.mine ? myHunter() : chat.who.name })) });
    const ask = async (action, more) => {
      const answer = await api.account(what.help ? HELP_ACTIONS[action] : action, { ...where(), ...more });
      return answer.chat ? asRoom(answer.chat) : answer.room;
    };
    const closeMenu = () => {
      menu?.remove(); menu = null;
      for (const it of box.querySelectorAll('[aria-haspopup="menu"]')) it.setAttribute("aria-expanded", "false");
      box.querySelector(".cmsg.is-picked")?.classList.remove("is-picked");
      body.style.paddingBottom = "";
    };
    box.addEventListener("keydown", (event) => {
      if (event.key !== "Escape") return;
      if (menu) closeMenu(); else if (deleting) { deleting = 0; drawBody(); } else if (replying) answer(null); else if (panel && room) closePanel(); else close();
      event.stopPropagation();
    });
    box.addEventListener("pointerdown", (event) => { if (menu && !menu.contains(event.target) && !event.target.closest('[aria-haspopup="menu"]')) closeMenu(); });
    box.addEventListener("click", (event) => {   // (phones: the page is behind it, so a link to one closes it first)
      const link = phone.matches && event.target.closest("a[href]:not([target])");
      if (!link) return;
      event.preventDefault(); event.stopPropagation();
      after = () => go(Object.fromEntries(new URL(link.href).searchParams));
      close();
    }, true);
    const say = (text) => { const line = box.querySelector(".cwin-error"); if (line) line.textContent = text; };

    // The head: who, whether they're online, "…", small, close.
    function drawHead(unread = 0) {
      const who = make("div", "cwin-who"), sub = make("span", "cwin-sub");
      const name = room && !room.group ? makeNavLink("cwin-name", hunterTo(room.title)) : make("b", "cwin-name");
      name.textContent = room?.title || what.name || "New group";
      if (room?.request) sub.textContent = "Wants to chat";
      else if (room?.group) { sub.textContent = [...room.people.map((person) => person.name), "you"].join(", "); sub.title = sub.textContent; }
      else if (room?.people[0]?.online?.now) { sub.textContent = "Online"; sub.classList.add("is-on"); }
      else if (room?.people[0]?.online?.last) sub.textContent = `Last online ${format.ago(room.people[0].online.last)}`;
      who.append(name, sub);
      const resize = iconButton("cwin-tool cwin-resize", small ? "big" : "small", small ? "Make it big" : "Make it small", () => setSmall(!small));
      const more = iconButton("cwin-tool cwin-more", "more", "More", () => (menu ? closeMenu() : showMenu(more, moreItems(), "is-top")));
      more.setAttribute("aria-haspopup", "menu"); more.setAttribute("aria-expanded", "false");
      head.replaceChildren(...(room ? [facesOf(room.people, room.group)] : []), who, ...(unread ? [make("span", "chats-count", String(unread))] : []),
        ...((room?.id || room?.help) && !small && !room.request && !room.waiting ? [more] : []), resize, iconButton("cwin-tool", "close", "Close the chat", close), ...(room?.help ? [makeGameLine()] : []));
      box.setAttribute("aria-label", room?.group ? `Group chat: ${room.title}` : `Chat with ${name.textContent}${room?.help ? ` about ${room.game.name}` : ""}`);
    }
    /** A help chat's game, under the head: what's wanted there, and "We did it" for who asked. */
    function makeGameLine() {
      const line = make("div", "cwin-game"), words = make("div", "cwin-game-words");
      words.append(gameLink("cwin-game-name", room.game), make("span", "cwin-game-what", room.done ? "Done" : room.over ? "This request is over" : room.asked ? `${room.title} can help you` : `${room.title} needs help`));
      for (const want of room.wants ?? []) {
        const item = make("span", "cwin-want");
        if (want.icon) item.appendChild(window.cheevio.makeImage("", want.icon));
        item.append(want.name); item.title = want.text ?? "";
        words.appendChild(item);
      }
      line.append(makeArt("cwin-game-art", room.game.appid), words);
      if (room.asked && !room.done && !room.over && room.can) {
        const done = pressable("button button--small cwin-done", "We did it", async () => {
          done.disabled = true;
          try { take(await ask("room-done")); toEnd(); what.onDone?.(); } catch (error) { say(error.message); done.disabled = false; }
        });
        done.title = `Close the request and thank ${room.title}`;
        line.appendChild(done);
      }
      return line;
    }
    head.addEventListener("click", (event) => { if (small && !event.target.closest("button, a")) setSmall(false); });
    function setSmall(on) {
      small = on && !phone.matches;
      box.classList.toggle("is-small", small);
      closeMenu(); drawHead(); keep();
      if (!small) { away = true; look(true); toEnd(); }
    }

    function showMenu(button, items, className = "") {
      closeMenu();
      menu = make("div", `cmenu ${className}`);
      for (const [art, label, run, danger] of items) {
        const it = pressable(danger ? "is-danger" : "", "", () => run());
        it.innerHTML = icon(art); it.append(label);
        menu.appendChild(it);
      }
      button.setAttribute("aria-expanded", "true");
      box.appendChild(menu);
      menu.querySelector("button")?.focus();
    }
    /** The emojis, over the writing box: to write, or to react with. */
    function showEmojis(button, pop) {
      menu = pop;
      menu.className = "cmenu cemoji";
      button.setAttribute("aria-expanded", "true");
      box.appendChild(menu);
      menu.style.bottom = `${foot.offsetHeight + 6}px`;
      menu.querySelector("button").focus();
    }
    /** Asks once more, in the menu's place. */
    function sure(text, yes, run) {
      const words = make("p", "", text), go = pressable("button button--small button--primary", yes, async () => {
        go.disabled = true;
        try { await run(); } catch (error) { words.textContent = error.message; go.disabled = false; }
      });
      menu.replaceChildren(words, go, pressable("button button--small", "Cancel", closeMenu));
      menu.classList.add("is-asking");
      go.focus();
      return words;
    }
    function moreItems() {
      const other = room.people[0]?.name;
      const report = ["flag", "Report", () => { const words = sure("Report this chat? Cheevio's owner can then read it. Nobody here is told.", "Report", async () => {
        await ask("room-report");
        words.textContent = "Reported. Thank you, it'll be looked at."; words.nextElementSibling.remove(); words.nextElementSibling.textContent = "Close";
      }); }];
      const mute = [room.muted ? "bell" : "mute", room.muted ? "Turn the mute off" : "Mute this chat", async () => { closeMenu(); try { take(await ask("room-mute", { on: !room.muted })); } catch (error) { say(error.message); } }];
      const hide = ["out", "Remove from my list", () => sure("Remove this chat from your list? It comes back when one of you writes. Nothing is deleted.", "Remove", async () => { await ask("room-hide"); close(); })];
      const block = ["ban", `Block ${other}`, () => sure(`Block ${other}? The chat and your friendship end.`, "Block", async () => { await api.account("block", { name: other }); close(); }), true];
      if (room.help) return [hide, report, block];
      return room.group ? [mute, ...(room.full ? [] : [["people", "Add friends", () => groupPanel(true)]]), ["name", "Name the group", namePanel], report,
        ["leave", "Leave the group", () => sure("Leave this group? You can't read it anymore, unless someone adds you again.", "Leave", async () => { await api.account("room-leave", where()); close(); }), true]]
        : [mute, ...(room.can ? [["people", "Make it a group", () => groupPanel(false)]] : []), hide, report, ...(other ? [block] : [])];
    }

    // The messages.
    const toEnd = () => { body.scrollTop = body.scrollHeight; };
    /** Where you stopped reading, or the end. */
    const toNew = () => { const line = body.querySelector(".cnew"); if (line) body.scrollTop = line.offsetTop - body.offsetTop - 8; else toEnd(); };
    const atEnd = () => body.scrollHeight - body.scrollTop - body.clientHeight < 80;
    const draftKey = () => (room.group ? room.id : room.help ? `${room.title} ${room.help}` : room.title);
    const dayOf = (when) => (when.toDateString() === new Date().toDateString() ? "Today" : when.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" }));
    async function act(action, more) {
      deleting = 0;
      try { take(await ask(action, more)); } catch (error) { say(error.message); drawBody(); }
    }
    function makeProgress({ name, got, total, has }) {
      const mine = name === myHunter(), done = has ?? (total > 0 && got >= total), line = make("div", `cprog${done ? " is-perfect" : ""}`);
      line.append(make("span", "cprog-who", mine ? "You" : name));
      if (has === undefined) { const meter = make("progress"); meter.max = total || 1; meter.value = got; meter.setAttribute("aria-hidden", "true"); line.append(meter, make("em", "", `${format.number(got)}/${format.number(total)}`)); }
      else line.append(make("em", "", has ? (mine ? "You have it ✓" : "Has it ✓") : mine ? "Not yet" : "Doesn't have it yet"));
      return line;
    }
    function makeCard(message) {
      const { data, kind } = message, card = make("div", "ccard"), inside = make("div", "ccard-in");
      if (kind === "ach") {
        const top = make("div", "ccard-ach"), words = make("div", "");
        if (data.ach.icon) top.appendChild(window.cheevio.makeImage("ccard-icon", data.ach.icon));
        words.append(gameLink("ccard-link", data), make("span", "", data.name));
        top.appendChild(words); inside.appendChild(top);
        if (data.ach.text) inside.appendChild(make("p", "ccard-text", data.ach.text));
      } else { card.appendChild(makeArt("ccard-art", data.appid)); inside.appendChild(gameLink("ccard-link", data)); }
      card.insertAdjacentHTML("beforeend", icon("open"));
      for (const person of message.progress ?? []) inside.appendChild(makeProgress(person));
      card.appendChild(inside);
      if (message.text) inside.appendChild(makeCommentText(message.text, "ccard-said"));
      return card;
    }
    function makePlan(message) {
      const { data } = message, when = new Date(data.at * 1000), past = data.at * 1000 < Date.now(), card = make("div", `cplan${data.off ? " is-off" : ""}`), top = make("div", "cplan-top"), day = make("div", "cplan-day"), words = make("p", "");
      day.append(make("small", "", when.toLocaleDateString(undefined, { weekday: "short" })), make("b", "", String(when.getDate())), make("small", "", when.toLocaleDateString(undefined, { month: "short" })));
      words.append(make("strong", "", data.name), `${format.time(when)}, your time`);
      top.append(day, words); card.appendChild(top);
      if (message.text) card.appendChild(makeCommentText(message.text, "ccard-said"));
      const names = (who) => { const other = who.filter((name) => name !== myHunter()); return [...(who.length > other.length ? ["You"] : []), ...other].join(", "); };
      if (data.off) { card.appendChild(make("p", "cplan-note", message.mine ? "You cancelled this." : `${message.who} cancelled this.`)); return card; }
      if (!past && room.can) {
        const yes = make("div", "cplan-yes");
        for (const [label, value] of [["I'm in", 1], ["Can't", 0]]) {
          const it = pressable("", message.yes === value && value ? `✓ ${label}` : label, () => act("room-in", { message: message.id, yes: Boolean(value) }));
          it.setAttribute("aria-pressed", String(message.yes === value));
          yes.appendChild(it);
        }
        card.appendChild(yes);
      }
      const facts = [message.in.length ? `In: ${names(message.in)}` : "", message.out.length ? `Can't: ${names(message.out)}` : ""].filter(Boolean);
      if (facts.length) card.appendChild(make("p", "cplan-note", facts.join(" · ")));
      card.appendChild(make("p", "cplan-note", past ? "This time has passed." : "Whoever is in gets a reminder 30 minutes before."));
      if (message.mine && !past && room.can) card.appendChild(pressable("cplan-change", "Move or cancel", () => timePanel(data.appid, message)));
      return card;
    }
    /** What a message answers, in a few words; a click goes there. */
    function makeQuote(reply) {
      if (reply.gone) return make("span", "cquote", "A message that isn't here anymore");
      const quote = pressable("cquote", "", () => {
        const there = body.querySelector(`[data-id="${reply.id}"]`);
        there?.scrollIntoView({ block: "center" });
        there?.classList.add("is-shown");
        setTimeout(() => there?.classList.remove("is-shown"), 1200);
      });
      quote.append(make("b", "", reply.who === myHunter() ? "You" : reply.who), makeEmojiText("span", "", reply.text));
      return quote;
    }
    /** Answering this message (null: none). */
    function answer(message) {
      replying = message;
      foot.querySelector(".cwin-reply")?.remove();
      if (!message) return;
      const line = make("div", "cwin-reply"), words = make("p", "");
      words.append(make("b", "", `Reply to ${message.who}`), makeEmojiText("span", "", message.text));
      line.append(words, iconButton("cwin-tool", "close", "Don't reply", () => answer(null)));
      foot.prepend(line);
      foot.querySelector("textarea")?.focus();
    }
    function makeMessage(message, names) {
      const row = make("li", `cmsg${message.mine ? " is-mine" : ""}${message.kind ? " is-card" : ""}`), stack = make("div", "cmsg-in"), when = new Date(message.at * 1000);
      if (names && !message.mine) row.appendChild(face({ ...(room.people.find((person) => person.name === message.who) ?? { name: message.who }), online: null }));
      if (names && !message.mine) stack.appendChild(make("small", "cmsg-who", message.who)); else stack.appendChild(make("span", "sr-only", message.mine ? "You: " : `${message.who}: `));
      row.dataset.id = message.id;
      const words = message.kind === "gone" ? make("p", "cbub is-gone", message.mine ? "You deleted this message" : "Deleted message") : message.kind === "plan" ? makePlan(message) : message.kind ? makeCard(message) : makeCommentText(message.text, "cbub");
      if (message.reply) words.prepend(makeQuote(message.reply));
      stack.appendChild(words);
      const give = (emoji, mine) => act("room-react", { message: message.id, emoji, on: !mine });
      if (message.reactions) {
        const given = make("div", "creact");
        for (const { emoji, count: n, mine, names: who } of message.reactions) {
          const it = pressable("", "", () => give(emoji, mine));
          it.append(makeEmojiText("span", "", COMMENT_EMOJIS.find(([id]) => id === emoji)?.[1] ?? ""), String(n));
          it.title = who.map((name) => (name === myHunter() ? "You" : name)).join(", ");
          it.setAttribute("aria-pressed", String(mine)); it.disabled = !room.can;
          given.appendChild(it);
        }
        stack.appendChild(given);
      }
      const time = make("time", "ctime", format.time(when));
      time.dateTime = when.toISOString();
      row.append(stack);
      const side = make("div", "cside"), tools = make("div", "ctools");
      if (room.can && !room.help && message.kind !== "gone") {
        const smile = iconButton("csmile", "smile", "React", () => {
          if (row.classList.contains("is-picked")) return closeMenu();
          closeMenu();
          showEmojis(smile, makeReactPop((id) => Boolean(message.reactions?.find((item) => item.emoji === id)?.mine), (id, on) => { closeMenu(); give(id, !on); }));
          // (Room under the messages for it, so it never covers the one you react to.)
          body.style.paddingBottom = `${menu.offsetHeight + 16}px`;
          row.classList.add("is-picked");
          const at = row.getBoundingClientRect(), over = at.bottom + 8 - menu.getBoundingClientRect().top, under = body.getBoundingClientRect().top + 8 - at.top;
          if (over > 0) body.scrollTop += over; else if (under > 0) body.scrollTop -= under;
        });
        smile.setAttribute("aria-haspopup", "menu"); smile.setAttribute("aria-expanded", "false");
        tools.append(smile);
        if (!message.mine) tools.append(iconButton("csmile", "reply", "Reply", () => answer({ id: message.id, who: message.who, text: lineOf({ last: { ...message, name: message.data?.name } }) })));
      }
      // (Your own: gone for everyone, after a second click. A plan still to come is cancelled on its card.)
      if (message.mine && !room.help && message.kind !== "gone" && !(message.kind === "plan" && !message.data.off && message.data.at * 1000 > Date.now())) {
        const sure = deleting === message.id;
        const trash = sure ? pressable("csmile is-sure", "Delete?", () => act("room-delete", { message: message.id })) : iconButton("csmile", "trash", "Delete for everyone", () => {
          deleting = message.id;
          drawBody();
          box.querySelector(".csmile.is-sure")?.focus();
          setTimeout(() => { if (deleting === message.id && !gone) { deleting = 0; drawBody(); } }, 5000);
        });
        if (sure) trash.setAttribute("aria-label", "Delete this message for everyone?");
        tools.append(trash);
      }
      side.append(...(tools.children.length ? [tools] : []), time);
      row.appendChild(side);
      return row;
    }
    function drawBody() {
      if (panel) return;
      const end = atEnd(), top = body.scrollTop;   // (reading further up: new messages don't pull them down)
      if (!room.messages.length && !room.done) return drawEmpty();
      const messages = make("ol", "cmsgs");
      let day = "", before = null;
      for (const message of room.messages) {
        const label = dayOf(new Date(message.at * 1000));
        if (message.id === newFrom) { messages.appendChild(make("li", "cnew", "New")); before = null; }
        if (label !== day) { day = label; messages.appendChild(make("li", "cday", label)); before = null; }
        if (["start", "join", "leave", "title", "moved", "off"].includes(message.kind)) { messages.appendChild(make("li", "cday", lineOf({ last: { ...message, name: message.data?.name, planned: message.data?.at } }))); before = null; continue; }
        messages.appendChild(makeMessage(message, room.group && before !== message.who));
        if (room.group && before === message.who && !message.mine) messages.lastChild.classList.add("is-more");
        before = message.who;
      }
      if (room.done) {
        const done = make("li", "cdone");
        done.append(make("strong", "", "🎉 You did it together"), make("span", "", room.asked ? `${room.title} got your thanks.` : `${room.title} thanks you for the help.`));
        messages.appendChild(done);
      }
      body.replaceChildren(messages);
      if (end) toEnd(); else body.scrollTop = top;
      body.querySelector(".cpick")?.scrollIntoView({ block: "nearest" });
    }
    function drawEmpty() {
      const empty = make("div", "cempty"), says = make("div", "csay"), { perfect, both } = room.start ?? {};
      empty.append(facesOf(room.people, room.group), make("strong", "", room.title));
      if (both) empty.appendChild(make("p", "", `You both play ${both}.`));
      if (room.help) empty.append(make("p", "", room.asked ? `${room.title} can help. Say hi and pick a time.` : `Say hi to ${room.title} and pick a time.`), make("p", "", "Only you two see this. It's deleted 30 days after the last message."));
      else if (room.can && !room.ask) {
        for (const text of [...(perfect ? [`GG on perfecting ${perfect}! 🎉`] : []), "Want to play something together?", "What are you hunting now?", ...(perfect ? [] : ["Hi! 👋"])]) {
          const it = pressable("", "", () => send(text));
          it.appendChild(makeEmojiText("span", "", text));
          says.appendChild(it);
        }
        empty.appendChild(says);
      }
      body.replaceChildren(empty);
    }

    // Below them: writing, answering a request, or why you can't write.
    async function send(text) {
      say("");
      try { const next = await ask("room-say", { text, ...(replying ? { reply: replying.id } : {}) }); answer(null); closeMenu(); keepDraft(draftKey(), ""); newFrom = 0; take(next); newest = Date.now(); toEnd(); return true; } catch (error) { say(error.message); return false; }
    }
    function drawFoot() {
      const key = JSON.stringify([room.id > 0, room.request, room.can, room.ask, room.why, room.group, room.title, room.done, room.asked]);
      if (key === drawnFoot) return;
      drawnFoot = key;
      const error = make("p", "cwin-error");
      error.setAttribute("role", "status");
      if (room.request) {
        const buttons = make("div", "creq-buttons"), name = room.people[0]?.name;
        const decide = (yes) => async () => { try { const next = await ask("room-answer", { yes }); if (yes) { take(next); foot.querySelector("textarea")?.focus(); } else close(); } catch (problem) { say(problem.message); } };
        buttons.append(pressable("button button--small button--primary", "Accept", decide(true)), pressable("button button--small", "Ignore", decide(false)),
          pressable("button button--small is-danger", "Block", async () => { try { await api.account("block", { name }); close(); } catch (problem) { say(problem.message); } }));
        return foot.replaceChildren(make("p", "cwin-note", `You're not friends. ${name} can't write more until you accept, and doesn't see that you read this.`), buttons, error);
      }
      if (!room.can) return foot.replaceChildren(make("p", "cwin-note", room.why), error);
      const form = make("form", "cwin-form"), kept = foot.querySelector("textarea")?.value || drafts()[draftKey()] || "", text = make("textarea", "cwin-text");
      const label = `Write to ${room.group ? "the group" : room.title}`;
      Object.assign(text, { rows: 1, maxLength: MESSAGE_MAX, placeholder: label, value: kept });
      text.setAttribute("aria-label", label);
      const go = iconButton("cwin-go", "send", "Send", () => {});
      go.type = "submit";
      const fit = () => { text.style.height = "auto"; text.style.height = `${Math.min(text.scrollHeight + 2, 120)}px`; go.disabled = !text.value.trim(); };
      text.addEventListener("input", () => { fit(); keepDraft(draftKey(), text.value); });
      text.addEventListener("keydown", (event) => { if (event.key === "Enter" && !event.shiftKey && !event.isComposing && !touch.matches) { event.preventDefault(); form.requestSubmit(); } });
      form.addEventListener("submit", async (event) => {
        event.preventDefault();
        const words = text.value.trim();
        if (!words || go.disabled) return;
        go.disabled = true;
        if (await send(words) && text.value.trim() === words) text.value = "";
        if (text.isConnected) { fit(); text.focus(); }
      });
      const plus = iconButton("cwin-plus", "plus", "Share or plan", () => (menu ? closeMenu() : showMenu(plus, [["game", "Share a game", () => sharePanel("game")], ["ach", "Share an achievement", () => sharePanel("ach")], ["plan", "Plan a time", () => sharePanel("plan")]], "is-low")));
      plus.setAttribute("aria-haspopup", "menu"); plus.setAttribute("aria-expanded", "false");
      const field = make("div", "cwin-field"), smile = iconButton("cwin-smile", "smile", "Add an emoji", () => {
        if (menu) return closeMenu();
        showEmojis(smile, makeEmojiPop(text));
        menu.addEventListener("click", () => { fit(); keepDraft(draftKey(), text.value); });
      });
      smile.setAttribute("aria-haspopup", "menu"); smile.setAttribute("aria-expanded", "false");
      field.append(text, smile);
      form.append(...(room.ask || room.help ? [] : [plus]), field, go);
      const says = make("div", "cwin-says");
      if (room.help && !room.done) for (const [label, words] of HELP_SAYS) {
        if (label === "Add me on Steam" ? !room.mySteam : label === "Thanks, got it!" && !room.asked) continue;
        says.appendChild(pressable("", label, () => { text.value = words || `Add me on Steam: https://steamcommunity.com/profiles/${room.mySteam}`; fit(); keepDraft(draftKey(), text.value); text.focus(); }));
      }
      foot.replaceChildren(...(room.ask ? [make("p", "cwin-note", `You're not friends, so you can send one message. ${room.title} can accept it or not.`)] : []), ...(says.childElementCount ? [says] : []), form, error);
      fit();
      if (replying) answer(replying);
    }

    // A panel over the messages: what to share, when to play, who's in a group.
    function showPanel(title, ...parts) {
      closeMenu();
      panel?.remove();
      panel = make("div", "cwin-panel");
      const top = make("div", "cwin-panel-head");
      top.append(iconButton("cwin-tool", "back", "Back", () => (room ? closePanel() : close())), make("strong", "", title));
      const error = make("p", "cwin-error");
      error.setAttribute("role", "status");
      panel.append(top, ...parts, error);
      box.appendChild(panel);
      foot.inert = body.inert = true;
      (panel.querySelector("input") ?? panel.querySelector("button"))?.focus();
    }
    function closePanel() { panel?.remove(); panel = null; foot.inert = body.inert = false; if (room) { drawBody(); toEnd(); } }
    const fail = (error) => { const line = panel?.querySelector(":scope > .cwin-error"); if (line) line.textContent = error.message; };
    const sent = (next) => { closePanel(); newest = Date.now(); take(next); toEnd(); };
    function sharePanel(kind) {
      showPanel(kind === "plan" ? "Which game?" : kind === "ach" ? "From which game?" : "Share a game", makeGamePicker([], async (appid) => {
        if (kind === "game") sent(await ask("room-say", { appid }));
        else if (kind === "ach") await achievementPanel(appid);
        else timePanel(appid);
      }));
    }
    async function achievementPanel(appid) {
      const { name, achievements } = await api.game(appid);
      if (!achievements?.length) throw new Error("This game has no achievements.");
      const find = make("input", "account-input"), rows = make("div", "cach-list"), SHOWN = 60;
      Object.assign(find, { type: "search", placeholder: "Search achievements", autocomplete: "off", spellcheck: false });
      find.setAttribute("aria-label", find.placeholder);
      const draw = () => {
        const text = find.value.trim().toLowerCase(), found = achievements.filter((item) => `${item.name} ${item.description ?? ""}`.toLowerCase().includes(text));
        rows.replaceChildren(...found.slice(0, SHOWN).map((item) => {
          const row = pressable("cach", "", async () => { row.disabled = true; try { sent(await ask("room-say", { appid, achievements: [item.id] })); } catch (error) { fail(error); row.disabled = false; } });
          const words = make("span", "");
          words.append(make("b", "", item.name), make("small", "", item.description || (item.hidden ? "A hidden achievement" : "")));
          if (item.icon) row.appendChild(window.cheevio.makeImage("ccard-icon", item.icon));
          row.appendChild(words);
          return row;
        }));
        if (found.length > SHOWN) rows.append(make("p", "chats-none", `${format.number(found.length - SHOWN)} more: search to find yours.`));
        if (!found.length) rows.append(make("p", "chats-none", "No achievement like that."));
      };
      find.addEventListener("input", draw);
      draw();
      showPanel(name ? `Which one in ${name}?` : "Which achievement?", find, rows);
    }
    /** When: for a new plan, or your own one (`plan`, its message) to move or cancel. */
    function timePanel(appid, plan = null) {
      const form = make("form", "ctime-form"), day = make("input", "account-input"), hour = make("input", "account-input"), note = make("input", "account-input"), go = make("button", "button button--small button--primary", plan ? "Move it" : "Send the plan");
      const two = (n) => String(n).padStart(2, "0"), local = (date) => `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
      const first = plan ? new Date(plan.data.at * 1000) : new Date();
      if (!plan && first.getHours() >= 19) first.setDate(first.getDate() + 1);   // (too late for 20:00 today: tomorrow)
      Object.assign(day, { type: "date", min: local(new Date()), value: local(first), required: true }); Object.assign(hour, { type: "time", value: plan ? `${two(first.getHours())}:${two(first.getMinutes())}` : "20:00", required: true });
      Object.assign(note, { type: "text", maxLength: 140, placeholder: "Anything to add? (optional)", autocomplete: "off" });
      day.setAttribute("aria-label", "Day"); hour.setAttribute("aria-label", "Time"); note.setAttribute("aria-label", note.placeholder);
      go.type = "submit";
      form.addEventListener("submit", async (event) => {
        event.preventDefault();
        go.disabled = true;
        const at = Math.floor(new Date(`${day.value}T${hour.value}`).getTime() / 1000);
        try { sent(plan ? await ask("room-plan", { message: plan.id, at }) : await ask("room-say", { appid, at, text: note.value.trim() })); } catch (error) { fail(error); go.disabled = false; }
      });
      const off = pressable("button button--small is-danger", "Cancel the plan", async () => { off.disabled = true; try { sent(await ask("room-plan", { message: plan.id, cancel: true })); } catch (error) { fail(error); off.disabled = false; } });
      form.append(day, hour, ...(plan ? [make("p", "cwin-note", "In your time. If you move it, the others are asked again.")] : [note, make("p", "cwin-note", "In your time. Others see it in theirs.")]), go, ...(plan ? [off] : []));
      if (plan) form.classList.add("is-change");
      showPanel(plan ? `Change ${plan.data.name}` : "When?", form);
    }
    /** Pick friends: for a new group (with the one you chat with in it already), or into this one (`adding`). */
    async function groupPanel(adding) {
      const rows = make("div", "cach-list"), go = make("button", "button button--small button--primary", adding ? "Add" : "Make the group"), title = make("input", "account-input"), note = make("p", "cwin-note");
      const there = adding ? room.people.map((person) => person.name) : [], picked = new Set(!adding && room ? [room.title] : []), max = GROUP_FRIENDS - there.length;
      Object.assign(title, { type: "text", maxLength: 40, placeholder: "Name of the group (optional)", autocomplete: "off" });
      title.setAttribute("aria-label", title.placeholder);
      rows.appendChild(makeLoading());
      go.type = "button";
      const tell = () => { note.textContent = `${picked.size} of ${max} picked`; go.disabled = picked.size < (adding ? 1 : 2); for (const row of rows.querySelectorAll("button")) row.disabled = picked.size >= max && row.getAttribute("aria-pressed") !== "true"; };
      go.addEventListener("click", async () => {
        go.disabled = true;
        try {
          if (adding) return sent(await ask("room-add", { names: [...picked] }));
          const made = (await api.account("room-group", { names: [...picked], title: title.value })).room;
          open({ id: made.id });
        } catch (error) { fail(error); tell(); }
      });
      showPanel(adding ? "Add friends" : "New group", ...(adding ? [] : [title]), rows, note, go);
      try {
        const friends = (await friendsOf()).filter((person) => !there.includes(person.name));
        rows.replaceChildren(...friends.map((person) => {
          const row = pressable("cach", "", () => { if (picked.has(person.name)) picked.delete(person.name); else picked.add(person.name); row.setAttribute("aria-pressed", String(picked.has(person.name))); tell(); });
          row.setAttribute("aria-pressed", String(picked.has(person.name)));
          row.append(face(person), make("b", "", person.name));
          return row;
        }));
        if (!friends.length) rows.append(make("p", "chats-none", "No friends to add."));
        addFinder(rows, friends.length);
        tell();
      } catch (error) { rows.replaceChildren(); fail(error); }
    }
    function namePanel() {
      const form = make("form", "ctime-form"), title = make("input", "account-input"), go = make("button", "button button--small button--primary", "Save");
      Object.assign(title, { type: "text", maxLength: 40, placeholder: "Name of the group", value: room.title, autocomplete: "off" });
      title.setAttribute("aria-label", title.placeholder); go.type = "submit";
      form.addEventListener("submit", async (event) => { event.preventDefault(); go.disabled = true; try { sent(await ask("room-title", { title: title.value })); } catch (error) { fail(error); go.disabled = false; } });
      form.append(title, go);
      showPanel("Name the group", form);
    }

    /** The chat as the server has it now. */
    function take(next) {
      if (gone || !next) return;
      const last = next.messages.at(-1), more = room && last && last.id > (room.messages.at(-1)?.id ?? 0);
      if (last?.id !== room?.messages.at(-1)?.id) newest = Date.now();
      if (more && !last.mine) {
        if (!atEnd()) fresh.hidden = false;
        if (!next.muted && !document.hasFocus()) { sound.play("message"); appBridgeChats(1); }
      }
      room = next;
      for (const id of earned(room)) unlockSite(id);
      drawHead(); drawBody(); drawFoot(); keep();
    }
    async function look(whole = false) {
      if (gone || (!room && what.group)) return;
      try {
        if (small) {   // (not read while it's small: only how many wait)
          const { rooms } = await api.account("rooms");
          if (gone || !small) return;
          recount(rooms, true);
          return drawHead(rooms.find((other) => (what.help ? other.help === what.help && other.title === room?.title : other.id === room?.id))?.unread ?? 0);
        }
        const first = !room;
        if (!first && !room.id && !room.help) return;   // (nobody wrote yet)
        const next = what.help ? { room: await ask("room") } : await api.account("room", { ...(room ? where() : what), rev: whole || first || ++looks % WHOLE === 0 ? 0 : room.rev });
        if (gone || small || !next.room || menu || deleting || panel) return;   // (not under what they're doing: the next look)
        const back = away;
        away = false;
        if (back) newFrom = next.room.seen ? next.room.messages.find((message) => message.id > next.room.seen && !message.mine)?.id ?? 0 : 0;   // (never opened before: all of it is new, no line)
        else if (what.help && JSON.stringify({ ...next.room, seen: 0 }) === JSON.stringify({ ...room, seen: 0 })) return;
        take(next.room);
        if (back && (first || newFrom)) { toNew(); fresh.hidden = true; }
        if (first) { count(0); if (next.room.can && !touch.matches) foot.querySelector("textarea")?.focus(); api.account("rooms").then(({ rooms }) => recount(rooms), () => {}); }
      } catch (error) { if (!room && !gone) body.replaceChildren(make("p", "chats-none", error.message)); }
    }
    const again = () => { if (!gone) timer = setTimeout(async () => { if (document.hidden) away = true; else await look(); again(); }, small || Date.now() - newest > QUIET ? IDLE : EVERY); };

    drawHead();
    document.body.appendChild(box);
    if (what.group) groupPanel(false);
    else { body.replaceChildren(makeLoading()); look().then(() => { if (startSmall && !gone) setSmall(true); again(); }); }
    return { close, back: () => { if (menu) closeMenu(); else if (panel && room) closePanel(); else return false; return true; } };
  }

  window.cheevio.chats = { open, count, back, total: () => total };
  if (Number.isFinite(window.cheevio.parts.chatsNew)) count(window.cheevio.parts.chatsNew, true); else count();
  // The chat that was open before a reload.
  try { const kept = JSON.parse(sessionStorage.getItem(KEPT) || "null"); if (kept && signedIn() && !phone.matches) open(kept.help ? { help: kept.help, name: kept.name } : kept.id ? { id: kept.id } : { name: kept.name }, { small: kept.small }); } catch {}
})();
