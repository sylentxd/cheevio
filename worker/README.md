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
