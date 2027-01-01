/* Cheevio: sounds.js
   Soft sounds for clicks, switches, opened pages, new chat messages and unlocked cheevos, made by the browser (no files). Off until
   turned on in Settings (js/app.js: showSettings). The wheel has a sound of its own, with its own switch. */

(() => {
  "use strict";
  const { memory } = window.cheevio;
  const KEY = "cheevio.sounds";   // "on", or anything else: off (synced: js/app.js, SYNC_SETTINGS)
  const on = () => memory.get(KEY) === "on";

  // Each sound's tones: [from Hz, to Hz, starts at (s), lasts (s), loudness].
  const SOUNDS = {
    tap: [[520, 380, 0, 0.05, 0.1]],
    open: [[330, 495, 0, 0.11, 0.07], [660, 740, 0.04, 0.12, 0.03]],
    pop: [[280, 760, 0, 0.09, 0.13]],
    on: [[440, 440, 0, 0.09, 0.08], [660, 660, 0.07, 0.14, 0.08]],
    off: [[590, 590, 0, 0.09, 0.07], [392, 392, 0.07, 0.14, 0.07]],
    message: [[587, 587, 0, 0.14, 0.06], [880, 880, 0.09, 0.26, 0.05]],   // (a new chat message: js/chats.js)
    unlock: [[784, 784, 0, 0.35, 0.07], [988, 988, 0.09, 0.4, 0.06], [1319, 1319, 0.18, 0.7, 0.06]],
  };

  let audio = null;
  function play(kind) {
    // (Before the first click browsers hold sounds back, and would play them all at once later.)
    if (!on() || navigator.userActivation?.hasBeenActive === false) return;
    try {
      audio ??= new AudioContext();
      if (audio.state === "suspended") audio.resume();
      const now = audio.currentTime + 0.01;
      for (const [from, to, at, lasts, loudness] of SOUNDS[kind]) {
        const tone = audio.createOscillator();
        const gain = audio.createGain();
        tone.frequency.setValueAtTime(from, now + at);
        tone.frequency.exponentialRampToValueAtTime(to, now + at + lasts);
        gain.gain.setValueAtTime(0.0001, now + at);
        gain.gain.exponentialRampToValueAtTime(loudness, now + at + 0.008);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + at + lasts);
        tone.connect(gain).connect(audio.destination);
        tone.start(now + at);
        tone.stop(now + at + lasts + 0.02);
      }
    } catch { /* no sound in this browser */ }
  }

  document.addEventListener("click", (event) => {
    const target = on() && event.target.closest?.("a, button, input[type=checkbox]");
    if (!target) return;
    play(target.type === "checkbox" ? (target.checked ? "on" : "off")
      : target.matches("a[data-nav]") ? "open" : target.hasAttribute("aria-pressed") ? "pop" : "tap");
  }, true);

  window.cheevio.sound = { KEY, on, play };
})();
