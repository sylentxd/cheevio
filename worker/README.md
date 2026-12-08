# The Cheevio helper

Cheevio's page can't ask Steam for a player's achievements by itself, so a tiny free helper does
it: a **Cloudflare Worker** (`cheevio.js` in this folder). It keeps your Steam API key secret and
only answers Cheevio's own pages.

You can use the same Steam Web API key as Dealium's wishlist helper.

## Set it up in the Cloudflare dashboard (no install needed)

1. Go to <https://dash.cloudflare.com> → **Workers & Pages** → **Create** → **Create Worker**.
   Name it `cheevio` and click **Deploy** (it deploys a "Hello World" first).
2. Click **Edit code**, replace everything with the contents of `cheevio.js`, and click **Deploy**.
3. Back on the Worker's page, open **Settings** → **Variables and Secrets**:
   - Add a **Secret** named `STEAM_API_KEY` with your Steam Web API key
     (<https://steamcommunity.com/dev/apikey>).
   - Add a **Text** variable named `ALLOWED_ORIGINS` with:
     `https://cheevio.sylent.eu,http://localhost:8000,null`
4. The Worker's address is shown on its page, like `https://cheevio.<you>.workers.dev`.
   Make sure `CHEEVIO_API` in `js/config.js` is that address.

## Limits per visitor (anti-abuse)

The helper only answers Cheevio's own pages (`ALLOWED_ORIGINS`), and each visitor (IP address) may
make at most **300 requests a minute**, of which **10 profile lookups**. Past that it answers
`429 Too Many Requests`, and the page waits a minute and carries on by itself.

Cloudflare's **rate limiting bindings** count best, across all of Cloudflare. Deploying with
Wrangler sets them up from `wrangler.toml`. In the dashboard, add them under the Worker's
**Settings → Bindings → Add → Rate limiting**, if your dashboard offers it:

| Variable name | Limit | Period |
|---|---|---|
| `RATE_LIMIT` | 300 | 60 seconds |
| `PROFILE_LIMIT` | 10 | 60 seconds |

Without them the helper still limits, with a count in its own memory. That is weaker (Cloudflare
may run several copies of the Worker, each counting on its own) but enough against one busy
visitor. To change the numbers, change `LIMITS` in `cheevio.js` and the bindings to match.

### Daily cap

Each visitor may also make at most **5,000 requests a day** (enough for a library of about 50,000
games), of which **50 profile lookups**, counted from midnight UTC. Past that the page says to come
back tomorrow. The numbers are `DAILY_LIMITS` in `cheevio.js`.

The counting needs a **Durable Object** (`DailyCounter`, binding `DAILY_LIMIT`), which is part of
Cloudflare's free plan. It is set up by `wrangler.toml`, so **deploy with Wrangler** (below) at least
once: the dashboard editor can't create it. Each visitor's count deletes itself at midnight UTC.
Without it the helper works as before, just without a daily cap.

### No limits for yourself

Addresses in the `EXEMPT_IPS` secret skip both limits. Find your address (for example at
<https://www.cloudflare.com/cdn-cgi/trace>, the `ip=` line) and set it, in this folder:

```
npx wrangler secret put EXEMPT_IPS
```

Paste the address (several separated by commas, e.g. your home IPv4 and IPv6). It's a secret, so
it isn't in this repo. Home addresses can change: if the limits come back, check it again.

## Refresh, and VIPs

Cheevio's page saves a player's stats in the visitor's browser and only asks again when they press
**Refresh**, at most every 2 minutes per profile for libraries under 300 games, 5 minutes up to 999
and 10 minutes from 1,000 games (`REFRESH_COOLDOWNS` in `js/app.js`). The helper keeps answers for
the shortest of these, 2 minutes (`PLAYER_SECONDS`), so a refresh always gets fresh ones. You and your VIPs have no cooldown, and your refreshes skip the kept answers.

VIPs are recognised by IP address, like you: put theirs in the `VIP_IPS` secret (several separated by
commas). Unlike `EXEMPT_IPS`, they still have the request limits and can't hide players.

```
npx.cmd wrangler secret put VIP_IPS
```

## Wishlist deals (with Dealium)

"Hunt next" can show a fourth card: a game from the player's **Steam wishlist** that's on sale on
Dealium right now. The page reads Dealium's `data.json` itself, then sends those games to `/wishlist`.
The helper keeps only the ones on the wishlist and says how easy their achievements are (the median
global unlock rate). It uses the same Steam API key, and keeps each wishlist for an hour. There's
nothing to set up beyond deploying. A private wishlist just means no card.

## Hunt Score: counted by the helper

The helper counts every player's Hunt Score itself, from Steam's own answers, so a page can't send a
made-up score. When a public profile is looked up it notes that player's games; as their games load
it scores each one (the same rules as `js/score.js`: keep `SCORE` in `cheevio.js` in step with it);
once every game is in, the total is saved. No extra calls to Steam. A count that never finishes (the
page was closed, or the daily cap was reached) is dropped after two days.

The scores are kept by a **Durable Object** (`Scoreboard`, binding `SCOREBOARD`, SQLite storage, part
of the free plan), set up by `wrangler.toml`: **deploy with Wrangler** once more (below) to create it.
Without it the helper works as before, just without counting.

The scoreboard is public: Cheevio's page shows it at `?board`, and anyone can read
`/scoreboard?limit=100` (kept for a minute). Every public profile looked up on Cheevio is listed
once all its games are counted.

**Taking someone off** (they asked to be): from an address in `EXEMPT_IPS`, open

```
https://cheevio.<you>.workers.dev/scoreboard/hide?steamid=7656…
```

with their 17-digit SteamID64. Everything kept about them is deleted and they're never counted
again. Add `&undo=1` to put them back (they reappear the next time they're looked up). The page's
cached scoreboard catches up within a minute.

If you change the scoring rules, change `SCORE` in both files and raise `SCORE_RULES` in
`cheevio.js`: scores counted with the old rules are left out until those players are looked up again.

## Or with Node.js and Wrangler

In this folder:

```
npx wrangler login
npx wrangler secret put STEAM_API_KEY
npx wrangler deploy
```

`ALLOWED_ORIGINS` comes from `wrangler.toml`.

## Limits

Cloudflare's free plan allows 100,000 requests a day and 50 calls to Steam per request. The page
asks for 10 games per request, so a profile with 500 games costs about 50 requests. Answers are
kept for 10 minutes (a player's progress) or a day (a game's names, icons and global percentages).
