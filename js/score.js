/* Cheevio: score.js
   The Hunt Score: Cheevio's own number for how much a player has hunted, from how many achievements
   they have and how rare each one is, with a bonus for finishing games.

     Points for one achievement   10 if everyone has it, plus 20 for every ten times rarer:
                                  50% → 16, 10% → 30, 1% → 50, 0.1% or rarer → 70 (the most).
                                  Rarity unknown → 10.
     Perfect bonus                every achievement of a game's main set unlocked: the main set's points +25%.
     Set bonus                    every achievement of an extra set (DLC, the developer's extras) unlocked:
                                  that set's points +25%. Each set on its own.
     (Retired achievements, "archived", are never needed for a bonus; unlocked ones keep their points.)
     worker/cheevio.js counts the same (gamePoints, weekGain): keep the two in step.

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
    perfectBonus: 0.25,  // share added to the main set's points once it's done (a perfect game)
    setBonus: 0.25,      // share added to an extra set's points once that set is done
  };

  /** Points for one achievement, by the share of players who have it. */
  function points(percent) {
    if (percent == null || !Number.isFinite(percent)) return SCORE.unknown;
    const share = Math.min(100, Math.max(SCORE.rarest, percent));
    return Math.round(SCORE.base + SCORE.perTenfold * Math.log10(100 / share));
  }

  /**
   * One game's achievements → { earned, possible, perfectBonus, setBonus, bonus (the two together), total, most }.
   * possible: every achievement's points, bonuses aside; most: the total with everything unlocked.
   */
  function game(achievements = []) {
    // (A game with only extra sets: all of it counts as the main one.)
    const hasMain = achievements.some((item) => !item.set && !item.archived);
    const sets = new Map();   // 0: the main set
    for (const item of achievements) {
      if (item.archived && !item.achieved) continue;   // can't be unlocked any more
      const id = hasMain ? item.set || 0 : 0;
      if (!sets.has(id)) sets.set(id, { earned: 0, possible: 0, needed: 0, left: 0 });
      const set = sets.get(id);
      const value = points(item.percent);
      set.possible += value;
      if (item.achieved) set.earned += value; else set.left++;
      if (!item.archived) set.needed++;
    }
    const sum = { earned: 0, possible: 0, perfectBonus: 0, setBonus: 0, most: 0 };
    for (const [id, set] of sets) {
      const share = id ? SCORE.setBonus : SCORE.perfectBonus;
      sum.earned += set.earned;
      sum.possible += set.possible;
      sum.most += set.possible + (set.needed ? Math.round(set.possible * share) : 0);
      if (set.needed && !set.left) sum[id ? "setBonus" : "perfectBonus"] += Math.round(set.earned * share);
    }
    const bonus = sum.perfectBonus + sum.setBonus;
    return { ...sum, bonus, total: sum.earned + bonus };
  }

  window.cheevio.score = { SCORE, points, game };
})();
