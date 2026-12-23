/* Cheevio: link.js (for 404.html only)
   A personal link, cheevio.sylent.eu/<code>: the VIPs' and the owner's (see "Anti-abuse" in
   worker/cheevio.js). GitHub Pages has no file there, so it shows 404.html, which runs this. A path
   that looks like a code is checked with the helper (/quota answers who it belongs to); a real one
   is remembered in this browser, as js/api.js does with ?vip=, and the page says so. Anything else
   is a lost page (showLost): the flame and a random game to try. Nothing secret is in here: the codes are the Worker's secrets. */

(() => {
  "use strict";
  const VIP_KEY = "cheevio.vip";     // as in js/api.js
  const FREE_KEY = "cheevio.free";   // as in js/app.js: no Refresh cooldown
  const API = String(window.CHEEVIO_API || "").replace(/\/+$/, "");

  const box = document.getElementById("link");
  const say = (title, text, ok = false) => {
    document.getElementById("link-title").textContent = title;
    document.getElementById("link-text").textContent = text;
    box.classList.toggle("ok", ok);
  };

  /** Nothing at this address: the flame (js/flame.js) and a random game from "Guess the game" (js/guess-games.js). */
  function showLost() {
    const { flame, guessGames } = window.cheevio;
    box.querySelector(".mark").outerHTML = flame("lost");   // our own SVG
    const card = box.querySelector(".lost-game");
    const picture = card.querySelector("img");
    const left = [...guessGames];   // each once: a cover that isn't there moves on to the next game
    const next = () => {
      if (!left.length) { card.hidden = true; return; }
      const [[appid, name, year, genre]] = left.splice(Math.floor(Math.random() * left.length), 1);
      picture.src = `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${appid}/library_600x900.jpg`;
      card.querySelector("strong").textContent = name;
      card.querySelector("span").textContent = `${genre}, ${year}`;
      card.querySelector("a").href = `https://store.steampowered.com/app/${appid}/`;
      card.hidden = false;
      card.classList.remove("swap");
      void card.offsetWidth;   // (starts the animation again)
      card.classList.add("swap");
    };
    picture.addEventListener("error", next);
    card.querySelector("button").addEventListener("click", next);
    next();
  }

  // Codes are letters, digits, "-" and "_", at least 12 long (a mistyped page name is not one).
  // (A broken "%" in the address can't be decoded: then it's no code.)
  let code = "";
  try { code = decodeURIComponent(location.pathname).replace(/^\/+|\/+$/g, ""); } catch { return; }
  if (!API || !/^[A-Za-z0-9_-]{12,100}$/.test(code)) {
    say("This page rage quit", "There's nothing at this address. While you're here, how about a game?");
    showLost();
    // A page that doesn't exist: Cheevio's "Lost" achievement, unlocked (with its toast) on the next visit.
    try {
      const pending = JSON.parse(localStorage.getItem("cheevio.featsPending") || "[]");
      if (Array.isArray(pending) && !pending.includes("lost")) localStorage.setItem("cheevio.featsPending", JSON.stringify([...pending, "lost"]));
    } catch { /* storage off: no achievement */ }
    return;
  }
  // The code isn't left in the address bar (or in this tab's history) once it's read.
  history.replaceState(null, "", "/link");

  say("Checking your link…", "One moment.");
  fetch(`${API}/quota`, { headers: { "X-Cheevio-Vip": code } })
    .then((response) => (response.ok ? response.json() : null))
    .then((answer) => {
      if (!answer?.unlimited || !answer.role) {
        say("This link doesn't work", "It isn't valid (any more). Ask for a new one.");
        return;
      }
      try {
        localStorage.setItem(VIP_KEY, JSON.stringify(code));
        if (answer.role === "owner") localStorage.setItem(FREE_KEY, "true");   // no Refresh cooldown: the owner only
      } catch {
        say("Couldn't save it", "This browser won't let Cheevio remember it (a private window?). Try a normal one.");
        return;
      }
      if (answer.role === "owner") say("Done. Owner access is on!", "No waits between profiles and no Refresh waits on Cheevio, in this browser.", true);
      else say("Done. You're a Friend of Cheevio!", "No waits between profiles, and big libraries skip the daily stretch, in this browser.", true);
    })
    .catch(() => say("Couldn't check your link", "Cheevio's helper didn't answer. Check your connection and open the link again."));
})();
