/* Cheevio: updating.js (works like Dealium's)
   "New version of Cheevio on its way": a small notice at the bottom of the page while GitHub
   rebuilds the site.

   After a push, GitHub takes a minute or so to publish it, and until it is done the page shows the
   previous version. This asks GitHub's public API whether the "Deploy" workflow
   (.github/workflows/deploy.yml) is running. While it runs, the notice says so; when it finishes,
   the notice offers to reload the page.

   It also fixes old copies. GitHub Pages lets browsers keep files for 10 minutes, so right after an
   update a visitor can still get the previous page. The deploy workflow stamps the page with its run
   id (<meta name="cheevio-build">). When GitHub's latest successful run is newer than this page, the
   page reloads itself once, at an address the browser hasn't cached (?v=<run id>, removed again from
   the address bar right away), but only while the visitor hasn't started using it (scrolled, clicked,
   typed): after that it offers the Reload button instead, so a slow answer never yanks the page away.

   It asks Cheevio's helper (GET /deploy in worker/cheevio.js), which asks GitHub for everyone at most
   every few seconds: GitHub itself allows only 60 questions an hour per connection, shared by every
   tab and site on it (two open tabs used them up, and the notice went quiet). So the page can ask
   often: when it opens, every IDLE_MS while the tab is in view (a deploy takes under a minute), every
   RUNNING_MS while one runs, and not while the tab is hidden (it asks again on coming back). When
   the helper can't answer, it asks GitHub directly, slowly (GITHUB_IDLE_MS), and waits out GitHub's
   limit when it's reached.

   Loaded before js/app.js, so ?v= is gone from the address before the app reads it. */

