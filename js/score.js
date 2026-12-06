/* Cheevio: score.js
   The Hunt Score: Cheevio's own number for how much a player has hunted, from how many achievements
   they have and how rare each one is, with a bonus for finishing games.

     Points for one achievement   10 if everyone has it, plus 20 for every ten times rarer:
                                  50% → 16, 10% → 30, 1% → 50, 0.1% or rarer → 70 (the most).
                                  Rarity unknown → 10.
     Perfect bonus                every achievement of a game unlocked: that game's points +25%.
     Rank                         the total, named (from hunted to hunter): Prey, Bloodhound,
                                  Stalker, Nightstalker, Untamed, Feral, Ravenous, Relentless,
                                  Alpha, Apex Predator.

   The scale is logarithmic so a single freak achievement (0.01% in a game nobody plays) can't
   outweigh years of hunting, and capped at 0.1% for the same reason. Every number is in SCORE and
   RANKS below. */

(() => {
  "use strict";

  const SCORE = {
    base: 10,            // points for an achievement everyone has
    perTenfold: 20,      // more points for each ten times rarer
    rarest: 0.1,         // % from which an achievement counts as rare as it gets
    unknown: 10,         // points when Steam gives no rarity
    perfectBonus: 0.25,  // share added to a perfect game's points
  };

  // Each rank's icon: a small SVG (16 × 16, drawn in the rank's colour), Cheevio's own drawings.
  const svg = (body) =>
    `<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="currentColor">${body}</svg>`;
  const line = (d) => `<path d="${d}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>`;
  const ICONS = {
    // A hoofprint: the hunted.
    prey: svg('<path d="M6.4 2.6C4.6 4.6 3.4 7.9 3.8 11c.2 1.7 2.4 2 3 .4.8-2.4.5-5.8-.4-8.8z"/>'
      + '<path d="M9.6 2.6c1.8 2 3 5.3 2.6 8.4-.2 1.7-2.4 2-3 .4-.8-2.4-.5-5.8.4-8.8z"/>'),
    // A scent trail: three wavy lines.
    bloodhound: svg(line("M2 4.5c1.5-1.4 2.5-1.4 4 0s2.5 1.4 4 0 2.5-1.4 4 0")
      + line("M2 8.5c1.5-1.4 2.5-1.4 4 0s2.5 1.4 4 0 2.5-1.4 4 0")
      + line("M2 12.5c1.5-1.4 2.5-1.4 4 0s2.5 1.4 4 0 2.5-1.4 4 0")),
    // A watching eye.
    stalker: svg('<path d="M8 3.5C4.4 3.5 1.8 6.4 1 8c.8 1.6 3.4 4.5 7 4.5s6.2-2.9 7-4.5c-.8-1.6-3.4-4.5-7-4.5zm0 1.5'
      + 'c2.4 0 4.3 1.7 5.2 3-.9 1.3-2.8 3-5.2 3S3.7 9.3 2.8 8C3.7 6.7 5.6 5 8 5z"/><circle cx="8" cy="8" r="1.9"/>'),
    // A crescent moon and a star: hunting by night.
    nightstalker: svg('<path d="M9.6 1.8A6.4 6.4 0 1 0 14.4 11 5.2 5.2 0 0 1 9.6 1.8z"/>'
      + '<path d="M12.6 2.2l.5 1.3 1.3.5-1.3.5-.5 1.3-.5-1.3-1.3-.5 1.3-.5z"/>'),
    // Three claw marks.
    untamed: svg('<path d="M3.6 2.2c1.6 3.4 1.5 7.3-.5 11.4l1 .5c2.3-4.4 2.4-8.6.5-12.3z"/>'
      + '<path d="M7.6 1.6c1.7 3.8 1.6 8-.4 12.6l1 .4c2.3-4.8 2.4-9.4.4-13.4z"/>'
      + '<path d="M11.6 2.2c1.6 3.4 1.5 7.3-.5 11.4l1 .5c2.3-4.4 2.4-8.6.5-12.3z"/>'),
    // A bite mark: two staggered rows of teeth.
    feral: svg('<path d="M1.6 3h2.8L3 7.2z"/><path d="M5.2 2.6h2.8L6.6 7z"/><path d="M8.8 2.6h2.8L10.2 7z"/>'
      + '<path d="M12.4 3h2.8l-1.4 4.2z"/>'
      + '<path d="M3.4 13h2.8L4.8 8.8z"/><path d="M7 13.4h2.8L8.4 9z"/><path d="M10.6 13h2.8L12 8.8z"/>'),
    // Bared fangs under a jaw line: hungry.
    ravenous: svg('<path d="M1.5 3h13v1.6h-13z"/><path d="M3.4 4.6h3.4L5.1 12.8z"/><path d="M9.2 4.6h3.4l-1.7 8.2z"/>'
      + '<path d="M7.2 4.6h1.6L8 7.4z"/>'),
    // A double chevron: charging on, never stopping.
    relentless: svg('<path d="M1.5 2.8 6.7 8l-5.2 5.2V10.4L4 8 1.5 5.6z"/><path d="M8 2.8 13.2 8 8 13.2V10.4L10.5 8 8 5.6z"/>'),
    // A paw print: leader of the pack.
    alpha: svg('<ellipse cx="8" cy="11" rx="3.2" ry="2.7"/><ellipse cx="3.3" cy="7" rx="1.3" ry="1.6"/>'
      + '<ellipse cx="6.1" cy="4.4" rx="1.3" ry="1.7"/><ellipse cx="9.9" cy="4.4" rx="1.3" ry="1.7"/>'
      + '<ellipse cx="12.7" cy="7" rx="1.3" ry="1.6"/>'),
    // A crown of fangs: the top of the food chain.
    apex: svg('<path d="M1.6 4.2 4.4 8.4 6 3.2 8 9 10 3.2l1.6 5.2 2.8-4.2-1 8.6H2.6z"/><path d="M2.6 13.6h10.8V15H2.6z"/>'),
  };

  /** From `min` points up: the rank's name, colour and icon. From hunted to hunter. */
  const RANKS = [
    { min: 0, name: "Prey", colour: "#8a8a8a", icon: ICONS.prey },
    { min: 10000, name: "Bloodhound", colour: "#c49a6c", icon: ICONS.bloodhound },
    { min: 25000, name: "Stalker", colour: "#4cd964", icon: ICONS.stalker },
    { min: 50000, name: "Nightstalker", colour: "#818cf8", icon: ICONS.nightstalker },
    { min: 85000, name: "Untamed", colour: "#60a5fa", icon: ICONS.untamed },
    { min: 130000, name: "Feral", colour: "#c084fc", icon: ICONS.feral },
    { min: 200000, name: "Ravenous", colour: "#fb923c", icon: ICONS.ravenous },
    { min: 300000, name: "Relentless", colour: "#ef4444", icon: ICONS.relentless },
    { min: 500000, name: "Alpha", colour: "#f5c542", icon: ICONS.alpha },
    { min: 1000000, name: "Apex Predator", colour: "#ff5c86", icon: ICONS.apex },
  ];

  /** Points for one achievement, by the share of players who have it. */
  function points(percent) {
    if (percent == null || !Number.isFinite(percent)) return SCORE.unknown;
    const share = Math.min(100, Math.max(SCORE.rarest, percent));
    return Math.round(SCORE.base + SCORE.perTenfold * Math.log10(100 / share));
  }

  /** One game's achievements → { earned, possible, bonus, total, perfect }. */
  function game(achievements = []) {
    let earned = 0;
    let possible = 0;
    let unlocked = 0;
    for (const item of achievements) {
      const value = points(item.percent);
      possible += value;
      if (item.achieved) {
        earned += value;
        unlocked++;
      }
    }
    const perfect = achievements.length > 0 && unlocked === achievements.length;
    const bonus = perfect ? Math.round(earned * SCORE.perfectBonus) : 0;
    return { earned, possible, bonus, total: earned + bonus, perfect };
  }

  /** The rank for a total, the next one (null at the top) and how far along to it, 0–1. */
  function rank(total) {
    let index = 0;
    while (index + 1 < RANKS.length && total >= RANKS[index + 1].min) index++;
    const current = RANKS[index];
    const next = RANKS[index + 1] ?? null;
    const progress = next ? (total - current.min) / (next.min - current.min) : 1;
    return { ...current, next, progress };
  }

  window.cheevio.score = { SCORE, RANKS, points, game, rank };
})();
