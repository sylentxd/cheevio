/* Cheevio: link.js (for 404.html only)
   A personal link, cheevio.sylent.eu/<code>: the VIPs' and the owner's (see "Anti-abuse" in
   worker/cheevio.js). GitHub Pages has no file there, so it shows 404.html, which runs this: a path
   that looks like a code goes on to the home page as ?vip=<code>, where js/api.js remembers it and
   takes it out of the address. Whether the code is real only the helper knows; the page then says.
   Nothing secret is in here: the codes are the Worker's secrets. */

(() => {
  "use strict";
  const code = location.pathname.replace(/^\/+|\/+$/g, "");
  // Codes are letters, digits, "-" and "_", at least 12 long (a mistyped page name is not one).
  if (/^[A-Za-z0-9_-]{12,100}$/.test(code)) location.replace(`/?vip=${encodeURIComponent(code)}`);
})();
