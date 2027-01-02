/* Cheevio: feat-ids.js
   Every one of Cheevio's own cheevos (js/app.js: SITE_ACHIEVEMENTS), by id: the helper keeps no other.
   A cheevo added to the site must be added here too, or accounts can't keep it, nor its rarity count.
   The command that lists the site's ids is in the comment over SITE_ACHIEVEMENTS in js/app.js. */

export const FEAT_IDS = new Set([
  "first-hunt", "know-thyself", "collector", "collector-2", "collector-3", "rival", "lurker", "look-back",
  "explorer", "regular", "show-off", "night-owl", "spoiler", "among-friends", "curious", "grinder", "nice",
  "cookie-clicker", "among-the-best", "very-best", "home-alone", "group-activity", "credits", "meow", "you-bored", "ball-knower",
  "tanker", "best-user", "carl", "perfectionist", "perfectionist-2", "full-stack", "perfectionist-3", "needle",
  "addict", "fresh-unlock", "weekend-warrior", "on-fire", "grand-collector", "champion", "podium", "one-of-us",
  "together", "scholar", "fine-print", "detective", "speedrunner", "not-quite-my-tempo", "picking-favorites", "patience", "self-love",
  "redacted", "lost", "gta", "say-my-name", "thats-what-she-said", "north-remembers", "patrick-jane",
  "saving-people", "carry-on", "dark-passenger", "blood-slides", "surprise", "bay-harbor", "one-who-knocks",
  "better-call-saul", "pure", "tread-lightly", "blake", "desire", "devils-hour", "mayhem-vote", "samcro",
  "business-card", "videotapes", "paul-allen", "ithaca", "touch-grass", "weekend-off", "quality-time", "necromancer",
  "pile-of-shame", "window-shopper", "valve-time", "new-game-plus", "pixel-perfect", "early-bird", "instant-classic",
  "birthday-gift", "second-opinion", "echo", "pong", "morning-coffee", "night-vision", "quick-draw", "gravity",
  "free-spirit", "castaway", "butterfly-effect", "offline-mode", "glass-half-full", "im-back-baby", "friday-hunter",
  "matchmaker", "underdog", "tourist", "dethroned", "speedy-delivery", "ghost-town", "friday-13", "hello-there",
  "is-anyone-there", "imposter", "day-one", "time-traveller", "amaze", "fist-my-bump", "one-batch", "frank-castle",
  "patient-zero", "flowers", "coral", "eeny-meeny", "rock-and-stone", "place-of-power", "preem-choom", "samurai",
  "coin", "netrunner", "friend-of-a-friend", "thank-you", "shelby", "mentalist", "wishful-thinking", "ho-ho-ho",
  "new-year", "early-adopter", "anniversary", "over-9000", "long-haul", "so-close", "globetrotter", "baby-steps",
  "achievement-diet", "snowball", "speedrun", "balanced-diet", "night-shift", "fight-club", "jack-of-all-trades",
  "jack-of-all-trades-2", "jack-of-all-trades-3", "commitment-issues", "tutorial-expert", "alpha-omega",
  "sequel-hunter", "mastered-remaster", "deja-vu", "all-year-round", "combo-breaker", "library-card",
  "main-character", "two-weeks-notice", "free-trial", "loyal", "sixty-six-days", "press-f", "precious", "fellowship",
  "high-noon", "great-sportsmanship", "those-who-come-after", "not-entertained", "this-is-the-way",
  "float-down-here", "speed-freak", "one-more-run", "shift-tab", "nemesis", "far-lands", "kindred-spirits",
  "great-minds", "generation-gap", "summer-sale", "squad-goals", "nice-try", "blind", "insomniac",
  "keyboard-warrior", "group-effort", "absolute-cinema", "photographic-memory", "trusted-dealer", "patient-gamer",
  "short-king", "simulation-theory", "bundle-victim", "big-spender", "biome-hopper", "old-faithful", "second-chance",
  "the-purge", "full-house", "psychosis", "prime-asset", "five-nights", "aura-farming", "for-the-plot",
  "franchise-fan", "moving-target", "companionship", "witness-protection", "rebrand", "three-am-thoughts", "wheel-of-fortune", "spin-doctor", "fate-accepted", "gambler", "iron-will", "window-shopping", "peer-pressure", "blind-date", "last-mile", "dj", "dear-hunter", "pen-pals", "good-sport", "first-gg", "thx-u2",
  "conversation-starter", "ghost-mode", "caught-you", "doomscroller", "i-got-you", "player-2", "better-together",
  "identity-crisis", "top-5", "left-on-read", "emoji-movie", "full-set", "alt-f4", "snake", "tails", "peaceful-life",
  "five-more-minutes", "half-a-day", "nice-run", "welcome-back", "one-more-turn", "triple-digits", "honest-work",
  "year-of-my-life", "wrong-button", "no-thoughts", "hunted",
  "new-phone", "its-really-me", "fan-mail", "trophy-cabinet", "just-right", "set-complete",
  "you-spin-me-round",
  "wink-wink", "rise-and-shine", "handle-with-care", "old-flame", "slow-burn",
  "fus-ro-dah", "under-pressure", "lights-out", "extinguished", "fireborn",
  "zero-to-hero", "hall-of-fame", "mixed-feelings", "next-door", "overkill", "return-address", "dont-press",
  "deal-hunter",
  "second-screen", "sync-or-swim", "target-acquired", "called-it", "silent-night",
  "dear-diary", "do-not-disturb", "shiny-hunter", "full-spectrum",
  "overtime", "right-click", "paper-trail", "leet", "plus-one", "ice-breaker", "inner-circle", "neighbourly", "welcome-wagon", "recruiter", "cheerleader", "high-five",
  "first-try", "eagle-eye", "higher-ground", "s-tier", "hot-take", "dust-collector", "eighty-eight", "youve-got-mail", "half-evil",
  "you-there", "group-chat", "avengers-assemble", "its-a-date", "show-and-tell", "long-time-no-see", "one-letter",
]);

// The level's milestone cheevos (js/app.js: LEVEL_MILESTONES — keep the two in step): 5, 10, 25, 50, 75,
// 100, then every 25 up to 500. Generated, like on the site.
for (const n of [5, 10, 25, 50, 75, 100]) FEAT_IDS.add(`level-${n}`);
for (let n = 125; n <= 500; n += 25) FEAT_IDS.add(`level-${n}`);
