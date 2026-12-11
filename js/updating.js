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
   the address bar right away).

   GitHub allows 60 of these questions an hour per visitor, so the page asks when it opens, then
   every IDLE_MS while the tab is in view (a deploy takes under a minute: asking only at the start
   would miss nearly all of them), every RUNNING_MS while one is running, and not while the tab is
   hidden (it asks again on coming back).

   Loaded before js/app.js, so ?v= is gone from the address before the app reads it. */

(() => {
  "use strict";
  const { make } = window.cheevio;

  // Keep in step with the repository and .github/workflows/deploy.yml.
  const REPO = "sylentxd/cheevio";
  const WORKFLOW = "deploy.yml";
  const TYPICAL_SECONDS = 30;         // how long a deploy usually takes, for "~N s left"
  const IDLE_MS = 90000;              // between checks while nothing runs (40 an hour: under GitHub's 60)
  const RUNNING_MS = 8000;            // between checks while a deploy runs

  const API = `https://api.github.com/repos/${REPO}/actions/workflows/${WORKFLOW}/runs?per_page=1`;
  const RUNNING = new Set(["queued", "in_progress", "waiting", "requested", "pending"]);

  // This page's build (a run id), or NaN when opened locally ("dev").
  const BUILD = Number(document.querySelector('meta[name="cheevio-build"]')?.content);

  // Back from a fresh reload: tidy the address (keeps ?u= and ?app=).
  const url = new URL(location.href);
  const freshFor = url.searchParams.get("v");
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

  /** The latest run of the workflow, or null when GitHub can't be asked (offline, limit reached…). */
  async function latestRun() {
    try {
      const response = await fetch(API, { cache: "no-store", headers: { Accept: "application/vnd.github+json" } });
      if (!response.ok) return null;
      const data = await response.json();
      return data?.workflow_runs?.[0] ?? null;
    } catch {
      return null;
    }
  }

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
    button.addEventListener("click", () => freshReload(runId));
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

  /** "~20 s left", "almost done". */
  function timeLeft(run) {
    const started = Date.parse(run.run_started_at || run.created_at);
    const left = Math.round(TYPICAL_SECONDS - (Date.now() - started) / 1000);
    return left > 5 ? `~${left} s left` : "almost done";
  }

  async function check() {
    clearTimeout(timer);
    if (document.hidden) { skipped = true; return; }
    skipped = false;
    lastCheck = Date.now();
    const run = await latestRun();
    const first = opening;
    opening = false;
    if (!run) { timer = setTimeout(check, IDLE_MS); return; }   // GitHub didn't answer: say nothing, ask later

    // Opened from an old copy: reload once, straight away. (Already tried for this run: offer the
    // button instead, so a slow cache can never cause a reload loop.)
    if (first && isNewer(run) && freshFor !== String(run.id)) {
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
      timer = setTimeout(check, RUNNING_MS);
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
    timer = setTimeout(check, IDLE_MS);
  }

  // A check that was due while the tab was hidden runs when the visitor comes back.
  // So does one when they come back after a while.
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && (skipped || Date.now() - lastCheck >= IDLE_MS)) check();
  });

  check();
})();
