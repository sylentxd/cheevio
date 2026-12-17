// Before every "npx wrangler deploy" (see [build] in wrangler.toml): stops a deploy that would put an old or broken
// worker online. It stops when this copy is behind GitHub, or when a merge left conflicts in the worker's files.
// Work that isn't committed or pushed yet is fine. To deploy anyway: set CHEEVIO_FORCE=1 first.
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));
const git = (...args) => execFileSync("git", args, { cwd: here, encoding: "utf8", timeout: 20000, stdio: ["ignore", "pipe", "ignore"],
  env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } }).trim();
const stop = (...lines) => {
  console.error(["", "DEPLOY STOPPED", ...lines, ""].join("\n"));
  process.exit(1);
};

const broken = readdirSync(here).filter((name) => /\.(js|mjs|toml|json)$/.test(name))
  .filter((name) => /^(<{7}|>{7}) /m.test(readFileSync(here + name, "utf8")));
if (broken.length) stop(`Merge conflicts left in: ${broken.join(", ")}`, "Fix the parts between <<<<<<< and >>>>>>>, then deploy again.");

// (Not for "wrangler dev": running it on your computer puts nothing online.)
if (process.env.WRANGLER_COMMAND !== "dev" && process.env.CHEEVIO_FORCE !== "1") {
  try { git("fetch", "--quiet", "origin"); } catch { console.warn("Couldn't reach GitHub: checking against the last known state."); }
  let behind = 0;
  try { behind = Number(git("rev-list", "--count", "HEAD..origin/master")); } catch { console.warn("Couldn't compare with GitHub: deploying without that check."); }
  if (behind) stop(`This copy is ${behind} ${behind === 1 ? "commit" : "commits"} behind GitHub, so the deploy would put an old worker online.`,
    "Run: git pull   then deploy again.");
}
