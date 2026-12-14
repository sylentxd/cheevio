/* Cheevio: passwords.js
   Passwords for Cheevio accounts (accounts.js), next to passkeys. Hashed here, in the Worker (many at
   once, and none of it in the one Accounts Durable Object, which only ever sees and keeps the hash):

     hash = HMAC-SHA256(PASSWORD_PEPPER, PBKDF2-SHA256(password, salt, 100,000 rounds))

   - PBKDF2-SHA256 at 100,000 rounds: the most Cloudflare's WebCrypto allows. A random 16-byte salt per
     password, so two people with the same password have different hashes.
   - The pepper: a Worker secret (npx wrangler secret put PASSWORD_PEPPER), never in the database. A copy
     of the database alone can't be used to guess passwords. It must never change: every password hash
     depends on it (a lost pepper: everyone signs in with a passkey or their recovery code, and sets a
     new password). The stored form names its version ("v1"), so a new pepper could be brought in later.
   - The password is NFKC-normalised first (the same password typed on any keyboard hashes the same).
   - New passwords: at least PASSWORD_MIN characters with at least one number, not
     containing the account's name, and not in Have I Been Pwned's list of leaked passwords. That check
     sends only the first 5 characters of the password's SHA-1 (k-anonymity), never the password; when it
     can't be reached, the password is allowed (its other checks still hold).
   Stored as "pbkdf2-sha256$v1$100000$<salt, base64url>$<hash, base64url>". */

export const PASSWORD_MIN = 6;
export const PASSWORD_MAX = 128;
const ROUNDS = 100000;
const PEPPER_VERSION = "v1";

const utf8 = (text) => new TextEncoder().encode(text);
const b64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64 = (text) => {
  const plain = String(text).replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(plain + "===".slice((plain.length + 3) % 4)), (char) => char.charCodeAt(0));
};
export const normalPassword = (password) => String(password ?? "").normalize("NFKC");

async function hmac(secret, data) {
  const key = await crypto.subtle.importKey("raw", utf8(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, data));
}

/** The hash of `password` with this salt and round count (base64url). */
async function derive(password, salt, rounds, pepper) {
  const key = await crypto.subtle.importKey("raw", utf8(normalPassword(password)), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: rounds }, key, 256);
  return b64(await hmac(pepper, new Uint8Array(bits)));
}

/** A new password's stored form (a fresh salt). */
export async function hashPassword(password, pepper) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2-sha256$${PEPPER_VERSION}$${ROUNDS}$${b64(salt)}$${await derive(password, salt, ROUNDS, pepper)}`;
}

/** The salt and rounds of a stored password, to hash a sign-in attempt the same way ({ salt, rounds }), or null. */
export function passwordParams(stored) {
  const [kind, version, rounds, salt] = String(stored ?? "").split("$");
  return kind === "pbkdf2-sha256" && version === PEPPER_VERSION && salt ? { salt, rounds: Number(rounds) } : null;
}

/**
 * A sign-in attempt hashed with the account's salt (`params`). No such account (or no password): a salt
 * made from the name, always the same for it, so the work and the answer look the same either way.
 */
export async function attemptHash(password, params, name, pepper) {
  const salt = params ? unb64(params.salt) : (await hmac(pepper, utf8(`no-account:${String(name).toLowerCase()}`))).slice(0, 16);
  return derive(password, salt, params?.rounds ?? ROUNDS, pepper);
}

/** The hash part of a stored password. */
export const storedHash = (stored) => String(stored ?? "").split("$")[4] ?? "";

/** Two hashes compared in the same time whatever they are (no hint from how fast "no" comes). */
export function sameHash(a, b) {
  const x = utf8(String(a)), y = utf8(String(b));
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0 && x.length > 0;
}

/** Why a new password won't do (a sentence for the page), or "" when it's fine. */
export async function weakPassword(password, name) {
  const text = normalPassword(password);
  if ([...text].length < PASSWORD_MIN) return `Use at least ${PASSWORD_MIN} characters, with at least one number.`;
  if (!/\p{Nd}/u.test(text)) return "Put at least one number in your password.";
  if ([...text].length > PASSWORD_MAX) return `Use at most ${PASSWORD_MAX} characters.`;
  if (/^(.)\1+$/u.test(text)) return "That's one character over and over. Pick something harder to guess.";
  if (name && text.toLowerCase().includes(String(name).toLowerCase())) return "Don't put your account name in your password.";
  if (await pwned(text)) return "That password has leaked in a data breach somewhere, so it's easy to guess. Pick another.";
  return "";
}

/** Whether the password is in Have I Been Pwned's leaked list (only a 5-character prefix of its SHA-1 is sent). */
async function pwned(password) {
  try {
    const sha1 = [...new Uint8Array(await crypto.subtle.digest("SHA-1", utf8(password)))]
      .map((byte) => byte.toString(16).padStart(2, "0")).join("").toUpperCase();
    const response = await fetch(`https://api.pwnedpasswords.com/range/${sha1.slice(0, 5)}`,
      { headers: { "Add-Padding": "true", "User-Agent": "Cheevio" }, signal: AbortSignal.timeout(3000) });
    if (!response.ok) return false;
    const rest = sha1.slice(5);
    return (await response.text()).split("\n").some((line) => {
      const [suffix, count] = line.trim().split(":");
      return suffix === rest && Number(count) > 0;   // (the padding lines have a count of 0)
    });
  } catch {
    return false;   // can't be reached: the other checks still hold
  }
}
