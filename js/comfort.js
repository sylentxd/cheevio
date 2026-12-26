/* Cheevio: comfort.js
   Two switches from Settings, on before anything is drawn (in the head, before every other script):
   "Less movement" (cheevio.calm): the page as for someone whose device asks for reduced motion. The stylesheets' own
   rules for that are switched on, and window.matchMedia says so to the scripts.
   "Colorblind mode" (cheevio.colorblind): a class on <html>, the rest is css/comfort.css. */

(() => {
  "use strict";
  const root = document.documentElement;
  const isOn = (key) => { try { return JSON.parse(localStorage.getItem(key)) === "on"; } catch { return false; } };
  const QUERY = "(prefers-reduced-motion: reduce)", real = window.matchMedia.bind(window);
  let calm = false;

  window.matchMedia = (query) => {
    const list = real(query);
    if (query !== QUERY) return list;
    return new Proxy(list, {
      get(target, key) {
        if (key === "matches") return calm || target.matches;
        const value = target[key];
        return typeof value === "function" ? value.bind(target) : value;
      },
      set(target, key, value) { target[key] = value; return true; },
    });
  };

  const before = new Map();   // a media rule → its condition as written
  function eachRule(rules) {
    for (const rule of rules) {
      if (rule.media) {
        if (!before.has(rule)) before.set(rule, rule.media.mediaText);
        const text = before.get(rule);
        if (/prefers-reduced-motion/.test(text)) {
          rule.media.mediaText = calm ? text.replace(/\(prefers-reduced-motion:\s*reduce\)/g, "(min-width: 0px)").replace(/\(prefers-reduced-motion:\s*no-preference\)/g, "(max-width: 0px)") : text;
        }
      }
      if (rule.cssRules?.length) eachRule(rule.cssRules);
    }
  }
  function apply() {
    root.classList.toggle("colorblind", isOn("cheevio.colorblind"));
    const now = isOn("cheevio.calm");
    if (now === calm) return;
    calm = now;
    root.classList.toggle("calm", calm);
    for (const sheet of document.styleSheets) {
      try { eachRule(sheet.cssRules); } catch { /* another site's stylesheet (the font's): nothing in it moves */ }
    }
  }
  window.cheevioComfort = { apply };
  apply();
})();
