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
   - New passwords: at least PASSWORD_MIN characters with at least one number, not one character over
     and over, and not containing the account's name.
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
// The passwords tried first by anyone guessing (the most common ones in leaked lists, with a number in them,
// lower case): never accepted.
const COMMON_PASSWORDS = new Set(`123456 1234567 12345678 123456789 1234567890 0123456789 password1 password12 password123
password1234 passw0rd p4ssword p@ssw0rd qwerty1 qwerty12 qwerty123 qwerty1234 1qaz2wsx 1q2w3e 1q2w3e4r 1q2w3e4r5t
1q2w3e4r5t6y q1w2e3r4 q1w2e3r4t5 zaq12wsx abc123 abc1234 abc12345 abcd1234 a1b2c3 a1b2c3d4 iloveyou1 iloveyou2 letmein1
welcome1 welcome123 monkey1 monkey123 dragon1 dragon123 master1 master123 shadow1 sunshine1 princess1 football1
baseball1 superman1 batman123 trustno1 admin123 admin1234 root1234 test1234 test12345 secret1 secret123 login123
hello123 freedom1 whatever1 starwars1 pokemon1 minecraft1 minecraft123 steam123 steam1234 gamer123 cheevio1 cheevio123
1234qwer 123qwe 123qweasd qweasd123 asdf1234 zxcv1234 asd123 qwe123 aaa111 abc123456 password2 password01
11223344 112233 123123123 123321 654321 987654321 696969 6969696969 iloveyou123 changeme1 summer2024 summer2025
winter2024 winter2025 spring2025 autumn2025`.split(/\s+/));

export async function weakPassword(password, name) {
  const text = normalPassword(password);
  if ([...text].length < PASSWORD_MIN) return `Use at least ${PASSWORD_MIN} characters, with at least one number.`;
  if (!/\p{Nd}/u.test(text)) return "Put at least one number in your password.";
  if ([...text].length > PASSWORD_MAX) return `Use at most ${PASSWORD_MAX} characters.`;
  if (/^(.)\1+$/u.test(text)) return "That's one character over and over. Pick something harder to guess.";
  if (COMMON_PASSWORDS.has(text.toLowerCase())) return "That's one of the most common passwords. Pick something harder to guess.";
  if (/^\p{Nd}+$/u.test(text) && [...text].length < 12) return "Numbers only is easy to guess. Use 12 or more, or add some letters.";
  if (name && text.toLowerCase().includes(String(name).toLowerCase())) return "Don't put your account name in your password.";
  return "";
}

