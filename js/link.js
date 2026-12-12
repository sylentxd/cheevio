/* Cheevio: link.js (for 404.html only)
   A personal link, cheevio.sylent.eu/<code>: the VIPs' and the owner's (see "Anti-abuse" in
   worker/cheevio.js). GitHub Pages has no file there, so it shows 404.html, which runs this. A path
   that looks like a code is checked with the helper (/quota answers who it belongs to); a real one
   is remembered in this browser, as js/api.js does with ?vip=, and the page says so. Anything else
   stays "Page not found". Nothing secret is in here: the codes are the Worker's secrets. */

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

  // Codes are letters, digits, "-" and "_", at least 12 long (a mistyped page name is not one).
  // (A broken "%" in the address can't be decoded: then it's no code.)
  let code = "";
  try { code = decodeURIComponent(location.pathname).replace(/^\/+|\/+$/g, ""); } catch { return; }
  if (!API || !/^[A-Za-z0-9_-]{12,100}$/.test(code)) {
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
