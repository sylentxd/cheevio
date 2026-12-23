/* Cheevio: flame-life.js
   The flame (js/flame.js) as somebody who lives here: it sleeps in the corner when nobody's there (and can be poked),
   says hello, celebrates, waits along, and looks out of the logo. One of it in the corner at a time. For visitors
   whose device asks for less movement, only the word about the internet connection shows. */

(() => {
  "use strict";
  const { make, memory, flame } = window.cheevio;
  const app = document.getElementById("app");
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  const wait = (ms) => new Promise((done) => setTimeout(done, ms));
  const DAY_MS = 24 * 3600 * 1000;

  // --- In the corner ----------------------------------------------------------------------------------

  const HATS = {
    party: '<path d="M2935 -460L3105 -850 3265 -460Z" fill="#f5c542"/><path d="M3010 -632L3178 -676 3206 -606 2976 -552Z" fill="#09bc8a"/>'
      + '<path d="M2952 -500L3246 -520 3265 -460 2935 -460Z" fill="#ff5c86"/><circle cx="3105" cy="-856" r="42" fill="#fff"/>',
    night: '<path d="M2900 -470Q2950 -720 3140 -740Q3340 -750 3440 -470Q3330 -610 3270 -470Z" fill="#4a6cd4"/>'
      + '<rect x="2872" y="-505" width="430" height="76" rx="38" fill="#c9d6ff"/><circle cx="3440" cy="-440" r="46" fill="#fff"/>',
  };
  const ARM = '<path class="fl-arm" d="M3330 -230q90 -20 120 -120" fill="none" stroke="#aa0030" stroke-width="44" stroke-linecap="round"/>';
  const CLOUD = '<g><path d="M2850 -800a80 80 0 0 1 20 -158a130 130 0 0 1 245 -50a110 110 0 0 1 170 80a66 66 0 0 1 0 128Z" fill="#8f98a8"/>'
    + Array.from({ length: 6 }, (_, i) => `<path class="fl-drop fl-drop--${i % 3}" d="M${2880 + i * 76} -760v60" stroke="#60a5fa" stroke-width="16" stroke-linecap="round"/>`).join("") + "</g>";

  let corner = null;   // the one there now

  function draw(box, face, extra = "") {
    box.querySelector(".corner-flame").innerHTML = flame(face, extra);   // our own SVG
  }
  function say(box, words) {
    box.querySelector(".corner-words")?.remove();
    const bubble = make("p", "corner-words", words);
    box.prepend(bubble);
    if (!reduced.matches) bubble.animate([{ opacity: 0, transform: "scale(.6)" }, { opacity: 1, transform: "scale(1.05)" }, { opacity: 1, transform: "none" }], { duration: 350 });
  }
  /** The flame comes up in the corner. null when it's there already. */
  function comeUp(face, { extra = "", words = "", className = "" } = {}) {
    if (corner) return null;
    const box = corner = make("div", `corner ${className}`.trim());
    box.setAttribute("role", "status");
    box.appendChild(make("div", "corner-flame"));
    draw(box, face, extra);
    document.body.appendChild(box);
    if (words) say(box, words);
    if (!reduced.matches) box.animate([{ transform: "translateY(130%)" }, { transform: "translateY(-6%)", offset: 0.75 }, { transform: "none" }], { duration: 900, easing: "ease-out" });
    return box;
  }
  /** …and goes again, after `ms`. */
  async function goDown(box, ms = 0) {
    await wait(ms);
    if (corner !== box) return;
    if (!reduced.matches) await box.animate([{ transform: "none" }, { transform: "translateY(130%)" }], { duration: 450, easing: "ease-in", fill: "forwards" }).finished;
    leave(box);
  }
  function leave(box) {
    box.remove();
    if (corner === box) corner = null;
  }
  const hop = (box, height = 28) => { if (!reduced.matches) box.animate([{ transform: "none" }, { transform: `translateY(-${height}px) scale(.96, 1.08)` }, { transform: "scale(1.06, .92)" }, { transform: "none" }], { duration: 450, easing: "ease-out" }); };

  // --- Asleep, after a while without anybody -----------------------------------------------------------

  const SLEEP_AFTER_MS = 3 * 60 * 1000;
  const STIRS_MS = 4000;   // a moving mouse wakes it only after this: time to get there and poke it
  let sleepTimer = 0;
  let sleeper = null;      // the box while it sleeps
  let stirring = 0;

  function fallAsleep() {
    if (reduced.matches) return;
    sleeper = comeUp("sleep", { className: "corner--asleep" });
    if (!sleeper) return void (sleepTimer = setTimeout(fallAsleep, SLEEP_AFTER_MS));   // (something else is there)
    let pokes = 0;
    const box = sleeper;
    box.addEventListener("click", async () => {
      pokes++;
      clearTimeout(stirring);
      if (pokes === 1) {
        say(box, "Mmh… five more minutes.");
        box.animate([{ transform: "none" }, { transform: "rotate(-7deg)" }, { transform: "rotate(5deg)" }, { transform: "none" }], { duration: 500 });
        stirring = setTimeout(wakeUp, 2 * STIRS_MS);
      } else if (pokes === 2) {
        draw(box, "awake");
        say(box, "Hey! I was dreaming of 100%.");
        hop(box);
        stirring = setTimeout(wakeUp, 2 * STIRS_MS);
      } else if (pokes === 3) {
        sleeper = null;
        draw(box, "shy");
        say(box, "That's it. I'm leaving.");
        await wait(1700);
        box.querySelector(".corner-words")?.remove();
        box.firstChild.animate([{ transform: "rotate(9deg)" }, { transform: "translateY(-16px) rotate(14deg)" }, { transform: "rotate(9deg)" }], { duration: 260, iterations: Infinity });
        await box.animate([{ transform: "none" }, { transform: `translateX(${window.innerWidth + 200}px)` }], { duration: 2300, easing: "cubic-bezier(.5, 0, .8, .6)", fill: "forwards" }).finished;
        leave(box);
      }
    });
  }
  /** It starts, looks up, and goes. */
  function wakeUp() {
    clearTimeout(stirring);
    stirring = 0;
    if (!sleeper) return;
    const box = sleeper;
    sleeper = null;
    box.classList.remove("corner--asleep");
    box.querySelector(".corner-words")?.remove();
    draw(box, "awake");
    hop(box);
    goDown(box, 1300);
  }
  function somebody(event) {
    clearTimeout(sleepTimer);
    sleepTimer = setTimeout(fallAsleep, SLEEP_AFTER_MS);
    if (!sleeper || sleeper.contains(event?.target)) return;
    if (event.type !== "pointermove") return wakeUp();
    stirring ||= setTimeout(function stir() {
      if (sleeper?.matches(":hover")) stirring = setTimeout(stir, STIRS_MS); else wakeUp();
    }, STIRS_MS);
  }
  for (const kind of ["pointerdown", "keydown", "scroll"]) window.addEventListener(kind, somebody, { passive: true });
  // (Browsers also send one when the page moves under a mouse that's lying still: that's nobody.)
  let mouse = null;
  window.addEventListener("pointermove", (event) => {
    if (mouse?.screenX === event.screenX && mouse.screenY === event.screenY) return;
    mouse = event;
    somebody(event);
  }, { passive: true });
  somebody();

  // --- Hello, and good night --------------------------------------------------------------------------

  const LAST_KEY = "cheevio.lastHere";     // when Cheevio was last open here (ms)
  const NIGHT_KEY = "cheevio.nightCap";    // the last night it asked (a date)
  const AWAY_DAYS = 3;

  // (A moment after the page: js/app.js looks first whether anything of Cheevio's is kept here, to know a new visitor.)
  setTimeout(() => {
    const now = new Date();
    const last = Number(memory.get(LAST_KEY, 0)) || 0;
    const here = () => memory.set(LAST_KEY, Date.now());
    here();
    document.addEventListener("visibilitychange", here);
    if (reduced.matches) return;
    const days = Math.floor((now - last) / DAY_MS);
    if (last && days >= AWAY_DAYS) {
      const box = comeUp("awake", { extra: ARM, words: `Welcome back! ${days} days without you.` });
      if (box) goDown(box, 6500);
      return;
    }
    const night = now.toDateString();
    if (now.getHours() < 5 && memory.get(NIGHT_KEY) !== night) {
      const time = now.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
      const box = comeUp("sleep", { extra: HATS.night, words: `It's ${time}. One more game?` });
      if (!box) return;
      memory.set(NIGHT_KEY, night);
      goDown(box, 7000);
    }
  }, 2500);

  // --- A game just finished (js/app.js: showGame) -------------------------------------------------------

  const PARTY_KEY = "cheevio.parties";   // [appid]: the games it already celebrated
  const PARTY_DAYS = 7;

  /** Your own game, perfect since a few days at most (`at`: its last unlock, Unix seconds): once each. */
  async function party(appid, at) {
    const had = memory.get(PARTY_KEY, []) ?? [];
    if (reduced.matches || Date.now() - at * 1000 > PARTY_DAYS * DAY_MS || had.includes(appid)) return;
    const box = comeUp("awake", { extra: HATS.party, words: "Perfect! Every single one." });
    if (!box) return;
    memory.set(PARTY_KEY, [...had, appid].slice(-50));
    await wait(800);
    const place = box.getBoundingClientRect();
    throwConfetti(place.left + place.width / 2, place.top + 30);
    box.lastChild.animate([0, -34, 0, -22, 0, -12, 0].map((y) => ({ transform: `translateY(${y}px)` })), { duration: 1300, easing: "ease-in-out" });
    goDown(box, 5000);
  }
  function throwConfetti(x, y) {
    for (let i = 0; i < 46; i++) {
      const bit = make("span", "corner-confetti");
      const angle = -Math.PI / 2 + (Math.random() - 0.35) * 1.5;   // (up, and more to the right: it's in the left corner)
      const far = 220 + Math.random() * 330;
      Object.assign(bit.style, { left: `${x}px`, top: `${y}px`, background: ["#ff5c86", "#f5c542", "#09bc8a", "#60a5fa", "#fff"][i % 5] });
      document.body.appendChild(bit);
      bit.animate([
        { transform: "none", opacity: 1, easing: "cubic-bezier(.1, .7, .4, 1)" },
        { transform: `translate(${Math.cos(angle) * far}px, ${Math.sin(angle) * far}px) rotate(${Math.random() * 500}deg)`, opacity: 1, offset: 0.4, easing: "ease-in" },
        { transform: `translate(${Math.cos(angle) * far * 1.4}px, 120px) rotate(${Math.random() * 1200}deg)`, opacity: 0 },
      ], { duration: 1900 + Math.random() * 900, delay: Math.random() * 120, fill: "both" }).finished.then(() => bit.remove());
    }
  }

  // --- No internet ------------------------------------------------------------------------------------

  let wet = null;
  window.addEventListener("offline", () => {
    if (corner) leave(corner);   // (this matters more)
    sleeper = null;
    wet = comeUp("shy", { words: "No internet. I'll wait here.", className: "corner--wet" });
    wet.querySelector(".flame").insertAdjacentHTML("beforeend", CLOUD);   // our own SVG
  });
  window.addEventListener("online", () => {
    if (!wet) return;
    const box = wet;
    wet = null;
    box.classList.remove("corner--wet");
    draw(box, "awake");
    say(box, "We're back online!");
    hop(box);
    goDown(box, 2600);
  });

  // --- At the end of a long page ------------------------------------------------------------------------

  const peeked = new Set();   // the pages (addresses) it looked in on, this visit
  window.addEventListener("scroll", () => {
    const tall = document.documentElement.scrollHeight;
    if (reduced.matches || tall < window.innerHeight * 2.5 || window.scrollY + window.innerHeight < tall - 90 || peeked.has(location.search)) return;
    peeked.add(location.search);
    const box = make("div", "flame-peek");
    box.setAttribute("aria-hidden", "true");
    box.innerHTML = flame("awake");   // our own SVG
    document.body.appendChild(box);
    box.animate([
      { transform: "translateX(100%)" }, { transform: "translateX(38%)", offset: 0.16 }, { transform: "translateX(38%)", offset: 0.3 },
      { transform: "translateX(8%)", offset: 0.42 }, { transform: "translateX(8%)", offset: 0.86 }, { transform: "translateX(100%)" },
    ], { duration: 4600, easing: "ease-in-out" }).finished.then(() => box.remove());
  }, { passive: true });

  // --- While a page loads -------------------------------------------------------------------------------

  const LOADING = ":scope > :is(.loading, .skeleton, .profile-loading), :scope > * > .loading";
  let loading = false;

  /** A wait that takes long: the flame takes the ring's place, with a word under the page's own. */
  async function waitAlong(line) {
    const tell = make("span", "loading-aside");
    const box = make("span", "loading-flame");
    const words = document.documentElement.classList.contains("christmas") ? "snowflakes" : "pixels";
    const steps = [[5000, "awake", "Steam is taking its time…"], [6000, "awake", "Still here. Still waiting…"], [8000, "sleep", `I counted all the ${words}. Twice.`]];
    for (const [i, [ms, face, text]] of steps.entries()) {
      await wait(ms);
      if (!line.isConnected) return;
      if (!i) {
        line.querySelector(".loading-ring")?.replaceWith(box);
        line.appendChild(tell);
      }
      box.innerHTML = flame(face);   // our own SVG
      box.classList.toggle("loading-flame--tapping", i === 1);
      tell.textContent = text;
    }
  }

  // --- The logo in the top bar: its flame fills up while a page loads, then opens its eyes --------------

  let logo = null;   // the drawing, once it's in: { svg, eyes, hole, link }
  let eyesTimer = 0;
  let fillTimer = 0;

  /** The logo as a drawing in place of its picture (the same look), with a dim flame under the "o" and eyes in its hole. */
  async function drawLogo() {
    const picture = document.querySelector(".logo .wordmark");
    try {
      const response = await fetch(picture.src);
      if (!response.ok) return;
      const svg = document.importNode(new DOMParser().parseFromString(await response.text(), "image/svg+xml").documentElement, true);
      const fire = svg.querySelector("path.o");
      if (!fire) return;
      svg.querySelector("title")?.remove();
      svg.setAttribute("class", "wordmark");
      svg.setAttribute("aria-hidden", "true");
      const dim = fire.cloneNode();
      dim.setAttribute("class", "logo-dim");
      fire.before(dim);
      picture.replaceWith(svg);
      const link = svg.closest(".logo");
      const { hole, eyes } = addEyes(svg, fire);
      logo = { svg, eyes, hole };
      link.addEventListener("pointerenter", () => openEyes(true));
      link.addEventListener("pointerleave", () => openEyes(false));
      window.addEventListener("pointermove", lookAtMouse, { passive: true });
      if (loading) startFilling();
    } catch { /* the picture stays */ }
  }

  const shape = (name, given) => {
    const it = document.createElementNS("http://www.w3.org/2000/svg", name);
    for (const [key, value] of Object.entries(given)) it.setAttribute(key, value);
    return it;
  };
  /** Two eyes in the hole of a logo's flame: its middle is 50% across and 63.24% down, half as wide as the flame. */
  function addEyes(svg, fire) {
    const box = fire.getBBox();
    const hole = { x: box.x + box.width / 2, y: box.y + box.height * 0.6324, r: box.width / 4 };
    const eyes = shape("g", { class: "logo-eyes", fill: "#fff" });
    for (const side of [-1, 1]) eyes.appendChild(shape("ellipse", { cx: hole.x + side * hole.r * 0.42, cy: hole.y, rx: hole.r * 0.24, ry: hole.r * 0.38 }));
    svg.appendChild(eyes);
    return { hole, eyes };
  }

  function lookAtMouse() {
    if (!logo?.svg.classList.contains("is-awake") || !mouse) return;
    const place = logo.svg.querySelector(".o").getBoundingClientRect();
    const x = mouse.clientX - place.left - place.width / 2;
    const y = mouse.clientY - place.top - place.height * 0.63;
    const far = Math.hypot(x, y) || 1;
    const reach = logo.hole.r * 0.3 * Math.min(1, far / 25);
    logo.eyes.style.transform = `translate(${(x / far) * reach}px, ${(y / far) * reach}px)`;
  }
  /** `held`: open until told otherwise (pointed at); else closed, now or after `ms`. */
  function openEyes(held, ms = 0) {
    if (reduced.matches) return;
    clearTimeout(eyesTimer);
    if (held || ms) {
      logo.svg.classList.add("is-awake");
      lookAtMouse();
    }
    if (!held) eyesTimer = setTimeout(() => { if (!logo.svg.closest(".logo").matches(":hover")) logo.svg.classList.remove("is-awake"); }, ms);
  }
  function startFilling() {
    clearTimeout(fillTimer);
    fillTimer = setTimeout(() => { if (logo && loading) { logo.svg.classList.remove("is-awake"); logo.svg.classList.add("is-filling"); } }, 200);   // (a quick page: nothing)
  }
  function stopFilling() {
    clearTimeout(fillTimer);
    if (!logo?.svg.classList.contains("is-filling")) return;
    logo.svg.classList.remove("is-filling");
    openEyes(false, 3500);
  }

  if (!reduced.matches) {
    new MutationObserver(() => {
      const line = app.querySelector(LOADING);
      if (line?.matches(".loading") && !line.dataset.waiting) {
        line.dataset.waiting = "1";
        waitAlong(line);
      }
      if (Boolean(line) === loading) return;
      loading = Boolean(line);
      if (loading) startFilling(); else stopFilling();
    }).observe(app, { childList: true, subtree: true });
    drawLogo();
  }

  // --- The big logo's "o" (js/app.js: wakeLogo) ----------------------------------------------------------

  /** The flame wakes up: a face in its hole, a look around, and a wink. Resolves when it's asleep again. */
  async function wink(svg) {
    const fire = svg.querySelector(".hero-o-spin");
    const { hole, eyes } = addEyes(svg, fire);
    eyes.setAttribute("class", "hero-face");
    const mouth = shape("path", { d: `M${hole.x - hole.r * 0.24} ${hole.y + hole.r * 0.46}q${hole.r * 0.24} ${hole.r * 0.24} ${hole.r * 0.48} 0`,
      fill: "none", stroke: "#fff", "stroke-width": hole.r * 0.1, "stroke-linecap": "round" });
    const [left, right] = eyes.children;
    eyes.appendChild(mouth);
    const lasts = 3000;
    const [shut, open] = ["scaleY(.08)", "none"];
    const [toLeft, toRight] = [-1, 1].map((side) => `translateX(${side * hole.r * 0.13}px)`);
    const steps = (wink) => [["scaleY(0)", 0], [open, 0.08], [open, 0.16], [shut, 0.19], [open, 0.22], [toLeft, 0.32], [toLeft, 0.42], [toRight, 0.52], [open, 0.62],
      [wink ? shut : open, 0.67], [wink ? shut : open, 0.78], [open, 0.83], [open, 0.93], ["scaleY(0)", 1]].map(([transform, offset]) => ({ transform, offset }));
    left.animate(steps(false), { duration: lasts, fill: "both" });
    right.animate(steps(true), { duration: lasts, fill: "both" });
    mouth.animate([{ opacity: 0 }, { opacity: 1, offset: 0.12 }, { opacity: 1, offset: 0.92 }, { opacity: 0 }], { duration: lasts, fill: "both" });
    fire.animate([{ transform: "none" }, { transform: "rotate(9deg)" }, { transform: "rotate(9deg)" }, { transform: "none" }], { duration: 700, delay: 1900, easing: "ease-in-out" });
    await wait(lasts);
    eyes.remove();
  }

  window.cheevio.flameLife = { party, wink };
})();
