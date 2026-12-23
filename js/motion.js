/* Cheevio: motion.js
   How things on the page move: cards and progress bars as they come into view, the podium, a list put in another
   order, and the small answers of the Play pages and the tier list.
   js/app.js calls the ones in window.cheevio.motion; the rest watch what it draws. For visitors whose device asks
   for less movement, nothing here moves. */

(() => {
  "use strict";
  const { make } = window.cheevio;
  const app = document.getElementById("app");
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  const EASE = "cubic-bezier(.2, .8, .2, 1)";

  // --- What the page draws: each once a visit ---------------------------------------------------------

  const CARDS = ".stat, .playtime, .spotlight-list > li, a.hunt-card, .game-row";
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

  // (An observer is told before the page is painted: nothing shows for a moment and then hides.)
  new MutationObserver((changes) => {
    if (reduced.matches) return;
    for (const { addedNodes } of changes) for (const node of addedNodes) {
      if (node.nodeType !== Node.ELEMENT_NODE || !node.isConnected) continue;
      const each = (selector, then) => { if (node.matches(selector)) then(node); node.querySelectorAll(selector).forEach(then); };
      each(CARDS, (card) => { if (!waiting.has(card)) hold(card, cardKey(card), "to-come", watchCards); });
      each(".bar", (bar) => { if (!waiting.has(bar) && parseFloat(bar.firstElementChild?.style.width)) hold(bar, barKey(bar), "to-fill", watchBars); });
      each(".board-podium", raisePodium);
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

  window.cheevio.motion = { glide, flip, shake, land };
})();
