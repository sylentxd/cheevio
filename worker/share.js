/* Cheevio: share.js — links that show who they're about when pasted in a chat (GET /s, see cheevio.js).

   The site is one page for everyone (GitHub Pages), so a chat that looks at ?u=… always finds the same general
   preview. A shared link goes through here instead: a tiny page with that person's name, numbers and Steam photo for
   the chat to read, which sends people straight on to the same address on the site. The same page for everyone: no
   guessing who's a chat and who's a person. Only what Cheevio has kept already: Steam is never asked. */

const SITE = "https://cheevio.sylent.eu/";
const PICTURE = `${SITE}assets/social/og-image.png`;
const GENERAL = { title: "Cheevio | Achievement hunting, on your own terms.",
  text: "Your Steam achievements, your Hunt Score and the scoreboards. Free, no ads, no sign-in." };
// The site's own parts of an address that a shared link may carry, and nothing else (js/app.js: shareLink).
const CARRIED = ["u", "p", "app", "ach", "wrapped", "vs", "invite"];
const PART_MAX = 200;   // characters

const escape = (text) => String(text).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const count = (n, one, many) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

/** Where a shared link goes: always the site itself, with only the parts it knows. */
export function shareTarget(params) {
  const kept = new URLSearchParams();
  for (const key of CARRIED) if (params.has(key)) kept.set(key, params.get(key).slice(0, PART_MAX));
  return kept.size ? `${SITE}?${kept}` : SITE;
}

/** The preview's words and picture. `who`: { name, avatar?, totals? }, or null for the general one. */
export function sharePreview(who, invited = false) {
  if (!who?.name) return { ...GENERAL, picture: PICTURE, big: true };
  const { achievements = 0, perfect = 0, completion = null } = who.totals ?? {};
  const numbers = achievements ? [count(achievements, "achievement", "achievements"), count(perfect, "perfect game", "perfect games"),
    ...(completion === null ? [] : [`${Math.floor(completion)}% average completion`])].join(" · ") : "";
  const photo = /^https:\/\/[\w.-]+\/[\w./-]+$/.test(who.avatar ?? "") ? who.avatar : "";
  return { title: invited ? `${who.name} invited you to Cheevio` : `${who.name} on Cheevio`,
    text: numbers || GENERAL.text, picture: photo || PICTURE, big: !photo };
}

/** The page itself. `address`: the shared link's own (some chats look there again, so not the site's). */
export function sharePage(target, address, { title, text, picture, big }) {
  const tag = (kind, name, content) => `<meta ${kind}="${name}" content="${escape(content)}">`;
  const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8">
<title>${escape(title)}</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<meta name="theme-color" content="#aa0030">
${tag("name", "description", text)}
${tag("property", "og:type", "website")}
${tag("property", "og:site_name", "Cheevio")}
${tag("property", "og:title", title)}
${tag("property", "og:description", text)}
${tag("property", "og:url", address)}
${tag("property", "og:image", picture)}
${tag("name", "twitter:card", big ? "summary_large_image" : "summary")}
<meta http-equiv="refresh" content="0;url=${escape(target)}">
<style>body{background:#070708;color:#ddd;font:16px system-ui,sans-serif;padding:2rem}a{color:#ff5c86}</style>
</head><body><p>Opening Cheevio… <a href="${escape(target)}">Open it here</a> if nothing happens.</p></body></html>`;
  return new Response(html, { headers: {
    "Content-Type": "text/html; charset=utf-8", "Cache-Control": "public, max-age=300", "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  } });
}
