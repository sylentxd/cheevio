/* Cheevio: motion.js
   How things on the page move: cards and progress bars as they come into view, the podium, a list put in another
   order, the small answers of the Play pages and the tier list, rare achievements that shimmer, a climb on the
   scoreboard, two profiles that clash, numbers that changed, and a profile that burns off the home page's shelf.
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

  window.cheevio.motion = { glide, flip, shake, land, spark, burst, climb, clash, roll, burn };
})();
