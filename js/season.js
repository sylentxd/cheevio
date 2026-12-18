/* Cheevio: season.js (the same as Dealium's)
   Turns on the christmas background and the lights on the top bar (css/christmas.css) from 1 December to 6 January,
   by giving <html> the "christmas" class. Loaded in <head> so the snow is there from
   the first paint. */

(() => {
  "use strict";

  const now = new Date();
  const month = now.getMonth();  // 0 = January, 11 = December
  const day = now.getDate();
  const isChristmas = month === 11 || (month === 0 && day <= 6);

  if (isChristmas) document.documentElement.classList.add("christmas");
})();
