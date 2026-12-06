/* Cheevio: to-top.js (the same as Dealium's)
   A round "↑" button at the bottom right, shown once the page has been scrolled well down
   (one and a half screens). It scrolls back to the top and moves keyboard focus there too, so the
   next Tab starts from the top of the page instead of where the button was. */

(() => {
  "use strict";
  const { make } = window.cheevio;

  const button = make("button", "to-top");
  button.type = "button";
  button.title = "Back to top";
  button.setAttribute("aria-label", "Back to top");
  button.innerHTML =
    '<svg viewBox="0 0 16 16" width="24" height="24" aria-hidden="true" fill="none" stroke="currentColor" ' +
    'stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M8 13V3M3.5 7.5 8 3l4.5 4.5"/></svg>';
  button.hidden = true;
  button.addEventListener("click", () => {
    const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: 0, behavior: smooth ? "smooth" : "auto" });
    // Focus the first thing on the page, without a second jump.
    const first = document.querySelector("a[href], button:not([hidden]), select, input");
    if (first && first !== button) first.focus({ preventScroll: true });
  });
  document.body.appendChild(button);

  let ticking = false;
  const update = () => {
    ticking = false;
    button.hidden = window.scrollY < window.innerHeight * 1.5;
  };
  window.addEventListener("scroll", () => {
    if (!ticking) { ticking = true; requestAnimationFrame(update); }
  }, { passive: true });
  update();
})();
