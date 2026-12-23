/* Cheevio: flame.js
   The flame from the logo with a face, for pages with nothing to show (js/app.js: makeEmpty) and for 404.html.
   flame("look" | "awake" | "sleep" | "shy" | "lost"): its SVG (`extra`: more of our own SVG on it, like a hat). How it moves: css/flame.css. */

(() => {
  "use strict";
  const BODY = "M3084 22.6A265.6 265.6 0 0 0 3349.6 -243C3349.6 -390 3250 -450 3200 -560C3180 -610 3190 -660 3215 -700C3110 -680 3020 -600 3000 -500C2970 -540 2960 -580 2975 -620C2880 -560 2818.4 -440 2818.4 -243A265.6 265.6 0 0 0 3084 22.6Z";
  const eyes = '<g class="fl-eyes"><ellipse cx="3036" cy="-250" rx="21" ry="31"/><ellipse cx="3132" cy="-250" rx="21" ry="31"/></g>';
  const FACES = {
    look: `${eyes}<path class="fl-line" d="M3064 -180q20 12 40 0"/><g class="fl-glass"><circle cx="3270" cy="-90" r="72"/><path d="M3322 -38l70 70"/></g>`,
    awake: `${eyes}<path class="fl-line" d="M3064 -180q20 12 40 0"/>`,
    sleep: `<path class="fl-line" d="M3012 -245q24 24 48 0M3108 -245q24 24 48 0M3070 -180q14 12 28 0"/><g class="fl-zzz"><text x="3330" y="-470">z</text><text x="3390" y="-560">z</text><text x="3460" y="-660">z</text></g>`,
    shy: `<path class="fl-line" d="M3016 -262l40 18-40 18M3152 -262l-40 18 40 18"/><circle class="fl-blush" cx="3006" cy="-196" r="17"/><circle class="fl-blush" cx="3162" cy="-196" r="17"/><path class="fl-line" d="M3066 -172q9 -12 18 0t18 0"/>`,
    lost: `<path class="fl-line" d="M3016 -272l40 40M3056 -272l-40 40"/><circle class="fl-dot" cx="3132" cy="-252" r="26"/><path class="fl-line" d="M3060 -176q24 -20 48 0"/>`,
  };
  const flame = (face, extra = "") => `<svg class="flame flame--${face}" viewBox="2700 -760 790 830" aria-hidden="true"><ellipse class="fl-shade" cx="3084" cy="40" rx="190" ry="20"/><g class="fl-body"><path d="${BODY}" fill="#aa0030"/><circle cx="3084" cy="-243" r="150" fill="#0a0406"/>${FACES[face]}${extra}</g></svg>`;

  (window.cheevio ??= {}).flame = flame;   // (404.html has no js/util.js)
})();
