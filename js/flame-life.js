/* Cheevio: flame-life.js
   The flame (js/flame.js) as somebody who lives here: it naps in the corner (and can be poked, picked up and thrown),
   drops by, plays hide and seek, says hello, celebrates, reads along, brings you a GG or your mail, waits along, gets nervous in Higher or lower, and looks out of the logo.
   Most of it is left to chance, so it stays a surprise: `lucky()`. Settings turns all of it off: `on()`.
   One of it in the corner at a time. For visitors whose device asks for less movement, only the word about the
   internet connection shows, and the days in a row on a profile, still. */

(() => {
  "use strict";
  const { make, memory, format, flame, motion } = window.cheevio;
  const app = document.getElementById("app");
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  const wait = (ms) => new Promise((done) => setTimeout(done, ms));
  const DAY_MS = 24 * 3600 * 1000;

  // --- How often -------------------------------------------------------------------------------------

  const KEY = "cheevio.flame";            // "off": it stays away (Settings; synced: js/app.js, SYNC_SETTINGS)
  const SEEN_KEY = "cheevio.flameSeen";   // when it last showed itself (ms), in any tab
  const PAUSE_MS = 10 * 60 * 1000;        // it leaves people alone at least this long after that
  const on = () => memory.get(KEY) !== "off";
  /** Whether it shows itself now: `chance` in 1, and never soon after the last time. */
  const lucky = (chance) => on() && !reduced.matches && !new URLSearchParams(location.search).has("campfire")   // (it's already there: js/campfire.js)
     && Date.now() - (Number(memory.get(SEEN_KEY, 0)) || 0) > PAUSE_MS && Math.random() < chance;
  const seen = () => memory.set(SEEN_KEY, Date.now());
  /** Something happened with it, for the cheevos (js/app.js: FLAME_FEATS, FLAME_WAYS). */
  const tell = (what) => document.dispatchEvent(new CustomEvent("cheevio-flame", { detail: what }));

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
    const old = box.querySelector(".flame");   // (it may have things next to it)
    if (old) old.outerHTML = flame(face, extra);   // our own SVG
    else box.querySelector(".corner-flame").innerHTML = flame(face, extra);
  }
  function say(box, words) {
    box.querySelector(".corner-words")?.remove();
    const bubble = make("p", "corner-words", words);
    box.prepend(bubble);
    if (!reduced.matches) bubble.animate([{ opacity: 0, transform: "scale(.6)" }, { opacity: 1, transform: "scale(1.05)" }, { opacity: 1, transform: "none" }], { duration: 350 });
  }
  /** The flame comes up in the corner. null when it's there already, or turned off. */
  function comeUp(face, { extra = "", words = "", className = "", rises = true } = {}) {
    if (corner || !on()) return null;
    seen();
    const box = corner = make("div", `corner ${className}`.trim());
    box.setAttribute("role", "status");
    box.appendChild(make("div", "corner-flame"));
    draw(box, face, extra);
    document.body.appendChild(box);
    if (words) say(box, words);
    if (rises && !reduced.matches) box.animate([{ transform: "translateY(130%)" }, { transform: "translateY(-6%)", offset: 0.75 }, { transform: "none" }], { duration: 900, easing: "ease-out" });
    return box;
  }
  /** …and goes again, after `ms`. */
  async function goDown(box, ms = 0) {
    await wait(ms);
    if (corner !== box || box.matches(".corner--held")) return;
    if (!reduced.matches) await box.animate([{ transform: "none" }, { transform: "translateY(130%)" }], { duration: 450, easing: "ease-in", fill: "forwards", composite: "add" }).finished;   // (from where it was thrown to)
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
    if (!lucky(1 / 3)) return;   // (not this time: maybe the next time nobody's there)
    sleeper = comeUp("sleep", { className: "corner--asleep" });
    if (!sleeper) return;   // (something else is there)
    tell("nap");
    let pokes = 0;
    const box = sleeper;
    grabbable(box, () => { sleeper = null; clearTimeout(stirring); stirring = 0; });
    box.addEventListener("click", async () => {
      if (sleeper !== box) return;   // (leaving, or picked up)
      pokes++;
      clearTimeout(stirring);
      if (pokes === 1) {
        say(box, "Mmh… five more minutes.");
        box.animate([{ transform: "none" }, { transform: "rotate(-7deg)" }, { transform: "rotate(5deg)" }, { transform: "none" }], { duration: 500 });
        stirring = setTimeout(wakeUp, 2 * STIRS_MS);
      } else if (pokes === 2) {
        draw(box, "awake");
        say(box, "Hey! I was dreaming of 100%.");
        tell("woken");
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

  // --- Picked up and thrown -----------------------------------------------------------------------------

  const STARS = `<g class="fl-stars" fill="#f5c542">${[2960, 3084, 3208].map((x) => `<path d="M${x} -800l14 30 32 4-23 23 6 33-29-16-29 16 6-33-23-23 32-4Z"/>`).join("")}</g>`;
  const FALL = 3000;       // px/s²
  const FASTEST = 2600;    // px/s
  const HARD = 900;        // a landing at this speed makes it dizzy
  const GRAB_PX = 8;       // a press that moves this far picks it up (less: a poke)
  const STAYS_MS = 7000;   // left alone after that, it goes

  /** Lets the flame in `box` be dragged and thrown; `picked` when that first happens. */
  function grabbable(box, picked = () => {}) {
    const body = box.querySelector(".corner-flame");
    box.classList.add("corner--grab");
    let home = null;     // where the flame stood, before it was first picked up
    let x = 0, y = 0, speedX = 0, speedY = 0, tilt = 0, squash = 0;   // x, y: from there
    let press = null;    // the finger or mouse on it: { x, y (where on the screen), dx, dy, at, moved }
    let landing = 0;     // the hardest bump of this throw
    let from = 0;        // the side it was thrown from: -1 left, 1 right, 0 neither
    let moving = false;
    let last = 0;
    let bored = 0;

    const paint = () => {
      box.style.transform = `translate(${x}px, ${y}px)`;
      body.style.transformOrigin = press ? "50% 20%" : "50% 100%";
      body.style.transform = `rotate(${tilt}deg) scale(${1 + squash * 0.28}, ${1 - squash * 0.32})`;
    };
    const speak = (words) => {
      say(box, words);
      // Over its head, but never past the sides of the window.
      const bubble = box.querySelector(".corner-words");
      const place = body.getBoundingClientRect();
      const half = bubble.offsetWidth / 2;
      const middle = place.x + place.width / 2;
      const nudge = Math.max(half + 8, Math.min(document.documentElement.clientWidth - half - 8, middle)) - middle;
      bubble.style.setProperty("--nudge", `${nudge}px`);
    };
    const stays = (ms = STAYS_MS) => { clearTimeout(bored); bored = setTimeout(() => { if (!press && !moving) goDown(box); }, ms); };
    function bump(speed) {
      landing = Math.max(landing, speed);
      squash = Math.min(1, speed / 1500);
      if (speed < 500) return;
      const place = body.getBoundingClientRect();
      for (let i = 0; i < 8; i++) motion.spark(place.x + place.width / 2, place.bottom - 6, (i - 3.5) * 22, -12 - Math.random() * 20, "#77777d", { ms: 500 });
    }
    function landed() {
      moving = false;
      tilt = squash = 0;
      paint();
      const dizzy = landing > HARD;
      tell(dizzy ? "dizzy" : "gentle");
      draw(box, dizzy ? "lost" : "awake", dizzy ? STARS : "");
      speak(dizzy ? "Whoa. Everything's spinning." : "Gentle. Thank you.");
      if (dizzy) setTimeout(() => { if (!press && !moving && corner === box) { draw(box, "awake"); speak("Again!"); } }, 3000);
      stays();
    }
    function step(now) {
      if (corner !== box) return;   // (gone, or something that matters more came)
      const time = Math.min(0.03, (now - last) / 1000);
      last = now;
      if (press) {
        tilt += (Math.max(-38, Math.min(38, speedX / 26)) - tilt) * 0.16;
        speedX *= 0.94;
      } else {
        const right = document.documentElement.clientWidth - home.right;
        speedY += FALL * time;
        x += speedX * time;
        y += speedY * time;
        tilt += (Math.max(-60, Math.min(60, speedX / 14)) - tilt) * 0.1;
        if (x < -home.left || x > right) {
          x = Math.max(-home.left, Math.min(right, x));
          landing = Math.max(landing, Math.abs(speedX));
          if (from === (x < 0 ? 1 : -1)) tell("across");
          from = 0;
          speedX *= -0.65;
        }
        if (y < -home.top) { y = -home.top; speedY = Math.abs(speedY) * 0.5; }
        if (y >= 0) {
          y = 0;
          if (speedY > 60) bump(speedY);
          speedY = speedY > 160 ? -speedY * 0.52 : 0;
          speedX *= 0.8;
          if (!speedY && Math.abs(speedX) < 14) return landed();
        }
      }
      squash *= 0.86;
      paint();
      requestAnimationFrame(step);
    }

    body.addEventListener("pointerdown", (event) => {
      if (event.button) return;
      event.preventDefault();
      body.setPointerCapture(event.pointerId);
      press = { x: event.clientX, y: event.clientY, dx: event.clientX - x, dy: event.clientY - y, at: performance.now(), moved: false };
    });
    body.addEventListener("pointermove", (event) => {
      if (!press) return;
      if (!press.moved) {
        if (Math.hypot(event.clientX - press.x, event.clientY - press.y) < GRAB_PX) return;
        press.moved = true;
        picked();
        clearTimeout(bored);
        box.querySelector(".corner-words")?.remove();
        box.classList.remove("corner--asleep");
        box.classList.add("corner--held", "corner--thrown");
        home ??= body.getBoundingClientRect();
        draw(box, "shy");
        landing = speedX = speedY = 0;
        if (!moving) { moving = true; last = performance.now(); requestAnimationFrame(step); }
      }
      const now = performance.now();
      const time = Math.max(8, now - press.at) / 1000;
      speedX = speedX * 0.6 + ((event.clientX - press.x) / time) * 0.4;
      speedY = speedY * 0.6 + ((event.clientY - press.y) / time) * 0.4;
      Object.assign(press, { x: event.clientX, y: event.clientY, at: now });
      x = event.clientX - press.dx;
      y = event.clientY - press.dy;
    });
    const drop = () => {
      if (!press) return;
      if (performance.now() - press.at > 90) speedX = speedY = 0;   // (held still, then let go)
      press = null;
      box.classList.remove("corner--held");
      const place = body.getBoundingClientRect();
      const share = (place.x + place.width / 2) / document.documentElement.clientWidth;
      from = share < 1 / 3 ? -1 : share > 2 / 3 ? 1 : 0;
      speedX = Math.max(-FASTEST, Math.min(FASTEST, speedX));
      speedY = Math.max(-FASTEST, Math.min(FASTEST, speedY));
    };
    body.addEventListener("pointerup", drop);
    body.addEventListener("pointercancel", drop);
    return { stays };
  }

  const busy = () => document.hidden || document.querySelector("dialog[open]") || document.activeElement?.matches("input, textarea");
  /** It drops by, to be picked up. */
  function dropBy() {
    if (busy() || !lucky(1 / 3)) return;
    const box = comeUp("awake", { words: "Go on, pick me up." });
    if (!box) return;
    tell("visit");
    grabbable(box).stays(12000);
  }
  setTimeout(dropBy, (1 + Math.random() * 5) * 60 * 1000);   // once a visit at most, 1 to 6 minutes in

  // --- Hide and seek --------------------------------------------------------------------------------------

  // The boxes it hides behind.
  const HIDEOUTS = ".stat, .playtime, .spotlight-list > li, .hunt-card, .achievement, .social-score, .social-card, .board-strip, .board-card, .board-list, .feat, .settings-list, .live-col";
  const FOUND = ["Found me!", "Again!", "You're good at this."];
  const HIDER_PX = 92;    // (css: .flame-hider)
  const PEEKS = 4;        // not found after this many: it gives up

  function hideout(last) {
    const top = Math.max(0, document.querySelector(".topbar").getBoundingClientRect().bottom) + 185;   // (room for it and its words)
    const boxes = [...app.querySelectorAll(HIDEOUTS)].filter((box) => {
      const place = box.getBoundingClientRect();
      return box !== last && place.width > HIDER_PX + 30 && place.height > 50 && place.top > top && place.top < innerHeight - 40;
    });
    return boxes[Math.floor(Math.random() * boxes.length)];
  }

  /** It peeks out from behind a box on the page; click it, and it hides again. Three times. */
  async function hide(found = 0, last = null) {
    const box = hideout(last);
    if (!box || corner) return;
    seen();
    const place = box.getBoundingClientRect();
    const hider = make("button", "flame-hider");
    hider.type = "button";
    hider.setAttribute("aria-label", "The flame, hiding");
    const body = make("span", "flame-hider-body");
    body.innerHTML = flame("awake");   // our own SVG
    hider.appendChild(body);
    // (Its words are wider than it is: not off the page's sides.)
    const left = Math.min(innerWidth - 145, Math.max(50, place.left + 14 + Math.random() * (place.width - HIDER_PX - 28)));
    Object.assign(hider.style, { left: `${left + scrollX}px`, top: `${place.top + scrollY}px` });
    document.body.appendChild(hider);
    let at = 102;   // how far down it is, in %
    const go = (to, duration) => {
      const move = body.animate([{ transform: `translateY(${at}%)` }, { transform: `translateY(${to}%)` }], { duration, fill: "forwards", easing: "ease-out" });
      at = to;
      return move.finished;
    };
    let caught = false;
    hider.addEventListener("click", async () => {
      if (caught) return;
      caught = true;
      const word = make("span", "corner-words", FOUND[found]);
      word.setAttribute("role", "status");
      hider.classList.add("is-found");
      hider.prepend(word);
      motion.burst(hider, 18, 100, ["#ff5c86", "#f5c542", "#fff"]);
      at = 4;
      await body.animate([{ transform: "translateY(45%)" }, { transform: "translateY(-32%) rotate(10deg)" }, { transform: "translateY(4%)" }], { duration: 520, easing: "ease-out", fill: "forwards" }).finished;
      await wait(1300);
      word.remove();
      hider.classList.remove("is-found");
      await go(102, 300);
      const stays = hider.isConnected && box.isConnected;   // (not turned off, nor on another page, meanwhile)
      hider.remove();
      await wait(900);
      if (stays && found + 1 < FOUND.length && on()) hide(found + 1, box);
    });
    const stop = () => caught || !hider.isConnected || !box.isConnected;
    for (let i = 0; i < PEEKS && !stop(); i++) {
      for (const [to, duration, stay] of [[50, 420, 1500], [80, 260, 700], [42, 200, 1700], [102, 260, 1100]]) {
        await go(to, duration);
        await wait(stay);
        if (stop()) break;
      }
    }
    if (!caught) hider.remove();
  }
  setTimeout(() => { if (!busy() && !corner && lucky(1 / 3)) hide(); }, (3 + Math.random() * 9) * 60 * 1000);   // once a visit at most, 3 to 12 minutes in

  // --- Hello, and good night --------------------------------------------------------------------------

  const LAST_KEY = "cheevio.lastHere";     // when Cheevio was last open here (ms)
  const NIGHT_KEY = "cheevio.nightCap";    // the last night it may have come by (a date)
  const BORN_KEY = "cheevio.steamBorn";    // { steamid, created }: when your ♡ profile's Steam account was made (Unix seconds)
  const CAKE_KEY = "cheevio.cake";         // the last year it brought a cake
  const AWAY_DAYS = 3;

  // (A moment after the page: js/app.js looks first whether anything of Cheevio's is kept here, to know a new visitor.)
  setTimeout(() => {
    const now = new Date();
    const last = Number(memory.get(LAST_KEY, 0)) || 0;
    const here = () => memory.set(LAST_KEY, Date.now());
    here();
    document.addEventListener("visibilitychange", here);
    if (reduced.matches || birthday()) return;
    const days = Math.floor((now - last) / DAY_MS);
    if (last && days >= AWAY_DAYS) {
      const box = comeUp("awake", { extra: ARM, words: `Welcome back! ${days} days without you.` });
      if (!box) return;
      tell("back");
      goDown(box, 6500);
      return;
    }
    const night = now.toDateString();
    if (now.getHours() >= 5 || memory.get(NIGHT_KEY) === night) return;
    memory.set(NIGHT_KEY, night);   // (one try a night)
    if (!lucky(1 / 2)) return;
    if (Math.random() < 0.5) return void campfire();
    const time = now.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
    const box = comeUp("sleep", { extra: HATS.night, words: `It's ${time}. One more game?` });
    if (!box) return;
    tell("night");
    goDown(box, 7000);
  }, 2500);

  /** Your own profile, opened (js/app.js: showLoadedProfile): its Steam birthday, for the visits to come too. */
  function noteBorn(steamid, created) {
    if (created > 0) memory.set(BORN_KEY, { steamid, created });
    if (!reduced.matches) birthday();
  }
  /** Today's your Steam account's birthday: a cake, once a year. Whether it came. */
  function birthday() {
    const born = memory.get(BORN_KEY);
    if (!born?.created || born.steamid !== memory.get("cheevio.mine")?.steamid) return false;
    const day = new Date(born.created * 1000), today = new Date();
    const years = today.getFullYear() - day.getFullYear();
    if (years < 1 || new Date(today.getFullYear(), day.getMonth(), day.getDate()).toDateString() !== today.toDateString()   // (February 29: March 1)
      || memory.get(CAKE_KEY) === today.getFullYear()) return false;
    const box = comeUp("awake", { words: `Happy Steam birthday! ${years} ${years === 1 ? "year" : "years"}.` });
    if (!box) return false;
    memory.set(CAKE_KEY, today.getFullYear());
    eatCake(box, years);
    return true;
  }
  async function eatCake(box, years) {
    const body = box.querySelector(".corner-flame");
    const cake = make("div", "corner-cake");
    cake.innerHTML = `<svg viewBox="0 0 120 120" aria-hidden="true">${[30, 50, 70, 90].map((x) => `<rect x="${x - 3}" y="26" width="6" height="26" rx="2" fill="#c9d6ff"/><path class="corner-lit" d="M${x} 6q8 10 0 18q-8 -8 0 -18Z" fill="#f5c542"/>`).join("")}`
      + '<rect x="14" y="50" width="92" height="56" rx="9" fill="#7a4a2b"/><path d="M14 66V59a9 9 0 0 1 9-9h74a9 9 0 0 1 9 9v7q-7 12 -15 0q-8 14 -16 0q-7 12 -15 0q-8 14 -16 0q-7 12 -15 0q-8 12 -15 0Z" fill="#ffd3de"/>'
      + `<text x="60" y="97" text-anchor="middle" font-size="23" font-weight="800" fill="#fff">${years}</text><ellipse cx="60" cy="109" rx="58" ry="7" fill="#d8d8de"/></svg>`;   // our own SVG, the years a number
    body.appendChild(cake);
    cake.animate([{ transform: "translateX(260px)" }, { transform: "none" }], { duration: 900, delay: 300, easing: "cubic-bezier(.2, .9, .3, 1)", fill: "backwards" });
    await wait(3000);
    // It takes a breath, and blows.
    const me = box.querySelector(".flame");
    await me.animate([{ transform: "none" }, { transform: "rotate(-10deg) scale(1.08)" }], { duration: 650, easing: "ease-out" }).finished;
    me.animate([{ transform: "rotate(-10deg) scale(1.08)" }, { transform: "rotate(14deg) scale(.96, 1)", offset: 0.25 }, { transform: "rotate(14deg)", offset: 0.7 }, { transform: "none" }], { duration: 1100 });
    for (const candle of cake.querySelectorAll(".corner-lit")) {
      await wait(130);
      const place = candle.getBoundingClientRect();
      candle.remove();
      for (let i = 0; i < 3; i++) motion.spark(place.x, place.y, 14 + Math.random() * 16, -40 - i * 14, "#8d8d92", { ms: 1100 });
    }
    await wait(350);
    if (corner !== box) return;
    const place = cake.getBoundingClientRect();
    throwConfetti(place.x + place.width / 2, place.y);
    say(box, "Make a wish. A 100% one.");
    goDown(box, 4500);
  }

  /** At night: by the fire, with a marshmallow. */
  async function campfire() {
    const box = comeUp("awake", { className: "corner--camp" });
    if (!box) return;
    tell("night");
    const scene = make("div", "camp");
    scene.innerHTML = '<svg viewBox="0 0 300 130" aria-hidden="true"><path d="M178 122l74 -20M178 102l74 20" stroke="#6b4226" stroke-width="12" stroke-linecap="round"/>'
      + '<path class="corner-lit" d="M215 112c-34 0 -34 -34 -14 -62c2 12 8 14 12 6c2 -16 0 -26 8 -38c4 26 34 40 26 72c-4 16 -16 22 -32 22Z" fill="#ff7a1a"/><path class="corner-lit" d="M216 112c-18 0 -20 -20 -6 -38c4 8 8 4 8 -6c14 14 24 44 -2 44Z" fill="#ffd05c"/>'
      + '<g class="camp-stick"><path d="M92 84L190 38" stroke="#a9794c" stroke-width="4" stroke-linecap="round"/><rect class="camp-mallow" x="180" y="24" width="24" height="19" rx="7" fill="#fff" transform="rotate(-25 192 34)"/><path class="corner-lit camp-burns" d="M190 26c-14 -4 -10 -18 0 -30c8 10 18 26 0 30Z" fill="#ff9a2e"/></g></svg>';   // our own SVG
    box.querySelector(".corner-flame").appendChild(scene);
    const mallow = scene.querySelector(".camp-mallow"), stick = scene.querySelector(".camp-stick"), burns = scene.querySelector(".camp-burns");
    const embers = setInterval(() => {
      if (corner !== box) return clearInterval(embers);
      const place = scene.querySelector(".corner-lit").getBoundingClientRect();
      motion.spark(place.x + place.width * Math.random(), place.y + 10, (Math.random() - 0.5) * 50, -60 - Math.random() * 60, "#ffb05c", { ms: 1300, size: 3 });
    }, 200);
    const sway = stick.animate([{ transform: "rotate(-3deg)" }, { transform: "rotate(5deg)" }], { duration: 1600, iterations: Infinity, direction: "alternate", easing: "ease-in-out" });
    const browns = mallow.animate([{ fill: "#fff" }, { fill: "#f3d6a6", offset: 0.5 }, { fill: "#b5732f" }], { duration: 6000, fill: "forwards" });
    const shut = () => box.querySelector(".corner-words")?.remove();
    await wait(1000);
    say(box, "Can't sleep either?");
    await wait(3000);
    shut();
    await wait(1800);
    say(box, "Almost golden…");
    await wait(1600);
    browns.cancel();
    scene.classList.add("camp--burning");
    draw(box, "shy");
    say(box, "Oh no. Oh no oh no.");
    await wait(1800);
    const smoke = burns.getBoundingClientRect();
    for (let i = 0; i < 6; i++) motion.spark(smoke.x + smoke.width / 2, smoke.y, (Math.random() - 0.5) * 30, -50, "#8d8d92", { ms: 1200, size: 8 });
    burns.remove();
    draw(box, "awake");
    say(box, "I like them crispy.");
    await wait(900);
    sway.cancel();
    await stick.animate([{ transform: "none" }, { transform: "rotate(-58deg) translateX(-60px)" }], { duration: 700, fill: "forwards", easing: "ease-in-out" }).finished;
    mallow.remove();
    box.querySelector(".flame").animate([{ transform: "none" }, { transform: "scale(1.06, .93)" }, { transform: "none" }], { duration: 260, iterations: 5 });
    await goDown(box, 2600);
    clearInterval(embers);
  }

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
    tell("party");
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
    if (!on()) return;
    wet = comeUp("shy", { words: "No internet. I'll wait here.", className: "corner--wet" });
    wet.querySelector(".flame").insertAdjacentHTML("beforeend", CLOUD);   // our own SVG
    tell("rain");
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
    if (tall < window.innerHeight * 2.5 || window.scrollY + window.innerHeight < tall - 90 || peeked.has(location.search)) return;
    peeked.add(location.search);
    if (!lucky(1 / 4)) return;
    seen();
    tell("peek");
    const box = make("div", "flame-peek");
    box.setAttribute("aria-hidden", "true");
    box.innerHTML = flame("awake");   // our own SVG
    document.body.appendChild(box);
    box.animate([
      { transform: "translateX(100%)" }, { transform: "translateX(38%)", offset: 0.16 }, { transform: "translateX(38%)", offset: 0.3 },
      { transform: "translateX(8%)", offset: 0.42 }, { transform: "translateX(8%)", offset: 0.86 }, { transform: "translateX(100%)" },
    ], { duration: 4600, easing: "ease-in-out" }).finished.then(() => box.remove());
  }, { passive: true });

  // --- Reading along on the long text pages --------------------------------------------------------------

  const TEXTS = ["hunt-score", "privacy", "features", "expedition"];
  const READS_FROM = 250;   // px down the page: somebody's reading
  const PAGE_PX = 260;      // it turns a page every so far
  const READS_ROOM = 125;   // px beside the text it needs
  const GLASSES = '<g fill="rgba(255, 255, 255, .12)" stroke="#f5c542" stroke-width="13"><circle cx="3030" cy="-246" r="50"/><circle cx="3138" cy="-246" r="50"/><path d="M3080 -250q4 -10 8 0" fill="none"/></g>';
  const RIGHT_PAGE = "M60 52C76 44 96 43 111 45V5C96 3 76 5 60 13Z";
  const BOOK = `<svg class="corner-book" viewBox="0 0 120 62" aria-hidden="true"><path d="M60 58L4 50V8L60 14L116 8V50Z" fill="#7a0022"/><path d="M60 52C44 44 24 43 9 45V5C24 3 44 5 60 13Z" fill="#f4efe4"/><path d="${RIGHT_PAGE}" fill="#fffaf0"/>`
    + '<path d="M18 15q18 -2 34 5M18 24q18 -2 34 5M18 33q18 -2 34 5M102 15q-18 -2 -34 5M102 24q-18 -2 -34 5M102 33q-18 -2 -34 5" stroke="#b9ae9a" stroke-width="2" fill="none"/>'
    + `<path class="corner-page" d="${RIGHT_PAGE}" fill="#fff" stroke="#d9cfbc" visibility="hidden"/></svg>`;
  const tried = new Set();   // the pages (addresses) it was asked for, this visit
  let reader = null;         // { box, page (its address), at (where it last turned a page), turning, done }

  window.addEventListener("scroll", () => {
    if (reader) return readOn();
    const page = location.search;
    if (window.scrollY < READS_FROM || tried.has(page) || !TEXTS.some((name) => new URLSearchParams(page).has(name))) return;
    tried.add(page);
    if (app.firstElementChild?.getBoundingClientRect().left < READS_ROOM || document.documentElement.classList.contains("in-app") || !lucky(1 / 3)) return;
    const box = comeUp("awake", { extra: GLASSES, className: "corner--reads" });
    if (!box) return;
    box.querySelector(".corner-flame").insertAdjacentHTML("beforeend", BOOK);   // our own SVG
    reader = { box, page, at: window.scrollY, turning: false, done: false };
  }, { passive: true });

  async function readOn() {
    const me = reader;
    if (corner !== me.box) return void (reader = null);   // (sent away)
    if (me.done) return;
    const tall = document.documentElement.scrollHeight;
    if (window.scrollY + window.innerHeight > tall - 160) {
      me.done = true;
      say(me.box, "The end. Good read!");
      return stopReading(3500);
    }
    const gone = window.scrollY - me.at;
    if (Math.abs(gone) < PAGE_PX || me.turning) return;
    me.at = window.scrollY;
    me.turning = true;
    const sheet = me.box.querySelector(".corner-page");
    const steps = [{ transform: "scaleX(1)" }, { transform: `scaleX(0) skewY(${gone > 0 ? -14 : 14}deg)` }, { transform: "scaleX(-1)" }];
    sheet.setAttribute("visibility", "visible");
    await sheet.animate(gone > 0 ? steps : steps.reverse(), { duration: 420, easing: "ease-in-out" }).finished;
    sheet.setAttribute("visibility", "hidden");
    me.turning = false;
  }
  async function stopReading(ms = 0) {
    const me = reader;
    await goDown(me.box, ms);
    if (reader === me) reader = null;
  }

  // --- A GG somebody gave you (js/app.js: sayHere) --------------------------------------------------------

  const GG_KEY = "cheevio.ggBrought";   // when the last one it brought was given (Unix seconds)
  const ENVELOPE = '<svg class="corner-envelope" viewBox="0 0 80 56" aria-hidden="true"><rect x="2" y="2" width="76" height="52" rx="6" fill="#f4efe4"/><path d="M4 52L32 27M76 52L48 27" stroke="#cbbfa8" stroke-width="3"/>'
    + '<path class="corner-flap" d="M3 5L40 34L77 5Z" fill="#fff" stroke="#cbbfa8" stroke-width="3" stroke-linejoin="round"/><circle class="corner-seal" cx="40" cy="31" r="9" fill="#aa0030"/></svg>';

  /** It hops in with a letter: `who` gave you a GG for `what`, `at` (Unix seconds). Each once. */
  async function bringGg(at, who, what) {
    if (reduced.matches || at <= (Number(memory.get(GG_KEY, 0)) || 0) || document.querySelector("dialog[open]")) return;
    const box = comeUp("awake", { className: "corner--mail", rises: false });
    if (!box) return;   // (the next minute, then)
    memory.set(GG_KEY, at);
    const body = box.querySelector(".corner-flame");
    body.insertAdjacentHTML("beforeend", ENVELOPE);   // our own SVG
    const envelope = body.querySelector(".corner-envelope");
    const far = box.getBoundingClientRect().right + 60;
    const hops = 5;
    const steps = Array.from({ length: hops * 2 + 1 }, (_, i) => ({ easing: i % 2 ? "ease-in" : "ease-out",
      transform: `translate(${-far * (1 - i / (hops * 2))}px, ${i % 2 ? -34 : 0}px) rotate(${i % 2 ? 7 : 0}deg)` }));
    await box.animate(steps, { duration: 1700 }).finished;
    envelope.animate([{ transform: "none" }, { transform: "translateY(-16px) rotate(-8deg)" }, { transform: "none" }], { duration: 420 });
    await wait(480);
    body.querySelector(".corner-seal").remove();
    body.querySelector(".corner-flap").animate([{ transform: "none" }, { transform: "scaleY(-.8)" }], { duration: 300, fill: "forwards" });
    await wait(260);
    const letter = make("p", "corner-letter");
    letter.append(make("strong", "", "GG!"), make("span", "", `${who} gave you a GG for ${what}.`));
    body.appendChild(letter);
    letter.animate([{ transform: "translate(-2rem, 4rem) scale(.1)", opacity: 0 }, { transform: "scale(1.05)", opacity: 1, offset: 0.7 }, { transform: "none", opacity: 1 }], { duration: 560, easing: "ease-out" });
    await wait(450);
    if (corner !== box) return;
    motion.burst(letter, 24, 170, ["#ff5c86", "#f5c542", "#fff"]);
    body.querySelector(".flame").animate([{ transform: "none" }, { transform: "translateY(-14px)" }, { transform: "none" }], { duration: 420, iterations: 3 });
    await wait(6000);
    if (corner !== box) return;
    letter.remove();
    await box.animate([{ transform: "none" }, { transform: `translate(${-far / 2}px, -26px) rotate(-7deg)` }, { transform: `translateX(${-far}px)` }], { duration: 800, easing: "ease-in", fill: "forwards" }).finished;
    leave(box);
  }

  // --- A message in your guestbook (js/app.js: sayHere) ---------------------------------------------------

  const MAIL_KEY = "cheevio.mailBrought";   // when the last one it brought was written (Unix seconds)
  const PLANE = '<svg viewBox="0 0 60 44" aria-hidden="true"><path d="M2 20L58 2L38 42L26 28Z" fill="#fff"/><path d="M58 2L20 25L23 40L26 28Z" fill="#cfd3da"/><path d="M2 20L58 2L20 25Z" fill="#eceef2"/></svg>';
  const PLANE_MS = 2600;

  /** A paper plane sails in and opens: `who` wrote `words` (an element) in your guestbook, `at` (Unix seconds); `link` goes there. Each once. */
  async function bringMail(at, who, words, link) {
    if (reduced.matches || at <= (Number(memory.get(MAIL_KEY, 0)) || 0) || document.querySelector("dialog[open]")) return;
    const box = comeUp("awake", { className: "corner--mail" });
    if (!box) return;   // (the next minute, then)
    memory.set(MAIL_KEY, at);
    await wait(1200);
    if (corner !== box) return;
    say(box, "Oh! Mail!");
    const body = box.querySelector(".corner-flame");
    const place = body.getBoundingClientRect();
    const plane = make("div", "mail-plane");
    plane.innerHTML = PLANE;   // our own SVG
    document.body.appendChild(plane);
    // In from the right, around, and to the flame: one curve.
    const way = [[innerWidth + 60, innerHeight * 0.22], [innerWidth * 0.55, innerHeight * 0.12], [innerWidth * 0.62, innerHeight * 0.72], [place.right + 18, place.top + 34]];
    const spot = (k) => [0, 1].map((i) => (1 - k) ** 3 * way[0][i] + 3 * (1 - k) ** 2 * k * way[1][i] + 3 * (1 - k) * k * k * way[2][i] + k ** 3 * way[3][i]);
    let turn = 180;
    const steps = Array.from({ length: 41 }, (_, i) => {
      const k = Math.min(0.99, 1 - (1 - i / 40) ** 1.5);
      const [[x, y], [nextX, nextY]] = [spot(k), spot(k + 0.01)];
      const angle = (Math.atan2(nextY - y, nextX - x) * 180) / Math.PI;
      turn = angle + 360 * Math.round((turn - angle) / 360);   // (the short way there: the angle jumps from -180 to 180)
      return { transform: `translate(${x - 30}px, ${y - 22}px) rotate(${turn + 18}deg)` };   // (18: the plane's own tilt)
    });
    await plane.animate(steps, { duration: PLANE_MS, fill: "forwards" }).finished;
    if (corner !== box) return plane.remove();
    box.querySelector(".corner-words")?.remove();
    hop(box, 20);
    await plane.animate([{ opacity: 1, scale: "1" }, { opacity: 0, scale: "1.6 .5" }], { duration: 260, fill: "forwards" }).finished;
    plane.remove();
    if (corner !== box) return;
    const note = make("div", "corner-note");
    note.append(make("strong", "", `${who} wrote in your guestbook`), words, link);
    body.appendChild(note);
    note.animate([{ transform: "perspective(500px) rotateX(-90deg) scale(.4)", opacity: 0 }, { transform: "perspective(500px) rotateX(12deg)", opacity: 1, offset: 0.7 }, { transform: "none", opacity: 1 }], { duration: 550, easing: "ease-out" });
    link.addEventListener("click", () => goDown(box));
    await goDown(box, 9000);
  }

  // --- While a page loads -------------------------------------------------------------------------------

  const LOADING = ":scope > :is(.loading, .skeleton, .profile-loading), :scope > * > .loading";
  let loading = false;

  /** A wait that takes long: the flame takes the ring's place, with a word under the page's own. */
  async function waitAlong(line) {
    if (!on() || Math.random() > 0.5) return;   // (every other time)
    const aside = make("span", "loading-aside");
    const box = make("span", "loading-flame");
    const words = document.documentElement.classList.contains("christmas") ? "snowflakes" : "pixels";
    const steps = [[5000, "awake", "Steam is taking its time…"], [6000, "awake", "Still here. Still waiting…"], [8000, "sleep", `I counted all the ${words}. Twice.`]];
    for (const [i, [ms, face, text]] of steps.entries()) {
      await wait(ms);
      if (!line.isConnected) return;
      if (!i) {
        line.querySelector(".loading-ring")?.replaceWith(box);
        line.appendChild(aside);
      }
      box.innerHTML = flame(face);   // our own SVG
      box.classList.toggle("loading-flame--tapping", i === 1);
      aside.textContent = text;
      if (!i) tell("wait");
      if (i === steps.length - 1) tell("waited");
    }
  }

  // --- Higher or lower (js/app.js: showHigher): the longer the streak, the more it sweats -------------------

  const DROPS = [[2905, -430], [3270, -430], [2935, -330], [3245, -330], [2880, -250], [3290, -250]];
  const NERVES = [[6, "shy", 6], [3, "awake", 3], [1, "awake", 1], [0, "awake", 0]];   // [from this streak, face, drops]

  const FAINTS_FROM = 10;   // Lights Out: a lost streak of this many

  /** It watches along, some of the times: { box, streak(n), lost() }, or null. */
  function nerves() {
    if (!on() || reduced.matches || Math.random() > 0.5) return null;
    const box = make("div", "nerves");
    box.setAttribute("aria-hidden", "true");
    const body = make("div", "nerves-flame");
    box.appendChild(body);
    let drawn = null;
    let fell = null;
    let run = 0;
    tell("nerves");
    return {
      box,
      streak(count) {
        run = count;
        if (run >= NERVES[0][0]) tell("sweat");
        const now = NERVES.find(([from]) => count >= from);
        if (now === drawn) return;
        fell?.cancel();
        fell = null;
        const [from, face, drops] = drawn = now;
        body.className = `nerves-flame nerves-flame--${from}`;
        body.innerHTML = flame(face, DROPS.slice(0, drops).map(([x, y]) => `<path class="fl-sweat" d="M${x} ${y}q26 40 0 56q-26 -16 0 -56Z"/>`).join(""));   // our own SVG
      },
      lost() {
        drawn = null;
        if (run >= FAINTS_FROM) setTimeout(tell, 1600, "faint");   // (once it's down)
        body.className = "nerves-flame";
        body.innerHTML = flame("lost");   // our own SVG
        fell = body.animate([{ transform: "none" }, { transform: "rotate(-9deg)", offset: 0.3 }, { transform: "rotate(84deg)", offset: 0.75, easing: "ease-in" }, { transform: "rotate(78deg)", offset: 0.87 }, { transform: "rotate(84deg)" }],
          { duration: 1000, delay: 600, fill: "forwards" });   // (after the number has turned over)
      },
    };
  }

  // --- Days in a row with an unlock (js/app.js: showLoadedProfile): the more, the bigger it burns ----------

  const STREAKS = [[60, "blaze"], [20, "hot"], [5, "warm"], [3, "small"]];   // [from this many days, how it burns]

  /** Next to a profile's name; null under 3 days, or when it's turned off. */
  function streak(days) {
    const burns = on() && STREAKS.find(([from]) => days >= from)?.[1];
    if (!burns) return null;
    const box = make("div", `streak streak--${burns}`);
    box.title = `Unlocked something ${days} days in a row`;
    const sparks = days < 20 ? "" : [2960, 3060, 3140, 3230].map((x, i) => `<circle class="fl-spark fl-spark--${i}" cx="${x}" cy="-560" r="16"/>`).join("");
    box.innerHTML = flame("awake", sparks);   // our own SVG
    const words = make("p", "streak-words");
    words.append(make("strong", "", `${days} days`), make("span", "", " in a row"));
    box.appendChild(words);
    return box;
  }

  // --- Your own last 7 days (js/app.js: showLoadedProfile): the more you unlocked, the wilder it burns -----

  const BLANKET = '<g class="fl-blanket"><path d="M2806 -262Q2950 -215 3084 -216Q3220 -215 3362 -262Q3400 -60 3370 26Q3084 62 2798 26Q2768 -60 2806 -262Z" fill="#4a6cd4"/>'
    + '<path d="M2806 -262Q2950 -215 3084 -216Q3220 -215 3362 -262L3364 -212Q3220 -165 3084 -166Q2950 -165 2802 -212Z" fill="#c9d6ff"/>'
    + '<path d="M2880 -120l40 40M3010 -90l40 40M3140 -100l40 40M3260 -130l40 40" stroke="#c9d6ff" stroke-width="14" stroke-linecap="round"/></g>';
  const GRIN = '<path d="M3036 -196q48 14 96 0q-8 62 -48 62t-48 -62Z" fill="#fff"/>';
  const sparks = (count) => Array.from({ length: count }, (_, i) => `<circle class="fl-spark fl-spark--${i % 4}" cx="${2860 + (i * 97) % 440}" cy="${-430 + (i * 53) % 160}" r="${13 + i % 3 * 5}"/>`).join("");
  const MOOD_KEY = "cheevio.mood";   // the last one seen: { steamid, name }
  const MOODS = [   // [from this many unlocks, its name, face, what's on it]
    [50, "wild", "awake", GRIN + sparks(9)],
    [15, "busy", "awake", sparks(4)],
    [1, "calm", "awake", ""],
    [0, "quiet", "sleep", BLANKET],
  ];

  /** Next to your own name, in place of streak(): the days in a row are in its words. null when it's turned off. */
  function mood(steamid, unlocks, perfect, days) {
    if (!on()) return null;
    const [, name, face, extra] = MOODS.find(([from]) => unlocks >= from);
    const burns = days >= 20 ? ` streak--${STREAKS.find(([from]) => days >= from)[1]}` : "";   // (a long streak keeps its color)
    const box = make("div", `streak${burns} mood mood--${name}`);
    box.title = "Your last 7 days";
    box.innerHTML = flame(face, extra);   // our own SVG
    const count = (number, one) => `${format.number(number)} ${one}${number === 1 ? "" : "s"}`;
    const words = make("p", "streak-words");
    words.append(make("strong", "", `A ${name} week`),
      make("span", "", unlocks ? `${count(unlocks, "achievement")}${perfect ? ` and ${count(perfect, "perfect game")}` : ""} in 7 days` : "Nothing new in 7 days"));
    if (days >= 3) words.appendChild(make("span", "mood-days", `${days} days in a row`));
    box.appendChild(words);
    const last = memory.get(MOOD_KEY);
    if (!reduced.matches && name !== "quiet" && last?.steamid === steamid && last.name === "quiet") throwOff(box, steamid, name);
    else memory.set(MOOD_KEY, { steamid, name });
    return box;
  }

  /** A quiet week is over: it wakes up, throws off its blanket and jumps up. Once: then this mood is the last one seen. */
  async function throwOff(box, steamid, name) {
    const drawing = box.querySelector(".flame");
    const words = [...box.querySelector(".streak-words").childNodes];
    const now = box.className;
    const put = (face, extra) => { box.querySelector(".flame").outerHTML = flame(face, extra); return box.querySelector(".flame"); };   // our own SVG
    box.className = "streak mood mood--quiet";
    put("sleep", BLANKET);
    box.querySelector(".streak-words").replaceChildren(make("strong", "", "A quiet week"), make("span", "", "Nothing new in 7 days"));
    await wait(1300);
    if (!box.isConnected) return;   // (gone before it began: the next time)
    memory.set(MOOD_KEY, { steamid, name });
    for (let i = 0; i < 2; i++) {
      await box.querySelector(".flame").animate([{ transform: "none" }, { transform: "translateX(-3px) rotate(-4deg)" }, { transform: "translateX(3px) rotate(4deg)" }, { transform: "none" }], 260).finished;
      await wait(180);
    }
    const awake = put("awake", BLANKET);
    await wait(450);
    awake.querySelector(".fl-blanket").animate([{ transform: "none", opacity: 1 }, { transform: "translate(-500px, -650px) rotate(-14deg)", opacity: 1, offset: 0.5 }, { transform: "translate(-1000px, 250px) rotate(-30deg)", opacity: 0 }],
      { duration: 900, easing: "ease-out", fill: "forwards" });
    const from = awake.getBoundingClientRect().width;
    box.className = now;
    const to = awake.getBoundingClientRect().width;
    awake.animate([{ width: `${from}px` }, { width: `${to}px` }], { duration: 800, easing: "ease-out" });
    await awake.animate([{ transform: "none" }, { transform: "scale(1.15, .8)", offset: 0.2 }, { transform: "translateY(-34px) scale(.92, 1.15)", offset: 0.55 }, { transform: "scale(1.12, .88)", offset: 0.85 }, { transform: "none" }], 800).finished;
    awake.replaceWith(drawing);
    const said = box.querySelector(".streak-words");
    said.replaceChildren(...words);
    said.animate([{ opacity: 0, transform: "translateY(8px)" }, { opacity: 1, transform: "none" }], 350);
    motion.burst(drawing, 14, 60, ["#ffc46b", "#ff7a1a"]);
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
    if (reduced.matches || (held || ms) && !on()) return;
    clearTimeout(eyesTimer);
    if (held || ms) {
      logo.svg.classList.add("is-awake");
      lookAtMouse();
    }
    if (!held) eyesTimer = setTimeout(() => { if (!logo.svg.closest(".logo").matches(":hover")) logo.svg.classList.remove("is-awake"); }, ms);
  }
  function startFilling() {
    clearTimeout(fillTimer);
    fillTimer = setTimeout(() => { if (logo && loading && on()) { logo.svg.classList.remove("is-awake"); logo.svg.classList.add("is-filling"); } }, 200);   // (a quick page: nothing)
  }
  function stopFilling() {
    clearTimeout(fillTimer);
    if (!logo?.svg.classList.contains("is-filling")) return;
    logo.svg.classList.remove("is-filling");
    openEyes(false, 3500);
  }

  if (!reduced.matches) {
    new MutationObserver(() => {
      if (reader && reader.page !== location.search && !reader.done) { reader.done = true; stopReading(); }   // (another page)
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
    if (!on() || reduced.matches) return;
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

  /** Just turned off in Settings: it goes at once. */
  function away() {
    if (corner) leave(corner);
    sleeper = wet = null;
    document.querySelectorAll(".flame-peek, .flame-hider, .mail-plane").forEach((it) => it.remove());
    logo?.svg.classList.remove("is-awake", "is-filling");
  }

  window.cheevio.flameLife = { KEY, on, away, party, wink, noteBorn, nerves, streak, mood, bringGg, bringMail };
})();
