/* Cheevio: score.js
   The Hunt Score: Cheevio's own number for how much a player has hunted, from how many achievements
   they have and how rare each one is, with a bonus for finishing games.

     Points for one achievement   10 if everyone has it, plus 20 for every ten times rarer:
                                  50% → 16, 10% → 30, 1% → 50, 0.1% or rarer → 70 (the most).
                                  Rarity unknown → 10.
     Perfect bonus                every achievement of a game unlocked: that game's points +25%.
     Icon                         three claw marks, then the rank's place on the ladder as a Roman
                                  numeral: I for Prey, XXX for Extinction.
     Rank                         the total, named (from hunted to hunter): Prey, Wanderer, Stray,
                                  Outcast, Scavenger, Lurker, Prowler, Tracker, Hunter, Feral, Primal,
                                  Savage, Merciless, Bloodthirsty, Bloodsoaked, Devourer, Relentless,
                                  Ruthless, Vicious, Alpha, Ascendant, Apex Predator, Tyrant, Behemoth,
                                  Titan, Colossus, Chimera, Abyssal, Eternal, Extinction.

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

  /** From `min` points up: the rank's name, colour and a line about it. From hunted to hunter. */
  const RANKS = [
    { min: 0, name: "Prey", colour: "#8a8a8a", text: "Your first achievements. The whole hunt is ahead of you." },
    { min: 1000, name: "Wanderer", colour: "#a8a29e", text: "Drifting between games, unlocking what comes easy." },
    { min: 2500, name: "Stray", colour: "#94a3b8", text: "A few unlocks here and there, no target yet." },
    { min: 5000, name: "Outcast", colour: "#b08d7a", text: "Hunting alone, off the beaten path." },
    { min: 7500, name: "Scavenger", colour: "#c49a6c", text: "Grabbing the easy achievements everyone has." },
    { min: 10000, name: "Lurker", colour: "#a3b18a", text: "Eyeing the rare ones, waiting for your chance." },
    { min: 12500, name: "Prowler", colour: "#7dd3a8", text: "Combing your library for anything left to unlock." },
    { min: 17500, name: "Tracker", colour: "#4cd964", text: "Following guides to the achievements you missed." },
    { min: 25000, name: "Hunter", colour: "#2dd4bf", text: "Your first perfect games are in the bag." },
    { min: 50000, name: "Feral", colour: "#60a5fa", text: "One more achievement, then bed. Maybe." },
    { min: 75000, name: "Primal", colour: "#818cf8", text: "Chasing 100% on pure instinct." },
    { min: 100000, name: "Savage", colour: "#c084fc", text: "No grind is too long for you." },
    { min: 150000, name: "Merciless", colour: "#f472b6", text: "Not even missables get away." },
    { min: 200000, name: "Bloodthirsty", colour: "#f87171", text: "Every unlock leaves you wanting more." },
    { min: 250000, name: "Bloodsoaked", colour: "#dc2626", text: "Your library is red with perfect games." },
    { min: 300000, name: "Devourer", colour: "#fb923c", text: "You finish the games others abandon." },
    { min: 350000, name: "Relentless", colour: "#ef4444", text: "Grinding through what others call impossible." },
    { min: 400000, name: "Ruthless", colour: "#cbd5e1", text: "Every missable planned, every run mapped out." },
    { min: 450000, name: "Vicious", colour: "#a3e635", text: "Other hunters check your profile for tips." },
    { min: 500000, name: "Alpha", colour: "#f5c542", text: "The pack follows your lead." },
    { min: 750000, name: "Ascendant", colour: "#38bdf8", text: "Climbing past almost every hunter on the board." },
    { min: 1000000, name: "Apex Predator", colour: "#ff5c86", text: "Few hunters hold more rare achievements than you." },
    { min: 1500000, name: "Tyrant", colour: "#a78bfa", text: "The scoreboard is yours to rule." },
    { min: 2000000, name: "Behemoth", colour: "#22d3ee", text: "A library too big for anyone else to clear." },
    { min: 2750000, name: "Titan", colour: "#d6a35c", text: "Thousands of achievements, and still hunting." },
    { min: 3750000, name: "Colossus", colour: "#a5b4fc", text: "Your perfect games tower over everyone's." },
    { min: 5000000, name: "Chimera", colour: "#e879f9", text: "Part hunter, part legend." },
    { min: 6500000, name: "Abyssal", colour: "#4f7cff", text: "Down where the 0.1% achievements live." },
    { min: 8000000, name: "Eternal", colour: "#fde68a", text: "Your hunt lives on in every achievement list." },
    { min: 10000000, name: "Extinction", colour: "#f8fafc", text: "Nothing left to unlock." },
  ];

  // Each rank's icon: three claw marks in its colour, and its place on the ladder as a Roman numeral
  // next to them, I for Prey to XXX for Extinction.
  const CLAW = "M5.2 .5C4.3 4.6 2.9 9.2.9 13.7c-.1.3.3.5.5.2C4 10 5.8 5.6 7 1.1c.2-.7-1.6-1.1-1.8-.6z";
  const CLAWS = `<svg viewBox="0 0 17.2 14.5" width="17.2" height="14.5" aria-hidden="true" fill="currentColor">`
    + [0, 5, 10].map((x) => `<path transform="translate(${x} 0)" d="${CLAW}"/>`).join("") + "</svg>";
  /** 1 → "I", 30 → "XXX". */
  function roman(number) {
    let out = "";
    for (const [value, letters] of [[10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"]]) {
      while (number >= value) { out += letters; number -= value; }
    }
    return out;
  }
  RANKS.forEach((rank, index) => {
    rank.icon = CLAWS;
    rank.numeral = roman(index + 1);
  });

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
