/* Cheevio: to-top.js
   A round "↑" button beside the page (at the bottom right on phones), shown once the page has been scrolled well
   down (one and a half screens), lifted above the footer bar when that's on screen. The ring around it fills with
   how far down the page you are. It scrolls back to the top and moves keyboard focus there too, so the next Tab
   starts from the top of the page instead of where the button was. */

(() => {
  "use strict";
  const { make } = window.cheevio;

  const button = make("button", "to-top");
  button.type = "button";
  button.title = "Back to top";
  button.setAttribute("aria-label", "Back to top");
  button.innerHTML =
    '<svg class="to-top-ring" viewBox="0 0 52 52" aria-hidden="true" fill="none" stroke-width="3">' +
    '<defs><linearGradient id="to-top-red" x2="1" y2="1"><stop stop-color="#ff5c86"/><stop offset="1" stop-color="#c2003a"/></linearGradient></defs>' +
    '<circle cx="26" cy="26" r="24" stroke="#2b2b2b"/>' +
    '<circle cx="26" cy="26" r="24" pathLength="100" stroke="url(#to-top-red)" stroke-linecap="round"/></svg>' +
    '<svg class="to-top-arrow" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" ' +
    'stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 13V3M3.5 7.5 8 3l4.5 4.5"/></svg>';
  const ring = button.querySelector("[pathLength]");
  button.hidden = true;
  button.addEventListener("click", () => {
    window.dispatchEvent(new Event("cheevio:to-top"));   // (counted by js/app.js: the You Bored? cheevo)
    const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: 0, behavior: smooth ? "smooth" : "auto" });
    // Focus the first thing on the page that can really take it (not one in a closed menu or a hidden
    // box, which would leave focus on this button as it hides), without a second jump.
    const first = [...document.querySelectorAll("a[href], button, select, input, textarea, [tabindex]")]
      .find((element) => element !== button && !element.disabled && element.tabIndex >= 0
        && (element.checkVisibility ? element.checkVisibility({ visibilityProperty: true }) : element.getClientRects().length > 0));
    if (first) first.focus({ preventScroll: true });
    else button.blur();
  });
  document.body.appendChild(button);

  // Near the bottom, the footer bar (and its "Report an issue" button) would sit under the button:
  // then it rises to stay GAP above the footer, and goes back down as the footer leaves the screen.
  const GAP = 12;
  const footer = document.querySelector(".site-footer");

  let ticking = false;
  const update = () => {
    ticking = false;
    button.hidden = window.scrollY < window.innerHeight * 1.5;
    if (button.hidden) return;
    const read = window.scrollY / (document.documentElement.scrollHeight - window.innerHeight);
    ring.setAttribute("stroke-dasharray", `${Math.min(100, 100 * read)} 100`);
    if (!footer) return;
    const bottom = parseFloat(getComputedStyle(button).bottom) || 0;
    const lift = Math.max(0, window.innerHeight - bottom - (footer.getBoundingClientRect().top - GAP));
    button.style.translate = lift ? `0 ${-Math.round(lift)}px` : "";
  };
  const schedule = () => {
    if (!ticking) { ticking = true; requestAnimationFrame(update); }
  };
  window.addEventListener("scroll", schedule, { passive: true });
  window.addEventListener("resize", schedule);
  // The page also grows and shrinks without a scroll (a profile loading, another page opened): the footer
  // can move under the button then too.
  if (window.ResizeObserver) new ResizeObserver(schedule).observe(document.body);
  update();
})();
