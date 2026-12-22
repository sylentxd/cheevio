/*
  What goes wrong on the server, for the owner's page (?admin=problems): trouble() in place of console.error (which it
  still does) keeps it in this copy's memory, the same problem once with a count, and flushTroubles() hands it to the
  accounts' database (social.js: noteProblems) after a request. Steam IDs, addresses and keys never go in.
*/

const FLUSH_GAP_MS = 5000;   // at most this often from one copy of the Worker (an outage makes many of the same)
const KEPT_MAX = 50;         // different problems kept in memory between two flushes
const waiting = new Map();   // the problem's own key → { key, what, text, first, last, count }
let flushedAt = 0;

/** Without what could tell who it was about, or a secret. */
const clean = (text) => String(text).replace(/\b[a-z]+:\/\/[^\s"']+/gi, (link) => link.split("?")[0])
  .replace(/\b(key|token|session|code|password)=[^\s&"']+/gi, "$1=…")
  .replace(/\b7656\d{13}\b/g, "(a player)").replace(/\b\d{1,3}(?:\.\d{1,3}){3}\b/g, "(an address)")
  .replace(/\b[0-9a-f]{0,4}(?::[0-9a-f]{0,4}){3,7}(?:\/\d+)?(?![\w:])/gi, "(an address)").replace(/\s+/g, " ").trim();

/** Log a problem, and keep it for the owner. As console.error: "what:" first, then the error; or only the error. */
export function trouble(...parts) {
  console.error(...parts);
  try {
    const words = parts.map((part) => (part instanceof Error ? `${part.name === "Error" ? "" : `${part.name}: `}${part.message}`
      : part && typeof part === "object" ? JSON.stringify(part) : String(part)));
    let what = "Steam did not answer";   // (only an error: a whole request that failed, see fetch in cheevio.js)
    if (typeof parts[0] === "string" && parts[0].includes(":")) {
      what = parts[0].slice(0, parts[0].indexOf(":"));
      words[0] = parts[0].slice(what.length + 1);
    }
    what = clean(what).slice(0, 60);
    what = what.charAt(0).toUpperCase() + what.slice(1);
    const text = clean(words.join(" ")).slice(0, 240);
    const key = `${what}|${text.replace(/\d+/g, "#")}`;   // (the same but for a number, such as a game's: one problem)
    const now = Math.floor(Date.now() / 1000);
    const known = waiting.get(key);
    if (known) Object.assign(known, { text, last: now, count: known.count + 1 });
    else if (waiting.size < KEPT_MAX) waiting.set(key, { key, what, text, first: now, last: now, count: 1 });
  } catch { /* logged above all the same */ }
}

/** Hand what's kept to the accounts' database. Never throws, and says nothing of its own failing (that would go round). */
export async function flushTroubles(env, force = false) {
  if (!waiting.size || !env.ACCOUNTS || (!force && Date.now() - flushedAt < FLUSH_GAP_MS)) return;
  flushedAt = Date.now();
  const list = [...waiting.values()];
  waiting.clear();
  try { await env.ACCOUNTS.get(env.ACCOUNTS.idFromName("accounts")).noteProblems(list); } catch (error) { console.error("problems:", error); }
}
