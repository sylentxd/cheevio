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
make at most **120 requests a minute**, of which **10 profile lookups**. Past that it answers
`429 Too Many Requests`, and the page waits a minute and carries on by itself.

Cloudflare's **rate limiting bindings** count best, across all of Cloudflare. Deploying with
Wrangler sets them up from `wrangler.toml`. In the dashboard, add them under the Worker's
**Settings → Bindings → Add → Rate limiting**, if your dashboard offers it:

| Variable name | Limit | Period |
|---|---|---|
| `RATE_LIMIT` | 120 | 60 seconds |
| `PROFILE_LIMIT` | 10 | 60 seconds |

Without them the helper still limits, with a count in its own memory. That is weaker (Cloudflare
may run several copies of the Worker, each counting on its own) but enough against one busy
visitor. To change the numbers, change `LIMITS` in `cheevio.js` and the bindings to match.

### Daily cap

Each visitor may also make at most **1,500 requests a day** (enough for a library of about 15,000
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
