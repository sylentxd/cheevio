# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Primary: serious Steam achievement hunters, who chase perfect games (100%) and rare achievements. They come to see where their hunt stands, pick what to hunt next, and compare with other hunters.

Every other Steam player is welcome, but comes second when the two needs conflict.

## Product Purpose

Cheevio shows a player's Steam achievements, scores their hunt, and helps them choose the next game. It exists because its maker found achievement hunting had become too serious and unfair, and could not find a more relaxed site.

Success means hunters can enjoy the hobby their own way, without having to explain how they play.

## Positioning

"Achievement hunting, on your own terms." No rules on how you play or what you pursue. Only obvious cheating is a concern.

This freedom is the main thing Cheevio should do better than other achievement sites. The Hunt Score and the "What next?" picks support it; they do not replace it.

## Operating Context

- A visitor pastes a Steam profile link. Their Steam game details must be public.
- An account is optional. It syncs their things between devices and adds the social side: follows, friends, guestbook and GGs.
- Cheevio Companion, a separate Windows app, shows the achievements left over the running game.
- The site is used on computers and phones.

## Capabilities and Constraints

- Features: Steam profile stats, Hunt Score, What next?, guides for missing achievements, scoreboards, friends, weekly challenge, Journey, Play games, and Cheevio's own achievements.
- Static HTML, CSS and JavaScript on GitHub Pages, with no build framework. A Cloudflare Worker (`worker/`) talks to Steam.
- The Content Security Policy in `index.html` limits which scripts, styles, fonts and data sources can load.
- Steam lookups are limited each day. Do not add needless calls.
- `js/news.js` (What's new) has only what people will notice and use: a few plain words each, 3 a day at most. The rest counts as "small fixes". Old things are never removed.

Terms:

- **Hunt Score:** the player's score. Rarer achievements count more, and each perfect game adds a bonus.
- **Perfect game:** a game with every achievement unlocked.
- **Cheevos:** Cheevio's own achievements, many of them hidden. Not the same as Steam achievements.
- **Journey:** the player's whole hunt on one screen. Picking a year shows that year's **Hunt**.
- **♡ profile:** the Steam profile a visitor marked as theirs in this browser.

## Brand Commitments

- Name: Cheevio, written "cheevio" in the logo. The "o" is a flame.
- Current logo files: `assets/logo/`, `assets/mark/`, `assets/favicon/`.
- Voice: plain, friendly and relaxed. Short sentences.
- The letter on the About page is Sylent's own story. Change it only with their OK.
- The README states that Cheevio is not affiliated with Valve or Steam.

The maker did not list the current logo and look as things that can never change. That is not a request for a redesign.

## Evidence on Hand

- Real screenshots of the features: `assets/why/`. Some show older features, so check them against the live site before use.
- Link preview picture: `assets/social/og-image.png`.
- What changed and when: `js/news.js`.
- The maker's story, and the full list of kept data: `showAbout` and `showPrivacy` in `js/app.js`.
- No testimonials, press quotes or user numbers are recorded here. Do not invent any.

## Product Principles

1. **The hunter decides.** Never judge or limit how someone plays.
2. **Free and open.** Free, no ads, no paid tier, and usable without an account.
3. **No tracking.** No trackers and no analytics. Any change to what is kept must match the "Your data" page.
4. **Every cheevo can be earned.** If a feature is removed, each cheevo that needed it gets a new way to unlock.
5. **Hunters first.** When needs conflict, choose what helps someone chasing perfect games and rare achievements.

## Accessibility & Inclusion

Keep what exists: Colorblind mode with a shape for each rarity, Less movement, support for the device's reduced motion setting, a skip link, and a 12 or 24 hour clock.

No formal accessibility standard has been chosen yet.
