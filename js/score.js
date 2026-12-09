/* Cheevio: score.js
   The Hunt Score: Cheevio's own number for how much a player has hunted, from how many achievements
   they have and how rare each one is, with a bonus for finishing games.

     Points for one achievement   10 if everyone has it, plus 20 for every ten times rarer:
                                  50% → 16, 10% → 30, 1% → 50, 0.1% or rarer → 70 (the most).
                                  Rarity unknown → 10.
     Perfect bonus                every achievement of a game unlocked: that game's points +25%.

   The scale is logarithmic so a single freak achievement (0.01% in a game nobody plays) can't
   outweigh years of hunting, and capped at 0.1% for the same reason. Every number is in SCORE
   below. */

(() => {
  "use strict";

  const SCORE = {
    base: 10,            // points for an achievement everyone has
    perTenfold: 20,      // more points for each ten times rarer
    rarest: 0.1,         // % from which an achievement counts as rare as it gets
    unknown: 10,         // points when Steam gives no rarity
    perfectBonus: 0.25,  // share added to a perfect game's points
  };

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

  window.cheevio.score = { SCORE, points, game };
})();
