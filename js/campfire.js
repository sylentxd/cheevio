/* Cheevio: campfire.js
   The campfire (?campfire, js/app.js: showCampfire): a night scene drawn on a canvas, its weather, and its sounds, made by
   the browser (no files). The flame (js/flame.js) sleeps next to it and can be poked. For visitors whose device asks
   for less movement, the picture stands still. */

(() => {
  "use strict";
  const { make, memory, flame, flameLife } = window.cheevio;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  const KEY = "cheevio.campfire";   // { weather, clock (false: hidden) }
  const WEATHERS = { clear: "Clear", rain: "Rain", snow: "Snow" };
  const STILL_MS = 4000;            // the buttons fade after this long without the mouse
  const between = (from, to) => from + Math.random() * (to - from);

  // --- Its sounds: noise through filters, and short crackles ----------------------------------------------

  let sounds = null;   // { audio, out, rain, wind, crackle() }, made at the first press of Sound
  let crackling = 0;
  function makeSounds() {
    const audio = new AudioContext();
    const out = audio.createGain();
    out.gain.value = 0;
    out.connect(audio.destination);
    const noise = audio.createBuffer(1, audio.sampleRate * 3, audio.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    const through = (type, frequency, q, gain) => {
      const source = audio.createBufferSource(), filter = audio.createBiquadFilter(), volume = audio.createGain();
      source.buffer = noise;
      filter.type = type;
      filter.frequency.value = frequency;
      filter.Q.value = q;
      volume.gain.value = gain;
      source.connect(filter).connect(volume).connect(out);
      return { source, volume };
    };
    const forever = (...layer) => {
      const { source, volume } = through(...layer);
      source.loop = true;
      source.start(0, Math.random() * 2);
      return volume.gain;
    };
    forever("lowpass", 170, 0.5, 0.5);   // the fire's low rumble
    const crackle = () => {
      const { source, volume } = through("bandpass", between(900, 4200), 1.2, 0);
      const now = audio.currentTime, lasts = between(0.012, 0.05);
      volume.gain.setValueAtTime(between(0.15, 0.7), now);
      volume.gain.exponentialRampToValueAtTime(0.001, now + lasts);
      source.start(now, Math.random() * 2, lasts + 0.02);
      crackling = setTimeout(crackle, Math.random() < 0.3 ? between(20, 90) : between(120, 900));
    };
    return { audio, out: out.gain, rain: forever("bandpass", 1500, 0.35, 0), wind: forever("bandpass", 320, 1.4, 0), crackle };
  }
  function play(weather) {
    try { sounds ??= makeSounds(); } catch { return; }   // (no sound in this browser)
    const now = sounds.audio.currentTime;
    sounds.audio.resume();
    sounds.out.setTargetAtTime(0.5, now, 0.4);
    sounds.rain.setTargetAtTime(weather === "rain" ? 0.22 : 0, now, 0.6);
    sounds.wind.setTargetAtTime(weather === "snow" ? 0.2 : 0, now, 0.6);
    clearTimeout(crackling);
    sounds.crackle();
  }
  function hush() {
    clearTimeout(crackling);
    sounds?.out.setTargetAtTime(0, sounds.audio.currentTime, 0.2);
  }

  // --- The picture -----------------------------------------------------------------------------------------

  /** `look.weather` may change while it's drawn. → draw(t, dt): one frame, `t` in ms, `dt` seconds after the last. */
  function makeScene(stage, canvas, look) {
    const g = canvas.getContext("2d");
    const stars = Array.from({ length: 110 }, () => ({ x: Math.random(), y: Math.random() * 0.6, size: between(0.4, 1.5), at: Math.random() * 6 }));
    const trees = Array.from({ length: 34 }, (_, i) => ({ x: i / 33 + between(-0.012, 0.012), tall: between(0.2, 0.42), back: i % 2 === 0 }))
      .sort((a, b) => b.back - a.back);
    let fire = [];
    let drops = [];
    let falling = "";
    const dot = (x, y, size) => { g.beginPath(); g.arc(x, y, size, 0, 7); g.fill(); };
    return (t, dt) => {
      const sharp = Math.min(2, window.devicePixelRatio), w = stage.clientWidth, h = stage.clientHeight;
      if (canvas.width !== Math.round(w * sharp) || canvas.height !== Math.round(h * sharp)) {
        canvas.width = Math.round(w * sharp);
        canvas.height = Math.round(h * sharp);
      }
      g.setTransform(sharp, 0, 0, sharp, 0, 0);
      g.globalCompositeOperation = "source-over";
      g.globalAlpha = 1;
      const { weather } = look;
      const sky = g.createLinearGradient(0, 0, 0, h);
      sky.addColorStop(0, "#04060f");
      sky.addColorStop(0.75, "#101427");
      sky.addColorStop(1, "#1b1420");
      g.fillStyle = sky;
      g.fillRect(0, 0, w, h);
      if (weather !== "rain") {
        g.fillStyle = "#dfe6ff";
        for (const star of stars) {
          g.globalAlpha = 0.35 + 0.35 * Math.sin(t / 900 + star.at);
          dot(star.x * w, star.y * h, star.size);
        }
        g.globalAlpha = 1;
      }
      const ground = h * 0.83;
      for (const tree of trees) {
        const tall = tree.tall * h * (tree.back ? 0.85 : 1.1), x = tree.x * w;
        g.fillStyle = tree.back ? "#0c1120" : "#070912";
        for (let i = 0; i < 4; i++) {
          const y = ground + 6 - tall + tall * i * 0.22, wide = tall * 0.3 * (0.38 + i * 0.22);
          g.beginPath();
          g.moveTo(x, y);
          g.lineTo(x + wide, y + tall * 0.36);
          g.lineTo(x - wide, y + tall * 0.36);
          g.fill();
        }
      }
      g.fillStyle = weather === "snow" ? "#262c3f" : "#0b0c12";
      g.beginPath();
      g.moveTo(0, h);
      g.lineTo(0, ground + 14);
      g.quadraticCurveTo(w / 2, ground - 16, w, ground + 14);
      g.lineTo(w, h);
      g.fill();

      // The fire: its light on everything, the logs, then the flames and embers.
      const fx = w / 2 + (w < 560 ? 40 : 30), fy = h * 0.9, big = Math.min(1.25, h / 560);
      const flicker = 0.86 + 0.09 * Math.sin(t / 90) + 0.05 * Math.sin(t / 37);
      g.globalCompositeOperation = "lighter";
      const glow = g.createRadialGradient(fx, fy - 30, 0, fx, fy - 30, Math.max(w * 0.42, 260) * flicker);
      glow.addColorStop(0, "rgba(255, 130, 40, .5)");
      glow.addColorStop(0.35, "rgba(200, 70, 20, .17)");
      glow.addColorStop(1, "rgba(120, 30, 0, 0)");
      g.fillStyle = glow;
      g.fillRect(0, 0, w, h);
      g.globalCompositeOperation = "source-over";
      g.lineCap = "round";
      g.lineWidth = 17 * big;
      for (const [x1, y1, x2, y2, color] of [[-62, 6, 58, -12, "#4a2b18"], [-58, -12, 62, 8, "#6b4226"], [-40, 12, 44, 12, "#3a2012"]]) {
        g.strokeStyle = color;
        g.beginPath();
        g.moveTo(fx + x1 * big, fy + y1 * big);
        g.lineTo(fx + x2 * big, fy + y2 * big);
        g.stroke();
      }
      for (let i = 0; i < 3 && fire.length < 130; i++) {
        fire.push({ x: fx + between(-34, 34) * big, y: fy - between(0, 10), dx: between(-9, 9), dy: between(-150, -75) * big, size: between(13, 29) * big, age: 0, lasts: between(0.55, 1.15), at: between(0, 6) });
      }
      if (Math.random() < 0.13) fire.push({ ember: true, x: fx + between(-20, 20), y: fy - 50, dx: between(-25, 25), dy: between(-150, -80), size: 1.7, age: 0, lasts: between(1.4, 2.8), at: between(0, 6) });
      fire = fire.filter((bit) => (bit.age += dt) < bit.lasts);
      g.globalCompositeOperation = "lighter";
      for (const bit of fire) {
        const gone = bit.age / bit.lasts;
        bit.x += (bit.dx + Math.sin(t / 170 + bit.at) * 18 + (bit.ember ? 0 : (fx - bit.x) * 1.7)) * dt;
        bit.y += bit.dy * dt;
        if (bit.ember) {
          g.globalAlpha = 1 - gone;
          g.fillStyle = "#ffb45c";
          dot(bit.x, bit.y, bit.size);
          continue;
        }
        const size = bit.size * (1 - gone * 0.75);
        const color = g.createRadialGradient(bit.x, bit.y, 0, bit.x, bit.y, size);
        color.addColorStop(0, gone < 0.3 ? "#ffe08a" : gone < 0.6 ? "#ff9a2e" : "#e0401a");
        color.addColorStop(1, "rgba(200, 40, 0, 0)");
        g.globalAlpha = Math.min(1, gone * 8) * (1 - gone) * 0.6;
        g.fillStyle = color;
        dot(bit.x, bit.y, size);
      }
      g.globalCompositeOperation = "source-over";

      if (falling !== weather) { falling = weather; drops = []; }
      const many = Math.round(w * ({ rain: 0.17, snow: 0.13 }[weather] ?? 0));
      while (drops.length < many) drops.push({ x: between(-0.05, 1.05) * w, y: Math.random() * h, near: between(0.4, 1), at: between(0, 6) });
      g.strokeStyle = "#9db4d8";
      g.fillStyle = "#fff";
      for (const drop of drops) {
        if (weather === "rain") {
          drop.y += 900 * drop.near * dt;
          drop.x -= 70 * drop.near * dt;
          g.globalAlpha = 0.28 * drop.near;
          g.lineWidth = drop.near;
          g.beginPath();
          g.moveTo(drop.x, drop.y);
          g.lineTo(drop.x + 1.6, drop.y - 20 * drop.near);
          g.stroke();
        } else {
          drop.y += 45 * drop.near * dt;
          drop.x += Math.sin(t / 1300 + drop.at) * 14 * dt;
          g.globalAlpha = 0.7 * drop.near;
          dot(drop.x, drop.y, 2.3 * drop.near);
        }
        if (drop.y > h + 20) Object.assign(drop, { x: between(0, 1.08) * w, y: -5 });
      }
    };
  }

  // --- The page's box ----------------------------------------------------------------------------------------

  const POKED = [["awake", "Oh, hi. Stay as long as you like."], ["shy", "I was resting my eyes."], ["awake", "Come sit. It's warm here."]];

  /** The scene with its buttons. It stops by itself once it's off the page. */
  function makeCampfire() {
    const saved = memory.get(KEY, {}) ?? {};
    const look = { weather: saved.weather in WEATHERS ? saved.weather : "snow", clock: saved.clock !== false };
    const save = () => memory.set(KEY, look);
    let loud = false;
    const stage = make("div", "campfire");
    const canvas = make("canvas");
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", "A campfire at night, at the edge of a forest");
    const clock = make("p", "campfire-clock");
    clock.hidden = !look.clock;
    const tools = make("div", "campfire-tools");
    const draw = makeScene(stage, canvas, look);
    // (Standing still: a few seconds of it worked out at once.)
    const drawStill = () => { for (let i = 0; i < 90; i++) draw(i * 33, 0.033); };
    const tool = (name, pressed, onClick) => {
      const button = make("button", "", name);
      button.type = "button";
      if (pressed !== null) button.setAttribute("aria-pressed", String(pressed));
      button.addEventListener("click", () => onClick(button));
      tools.appendChild(button);
      return button;
    };
    const weathers = Object.entries(WEATHERS).map(([weather, name]) => tool(name, weather === look.weather, (button) => {
      look.weather = weather;
      save();
      for (const other of weathers) other.setAttribute("aria-pressed", String(other === button));
      if (loud) play(weather);
      if (reduced.matches) drawStill();
    }));
    tool("Sound", false, (button) => {
      loud = !loud;
      button.setAttribute("aria-pressed", String(loud));
      if (loud) play(look.weather); else hush();
    });
    tool("Clock", look.clock, (button) => {
      look.clock = !look.clock;
      save();
      clock.hidden = !look.clock;
      button.setAttribute("aria-pressed", String(look.clock));
    });
    if (document.fullscreenEnabled) tool("Full screen", null, () => { if (document.fullscreenElement) document.exitFullscreen(); else stage.requestFullscreen().catch(() => {}); });
    stage.append(canvas, clock, tools);

    if (flameLife.on()) {
      const friend = make("button", "campfire-flame");
      friend.type = "button";
      friend.setAttribute("aria-label", "Poke the flame");
      const words = make("span", "campfire-words");
      words.setAttribute("role", "status");
      const body = make("span");
      body.innerHTML = flame("sleep");   // our own SVG
      friend.append(words, body);
      let pokes = 0;
      let napTimer = 0;
      friend.addEventListener("click", () => {
        const [face, said] = POKED[pokes++ % POKED.length];
        body.innerHTML = flame(face);   // our own SVG
        words.textContent = said;
        clearTimeout(napTimer);
        napTimer = setTimeout(() => { words.textContent = ""; body.innerHTML = flame("sleep"); }, 4500);
      });
      stage.appendChild(friend);
    }

    let stillTimer = 0;
    const stir = () => {
      stage.classList.remove("campfire--still");
      clearTimeout(stillTimer);
      stillTimer = setTimeout(() => stage.classList.add("campfire--still"), STILL_MS);
    };
    for (const kind of ["pointermove", "pointerdown", "keydown"]) stage.addEventListener(kind, stir);
    stir();

    const tick = () => { clock.textContent = new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }); };
    tick();
    let then = 0;
    const frame = (t) => {
      if (!stage.isConnected) return;
      draw(t, Math.min(0.05, (t - then) / 1000));
      then = t;
      requestAnimationFrame(frame);
    };
    // (A frame later: it's on the page by then, and has its size.)
    requestAnimationFrame((t) => {
      then = t;
      if (reduced.matches) new ResizeObserver(drawStill).observe(stage); else frame(t);
    });
    const watch = setInterval(() => {
      if (stage.isConnected) return tick();
      clearInterval(watch);
      if (loud) hush();
    }, 500);
    return stage;
  }

  window.cheevio.makeCampfire = makeCampfire;
})();
