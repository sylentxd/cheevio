/* Cheevio: util.js
   Small shared tools: building elements, safe links, remembering things, and formatting numbers,
   percents, dates and play time. Every other script reads them from window.cheevio. */

window.cheevio = {};

(() => {
  "use strict";

  /** Create an element: make("span", "game-name", "Portal 2"). */
  function make(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text != null && text !== "") element.textContent = text;
    return element;
  }

  /** Only web addresses are used as links or images; anything else becomes "#". */
  function safeUrl(href) {
    try {
      const url = new URL(href, location.href);
      // (By protocol, never by origin alone: opened from a file, every origin is "null", javascript: ones too.)
      if (["https:", "http:"].includes(url.protocol)) return url.href;
      return url.protocol === "blob:" && location.origin !== "null" && url.origin === location.origin ? url.href : "#";
    } catch {
      return "#";
    }
  }

  /** A link that opens in a new tab. */
  function makeLink(className, href, text) {
    const link = make("a", className, text);
    link.href = safeUrl(href);
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    return link;
  }

  /** A link inside Cheevio (?u=…&app=…): the page handles it without reloading. */
  function makeNavLink(className, params) {
    const link = make("a", className);
    link.href = `?${new URLSearchParams(params)}`;
    link.dataset.nav = "";
    return link;
  }

  /** An image that fades in once loaded and leaves an empty box when it fails. */
  function makeImage(className, src, alt = "") {
    const image = make("img", className);
    image.alt = alt;
    image.loading = "lazy";
    image.decoding = "async";
    if (src) image.src = safeUrl(src);
    image.addEventListener("error", () => image.classList.add("is-broken"), { once: true });
    return image;
  }

  /** Remember small things (last profile, list settings) in this browser. */
  const memory = {
    get(key, fallback = null) {
      try {
        const value = localStorage.getItem(key);
        return value == null ? fallback : JSON.parse(value);
      } catch {
        return fallback;
      }
    },
    set(key, value) {
      try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage unavailable: fine */ }
    },
    remove(key) {
      try { localStorage.removeItem(key); } catch { /* fine */ }
    },
  };

  const numberFormat = new Intl.NumberFormat("en-US");
  const dateFormat = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", year: "numeric" });
  // The clock picked in Settings: 12 or 24 hours (undefined: as the device has it).
  const clock = () => ({ hour: "numeric", minute: "2-digit", hourCycle: { 12: "h12", 24: "h23" }[memory.get("cheevio.clock")] });
  const relative = new Intl.RelativeTimeFormat("en", { numeric: "auto" });

  const format = {
    /** 12345 → "12,345". */
    number: (n) => numberFormat.format(n),

    /** A share of players: "34%", "2.1%", "<0.1%". */
    percent(value) {
      if (value == null || !Number.isFinite(value)) return "–";
      if (value > 0 && value < 0.1) return "<0.1%";
      return `${value >= 10 ? Math.round(value) : value.toFixed(1)}%`;
    },

    /** Completion: "100%", "87%", "0.5%". */
    completion(value) {
      if (value >= 100) return "100%";
      if (value > 0 && value < 1) return `${value.toFixed(1)}%`;
      return `${Math.floor(value)}%`;
    },

    /** Unix seconds → "4 Dec 2026"; "" when unknown. */
    date: (seconds) => (seconds > 0 ? dateFormat.format(new Date(seconds * 1000)) : ""),

    /** Unix seconds → "Dec 16, 2026, 7:47 PM" (the same style as date, with the time: for tooltips); "" when unknown. */
    dateTime: (seconds) => (seconds > 0 ? new Date(seconds * 1000).toLocaleString(undefined, { day: "numeric", month: "short", year: "numeric", ...clock() }) : ""),

    /** A Date → "7:47 PM" or "19:47". */
    time: (date) => date.toLocaleTimeString(undefined, clock()),

    /** Unix seconds → "now", "5m", "2h", "14d" (the Chats and Notifications windows). */
    since(seconds) {
      const m = Math.max(0, Math.round(Date.now() / 60000 - seconds / 60));
      return m < 1 ? "now" : m < 60 ? `${m}m` : m < 1440 ? `${Math.round(m / 60)}h` : `${Math.round(m / 1440)}d`;
    },

    /** Unix seconds → "3 days ago", "2 years ago". */
    ago(seconds) {
      if (!(seconds > 0)) return "";
      const diff = seconds - Date.now() / 1000;
      const steps = [[60, "second"], [60, "minute"], [24, "hour"], [7, "day"], [4.345, "week"], [12, "month"], [Infinity, "year"]];
      let value = diff;
      for (const [size, unit] of steps) {
        // (Rounded first: 59.6 seconds is "1 minute ago", not "60 seconds ago".)
        if (Math.abs(Math.round(value)) < size) return relative.format(Math.round(value), unit);
        value /= size;
      }
      return "";
    },

    /** Minutes of play per achievement → "25 min", "1.5 h", "12 h". */
    perAchievement(minutes) {
      if (!(minutes > 0)) return "";
      if (minutes < 1) return "<1 min";
      if (minutes < 60) return `${Math.round(minutes)} min`;
      const hours = minutes / 60;
      return `${hours < 10 ? hours.toFixed(1).replace(/\.0$/, "") : numberFormat.format(Math.round(hours))} h`;
    },

    /** Minutes played → "1,234 h", "45 min". */
    playtime(minutes) {
      if (!(minutes > 0)) return "";
      if (minutes < 60) return `${minutes} min`;
      return `${numberFormat.format(Math.round(minutes / 60))} h`;
    },
  };

  /**
   * How rare an achievement is, by the share of players who have it, like loot in a game:
   * 1% or rarer legendary, 5% or rarer epic, 10% or rarer rare, 25% or rarer uncommon, the rest common. (A
   * share right on a line counts for the rarer tier: the Hunt Score page's "1%" column is legendary, as here.)
   */
  const RARITIES = [
    { max: 1, id: "legendary", label: "Legendary" },
    { max: 5, id: "epic", label: "Epic" },
    { max: 10, id: "rare", label: "Rare" },
    { max: 25, id: "uncommon", label: "Uncommon" },
    { max: Infinity, id: "common", label: "Common" },
  ];
  const rarity = (percent) =>
    percent == null || !Number.isFinite(percent) ? null : RARITIES.find((tier) => percent <= tier.max);

  /** Steam's store header picture for a game. */
  const headerImage = (appid) =>
    `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${appid}/header.jpg`;

  /**
   * `data` with invisible control characters taken out of all its text. Steam's names sometimes
   * carry one (a Witcher 3 achievement ends in U+0085), which fonts draw as a box.
   * Tabs and line breaks stay.
   */
  const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/g;
  function printable(data) {
    if (typeof data === "string") return data.replace(CONTROL, "");
    if (Array.isArray(data)) return data.map(printable);
    if (data && typeof data === "object") {
      for (const key of Object.keys(data)) data[key] = printable(data[key]);
    }
    return data;
  }

  Object.assign(window.cheevio, {
    make, safeUrl, makeLink, makeNavLink, makeImage, memory, format, RARITIES, rarity, headerImage, printable,
  });
})();
