/* Cheevio: sky.js
   Behind every page: a faint sky for the visitor's time of day, and what falls or flies in the season (petals, fireflies,
   leaves; at Christmas css/christmas.css has the snow). Only a glow at an edge: the page stays black. "cheevio.sky" "off"
   (Settings: Sky and seasons): none of it. Less movement: no season, and the stars stay still. Styles: css/sky.css. */
(() => {
  "use strict";
  if (window.cheevioApp) return;   // (the desktop app has a look of its own)
  const PHASES = [[5, "dawn"], [8, "day"], [17, "dusk"], [21, "night"]];
  const phaseAt = (hour) => PHASES.findLast(([from]) => hour >= from)?.[1] ?? "night";
  const seasonAt = (month) => (month >= 2 && month <= 4 ? "spring" : month >= 5 && month <= 7 ? "summer" : month >= 8 && month <= 10 ? "autumn" : "none");
  const isOff = () => { try { return JSON.parse(localStorage.getItem("cheevio.sky")) === "off"; } catch { return false; } };
  const calm = window.matchMedia("(prefers-reduced-motion: reduce)");
  const sky = document.createElement("div"), canvas = document.createElement("canvas"), ink = canvas.getContext("2d");
  sky.className = "sky";
  sky.setAttribute("aria-hidden", "true");
  for (const name of ["dawn", "day", "dusk", "night"]) { const layer = document.createElement("i"); layer.className = `sky-${name}`; sky.append(layer); }
  sky.append(canvas);
  document.body.prepend(sky);
  /** Where the words are, in the window: the page's column; on the main page only the welcome (the rest is empty). Nothing flies there. */
  let words = { left: 0, right: 0, top: 0, bottom: 0 };
  let welcome = null;
  function findWords() {
    const home = document.body.classList.contains("is-home") && document.querySelector("main .hero");
    if (home && home !== welcome) watch.observe(welcome = home);   // (it can grow without the page growing)
    const box = (home || document.querySelector("main")).getBoundingClientRect(), edge = 16;
    words = { left: box.left - edge, right: box.right + edge, top: home ? box.top - edge : -1000, bottom: home ? box.bottom + edge : 100000 };
    for (const [side, at] of Object.entries(words)) document.documentElement.style.setProperty(`--clear-${side}`, `${Math.round(at)}px`);
    placeMoon();
  }
  /** The moon: on the right, or beside the box that would hide it there (Live, the scoreboard's country; gap: the room between
      the columns). None behind the flame's words on a profile. On phones' main page: at the headline's end. */
  let moon = { x: 0, y: 175, r: 17 }, beside = null;
  function placeMoon() {
    const box = document.querySelector("main :is(.live, .board-country-button, .streak-words)"), at = box?.getBoundingClientRect(), old = JSON.stringify(moon);
    if (box && box !== beside) watch.observe(beside = box);   // (it can come later than the page)
    const gap = (box?.matches(".live") && parseFloat(getComputedStyle(box.parentElement).columnGap)) || 88, top = (at?.top ?? 0) + scrollY;
    const hidden = innerWidth >= 700 && at?.width && at.right > innerWidth * 0.93 - 17 && top < 200 && top + at.height > 150;
    const small = innerWidth < 700, lead = small && document.querySelector(".is-home .hero-tagline-lead")?.getBoundingClientRect();
    moon = { x: innerWidth * 0.93, y: lead ? lead.top + scrollY + lead.height / 2 : small ? 88 : 175, r: small ? 11 : 17 };
    if (hidden) Object.assign(moon, box.matches(".streak-words") ? { r: 0 } : { x: at.left - gap / 2, r: Math.min(17, gap / 2 - 4) });
    sky.style.setProperty("--moon-x", `${Math.round(moon.x)}px`);
    sky.style.setProperty("--moon", `${Math.round(moon.y)}px`);
    if (calm.matches && !sky.hidden && JSON.stringify(moon) !== old) go();   // (it isn't drawn all the time then)
  }
  const overWords = (x, y) => x > words.left && x < words.right && y > words.top && y < words.bottom;
  const watch = new ResizeObserver(findWords);
  watch.observe(document.querySelector("main"));
  watch.observe(document.body);   // (the side menu opens or closes: the column moves)
  addEventListener("scroll", () => { if (document.body.classList.contains("is-home")) findWords(); }, { passive: true });
  new MutationObserver(findWords).observe(document.body, { attributeFilter: ["class"] });
  const FRAME = 33;   // ms between drawings: slow things need no more

  const between = (low, high) => low + Math.random() * (high - low);
  const COLORS = { spring: ["#ffc2d4", "#f79ab8", "#ffdfe8"], summer: ["#ffe58a", "#d9f27c"], autumn: ["#d9772b", "#b8452a", "#e0a83c", "#8f4a24"] };
  let season = "", bits = [], stars = [], frame = 0, last = 0, wide = 0, high = 0;
  const bit = (anywhere) => ({ x: between(0, wide), y: anywhere ? between(0, high) : -20, size: season === "summer" ? between(1.4, 2.6) : between(6, 11), fall: between(16, 34),
    sway: between(12, 34), at: between(0, 6.28), turn: between(-1, 1), angle: between(0, 6.28), color: COLORS[season][Math.floor(Math.random() * COLORS[season].length)] });
  function size() {
    const ratio = Math.min(2, devicePixelRatio || 1);
    wide = innerWidth; high = innerHeight;
    canvas.width = wide * ratio; canvas.height = high * ratio;
    ink.setTransform(ratio, 0, 0, ratio, 0, 0);
    stars = Array.from({ length: Math.round(wide / 14) }, () => ({ x: between(0, wide), y: between(0, high * 0.75), size: between(0.4, 1.3), at: between(0, 6.28) }));
    bits = COLORS[season] && !calm.matches ? Array.from({ length: wide < 700 ? 7 : 24 }, () => bit(true)) : [];
  }
  function draw(now) {
    if (now - last < FRAME && frame) { frame = requestAnimationFrame(draw); return; }
    const step = Math.min(0.1, (now - last) / 1000); last = now;
    ink.clearRect(0, 0, wide, high);
    if (sky.dataset.phase === "night" && !document.documentElement.classList.contains("christmas")) {   // (snow looks like stars already)
      ink.fillStyle = "#dfe6ff";
      for (const star of stars) { if (overWords(star.x, star.y)) continue; ink.globalAlpha = 0.28 + 0.22 * Math.sin(now / 1400 + star.at); ink.beginPath(); ink.arc(star.x, star.y, star.size, 0, 6.28); ink.fill(); }
    }
    if (sky.dataset.phase === "night") {   // the moon: a thin one, on the right
      const { x, y, r } = moon;
      ink.save(); ink.translate(2 * x, 0); ink.scale(-1, 1);   // (open to the right)
      ink.globalAlpha = 0.8; ink.fillStyle = "#dfe4fb"; ink.beginPath(); ink.arc(x, y, r, -1.9, 1.24); ink.arc(x - r * 0.42, y + r * 0.14, r * 0.92, 1.0, -1.66, true); ink.fill(); ink.restore();
    }
    for (const one of bits) {
      one.at += step;
      const hidden = overWords(one.x, one.y);
      if (season === "summer") {
        one.x += Math.cos(one.at * 0.5 + one.angle) * 14 * step; one.y += Math.sin(one.at * 0.7) * 12 * step;
        if (hidden) continue;
        const glow = Math.max(0, Math.sin(one.at * 1.1 + one.angle));
        const halo = ink.createRadialGradient(one.x, one.y, 0, one.x, one.y, one.size * 9);
        halo.addColorStop(0, one.color); halo.addColorStop(1, "transparent");
        ink.globalAlpha = 0.28 * glow; ink.fillStyle = halo; ink.beginPath(); ink.arc(one.x, one.y, one.size * 9, 0, 6.28); ink.fill();
        ink.fillStyle = one.color;
        ink.globalAlpha = 0.85 * glow; ink.beginPath(); ink.arc(one.x, one.y, one.size, 0, 6.28); ink.fill();
        continue;
      }
      one.y += one.fall * step; one.angle += one.turn * step;
      if (one.y > high + 20) Object.assign(one, bit(false));
      if (hidden) continue;
      ink.save(); ink.translate(one.x + Math.sin(one.at) * one.sway, one.y); ink.rotate(one.angle); ink.scale(1, 0.55 + 0.45 * Math.abs(Math.sin(one.at * 0.9)));
      ink.globalAlpha = season === "spring" ? 0.6 : 0.7; ink.fillStyle = one.color; ink.beginPath();
      const s = one.size;
      if (season === "spring") { ink.moveTo(0, s); ink.bezierCurveTo(-s, s * 0.3, -s * 0.7, -s, 0, -s * 0.6); ink.bezierCurveTo(s * 0.7, -s, s, s * 0.3, 0, s); ink.fill(); }
      else { ink.moveTo(0, -s * 1.2); ink.quadraticCurveTo(s, -s * 0.2, 0, s * 1.1); ink.quadraticCurveTo(-s, -s * 0.2, 0, -s * 1.2); ink.fill();
        ink.strokeStyle = "rgba(0, 0, 0, 0.35)"; ink.lineWidth = 1; ink.beginPath(); ink.moveTo(0, -s); ink.lineTo(0, s * 1.5); ink.stroke(); }
      ink.restore();
    }
    ink.globalAlpha = 1;
    frame = !calm.matches && !document.hidden && (bits.length || sky.dataset.phase === "night") ? requestAnimationFrame(draw) : 0;
  }
  const go = () => { cancelAnimationFrame(frame); frame = 0; last = performance.now(); draw(last); };
  /** The sky as it should be now (again when the setting, the hour or the window changes). */
  function apply() {
    cancelAnimationFrame(frame);
    sky.hidden = isOff();
    if (sky.hidden) return;
    const now = new Date();
    sky.dataset.phase = phaseAt(now.getHours());
    season = seasonAt(now.getMonth());
    size();
    placeMoon();
    go();
  }
  addEventListener("resize", apply);
  const again = () => { if (!sky.hidden && !document.hidden) { if (sky.dataset.phase !== phaseAt(new Date().getHours())) apply(); else go(); } };
  document.addEventListener("visibilitychange", again);
  setInterval(again, 5 * 60 * 1000);
  apply();
  (window.cheevio ??= {}).sky = { apply };
})();
