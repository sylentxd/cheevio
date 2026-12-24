/* Cheevio: motion.js
   How things on the page move: cards and progress bars as they come into view, the podium, a list put in another
   order, the small answers of the Play pages and the tier list, rare achievements that shimmer, a climb on the
   scoreboard, two profiles that clash, numbers that changed, a profile that burns off the home page's shelf, a cheevo
   that unlocks, a level up, a finished group of cheevos, a new best, the hunting calendar, Wrapped, a
   hunter's tabs and number, the bell and the top bar's menu, the Journey page's DNA, a beaten record, the heart.
   js/app.js calls the ones in window.cheevio.motion; the rest watch what it draws. For visitors whose device asks
   for less movement, nothing here moves. */

(() => {
  "use strict";
  const { make } = window.cheevio;
  const app = document.getElementById("app");
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  const EASE = "cubic-bezier(.2, .8, .2, 1)";

  // --- What the page draws: each once a visit ---------------------------------------------------------

  const CARDS = ".stat:not(.stats--wrapped > *), .playtime, .spotlight-list > li, a.hunt-card, .game-row";
  const shown = new Set();       // what already came in this visit, by key: drawn again, it's simply there
  const waiting = new WeakMap(); // element → its key, until it comes into view
  let gliding = false;           // rows that glide() moves don't come in too

  const page = () => new URLSearchParams(location.search).get("u") ?? location.search;
  const cardKey = (card) => `${page()} ${card.className} ${(card.href || card.querySelector("a")?.href
    || card.querySelector(".stat-label")?.textContent.split(" · ")[0]) ?? ""}`;
  const barKey = (bar) => `${page()} ${bar.className} ${bar.closest("a")?.href ?? bar.getAttribute("aria-valuenow")}`;

  const watchCards = new IntersectionObserver((entries) => entries.filter((entry) => entry.isIntersecting).forEach(({ target }, i) => {
    watchCards.unobserve(target);
    shown.add(waiting.get(target));
    target.classList.remove("to-come");
    target.animate([{ opacity: 0, transform: "translateY(18px)" }, { opacity: 1, transform: "none" }],
      { duration: 380, delay: 45 * Math.min(i, 8), easing: EASE, fill: "backwards" });
  }));
  const watchBars = new IntersectionObserver((entries) => entries.filter((entry) => entry.isIntersecting).forEach(({ target }, i) => {
    watchBars.unobserve(target);
    shown.add(waiting.get(target));
    target.classList.remove("to-fill");
    const fill = target.firstElementChild;
    fill.animate([{ width: "0%" }, { width: fill.style.width }],
      { duration: 950, delay: 100 + 45 * Math.min(i, 8), easing: EASE, fill: "backwards" });
  }));

  const CALENDAR_MS = 1700;         // from the oldest week to this one
  const calendars = new Map();      // key → when it began to fill in (it's drawn again as games are checked)
  const watchCalendars = new IntersectionObserver((entries) => entries.filter((entry) => entry.isIntersecting).forEach(({ target }) => {
    watchCalendars.unobserve(target);
    const key = waiting.get(target);
    shown.add(key);
    target.classList.remove("to-come");
    calendars.set(key, performance.now());
    fillCalendar(target, 0);
  }), { threshold: 0.5 });
  /** The hunting calendar's squares come in, week by week; then today's lights up. `gone`: ms since it began. */
  function fillCalendar(grid, gone) {
    const days = [...grid.children];
    const weeks = Math.ceil(days.length / 7);
    days.forEach((day, i) => {
      const lit = !day.classList.contains("calendar-day--0");
      day.animate([{ opacity: 0, transform: "scale(.2)" }, { opacity: 1, transform: lit ? "scale(1.35)" : "none", offset: 0.6 }, { opacity: 1, transform: "none" }],
        { duration: 340, delay: Math.floor(i / 7) * (CALENDAR_MS / weeks) + (i % 7) * 16, easing: "ease-out", fill: "backwards" }).currentTime = gone;
    });
    days.at(-1).animate([{ transform: "none", boxShadow: "0 0 0 0 #ff5c86" }, { transform: "scale(1.9)", boxShadow: "0 0 1rem .2rem #ff5c86", offset: 0.35 }, { transform: "none", boxShadow: "0 0 0 0 transparent" }],
      { duration: 1000, delay: CALENDAR_MS + 350 }).currentTime = gone;
  }

  // (Most of it in view first, or on a phone, where it can be taller than the screen, half a screen of it.)
  const watchStrands = new IntersectionObserver((entries) => entries.filter((entry) => entry.intersectionRatio >= 0.7 || entry.intersectionRect.height > window.innerHeight / 2).forEach(({ target }) => {
    watchStrands.unobserve(target);
    shown.add(waiting.get(target));
    target.classList.remove("to-come");
    // The strand draws itself, from its first genre to the last, and their numbers come in along with it.
    const from = target.classList.contains("dna-strand--down") ? "inset(-1rem -1rem 100% -1rem)" : "inset(-1rem 100% -1rem -1rem)";
    target.animate([{ clipPath: from }, { clipPath: "inset(-1rem)" }], { duration: 1800, easing: "cubic-bezier(.3, .1, .3, 1)", fill: "backwards" });
    const genres = target.parentElement.querySelectorAll(".dna-genre");
    genres.forEach((genre, i) => genre.animate([{ opacity: 0, transform: "translateY(12px)" }, { opacity: 1, transform: "none" }],
      { duration: 350, delay: 150 + 1300 * i / genres.length, easing: EASE, fill: "backwards" }));
  }), { threshold: [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7] });

  /** Kept back until it comes into view (css: .to-come, .to-fill), unless it did before. */
  function hold(element, key, className, watcher) {
    if (gliding) shown.add(key);
    if (shown.has(key)) return;
    waiting.set(element, key);
    element.classList.add(className);
    watcher.observe(element);
  }

  /** The podium's places come up: third, second, then first. */
  function raisePodium(podium) {
    const key = `podium ${location.search}`;
    if (shown.has(key)) return;
    shown.add(key);
    [3, 2, 1].forEach((place, i) => {
      const step = podium.querySelector(`.board-step--${place}`);
      const delay = 150 + 420 * i;
      step?.animate([{ opacity: 0, transform: "translateY(90px)" }, { opacity: 1, transform: "translateY(-8px)", offset: 0.7 }, { opacity: 1, transform: "none" }],
        { duration: 620, delay, easing: EASE, fill: "backwards" });
      if (place === 1) step?.querySelector(".board-avatar")?.animate([{ transform: "none" }, { transform: "scale(1.16) rotate(-4deg)" }, { transform: "none" }],
        { duration: 450, delay: delay + 480, easing: "ease-out" });
    });
  }

  /** A hunter's tabs come up one by one, and the numbers on them pop and count up. */
  function raiseTabs(bar) {
    const key = `tabs ${new URLSearchParams(location.search).get("p")}`;
    if (shown.has(key)) return;
    shown.add(key);
    [...bar.children].forEach((tab, i) => {
      tab.animate([{ opacity: 0, transform: "translateY(16px)" }, { opacity: 1, transform: "none" }], { duration: 380, delay: 80 + i * 70, easing: EASE, fill: "backwards" });
      const count = tab.querySelector(".social-tab-count");
      if (!count) return;
      const delay = 420 + i * 70;
      count.animate([{ transform: "scale(0)" }, { transform: "scale(1.5)", background: "#ff2d62", color: "#fff", offset: 0.55 }, { transform: "none" }], { duration: 560, delay, easing: "ease-out", fill: "backwards" });
      const last = Number(count.textContent);
      if (last < 30) for (let n = 1; n <= last; n++) setTimeout(() => { count.textContent = n; }, delay + (n * 500) / last);   // (more: "1,234" just pops)
    });
  }

  /** A hunter's big number: a light passes over it, once a visit; after that it follows the mouse over the banner. */
  function lightNumber(mark) {
    const banner = mark.parentElement;
    const lit = mark.cloneNode(true);
    lit.classList.add("hunter-watermark--lit");
    mark.after(lit);
    const light = (x, y) => {
      const place = lit.getBoundingClientRect();
      lit.style.setProperty("--x", `${x - place.x}px`);
      lit.style.setProperty("--y", `${y - place.y}px`);
      lit.style.opacity = 1;
    };
    let byHand = false;
    banner.addEventListener("pointermove", (event) => {
      if (event.pointerType !== "mouse" || reduced.matches) return;
      byHand = true;
      light(event.clientX, event.clientY);
    });
    banner.addEventListener("pointerleave", () => { lit.style.opacity = 0; });
    const key = `number ${mark.textContent}`;
    if (shown.has(key)) return;
    shown.add(key);
    const began = performance.now() + 600;
    requestAnimationFrame(function pass(now) {
      if (byHand || !lit.isConnected) return;
      const gone = (now - began) / 1500;
      const place = lit.getBoundingClientRect();
      if (gone >= 0) light(place.x - 60 + (place.width + 120) * gone, place.y + place.height * (0.3 + 0.4 * gone));
      if (gone < 1) requestAnimationFrame(pass); else lit.style.opacity = 0;
    });
  }

  // (An observer is told before the page is painted: nothing shows for a moment and then hides.)
  new MutationObserver((changes) => {
    if (reduced.matches) return;
    for (const { addedNodes } of changes) for (const node of addedNodes) {
      if (node.nodeType !== Node.ELEMENT_NODE || !node.isConnected) continue;
      const each = (selector, then) => { if (node.matches(selector)) then(node); node.querySelectorAll(selector).forEach(then); };
      each(CARDS, (card) => { if (!waiting.has(card)) hold(card, cardKey(card), "to-come", watchCards); });
      each(".bar", (bar) => { if (!waiting.has(bar) && parseFloat(bar.firstElementChild?.style.width)) hold(bar, barKey(bar), "to-fill", watchBars); });
      each(".board-podium", raisePodium);
      each(".dna-strand", (strand) => { if (strand.offsetParent) hold(strand, `dna ${page()}`, "to-come", watchStrands); });   // (the other one is for another screen size)
      each(".social-tabs", raiseTabs);
      each(".hunter-watermark:not(.hunter-watermark--lit)", lightNumber);
      each(".calendar-grid", (grid) => {
        const key = `calendar ${page()}`;
        const gone = performance.now() - (calendars.get(key) ?? -Infinity);
        if (gone < CALENDAR_MS + 1350) fillCalendar(grid, gone);
        else if (!waiting.has(grid)) hold(grid, key, "to-come", watchCalendars);
      });
    }
  }).observe(app, { childList: true, subtree: true });

  // --- Called by js/app.js ----------------------------------------------------------------------------

  /** Draws a list of links again (`draw`): the ones that stay slide to their new places, new ones fade in. */
  function glide(list, draw) {
    if (reduced.matches) return draw();
    const links = () => [...list.querySelectorAll(":scope > li > a")];
    const before = new Map(links().map((link) => [link.href, link.getBoundingClientRect().top]));
    gliding = true;
    draw();
    queueMicrotask(() => { gliding = false; });   // (after the observer above has been told)
    let fresh = 0;
    const places = links().map((link) => [link, link.getBoundingClientRect()]);   // (all read first, then all moved)
    for (const [link, place] of places) {
      if (place.bottom < -100 || place.top > window.innerHeight + 100) continue;
      const was = before.get(link.href);
      if (was == null) {
        link.animate([{ opacity: 0, transform: "scale(.97)" }, { opacity: 1, transform: "none" }],
          { duration: 420, delay: 25 * Math.min(fresh++, 8), easing: EASE, fill: "backwards" });
      } else if (Math.abs(was - place.top) > 1) {
        const from = Math.max(-window.innerHeight, Math.min(window.innerHeight, was - place.top));
        link.animate([{ transform: `translateY(${from}px)` }, { transform: "none" }], { duration: 420, easing: EASE });
      }
    }
  }

  /** Higher or lower: a "?" card turns over to the number, then the sign between the games pops. */
  function flip(number, right, sign) {
    if (reduced.matches) return;
    const card = make("span", "flip-card");
    const back = make("b", "flip-back", "?");
    back.setAttribute("aria-hidden", "true");
    card.append(back, make("b", `flip-front ${right ? "is-right" : "is-wrong"}`, number.textContent));
    number.replaceChildren(card);
    card.animate([{ transform: "none" }, { transform: "rotateY(180deg)" }], { duration: 650, easing: "cubic-bezier(.4, 0, .2, 1.25)", fill: "both" });
    number.nextElementSibling?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300, delay: 450, fill: "backwards" });
    const at = "translate(-50%, -50%)";   // (as in css: .higher-versus)
    sign.animate([{ transform: `${at} scale(.2)` }, { transform: `${at} scale(1.3)`, offset: 0.6 }, { transform: at }],
      { duration: 380, delay: 480, easing: "ease-out", fill: "backwards" });
  }

  /** Guess the game, a wrong one: the box shakes its head, and the guess drops into the list. */
  function shake(form, input, row) {
    if (reduced.matches) return;
    form.animate([0, -9, 8, -6, 5, -3, 0].map((x) => ({ transform: `translateX(${x}px)` })), { duration: 420, easing: "ease-in-out" });
    input.animate([{ borderColor: "#ff5c86", boxShadow: "0 0 0 3px rgba(255, 92, 134, .35)" }, { boxShadow: "0 0 0 3px transparent" }], { duration: 700 });
    row?.animate([{ opacity: 0, transform: "translateY(-10px)" }, { opacity: 1, transform: "none" }], { duration: 280, easing: "ease-out" });
  }

  /** Guess the game: a new screenshot clears up from dark and blurry, like an instant photo. Dark until it's in. */
  function develop(image) {
    if (reduced.matches || !image) return;
    const photo = image.animate([
      { filter: "blur(26px) brightness(.12) saturate(0)" },
      { filter: "blur(12px) brightness(.55) saturate(.3)", offset: 0.45 },
      { filter: "blur(0) brightness(1) saturate(1)" },
    ], { duration: 2200, easing: "ease-in-out" });
    if (image.complete) return;
    photo.pause();
    image.addEventListener("load", () => photo.play(), { once: true });
  }

  /** "Live on Cheevio": rows with something new slide in and glow for a moment. */
  function arrive(rows) {
    if (reduced.matches) return;
    for (const row of rows) {
      if (!row.offsetHeight) continue;   // (left out, or nobody to count yet)
      row.animate([
        { height: "0px", paddingBlock: "0px", opacity: 0, transform: "translateX(-40px)", overflow: "hidden" },
        { height: `${row.offsetHeight}px`, opacity: 1, transform: "none", overflow: "hidden" },
      ], { duration: 520, easing: EASE });
      row.animate([
        { backgroundColor: "rgba(170, 0, 48, .6)", boxShadow: "inset 3px 0 0 #ff5c86" },
        { backgroundColor: "rgba(170, 0, 48, 0)", boxShadow: "inset 3px 0 0 transparent" },
      ], { duration: 1700, delay: 350, easing: "ease-out", fill: "backwards" });
    }
  }

  /** The tier list: a game lands in its row, bounces, and the row's letter lights up. */
  function land(tile) {
    if (reduced.matches) return;
    tile.animate([
      { transform: "translateY(-46px) scale(1.2) rotate(-5deg)", easing: "cubic-bezier(.5, 0, 1, .6)" },
      { transform: "scale(1.12, .84)", offset: 0.42, easing: "ease-out" },
      { transform: "translateY(-9px) scale(.98, 1.04)", offset: 0.66, easing: "ease-in" },
      { transform: "scale(1.04, .95)", offset: 0.86 },
      { transform: "none" },
    ], { duration: 560 });
    tile.closest(".tier")?.querySelector(".tier-label")
      .animate([{ filter: "brightness(1)" }, { filter: "brightness(1.6)" }, { filter: "brightness(1)" }], { duration: 420, delay: 200 });
  }

  /** One spark from a place in the window, `dx`, `dy` further on gone. */
  function spark(x, y, dx, dy, color, { ms = 700, size = 6 } = {}) {
    const bit = make("i", "spark");
    Object.assign(bit.style, { left: `${x}px`, top: `${y}px`, width: `${size}px`, height: `${size}px`, background: color });
    document.body.appendChild(bit);
    bit.animate([{ transform: "none", opacity: 1 }, { transform: `translate(${dx}px, ${dy}px) scale(.2)`, opacity: 0 }],
      { duration: ms, easing: "cubic-bezier(.1, .7, .4, 1)" }).finished.then(() => bit.remove());
  }
  /** Sparks all around the middle of an element. */
  function burst(element, count, far, colors) {
    const place = element.getBoundingClientRect();
    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 * i) / count + Math.random() * 0.4;
      const reach = far * (0.5 + Math.random() * 0.6);
      spark(place.x + place.width / 2, place.y + place.height / 2, Math.cos(angle) * reach, Math.sin(angle) * reach, colors[i % colors.length],
        { ms: 500 + Math.random() * 400, size: 4 + Math.random() * 5 });
    }
  }

  // A rare achievement shimmers when it's pointed at: the rarer, the brighter, with stars from Epic on.
  const SHIMMERS = {
    rare: { rgb: "96, 165, 250", strong: 0.3, ms: 900, stars: 0 },
    epic: { rgb: "192, 132, 252", strong: 0.5, ms: 850, stars: 4 },
    legendary: { rgb: "245, 197, 66", strong: 0.85, ms: 800, stars: 11 },
  };
  app.addEventListener("pointerover", (event) => {
    if (reduced.matches || event.pointerType !== "mouse") return;
    const row = event.target.closest?.(".achievement");
    if (!row || row.contains(event.relatedTarget) || row.querySelector(".shimmer")) return;
    const tier = Object.keys(SHIMMERS).find((id) => row.classList.contains(`tier--${id}`));
    if (!tier) return;
    const { rgb, strong, ms, stars } = SHIMMERS[tier];
    const box = make("span", "shimmer");
    const beam = make("i", "shimmer-beam");
    beam.style.background = `linear-gradient(90deg, transparent, rgba(${rgb}, ${strong * 0.5}) 35%, rgba(255, 255, 255, ${strong * 0.7}) 50%, rgba(${rgb}, ${strong * 0.5}) 65%, transparent)`;
    box.appendChild(beam);
    row.appendChild(box);
    beam.animate([{ transform: "translateX(-12rem) skewX(-22deg)" }, { transform: `translateX(${row.offsetWidth + 60}px) skewX(-22deg)` }],
      { duration: ms, easing: "ease-in-out", fill: "both" });
    for (let i = 0; i < stars; i++) {
      const star = make("i", "shimmer-star");
      Object.assign(star.style, { left: `${((i + 0.3 + Math.random() * 0.5) * 100) / stars}%`, top: `${10 + Math.random() * 65}%`, background: i % 2 ? "#fff" : `rgb(${rgb})` });
      box.appendChild(star);
      star.animate([{ transform: "scale(0)" }, { transform: "scale(1) rotate(60deg)" }, { transform: "scale(0) rotate(120deg)" }],
        { duration: 650, delay: (i / stars) * ms * 0.9, fill: "both" });
    }
    setTimeout(() => box.remove(), ms + 900);
  });

  const CLIMB_ROWS = 8;       // the most rows it goes past (a longer climb starts there, with its old number)
  const CLIMB_STEP_MS = 460;
  /** The scoreboard: your row goes up past the others from place `was`, once it's in view. */
  function climb(row, was) {
    if (reduced.matches) return;
    const item = row.closest("li");
    const all = [...item.parentElement.children];
    const passed = all.slice(all.indexOf(item) + 1).slice(0, Math.min(CLIMB_ROWS, was - Number(row.querySelector(".board-pos").textContent)));
    if (!passed.length) return;
    const number = (one) => one.querySelector(".board-pos");
    const place = Number(number(row).textContent);
    const count = passed.length;
    const high = item.offsetHeight;
    // Where they were, held until your row is in view.
    const at = (y) => [{ transform: `translateY(${y}px)` }, { transform: `translateY(${y}px)` }];
    const held = [item.animate(at(high * count), { duration: 1, fill: "forwards" }), ...passed.map((one) => one.animate(at(-high), { duration: 1, fill: "forwards" }))];
    number(row).textContent = was;
    passed.forEach((one, i) => { number(one).textContent = place + i; });
    new IntersectionObserver(async (entries, watcher) => {
      if (!row.isConnected) return watcher.disconnect();
      if (!entries.at(-1).isIntersecting) return;
      watcher.disconnect();
      await new Promise((done) => setTimeout(done, 500));
      row.classList.add("board-row--climbing");
      item.classList.add("is-climbing");
      const path = Array.from({ length: count + 1 }, (_, i) => ({ transform: `translateY(${high * (count - i)}px)`, easing: "cubic-bezier(.5, 0, .3, 1)" }));
      const up = item.animate(path, { duration: CLIMB_STEP_MS * count });
      passed.forEach((one, i) => {
        const turn = count - 1 - i;
        one.animate([{ transform: `translateY(${-high}px)` }, { transform: "none" }],
          { duration: CLIMB_STEP_MS * 0.8, delay: CLIMB_STEP_MS * (turn + 0.15), easing: "cubic-bezier(.5, 0, .3, 1)", fill: "backwards" });
        setTimeout(() => {
          number(one).textContent = place + 1 + i;
          number(row).textContent = place + i;
          number(row).animate([{ transform: "scale(1.7)" }, { transform: "none" }], 220);
        }, CLIMB_STEP_MS * (turn + 0.5));
      });
      for (const one of held) one.cancel();
      await up.finished;
      burst(number(row), 22, 90, ["#3ddc97", "#ff5c86", "#fff"]);
      const word = make("span", "board-climbed", `▲ ${was - place} ${was - place === 1 ? "place" : "places"}`);
      row.querySelector(".board-line").appendChild(word);
      await word.animate([{ opacity: 0, transform: "translateY(10px)" }, { opacity: 1, transform: "none", offset: 0.15 }, { opacity: 1, transform: "none", offset: 0.8 }, { opacity: 0, transform: "translateY(-10px)" }],
        { duration: 2600 }).finished;
      word.remove();
      row.classList.remove("board-row--climbing");
      item.classList.remove("is-climbing");
    }, { threshold: 0.6 }).observe(item);
  }

  /** Compare: the two come in from both sides, bump into each other, and the one ahead hops. */
  async function clash(head) {
    if (reduced.matches) return;
    const versus = head.querySelector(".compare-vs");
    const gap = versus.offsetWidth / 2 + 16;
    const root = document.documentElement;
    root.classList.add("is-clashing");   // (nothing to scroll to on the sides)
    [...head.querySelectorAll(".compare-side")].forEach((box, i) => {
      const side = i ? 1 : -1;
      box.animate([
        { transform: `translateX(${side * window.innerWidth * 0.6}px) rotate(${side * 6}deg)`, easing: "cubic-bezier(.6, 0, .9, .6)" },
        { transform: `translateX(${-side * gap}px)`, offset: 0.5, easing: "ease-out" },
        { transform: `translateX(${side * 26}px) rotate(${side * -2}deg)`, offset: 0.68, easing: "ease-in-out" },
        { transform: `translateX(${-side * 5}px)`, offset: 0.85 }, { transform: "none" },
      ], { duration: 1100 });
    });
    const sign = versus.animate([{ transform: "scale(0)", opacity: 0 }, { transform: "scale(0)", opacity: 0, offset: 0.5 }, { transform: "scale(3.2) rotate(-14deg)", opacity: 1, offset: 0.62 }, { transform: "none", opacity: 1 }],
      { duration: 1100, easing: "ease-out" });
    setTimeout(() => {
      if (!head.isConnected) return;
      burst(versus, 30, 170, ["#ffd05c", "#ff5c86", "#fff"]);
      head.parentElement.animate([0, -7, 6, -4, 3, 0].map((x) => ({ transform: `translate(${x}px, ${-x / 2}px)` })), 300);
    }, 550);
    await sign.finished;
    root.classList.remove("is-clashing");
    head.querySelector(".compare-side--ahead")?.animate([{ transform: "none" }, { transform: "translateY(-14px) scale(1.03)" }, { transform: "none" }], { duration: 420, easing: "ease-out" });
  }

  const ROLL_MS = 2600;
  /** A number that went up: its digits roll from `from` to `to`, with how much it was beside it. `gone`: ms since it began (it was drawn again). */
  function roll(value, from, to, more, gone = 0) {
    if (reduced.matches || gone >= ROLL_MS) return;
    const node = [...value.childNodes].find((one) => one.nodeType === Node.TEXT_NODE && one.data === to);
    if (!node) return;
    const box = make("span", "rolling");
    box.setAttribute("aria-hidden", "true");
    [...to].forEach((digit, i) => {
      const before = from[i - (to.length - from.length)] ?? "";
      const column = make("span");
      box.appendChild(column);
      if (before === digit || !/\d/.test(digit)) return void (column.textContent = digit);
      const steps = [before || "\u00a0"];
      if (/\d/.test(before)) for (let at = Number(before); at !== Number(digit);) steps.push(String(at = (at + 1) % 10));
      else steps.push(digit);
      for (const step of steps) column.appendChild(make("span", "", step));
      column.animate([{ transform: "none" }, { transform: `translateY(${-100 + 100 / steps.length}%)` }],
        { duration: 700 + steps.length * 60, delay: i * 60, easing: "cubic-bezier(.3, 0, .2, 1)", fill: "both" }).currentTime = gone;
    });
    const spoken = make("span", "sr-only", to);
    node.replaceWith(box, spoken);
    const card = value.closest(".stat");
    const plus = make("span", "stat-plus", `+${more}`);
    card.appendChild(plus);
    card.animate([{}, { borderColor: "#3ddc97", offset: 0.2 }, {}], { duration: 1600 }).currentTime = gone;
    const shows = plus.animate([{ opacity: 0, transform: "translateY(12px)" }, { opacity: 1, transform: "none", offset: 0.15 }, { opacity: 1, transform: "translateY(-4px)", offset: 0.8 }, { opacity: 0, transform: "translateY(-18px)" }],
      { duration: ROLL_MS });
    shows.currentTime = gone;
    shows.finished.then(() => { plus.remove(); spoken.remove(); box.replaceWith(to); });
  }

  const BURN_MS = 1300;
  /** The home page's shelf: somebody taken off it burns away from the bottom up, then `done()`. */
  function burn(cell, done) {
    if (reduced.matches) return done();
    const ring = cell.querySelector(".shelf-ring");
    const picture = ring.querySelector("img");
    const place = ring.getBoundingClientRect();
    const home = cell.getBoundingClientRect();
    const pad = 6;
    const size = Math.round((place.width + pad * 2) * 2);   // (two dots a pixel: sharp on most screens)
    const canvas = () => { const it = make("canvas"); it.width = it.height = size; return [it, it.getContext("2d")]; };
    const [paper, onPaper] = canvas();
    const [art, onArt] = canvas();
    const [mask, onMask] = canvas();
    const [glow, onGlow] = canvas();
    paper.className = "shelf-burn";
    Object.assign(paper.style, { width: `${size / 2}px`, height: `${size / 2}px`, left: `${place.x - home.x - pad}px`, top: `${place.y - home.y - pad}px` });
    // What burns: their picture (or first letter), round.
    onArt.save();
    onArt.beginPath();
    onArt.arc(size / 2, size / 2, size / 2 - pad * 2, 0, 7);
    onArt.fillStyle = "#222";
    onArt.fill();
    onArt.clip();
    if (picture?.complete && picture.naturalWidth) onArt.drawImage(picture, pad * 2, pad * 2, size - pad * 4, size - pad * 4);
    else {
      Object.assign(onArt, { fillStyle: "#ccc", font: `700 ${size / 3}px sans-serif`, textAlign: "center", textBaseline: "middle" });
      onArt.fillText(ring.textContent.trim().charAt(0), size / 2, size / 2);
    }
    onArt.restore();
    // When each dot burns (0 to 1): from the bottom left up, its edge uneven.
    const waves = Array.from({ length: 6 }, () => [Math.random() * 7, 0.02 + Math.random() * 0.09, 0.02 + Math.random() * 0.09]);
    const when = new Float32Array(size * size);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      let uneven = 0;
      for (const [start, across, down] of waves) uneven += Math.sin(start + x * across + Math.sin(y * down + start) * 1.6);
      when[y * size + x] = ((x * 0.45 + size - y) / (size * 1.45)) * 0.8 + (uneven / 6 + 0.5) * 0.2;
    }
    const left = onMask.createImageData(size, size);
    const edge = onGlow.createImageData(size, size);
    cell.appendChild(paper);
    cell.classList.add("is-burning");
    const start = performance.now();
    const frame = (now) => {
      const at = ((now - start) / BURN_MS) * 1.15 - 0.05;
      for (let i = 0; i < when.length; i++) {
        const to = when[i] - at;
        left.data[i * 4 + 3] = to > 0 ? 255 : 0;
        edge.data[i * 4] = 255;
        edge.data[i * 4 + 1] = to < 0.02 ? 225 : to < 0.045 ? 120 : 30;
        edge.data[i * 4 + 2] = to < 0.02 ? 150 : 30;
        edge.data[i * 4 + 3] = to > -0.012 && to < 0.085 ? (to < 0.045 ? 255 : 130) : 0;
      }
      onMask.putImageData(left, 0, 0);
      onGlow.putImageData(edge, 0, 0);
      onGlow.globalCompositeOperation = "destination-in";
      onGlow.drawImage(art, 0, 0);
      onGlow.globalCompositeOperation = "source-over";
      onPaper.clearRect(0, 0, size, size);
      onPaper.drawImage(art, 0, 0);
      onPaper.globalCompositeOperation = "destination-in";
      onPaper.drawImage(mask, 0, 0);
      onPaper.globalCompositeOperation = "source-over";
      Object.assign(onPaper, { shadowColor: "#ff7a1a", shadowBlur: 14 });
      onPaper.drawImage(glow, 0, 0);
      onPaper.shadowBlur = 0;
      if (at < 1 && Math.random() < 0.5) {
        spark(place.x + place.width * Math.random(), place.y + place.height * (1 - Math.max(0, at)), (Math.random() - 0.5) * 40, -40 - Math.random() * 50,
          Math.random() < 0.5 ? "#ffb05c" : "#ff5c86", { ms: 900, size: 3 });
      }
      if (at < 1.02 && cell.isConnected) return requestAnimationFrame(frame);
      paper.remove();
      cell.animate([{ width: `${home.width}px` }, { width: 0 }], { duration: 250, easing: "ease-in-out", fill: "forwards" }).finished.then(done);
    };
    requestAnimationFrame(frame);
  }

  const GOLD = ["#ffcf5c", "#fff1c2", "#f0a020"];
  const after = (ms, element, then) => setTimeout(() => { if (element.isConnected) then(); }, ms);

  /** A cheevo's pop-up: its picture is grey, fills with color and shines. A rare one gives off gold sparks. */
  function unlock(icon, rare) {
    if (reduced.matches) return;
    const art = icon.firstElementChild;
    const grey = art.cloneNode(true);
    grey.classList.add("unlock-grey");
    icon.prepend(grey);
    const fills = { duration: 600, delay: 450, easing: "ease-in-out", fill: "backwards" };
    art.animate([{ clipPath: "inset(100% 0 0 0)" }, { clipPath: "inset(0)" }], fills).finished.then(() => grey.remove());
    icon.animate([{ background: "#222226" }, {}], fills);
    const shine = make("i", "unlock-shine");
    icon.appendChild(shine);
    shine.animate([{ transform: "translateX(-110%)" }, { transform: "translateX(110%)" }], { duration: 600, delay: 1050, fill: "both" }).finished.then(() => shine.remove());
    after(1050, icon, () => {
      icon.animate([{ transform: "none" }, { transform: "scale(1.22)", offset: 0.35 }, { transform: "none" }], { duration: 480, easing: "ease-out" });
      if (!rare) return;
      burst(icon, 26, 110, GOLD);
      after(180, icon, () => burst(icon, 14, 65, GOLD));
    });
  }

  /** A level up on the big ring: it fills, bursts, and starts again for the next level. `then()` at the burst. */
  async function levelUp(wrap, then) {
    const ring = wrap.querySelector(".xp-ring");
    const arc = ring.lastElementChild;   // (js/xp.js: ring; the way so far)
    const whole = Number(arc.getAttribute("stroke-dasharray"));
    await arc.animate([{ strokeDashoffset: whole * 0.3 }, { strokeDashoffset: 0 }], { duration: 1100, delay: 400, easing: "cubic-bezier(.5, 0, .3, 1)", fill: "backwards" }).finished;
    if (!wrap.isConnected) return;
    wrap.animate([{ transform: "none" }, { transform: "scale(.94)", offset: 0.4 }, { transform: "scale(1.12)", offset: 0.65 }, { transform: "none" }], { duration: 520 });
    await arc.animate([{ strokeDashoffset: 0, stroke: "#fff", strokeWidth: 9 }, { strokeDashoffset: 0, strokeWidth: 9 }], { duration: 230 }).finished;
    if (!wrap.isConnected) return;
    const place = ring.getBoundingClientRect();
    for (let i = 0; i < 40; i++) {
      const [x, y] = [Math.cos((Math.PI * i) / 20), Math.sin((Math.PI * i) / 20)];
      const far = 40 + Math.random() * 80;
      spark(place.x + (place.width / 2) * (1 + x), place.y + (place.height / 2) * (1 + y), x * far, y * far, ["#ff5c86", "#fff", "#aa0030"][i % 3], { ms: 900, size: 5 });
    }
    arc.animate([{ strokeDashoffset: whole }, {}], { duration: 800, delay: 350, easing: "ease-out", fill: "backwards" });
    then();
  }

  const GROUP_STEP_MS = 95;
  /** The cheevos page: a finished group's cards light up one after another once they're in view, then its count. `then()` when it begins. */
  function finishGroup(section, then) {
    new IntersectionObserver((entries, watcher) => {
      if (!section.isConnected) return watcher.disconnect();
      if (!entries.at(-1).isIntersecting) return;
      watcher.disconnect();
      then();
      const cards = [...section.querySelectorAll(".feat:not([hidden])")];
      const step = Math.min(GROUP_STEP_MS, 2500 / cards.length);
      cards.forEach((card, i) => {
        const delay = 500 + i * step;
        card.animate([{}, { boxShadow: "0 0 1.6rem .1rem rgba(255, 207, 92, .55)", transform: "translateY(-5px)", borderColor: "#ffcf5c", offset: 0.3 }, {}], { duration: 900, delay, easing: "ease-out" });
        card.querySelector(".feat-icon").animate([{ transform: "none" }, { transform: "scale(1.18) rotate(-6deg)", offset: 0.35 }, { transform: "none" }], { duration: 700, delay });
      });
      after(750 + cards.length * step, section, () => {
        const count = section.querySelector(".feats-group-count");
        count.animate([{}, { transform: "scale(1.7)", color: "#ffcf5c", offset: 0.35 }, {}], { duration: 900 });
        burst(count, 26, 110, ["#ffcf5c", "#ff5c86", "#fff"]);
      });
    }, { rootMargin: "0px 0px -35%" }).observe(section.querySelector(".feats-grid"));
  }

  const FIRE = [["#d81e2c", "M30 70C6 70 0 52 8 36C12 28 14 22 12 12C22 16 26 24 27 30C30 20 30 10 26 0C42 8 46 22 46 32C49 28 50 24 49 18C60 32 62 70 30 70Z"],
    ["#ff7a1a", "M30 70C14 70 10 56 16 44C20 38 21 32 20 26C28 30 30 38 31 42C34 36 35 30 33 22C44 32 52 70 30 70Z"],
    ["#ffd257", "M30 70C21 70 19 61 23 54C26 49 27 46 27 41C34 46 40 70 30 70Z"]];
  /** Higher or lower: a streak that beats your best burns. `pops`: it just went up. */
  function ablaze(number, pops) {
    if (reduced.matches) return;
    number.classList.add("ablaze");
    number.insertAdjacentHTML("beforeend", `<svg class="ablaze-fire" viewBox="0 0 60 72" aria-hidden="true">${FIRE.map(([color, shape]) => `<path d="${shape}" fill="${color}"/>`).join("")}</svg>`);   // our own SVG
    const embers = setInterval(() => {
      if (!number.isConnected) return clearInterval(embers);
      const place = number.getBoundingClientRect();
      spark(place.x + place.width / 2 + (Math.random() - 0.5) * 24, place.y - 4, (Math.random() - 0.5) * 26, -36 - Math.random() * 34, "#ffb05c", { ms: 900, size: 3 });
    }, 170);
    if (!pops) return;
    number.lastElementChild.animate([{ transform: "scale(.2)", opacity: 0 }, { transform: "scale(1.45)", opacity: 1, offset: 0.45 }, { transform: "none" }], { duration: 700, easing: "ease-out" });
    number.animate([{ scale: 1 }, { scale: 1.5, offset: 0.4 }, { scale: 1 }], 700);
    burst(number, 22, 90, ["#ffb05c", "#ff5c86", "#ffd257"]);
  }

  /** Wrapped: the big numbers drop in one by one, the rarest unlock last. Once a visit, and only if it's whole at first sight. */
  function unwrap(box, whole) {
    const key = `wrapped ${location.search}`;
    if (shown.has(key)) return;
    shown.add(key);
    if (reduced.matches || !whole) return;
    const rarest = box.querySelector(".wrapped-feature:has(.rarity)");
    const others = [...box.querySelectorAll(".wrapped-feature")].filter((card) => card !== rarest);
    let delay = 400;
    for (const card of [...box.querySelectorAll(".stats--wrapped > .stat"), ...others]) {
      card.animate([{ transform: "translateY(-90px)", opacity: 0, easing: "cubic-bezier(.6, 0, 1, .8)" }, { transform: "none", opacity: 1, offset: 0.5, easing: "ease-out" },
        { transform: "translateY(-9px)", offset: 0.68, easing: "ease-in" }, { transform: "none", offset: 0.84 }, { transform: "none" }], { duration: 620, delay, fill: "backwards" });
      delay += 330;
    }
    if (!rarest) return;
    delay += 700;
    rarest.animate([{ transform: "scale(1.9)", opacity: 0 }, { transform: "scale(.97)", opacity: 1, offset: 0.75 }, { transform: "none", opacity: 1 }], { duration: 520, delay, easing: "ease-in", fill: "backwards" });
    after(delay + 400, rarest, () => {
      rarest.animate([{ boxShadow: "0 0 0 1px #ffcf5c, 0 0 3rem rgba(255, 207, 92, .7)" }, { boxShadow: "0 0 0 1px transparent, 0 0 0 transparent" }], { duration: 1800, easing: "ease-out" });
      burst(rarest, 44, 280, GOLD);
    });
  }

  const middle = (part, steps, options) => {
    Object.assign(part.style, { transformBox: "fill-box", transformOrigin: "50% 50%" });
    part.animate(steps, { easing: "ease-out", fill: "backwards", ...options });
  };
  const drawLine = (line, duration, delay = 0) => {
    const long = line.getTotalLength();
    line.animate([{ strokeDasharray: `${long} ${long}`, strokeDashoffset: long }, { strokeDasharray: `${long} ${long}`, strokeDashoffset: 0 }], { duration, delay, easing: "ease-in-out", fill: "backwards" });
  };
  // What each tab's icon does (its parts: js/app.js, TAB_ICONS).
  const TAB_MOVES = {
    overview: (icon, parts) => parts.forEach((part, i) => middle(part, [{ transform: `translate(${i % 3 ? 5 : -5}px, ${i < 2 ? -5 : 5}px) scale(.3)`, opacity: 0 }, { transform: "scale(1.15)", opacity: 1, offset: 0.7 }, { transform: "none", opacity: 1 }],
      { duration: 420, delay: i * 80 })),
    activity: (icon, [line]) => {
      drawLine(line, 750);
      icon.animate([{ transform: "none" }, { transform: "scale(1.3)" }, { transform: "none" }], { duration: 420, delay: 280, easing: "ease-out" });
    },
    cheevos: (icon) => {
      icon.animate([{ transform: "none" }, { transform: "scale(1.15, .8)", offset: 0.18 }, { transform: "translateY(-9px) rotate(-12deg)", offset: 0.45 }, { transform: "translateY(-9px) rotate(10deg)", offset: 0.6 },
        { transform: "scale(1.12, .86)", offset: 0.85 }, { transform: "none" }], { duration: 700, easing: "ease-out" });
      after(300, icon, () => burst(icon, 12, 34, GOLD));
    },
    steam: (icon) => icon.animate([0, -14, 12, -10, 8, -4, 0].map((turn) => ({ transform: `rotate(${turn}deg)` })), { duration: 560, easing: "ease-out" }),
    guestbook: (icon, [bubble, words]) => {
      middle(bubble, [{ transform: "scale(.6)", opacity: 0 }, { transform: "scale(1.12)", opacity: 1, offset: 0.7 }, { transform: "none", opacity: 1 }], { duration: 320 });
      drawLine(words, 700, 260);
    },
    people: (icon, [head, ...others]) => {
      middle(head, [{ transform: "none" }, { transform: "translateY(-3px)" }, { transform: "none" }], { duration: 420 });
      middle(others.at(-1), [{ transform: "translateX(-7px)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 520, delay: 120 });
    },
  };
  function moveIcon(tab) {
    const icon = tab.querySelector("svg");
    TAB_MOVES[tab.dataset.tab]?.(icon, [...icon.children]);
  }
  app.addEventListener("pointerover", (event) => {
    if (reduced.matches || event.pointerType !== "mouse") return;
    const tab = event.target.closest?.(".social-tab");
    if (tab && !tab.contains(event.relatedTarget) && tab.getAttribute("aria-pressed") !== "true") moveIcon(tab);
  });

  const SLIDE_MS = 460;
  /** A hunter's page: another tab was opened. The light glides there from tab `from`, its icon moves, and the page under it comes in from that side. */
  function switchTab(bar, from, panel) {
    const to = bar.querySelector('[aria-pressed="true"]');
    if (reduced.matches || !from || from === to || !bar.isConnected) return;
    moveIcon(to);
    bar.querySelector(".social-tabs-light")?.remove();   // (still on its way to the one before)
    const light = make("i", "social-tabs-light");
    bar.classList.add("is-sliding");   // (before measuring: it makes the bar what the tabs are measured from)
    const [a, b] = [from, to].map((tab) => ({ left: tab.offsetLeft, top: tab.offsetTop, width: tab.offsetWidth, height: tab.offsetHeight }));
    const left = Math.min(a.left, b.left);
    const both = { ...a, left, width: Math.max(a.left + a.width, b.left + b.width) - left };
    const place = (box) => Object.fromEntries(Object.entries(box).map(([side, px]) => [side, `${px}px`]));
    bar.appendChild(light);
    light.animate([place(a), { ...place(both), offset: 0.42, easing: EASE }, place(b)], { duration: SLIDE_MS, easing: "cubic-bezier(.5, 0, .8, .4)", fill: "forwards" }).finished.then(() => {
      if (!light.isConnected) return;
      light.remove();
      bar.classList.remove("is-sliding");
    });
    const root = document.documentElement;
    root.classList.add("is-clashing");   // (nothing to scroll to on the sides)
    panel.animate([{ transform: `translateX(${b.left > a.left ? 70 : -70}px)`, opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 340, easing: EASE })
      .finished.then(() => { if (!panel.getAnimations().length) root.classList.remove("is-clashing"); });   // (not while a quicker click still slides)
  }

  /** Something new came in: the bell swings, its clapper a little behind, and rings out. */
  function ring(bell) {
    if (reduced.matches || !bell || bell.hidden) return;
    bell.querySelectorAll("path").forEach((part, i) => {   // (the bell; its clapper and top)
      Object.assign(part.style, { transformBox: "view-box", transformOrigin: "12px 4px" });
      part.animate([0, 1, -0.85, 0.65, -0.45, 0.25, -0.1, 0].map((swing) => ({ transform: `rotate(${swing * (i ? 34 : 24)}deg)` })), { duration: 1150, delay: i * 70, easing: "ease-in-out" });
    });
    bell.querySelector(".bell-count").animate([{ transform: "scale(0)" }, { transform: "scale(1.6)", offset: 0.5 }, { transform: "none" }], { duration: 480, easing: "ease-out" });
    for (const delay of [0, 230]) {
      const wave = make("i", "bell-wave");
      bell.appendChild(wave);
      wave.animate([{ transform: "none", opacity: 0.9 }, { transform: "scale(2.3)", opacity: 0 }], { duration: 800, delay, easing: "ease-out", fill: "both" }).finished.then(() => wave.remove());
    }
  }

  /** The top bar's menu opens (its lines come in one after another) or closes; its button turns. */
  function turnMenu(menu, open) {
    if (reduced.matches) return;
    menu.querySelector(".topbar-more-button svg").animate([{ transform: "none" }, { transform: `rotate(${open ? 90 : -90}deg) scale(.7)` }, { transform: "none" }], { duration: 320, easing: "ease-out" });
    if (!open) return;
    requestAnimationFrame(() => {   // (once it's shown)
      const panel = menu.querySelector(".topbar-more-panel");
      panel.animate([{ transform: "scale(.7, .35)", opacity: 0 }, { transform: "scale(1.02)", opacity: 1, offset: 0.7 }, { transform: "none" }], { duration: 300, easing: "ease-out" });
      [...panel.children].filter((line) => line.offsetParent).forEach((line, i) => line.animate([{ transform: "translateX(46px) rotate(7deg)", opacity: 0 }, { transform: "translateX(-5px)", opacity: 1, offset: 0.7 }, { transform: "none", opacity: 1 }],
        { duration: 400, delay: 90 + i * 60, easing: "ease-out", fill: "backwards" }));
    });
  }

  // --- A personal record beaten (js/app.js: showJourney) ----------------------------------------------

  const CRACKS = ["0 0, 18% 0, 11% 55%, 0 40%", "18% 0, 42% 0, 35% 60%, 11% 55%", "42% 0, 68% 0, 74% 45%, 35% 60%", "68% 0, 100% 0, 100% 60%, 74% 45%",
    "0 40%, 11% 55%, 20% 100%, 0 100%", "11% 55%, 35% 60%, 48% 100%, 20% 100%", "35% 60%, 74% 45%, 80% 100%, 48% 100%", "74% 45%, 100% 60%, 100% 100%, 80% 100%"];

  /** The old number (the card's data-was) shakes, cracks and falls apart; the new one drops in. `after`: ms until it begins. */
  async function smash(card, after) {
    const value = card.querySelector(".record-value");
    const mark = card.querySelector(".record-new");
    const text = value.textContent;
    const done = () => { value.textContent = text; card.classList.remove("record--beaten"); };   // (the class hides the "New record!" meanwhile)
    if (reduced.matches) return done();
    const wait = (ms) => new Promise((then) => setTimeout(then, ms));
    value.textContent = card.dataset.was;
    await wait(after);
    for (const far of [2, 5]) {
      value.animate([{ transform: "none" }, { transform: `translate(${far}px, -1px)` }, { transform: `translate(${-far}px, 1px)` }, { transform: "none" }], { duration: 90, iterations: 4 });
      await wait(520);
    }
    const pieces = CRACKS.map((shape) => {
      const piece = make("span", "record-piece", card.dataset.was);
      piece.style.clipPath = `polygon(${shape})`;
      return piece;
    });
    const whole = make("span", "record-whole", card.dataset.was);   // (unseen: it keeps the room)
    value.replaceChildren(whole, ...pieces);
    const apart = (i) => `translate(${(i % 4 - 1.5) * 4}px, ${i < 4 ? -2 : 3}px)`;
    pieces.forEach((piece, i) => piece.animate([{ transform: "none" }, { transform: apart(i) }], { duration: 220, fill: "forwards" }));
    await wait(420);
    pieces.forEach((piece, i) => piece.animate([{ transform: apart(i), opacity: 1 },
      { transform: `translate(${(i % 4 - 1.5) * 34}px, ${110 + Math.random() * 60}px) rotate(${Math.random() * 160 - 80}deg)`, opacity: 0 }],
      { duration: 650 + Math.random() * 300, easing: "cubic-bezier(.5, 0, .9, .6)", fill: "forwards" }));
    await wait(700);
    done();
    value.animate([{ transform: "translateY(-120px) scale(1.5)", opacity: 0 }, { transform: "scale(1.08, .8)", opacity: 1, offset: 0.55 }, { transform: "translateY(-10px)", offset: 0.75 }, { transform: "none" }], { duration: 650, easing: "ease-in" });
    mark?.animate([{ transform: "scale(0)" }, { transform: "scale(0)", offset: 0.7 }, { transform: "scale(1.25)", offset: 0.88 }, { transform: "none" }], 1100);
    await wait(360);
    card.animate([{ transform: "none" }, { transform: "translateY(4px)" }, { transform: "translateY(-2px)" }, { transform: "none" }], 200);
    if (value.isConnected) burst(value, 18, 70, ["#aaaaaa", "#ffffff", "#ff5c86"]);
  }

  // --- "This is me" (js/app.js: makeMineHeart) ----------------------------------------------------------

  /** The heart beats twice, and a soft wave runs over the page from it. */
  function heartbeat(heart) {
    if (reduced.matches) return;
    heart.animate([{ transform: "none" }, { transform: "scale(1.5)", offset: 0.14 }, { transform: "scale(.95)", offset: 0.3 }, { transform: "scale(1.65)", offset: 0.46 }, { transform: "scale(.96)", offset: 0.68 }, { transform: "none" }],
      { duration: 900, easing: "ease-out" });
    const place = heart.getBoundingClientRect();
    const far = 2 * Math.hypot(window.innerWidth, window.innerHeight);
    const size = (wide) => ({ width: `${wide}px`, height: `${wide}px`, margin: `${-wide / 2}px` });   // (not scaled: its line stays thin)
    const sea = make("div", "heart-sea");
    for (const delay of [120, 420]) {
      const wave = make("i", "heart-wave");
      Object.assign(wave.style, { left: `${place.x + place.width / 2}px`, top: `${place.y + place.height / 2}px` });
      sea.appendChild(wave);
      wave.animate([{ ...size(16), opacity: 0 }, { ...size(50), opacity: 0.9, offset: 0.06 }, { ...size(far), opacity: 0 }], { duration: 1600, delay, easing: "cubic-bezier(.2, .6, .5, 1)", fill: "both" });
    }
    document.body.appendChild(sea);
    setTimeout(() => sea.remove(), 2100);
    app.querySelectorAll(".stats > .stat").forEach((card, i) => card.animate([{ transform: "none" }, { transform: "translateY(5px)", borderColor: "#ff5c86" }, { transform: "none" }],
      { duration: 420, delay: 330 + i * 80 }));
  }

  window.cheevio.motion = { develop, arrive, heartbeat, smash, glide, flip, shake, land, spark, burst, climb, clash, roll, burn, unlock, levelUp, finishGroup, ablaze, unwrap, switchTab, ring, turnMenu };
})();