(() => {
  "use strict";
  const { make } = window.cheevio;

  // Keep in step with the repository and .github/workflows/deploy.yml.
  const REPO = "sylentxd/cheevio";
  const WORKFLOW = "deploy.yml";
  const TYPICAL_SECONDS = 50;         // how long a deploy usually takes, for "~N s left" (30 was too hopeful)
  const IDLE_MS = 15000;              // between checks while nothing runs (through the helper)
  const RUNNING_MS = 5000;            // between checks while a deploy runs
  const GITHUB_IDLE_MS = 90000;       // the same, asking GitHub directly (its 60 an hour)

  const HELPER = String(window.CHEEVIO_API || "").replace(/\/+$/, "");
  const API = `https://api.github.com/repos/${REPO}/actions/workflows/${WORKFLOW}/runs?per_page=1`;
  let direct = false;     // the last answer came from GitHub itself (the helper didn't answer)
  let githubAfter = 0;    // GitHub's limit is reached: not asked again before this (ms)
  let noHelper = !HELPER; // the helper has no /deploy (an older one): not asked again this visit
  const RUNNING = new Set(["queued", "in_progress", "waiting", "requested", "pending"]);

  // This page's build (a run id), or NaN when opened locally ("dev").
  const BUILD = Number(document.querySelector('meta[name="cheevio-build"]')?.content);

  // Back from a fresh reload: tidy the address (keeps ?u= and ?app=).
  const url = new URL(location.href);
  const freshFor = url.searchParams.get("v");
  const triedRun = freshFor?.split("-")[0] ?? null;   // the run a fresh reload was for (?v=<run id>, or <run id>-<time>)
  if (freshFor !== null) {
    url.searchParams.delete("v");
    history.replaceState(history.state, "", url);
  }

  let notice = null;
  let opening = true;    // the first check, right as the page opens
  let timer = 0;
  let ticker = 0;        // counts the time left down, every second, while a deploy runs
  let wasRunning = false;
  let skipped = false;   // a check was due while the tab was hidden
  let lastCheck = 0;     // when GitHub was last asked (ms)
  let touched = false;   // the visitor has scrolled, clicked or typed: never reload on their own

  for (const kind of ["scroll", "wheel", "pointerdown", "touchstart", "keydown"]) {
    addEventListener(kind, () => { touched = true; }, { once: true, passive: true, capture: true });
  }

  /**
   * The latest run of the workflow ({ id, status, conclusion, run_started_at }), or null when neither
   * the helper nor GitHub can be asked (offline, GitHub's limit reached…).
   */
  async function latestRun() {
    if (!noHelper) {
      try {
        const response = await fetch(`${HELPER}/deploy`, { cache: "no-store" });
        if (response.status === 404) noHelper = true;
        if (response.ok) {
          const data = await response.json();
          direct = false;
          return data?.id ? { id: data.id, status: data.status, conclusion: data.conclusion, run_started_at: data.started } : null;
        }
      } catch {
        // the helper is out of reach: ask GitHub instead
      }
    }
    direct = true;
    if (Date.now() < githubAfter) return null;
    try {
      const response = await fetch(API, { cache: "no-store", headers: { Accept: "application/vnd.github+json" } });
      if (!response.ok) {
        // GitHub's 60 an hour are used up: wait for its reset, instead of asking into the limit.
        const reset = Number(response.headers.get("X-RateLimit-Reset"));
        if ((response.status === 403 || response.status === 429) && reset) githubAfter = reset * 1000 + 1000;
        return null;
      }
      const data = await response.json();
      return data?.workflow_runs?.[0] ?? null;
    } catch {
      return null;
    }
  }

  /** How long to wait before the next check while nothing runs. */
  const idleWait = () => (direct ? Math.max(GITHUB_IDLE_MS, githubAfter - Date.now()) : IDLE_MS);

  function show(className, text, action) {
    if (!notice) {
      notice = make("div", "site-updating");
      notice.setAttribute("role", "status");
      document.body.appendChild(notice);
    }
    notice.className = `site-updating ${className}`;
    notice.replaceChildren(make("span", "site-updating-dot"), make("span", "site-updating-text", text));
    if (action) notice.appendChild(action);
  }

  function hide() {
    clearInterval(ticker);
    notice?.remove();
    notice = null;
  }

  function reloadButton(runId) {
    const button = make("button", "site-updating-action", "Reload");
    button.type = "button";
    // (This address was tried already and still gave an old copy: one no cache can have this time.)
    button.addEventListener("click", () => freshReload(triedRun === runId ? `${runId}-${Date.now()}` : runId));
    return button;
  }

  /** Load this page again at an address no cache has (?v=<run id>), so every file is new. */
  function freshReload(runId) {
    const fresh = new URL(location.href);
    fresh.searchParams.set("v", runId || String(Date.now()));
    location.replace(fresh);
  }

  /** True when GitHub has a newer successful build than this page. */
  const isNewer = (run) => Number.isFinite(BUILD) && run.conclusion === "success" && run.id > BUILD;

  /** "~20 s left", "almost done", then "taking a bit longer than usual" (no "almost done" for ever). */
  function timeLeft(run) {
    const started = Date.parse(run.run_started_at || run.created_at);
    const left = Math.round(TYPICAL_SECONDS - (Date.now() - started) / 1000);
    if (left > 5) return `~${left} s left`;
    return left > -10 ? "almost done" : "taking a bit longer than usual";
  }

  async function check() {
    clearTimeout(timer);
    if (document.hidden) { skipped = true; return; }
    skipped = false;
    lastCheck = Date.now();
    const run = await latestRun();
    const first = opening;
    opening = false;
    if (!run) { timer = setTimeout(check, idleWait()); return; }   // no answer: say nothing, ask later

    // Opened from an old copy: reload once, straight away. (Already tried for this run: offer the
    // button instead, so a slow cache can never cause a reload loop.)
    if (first && !touched && isNewer(run) && triedRun !== String(run.id)) {
      freshReload(String(run.id));
      return;
    }

    if (RUNNING.has(run.status)) {
      wasRunning = true;
      const text = () => `New version of Cheevio on its way · ${timeLeft(run)}`;
      show("site-updating--running", text());
      clearInterval(ticker);
      ticker = setInterval(() => {
        const line = notice?.querySelector(".site-updating-text");
        if (line) line.textContent = text();
      }, 1000);
      timer = setTimeout(check, direct ? Math.max(RUNNING_MS, 20000) : RUNNING_MS);
      return;
    }
    clearInterval(ticker);

    // Finished while this page was open: offer a reload (a failed deploy changes nothing, so say nothing).
    if ((wasRunning && run.conclusion === "success") || isNewer(run)) {
      show("site-updating--done", "Cheevio is updated", reloadButton(String(run.id)));
      return;   // nothing more to tell until the reload
    }
    wasRunning = false;   // a failed deploy changes nothing
    hide();
    timer = setTimeout(check, idleWait());
  }

  // A check that was due while the tab was hidden runs when the visitor comes back.
  // So does one when they come back after a while.
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && (skipped || Date.now() - lastCheck >= (direct ? GITHUB_IDLE_MS : IDLE_MS))) check();
  });

  check();
})();
