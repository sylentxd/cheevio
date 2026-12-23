/* Cheevio: xp.js
   The Cheevio level: what a hunter's XP adds up from, the level that makes, and the ring and badge
   that show it (a ring around the avatar on a Steam profile's page ?u=, a badge on a hunter's page ?p=).

     Level N → N+1 needs 250 × N XP (1 → 2: 250, 2 → 3: 500, …); level N starts at 125 × N × (N − 1) XP.
     The parts (the worker sends them in the profile's and account's `xp`; the site cheevos are counted
     here, where their rare and hidden marks live):
       owned games       250 each
       perfect games     the higher of the size tier and the rarity tier (worker/cheevio.js: xpOfGame)
       finished sets     500 each (DLC, the developer's extras)
       playtime          2.5 XP a minute since the level existed, 5 in the Steam group
       site cheevos      500 each, +1,000 rare, +2,000 hidden (they add up)
       GGs given         50, the first each day
       visit streak      day one nothing, then +10 more each day in a row; a missed day or a new
                         month starts over at day one
   This file only adds the parts up and draws; the worker counts them. */

(() => {
  "use strict";

  const CURVE = 250;                                    // level N → N+1 needs CURVE × N XP
  const FEAT = { base: 500, rare: 1000, hidden: 2000 }; // a site cheevo, and the rare and hidden marks (they add up)
  const OWNED = 250;                                    // a game in the library (keep in step with worker/cheevio.js)

  // The site cheevos' marks (hidden, rare), registered by app.js (SITE_ACHIEVEMENTS lives there).
  const featMarks = new Map();
  let openTip = null;   // the open tooltip's hide function (one at a time)

  const number = (value) => Math.round(Number(value) || 0).toLocaleString("en-US");

  /** The level a total XP reaches, and the way through it: { level, into, needed, fraction, total }. */
  function level(total) {
    const xp = Math.max(0, Math.round(Number(total) || 0));
    // Level N starts at 125 × N × (N − 1) XP; solved for N: 0.5 + √(0.25 + xp / 125).
    const reached = Math.max(1, Math.floor(0.5 + Math.sqrt(0.25 + xp / (CURVE / 2))));
    const floor = (CURVE / 2) * reached * (reached - 1);
    const needed = CURVE * reached;
    const into = xp - floor;
    return { level: reached, into, needed, fraction: Math.min(1, into / needed), total: xp };
  }

  /**
   * An answer's xp object → { total, parts: [{ label, note, xp }] } (the parts are the tooltip's rows).
   * A part that isn't in the answer counts as 0; a part at 0 is left out of the list.
   */
  function sum(xp) {
    if (!xp) return null;
    const parts = [];
    const add = (label, note, value) => {
      const rounded = Math.round(Number(value) || 0);
      if (rounded > 0) parts.push({ label, note, xp: rounded });
    };
    add("Owned games", `${number(xp.owned)} × ${OWNED}`, (Number(xp.owned) || 0) * OWNED);
    add("Perfect games", xp.perfectN ? `${number(xp.perfectN)} games · size or rarity tier` : "size or rarity tier", xp.perfect);
    add("Finished DLC sets", xp.setsN ? `${number(xp.setsN)} × 500` : "500 each", xp.sets);
    add("Playtime", "2.5 XP a minute · 5 in the Steam group", xp.play);
    const feats = (xp.feats ?? []).reduce((total, id) => {
      const mark = featMarks.get(id);
      return mark ? total + FEAT.base + (mark.rare ? FEAT.rare : 0) + (mark.hidden ? FEAT.hidden : 0) : total;
    }, 0);
    add("Site cheevos", "500 · rare +1,000 · hidden +2,000", feats);
    add("GGs given", "50, the first each day", xp.gg);
    add("Visit streak", xp.streak > 1 ? `${number(xp.streak)} days in a row` : "day one gives nothing", xp.visit);
    return { total: parts.reduce((total, part) => total + part.xp, 0), parts };
  }

  /** The progress ring: an SVG `px` pixels wide, `fraction` (0–1) of it filled. `stroke`: its width.
      The photo inside is cropped to a circle (css: .xp-ring-wrap .player-avatar), so square Steam
      avatars fit inside the ring instead of poking past it. */
  function ring(fraction, px, stroke = 4.5) {
    const NS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("width", String(px));
    svg.setAttribute("height", String(px));
    svg.setAttribute("viewBox", "0 0 100 100");
    svg.setAttribute("aria-hidden", "true");
    svg.classList.add("xp-ring");
    const C = 2 * Math.PI * 46;
    const circle = (width, color, fill) => {
      const c = document.createElementNS(NS, "circle");
      c.setAttribute("cx", "50");
      c.setAttribute("cy", "50");
      c.setAttribute("r", "46");
      c.setAttribute("fill", "none");
      c.setAttribute("stroke", color);
      c.setAttribute("stroke-width", String(width));
      if (fill != null) {
        c.setAttribute("stroke-linecap", "round");
        c.setAttribute("stroke-dasharray", C.toFixed(1));
        c.setAttribute("stroke-dashoffset", (C * (1 - Math.max(0, Math.min(1, fill)))).toFixed(1));
        c.setAttribute("transform", "rotate(-90 50 50)");
      }
      return c;
    };
    svg.appendChild(circle(stroke, "rgba(255,255,255,0.12)", null));
    svg.appendChild(circle(stroke, "var(--progress)", fraction));
    return svg;
  }

  /** The tooltip with the level and its parts, shown on hover or tap near `anchor` (js/xp.js's own rows). */
  function tip(anchor, summed, seen) {
    const box = document.createElement("div");
    box.className = "xp-tip";
    box.setAttribute("role", "tooltip");
    const rows = summed.parts.map((part) =>
      `<div class="xp-row"><span>${part.label} <small>${part.note}</small></span><b>${number(part.xp)} XP</b></div>`).join("");
    box.innerHTML = `<h3>Cheevio level <b>${seen.level}</b></h3>`
      + `<div class="xp-next">${number(seen.into)} / ${number(seen.needed)} XP to level ${seen.level + 1}</div>`
      + `<div class="xp-bar"><span></span></div>${rows}`
      + `<div class="xp-row xp-total"><span>Total</span><b>${number(seen.total)} XP</b></div>`;
    // (The bar's width by CSSOM, not a style attribute: the page's CSP doesn't allow those.)
    box.querySelector(".xp-bar span").style.width = `${(seen.fraction * 100).toFixed(1)}%`;
    let open = false;
    const show = () => {
      // (One tooltip at a time; an anchor re-rendered away mid-hover leaves no stale tooltip behind.)
      if (open || !anchor.isConnected) return;
      if (openTip) openTip();
      open = true;
      openTip = hide;
      const rect = anchor.getBoundingClientRect();
      box.style.left = `${Math.round(Math.max(8, Math.min(rect.left, window.innerWidth - 380)))}px`;
      box.style.top = `${Math.round(rect.bottom + 10)}px`;
      document.body.appendChild(box);
    };
    const hide = () => {
      if (!open) return;
      open = false;
      if (openTip === hide) openTip = null;
      box.remove();
    };
    anchor.addEventListener("mouseenter", show);
    anchor.addEventListener("mouseleave", hide);
    anchor.addEventListener("click", (event) => { event.preventDefault(); if (open) hide(); else show(); });
    // (A tap elsewhere closes it; the anchor's own tap toggles, for touch screens.)
    document.addEventListener("click", (event) => {
      if (open && !box.contains(event.target) && !anchor.contains(event.target)) hide();
    });
  }

  /** The site cheevos' marks, from app.js's SITE_ACHIEVEMENTS rows ([id, name, text, hidden, rare, goal]). */
  function defineFeats(rows) {
    for (const [id, , , hidden, rare] of rows) featMarks.set(id, { hidden: Boolean(hidden), rare: Boolean(rare) });
  }

  window.cheevio = window.cheevio || {};
  window.cheevio.xp = { CURVE, FEAT, level, sum, ring, tip, defineFeats };
})();
