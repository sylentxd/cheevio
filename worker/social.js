/* Cheevio: social.js
   The social side of Cheevio accounts (accounts.js keeps the accounts themselves). Every account has a
   public profile (?p=<name> on the site): its cheevos, a showcase of up to SHOWCASE of them, a Steam
   profile once proven (a code put in its Steam profile summary), followers, friends, a guestbook and GG
   reactions on its unlocks. Kept in the same Durable Object as the accounts (one for the whole site):

     follows    who follows whom (one way)
     friends    a friendship (a < b), "pending" (asked by `asker`) or "friends"
     comments   guestbook entries on a profile
     reactions  a GG on one of a profile's unlocks (item: "feat:<id>" or "perfect:<appid>"), one per person
     blocks     who blocked whom: a blocked account can't follow, befriend, write or react to the blocker

   POST /account/<action> (see accounts.js); without signing in (a sign-in, when there is one, adds how the
   viewer stands with the profile):
     profile  { name }              → { profile, viewer }
     people   { name, kind }        → { people: [{ name, avatar }] }   kind: followers, following, friends
     by-steam { steamid }           → { account: { name, avatar, cheevos, followers, friends } or null, viewer }
                                       the account a Steam profile is proven to (the site's ?u= page shows it)
   signed in:
     follow / unfollow / friend-add / friend-remove / block / unblock   { name } → { viewer }
     friends  {}                    → { friends, incoming, outgoing }  (names)
     comment  { name, text }        → { comment }
     comment-delete { id }          → {}   (the author's, or anything on your own profile)
     comment-react { id, emoji, on } → { reactions }   an emoji (one of COMMENT_EMOJIS) on a guestbook entry
     react    { name, item, on }    → { count, mine }
     showcase { ids }               → { showcase }
     here     {}                    → {}   they have Cheevio open, on any page (asked once a minute): their online status
     online   { show }              → { online }   show their online status on their profile, or not (nothing is kept then)
     banner   { id }                → { banner }   the profile banner's colours (one of BANNERS; "": black)
     steam-code { steamid }         → { code, steamid }   (cheevio.js turns the profile link into the steamid)
     steam-verify {}                → { steam }           the code found in that profile's summary
     steam-unlink {}                → {}
     feed     {}                    → { items, people }   the latest from the accounts you follow and your friends
   The profile (your own), follow, friend-add, comment and react answers may carry `earned`: the ids of the cheevos
   about two accounts that you have earned (js/app.js unlocks them: noteEarned).
   Steam facts (Hunt Score, perfected games, game names) are added by cheevio.js, which has the Scoreboard. */

const NAME = /^[A-Za-z0-9_-]{3,20}$/;
// The owner's Steam profile (cheevio.js and js/app.js use it too): the account linked to it is the owner's,
// badge or not (their mark as its picture, everywhere).
export const OWNER_STEAMID = "76561198236452270";
export const SHOWCASE = 6;
// The banner colours an account can pick (js/app.js: BANNERS has the colours themselves).
const BANNERS = ["crimson", "ember", "gold", "forest", "teal", "ocean", "violet", "plum", "slate", "midnight", "aurora", "dusk"];            // cheevos an account can feature at the top of its profile
const COMMENT_MAX = 280;              // characters
const COMMENTS_SHOWN = 50;
const COMMENT_GAP = 15;               // seconds between one account's comments
const COMMENTS_A_DAY = 30;            // one account's comments, anywhere, in a day
const FOLLOWS_MAX = 500;
const FRIENDS_MAX = 300;
const FEED_DAYS = 30;
const FEED_ITEMS = 80;
// The emojis a guestbook entry can get (js/app.js: COMMENT_EMOJIS draws them), each once per person.
const COMMENT_EMOJIS = ["gg", "heart", "fire", "laugh", "party", "wow", "trophy", "clap",
  "thumbsup", "hundred", "skull", "eyes", "sob", "sunglasses", "salute", "rocket",
  "own-lol", "own-love", "own-cool", "own-shock", "own-cry", "own-rage", "own-devil", "own-champ",
  "own-sad", "own-think", "own-nerd", "own-sick", "own-dead", "own-party", "own-gamer",
  "own-trophy", "own-diamond", "own-again", "own-broken", "own-perfect", "own-sleepy", "own-tongue"];
const ONLINE_SECONDS = 180;           // the page says "here" every minute: three missed and they're offline
const LAST_SEEN_EVERY = 600;          // seconds between writes of when an account was last here (in between: in memory)
const ITEM = /^(feat:[a-z0-9-]{1,40}|perfect:\d{1,10})$/;

/** Text from a person: no control characters, no runs of blank lines, trimmed, at most `max`. */
const cleanText = (text, max) => String(text ?? "").replace(/[\u0000-\u0009\u000b-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, "")
  .replace(/\n{3,}/g, "\n\n").trim().slice(0, max);

/** The social tables (called from the Accounts constructor). */
export function socialTables(sql) {
  for (const [column, type] of [["steamid", "TEXT"], ["steam_name", "TEXT"], ["steam_avatar", "TEXT"],
    ["steam_pending", "TEXT"], ["steam_code", "TEXT"], ["showcase", "TEXT"], ["badge", "TEXT"], ["banner", "TEXT"],
    ["last_seen", "INTEGER"], ["hide_online", "INTEGER DEFAULT 0"]]) {
    if (!sql.exec("SELECT 1 FROM pragma_table_info('accounts') WHERE name = ?", column).toArray().length) {
      sql.exec(`ALTER TABLE accounts ADD COLUMN ${column} ${type}`);
    }
  }
  sql.exec("CREATE INDEX IF NOT EXISTS accounts_steamid ON accounts (steamid)");
  sql.exec("CREATE TABLE IF NOT EXISTS follows (follower TEXT, followee TEXT, created INTEGER, PRIMARY KEY (follower, followee))");
  sql.exec("CREATE INDEX IF NOT EXISTS follows_followee ON follows (followee)");
  sql.exec("CREATE TABLE IF NOT EXISTS friends (a TEXT, b TEXT, status TEXT, asker TEXT, created INTEGER, PRIMARY KEY (a, b))");
  sql.exec("CREATE INDEX IF NOT EXISTS friends_b ON friends (b)");
  sql.exec("CREATE TABLE IF NOT EXISTS comments (id INTEGER PRIMARY KEY AUTOINCREMENT, profile TEXT, author TEXT, text TEXT, created INTEGER)");
  sql.exec("CREATE INDEX IF NOT EXISTS comments_profile ON comments (profile, created)");
  sql.exec("CREATE INDEX IF NOT EXISTS comments_author ON comments (author, created)");
  sql.exec("CREATE TABLE IF NOT EXISTS reactions (target TEXT, item TEXT, author TEXT, created INTEGER, PRIMARY KEY (target, item, author))");
  sql.exec("CREATE INDEX IF NOT EXISTS reactions_author ON reactions (author)");
  sql.exec("CREATE TABLE IF NOT EXISTS comment_reactions (comment INTEGER, emoji TEXT, author TEXT, created INTEGER, PRIMARY KEY (comment, emoji, author))");
  sql.exec("CREATE INDEX IF NOT EXISTS comment_reactions_author ON comment_reactions (author)");
  sql.exec("CREATE TABLE IF NOT EXISTS blocks (owner TEXT, blocked TEXT, created INTEGER, PRIMARY KEY (owner, blocked))");
  sql.exec("CREATE INDEX IF NOT EXISTS blocks_blocked ON blocks (blocked)");
}

/** Everything social about an account, gone (its deletion). */
export function dropSocial(sql, id) {
  sql.exec("DELETE FROM follows WHERE follower = ? OR followee = ?", id, id);
  sql.exec("DELETE FROM friends WHERE a = ? OR b = ?", id, id);
  sql.exec("DELETE FROM comment_reactions WHERE author = ? OR comment IN (SELECT id FROM comments WHERE profile = ? OR author = ?)", id, id, id);
  sql.exec("DELETE FROM comments WHERE profile = ? OR author = ?", id, id);
  sql.exec("DELETE FROM reactions WHERE target = ? OR author = ?", id, id);
  sql.exec("DELETE FROM blocks WHERE owner = ? OR blocked = ?", id, id);
}

const PUBLIC_ACTIONS = ["profile", "people", "by-steam"];
const SIGNED_IN_ACTIONS = ["follow", "unfollow", "friend-add", "friend-remove", "block", "unblock", "friends", "comment",
  "comment-delete", "comment-react", "react", "showcase", "steam-code", "steam-verify", "steam-unlink", "feed", "banner", "here", "online"];
export const isSocialAction = (action) => PUBLIC_ACTIONS.includes(action) || SIGNED_IN_ACTIONS.includes(action);
export const isPublicSocialAction = (action) => PUBLIC_ACTIONS.includes(action);

/** The social methods of the Accounts Durable Object (mixed into it in accounts.js). `this.sql`: its database. */
export const socialMethods = {
  /** A social action; `me`: the signed-in account (or null, for the public ones). */
  social(action, body, me, now) {
    switch (action) {
      case "profile": return this.profileOf(body, me, now);
      case "people": return this.peopleOf(body);
      case "by-steam": return this.bySteam(body, me);
      case "friends": return this.friendLists(me);
      case "comment": return this.addComment(me, body, now);
      case "comment-delete": return this.deleteComment(me, body);
      case "comment-react": return this.reactComment(me, body, now);
      case "showcase": return this.setShowcase(me, body);
      case "banner": {
        const banner = BANNERS.includes(String(body.id)) ? String(body.id) : "";
        this.sql.exec("UPDATE accounts SET banner = ? WHERE id = ?", banner, me.id);
        return { body: { banner } };
      }
      case "here": return this.noteHere(me, now);
      case "online": {
        this.sql.exec("UPDATE accounts SET hide_online = ?, last_seen = ? WHERE id = ?", body.show ? 0 : 1, body.show ? now : null, me.id);
        if (!body.show) this.hereAt?.delete(me.id);
        return { body: { online: body.show ? { now: true, last: now } : { hidden: true } } };
      }
      case "steam-code": return this.steamCode(me, body);
      case "steam-verify": return this.steamVerify(me);
      case "steam-unlink":
        this.sql.exec("UPDATE accounts SET steamid = NULL, steam_name = NULL, steam_avatar = NULL, steam_pending = NULL, steam_code = NULL WHERE id = ?", me.id);
        return { body: {} };
      case "feed": return this.feed(me, now);
    }
    // The rest are about another account.
    const other = this.byName(body.name);
    if (!other) return { status: 404, body: { error: "No Cheevio account with that name." } };
    if (other.id === me.id) return { status: 400, body: { error: "That's you." } };
    const blockedBy = this.blocks(other.id, me.id);
    switch (action) {
      case "follow": {
        if (blockedBy) return { status: 403, body: { error: "You can't follow this account." } };
        if (this.count("SELECT COUNT(*) AS n FROM follows WHERE follower = ?", me.id) >= FOLLOWS_MAX) {
          return { status: 400, body: { error: `You follow ${FOLLOWS_MAX} accounts already.` } };
        }
        this.sql.exec("INSERT OR IGNORE INTO follows (follower, followee, created) VALUES (?, ?, ?)", me.id, other.id, now);
        break;
      }
      case "unfollow":
        this.sql.exec("DELETE FROM follows WHERE follower = ? AND followee = ?", me.id, other.id);
        break;
      case "friend-add": {
        if (blockedBy) return { status: 403, body: { error: "You can't add this account." } };
        const [a, b] = [me.id, other.id].sort();
        const row = this.sql.exec("SELECT * FROM friends WHERE a = ? AND b = ?", a, b).toArray()[0];
        if (row?.status === "pending" && row.asker === other.id) {
          this.sql.exec("UPDATE friends SET status = 'friends', created = ? WHERE a = ? AND b = ?", now, a, b);   // they asked first: accepted
        } else if (!row) {
          if (this.count("SELECT COUNT(*) AS n FROM friends WHERE a = ? OR b = ?", me.id, me.id) >= FRIENDS_MAX) {
            return { status: 400, body: { error: `You have ${FRIENDS_MAX} friends and requests already.` } };
          }
          this.sql.exec("INSERT INTO friends (a, b, status, asker, created) VALUES (?, ?, 'pending', ?, ?)", a, b, me.id, now);
        }
        break;
      }
      case "friend-remove": {   // unfriend, decline or take back a request
        const [a, b] = [me.id, other.id].sort();
        this.sql.exec("DELETE FROM friends WHERE a = ? AND b = ?", a, b);
        break;
      }
      case "block": {
        this.sql.exec("INSERT OR IGNORE INTO blocks (owner, blocked, created) VALUES (?, ?, ?)", me.id, other.id, now);
        // Apart from now on: no follows either way, no friendship, and what they left on your profile goes.
        this.sql.exec("DELETE FROM follows WHERE (follower = ? AND followee = ?) OR (follower = ? AND followee = ?)", me.id, other.id, other.id, me.id);
        const [a, b] = [me.id, other.id].sort();
        this.sql.exec("DELETE FROM friends WHERE a = ? AND b = ?", a, b);
        this.sql.exec("DELETE FROM comments WHERE profile = ? AND author = ?", me.id, other.id);
        this.sql.exec("DELETE FROM reactions WHERE target = ? AND author = ?", me.id, other.id);
        break;
      }
      case "unblock":
        this.sql.exec("DELETE FROM blocks WHERE owner = ? AND blocked = ?", me.id, other.id);
        break;
      case "react": return this.react(me, other, body, blockedBy, now);
      default: return { status: 404, body: { error: "No such thing." } };
    }
    return { body: { viewer: this.viewerOf(other, me), earned: this.earnedBy(me) } };
  },

  /** The cheevos that take two accounts, as far as `me` has earned them: Companionship, Dear Hunter, Pen Pals, thx u2, Conversation Starter. */
  earnedBy(me) {
    const has = (query) => this.sql.exec(query, me.id).toArray().length > 0;
    return [
      has(`SELECT 1 FROM follows x JOIN follows y ON y.follower = x.followee AND y.followee = x.follower
        WHERE x.follower = ?1 AND x.followee != ?1 LIMIT 1`) && "companionship",
      has("SELECT 1 FROM comments WHERE author = ?1 AND profile != ?1 LIMIT 1") && "dear-hunter",
      has(`SELECT 1 FROM comments x JOIN comments y ON y.author = x.profile AND y.profile = x.author
        WHERE x.author = ?1 AND x.profile != ?1 LIMIT 1`) && "pen-pals",
      has(`SELECT 1 FROM reactions x JOIN reactions y ON y.author = x.target AND y.target = x.author
        WHERE x.author = ?1 AND x.target != ?1 LIMIT 1`) && "thx-u2",
      has(`SELECT 1 FROM comments c JOIN comment_reactions r ON r.comment = c.id
        WHERE c.author = ?1 AND r.author != ?1 GROUP BY c.id HAVING COUNT(DISTINCT r.author) >= 3 LIMIT 1`) && "conversation-starter",
    ].filter(Boolean);
  },

  byName(name) {
    const key = String(name ?? "").trim().toLowerCase();
    return NAME.test(key) ? this.sql.exec("SELECT * FROM accounts WHERE name_key = ?", key).toArray()[0] ?? null : null;
  },
  count(query, ...args) { return this.sql.exec(query, ...args).toArray()[0]?.n ?? 0; },
  blocks(owner, blocked) { return this.sql.exec("SELECT 1 FROM blocks WHERE owner = ? AND blocked = ?", owner, blocked).toArray().length > 0; },
  nameOf(id) { return this.sql.exec("SELECT name FROM accounts WHERE id = ?", id).toArray()[0]?.name ?? null; },
  /** An account as others see it in lists: its name, (with a proven Steam profile) that avatar, and whether it's the owner's. */
  card(row) { return { name: row.name, avatar: row.steamid ? row.steam_avatar ?? "" : "", ...(row.badge === "owner" || (row.steamid && row.steamid === OWNER_STEAMID) ? { owner: true } : {}) }; },

  /** How the viewer stands with an account. */
  viewerOf(other, me) {
    if (!me) return null;
    if (other.id === me.id) return { self: true };
    const [a, b] = [me.id, other.id].sort();
    const friend = this.sql.exec("SELECT status, asker FROM friends WHERE a = ? AND b = ?", a, b).toArray()[0];
    return {
      self: false,
      following: this.sql.exec("SELECT 1 FROM follows WHERE follower = ? AND followee = ?", me.id, other.id).toArray().length > 0,
      followsYou: this.sql.exec("SELECT 1 FROM follows WHERE follower = ? AND followee = ?", other.id, me.id).toArray().length > 0,
      friend: !friend ? "none" : friend.status === "friends" ? "friends" : friend.asker === me.id ? "sent" : "received",
      blocked: this.blocks(me.id, other.id),
      blockedBy: this.blocks(other.id, me.id),
    };
  },

  /** `me` has Cheevio open, on any page: kept in memory, and every LAST_SEEN_EVERY in the database. Hidden: not kept at all. */
  noteHere(me, now) {
    // (`account`: for the top bar's count of members, in accounts.js; not in the answer. A hidden one counts too, unnamed.)
    if (me.hide_online) return { body: {}, account: me.id };
    (this.hereAt ??= new Map()).set(me.id, now);
    if (now - (me.last_seen ?? 0) >= LAST_SEEN_EVERY) this.sql.exec("UPDATE accounts SET last_seen = ? WHERE id = ?", now, me.id);
    return { body: {}, account: me.id };
  },

  /** An account's online status: { now, last (Unix seconds, or null) }; hidden: null, or { hidden } to themselves. */
  onlineOf(row, me, now) {
    const self = me?.id === row.id;
    if (row.hide_online) return self ? { hidden: true } : null;
    if (me && !self && this.blocks(row.id, me.id)) return null;
    const last = Math.max(this.hereAt?.get(row.id) ?? 0, row.last_seen ?? 0);
    return { now: self || now - last < ONLINE_SECONDS, last: last || null };
  },

  /** A public profile: everything ?p=<name> shows (Steam facts added in cheevio.js). */
  profileOf(body, me, now) {
    const row = this.byName(body.name);
    if (!row) return { status: 404, body: { error: "No Cheevio account with that name." } };
    const data = row.data ? JSON.parse(row.data) : {};
    const unlocked = data?.feats?.unlocked && typeof data.feats.unlocked === "object" ? data.feats.unlocked : {};
    const comments = this.sql.exec(`SELECT c.id, c.text, c.created, c.author, a.name, a.steamid, a.steam_avatar, a.badge FROM comments c
      JOIN accounts a ON a.id = c.author WHERE c.profile = ? ORDER BY c.created DESC LIMIT ?`, row.id, COMMENTS_SHOWN).toArray()
      .map((c) => ({ id: c.id, text: c.text, created: c.created, author: this.card({ name: c.name, steamid: c.steamid, steam_avatar: c.steam_avatar, badge: c.badge }),
        canDelete: Boolean(me && (me.id === c.author || me.id === row.id)) }));
    const emojis = this.commentReactions(me, comments.map((c) => c.id));
    for (const comment of comments) comment.reactions = emojis[comment.id] ?? {};
    const reactions = {};
    for (const r of this.sql.exec(`SELECT item, COUNT(*) AS n, MAX(author = ?) AS mine FROM reactions WHERE target = ? GROUP BY item`,
      me?.id ?? "", row.id).toArray()) reactions[r.item] = { count: r.n, mine: Boolean(r.mine) };
    const counts = {
      followers: this.count("SELECT COUNT(*) AS n FROM follows WHERE followee = ?", row.id),
      following: this.count("SELECT COUNT(*) AS n FROM follows WHERE follower = ?", row.id),
      friends: this.count("SELECT COUNT(*) AS n FROM friends WHERE (a = ? OR b = ?) AND status = 'friends'", row.id, row.id),
    };
    return { body: {
      profile: { name: row.name, created: row.created, unlocked, showcase: JSON.parse(row.showcase || "[]"),
        badge: row.badge || "", banner: row.banner || "", online: this.onlineOf(row, me, now),
        steam: row.steamid ? { steamid: row.steamid, name: row.steam_name ?? "", avatar: row.steam_avatar ?? "" } : null,
        counts, comments, reactions },
      viewer: this.viewerOf(row, me),
      ...(me?.id === row.id ? { earned: this.earnedBy(me) } : {}),
    } };
  },

  /** The account a Steam profile is proven to (its Steam stats page shows it), or null. */
  bySteam(body, me) {
    const steamid = String(body.steamid ?? "");
    const row = /^7656\d{13}$/.test(steamid) ? this.sql.exec("SELECT * FROM accounts WHERE steamid = ?", steamid).toArray()[0] : null;
    if (!row) return { body: { account: null, viewer: null } };
    const data = row.data ? JSON.parse(row.data) : {};
    const unlocked = data?.feats?.unlocked && typeof data.feats.unlocked === "object" ? data.feats.unlocked : {};
    return { body: {
      account: { ...this.card(row), cheevos: Object.keys(unlocked).length,
        followers: this.count("SELECT COUNT(*) AS n FROM follows WHERE followee = ?", row.id),
        friends: this.count("SELECT COUNT(*) AS n FROM friends WHERE (a = ? OR b = ?) AND status = 'friends'", row.id, row.id) },
      viewer: this.viewerOf(row, me),
    } };
  },

  peopleOf(body) {
    const row = this.byName(body.name);
    if (!row) return { status: 404, body: { error: "No Cheevio account with that name." } };
    const queries = {
      followers: "SELECT a.* FROM follows f JOIN accounts a ON a.id = f.follower WHERE f.followee = ? ORDER BY f.created DESC LIMIT 500",
      following: "SELECT a.* FROM follows f JOIN accounts a ON a.id = f.followee WHERE f.follower = ? ORDER BY f.created DESC LIMIT 500",
      friends: `SELECT a.* FROM friends f JOIN accounts a ON a.id = (CASE WHEN f.a = ?1 THEN f.b ELSE f.a END)
        WHERE (f.a = ?1 OR f.b = ?1) AND f.status = 'friends' ORDER BY f.created DESC LIMIT 500`,
    };
    const query = queries[body.kind];
    if (!query) return { status: 400, body: { error: "Followers, following or friends." } };
    return { body: { people: this.sql.exec(query, row.id).toArray().map((item) => this.card(item)) } };
  },

  friendLists(me) {
    const rows = this.sql.exec(`SELECT f.status, f.asker, a.* FROM friends f JOIN accounts a ON a.id = (CASE WHEN f.a = ?1 THEN f.b ELSE f.a END)
      WHERE f.a = ?1 OR f.b = ?1 ORDER BY f.created DESC`, me.id).toArray();
    return { body: {
      friends: rows.filter((r) => r.status === "friends").map((r) => this.card(r)),
      incoming: rows.filter((r) => r.status === "pending" && r.asker !== me.id).map((r) => this.card(r)),
      outgoing: rows.filter((r) => r.status === "pending" && r.asker === me.id).map((r) => this.card(r)),
    } };
  },

  addComment(me, body, now) {
    const other = this.byName(body.name);
    if (!other) return { status: 404, body: { error: "No Cheevio account with that name." } };
    if (this.blocks(other.id, me.id)) return { status: 403, body: { error: "You can't write here." } };
    const text = cleanText(body.text, COMMENT_MAX);
    if (!text) return { status: 400, body: { error: "Write something first." } };
    const last = this.sql.exec("SELECT MAX(created) AS at FROM comments WHERE author = ?", me.id).toArray()[0]?.at ?? 0;
    if (now - last < COMMENT_GAP) return { status: 429, body: { error: "Slow down a little, then try again." } };
    if (this.count("SELECT COUNT(*) AS n FROM comments WHERE author = ? AND created > ?", me.id, now - 86400) >= COMMENTS_A_DAY) {
      return { status: 429, body: { error: "That's enough comments for today." } };
    }
    this.sql.exec("INSERT INTO comments (profile, author, text, created) VALUES (?, ?, ?, ?)", other.id, me.id, text, now);
    const id = this.sql.exec("SELECT last_insert_rowid() AS id").toArray()[0].id;
    return { body: { comment: { id, text, created: now, author: this.card(me), canDelete: true }, earned: this.earnedBy(me) } };
  },

  deleteComment(me, body) {
    const row = this.sql.exec("SELECT * FROM comments WHERE id = ?", Number(body.id) || 0).toArray()[0];
    if (!row || (row.author !== me.id && row.profile !== me.id)) return { status: 404, body: { error: "No such comment." } };
    this.sql.exec("DELETE FROM comment_reactions WHERE comment = ?", row.id);
    this.sql.exec("DELETE FROM comments WHERE id = ?", row.id);
    return { body: {} };
  },

  /** An emoji on a guestbook entry (on, or taken back): not where its profile's owner or its writer blocked you. */
  reactComment(me, body, now) {
    const row = this.sql.exec("SELECT * FROM comments WHERE id = ?", Number(body.id) || 0).toArray()[0];
    if (!row) return { status: 404, body: { error: "No such comment." } };
    const emoji = String(body.emoji ?? "");
    if (!COMMENT_EMOJIS.includes(emoji)) return { status: 400, body: { error: "Nothing to react with." } };
    if (this.blocks(row.profile, me.id) || this.blocks(row.author, me.id)) return { status: 403, body: { error: "You can't react here." } };
    if (body.on) this.sql.exec("INSERT OR IGNORE INTO comment_reactions (comment, emoji, author, created) VALUES (?, ?, ?, ?)", row.id, emoji, me.id, now);
    else this.sql.exec("DELETE FROM comment_reactions WHERE comment = ? AND emoji = ? AND author = ?", row.id, emoji, me.id);
    return { body: { reactions: this.commentReactions(me, [row.id])[row.id] ?? {} } };
  },

  /** The emojis on these guestbook entries: { <comment id>: { <emoji>: { count, mine } } }. */
  commentReactions(me, ids) {
    const out = {};
    if (!ids.length) return out;
    const marks = ids.map(() => "?").join(",");
    for (const r of this.sql.exec(`SELECT comment, emoji, COUNT(*) AS n, MAX(author = ?) AS mine FROM comment_reactions
      WHERE comment IN (${marks}) GROUP BY comment, emoji`, me?.id ?? "", ...ids).toArray()) {
      (out[r.comment] ??= {})[r.emoji] = { count: r.n, mine: Boolean(r.mine) };
    }
    return out;
  },

  react(me, other, body, blockedBy, now) {
    const item = String(body.item ?? "");
    if (!ITEM.test(item)) return { status: 400, body: { error: "Nothing to react to." } };
    if (blockedBy) return { status: 403, body: { error: "You can't react here." } };
    if (body.on) this.sql.exec("INSERT OR IGNORE INTO reactions (target, item, author, created) VALUES (?, ?, ?, ?)", other.id, item, me.id, now);
    else this.sql.exec("DELETE FROM reactions WHERE target = ? AND item = ? AND author = ?", other.id, item, me.id);
    const count = this.count("SELECT COUNT(*) AS n FROM reactions WHERE target = ? AND item = ?", other.id, item);
    return { body: {
      count,
      mine: Boolean(body.on),
      ...(body.on ? {
        earned: [...this.earnedBy(me), ...(count === 1 ? ["first-gg"] : [])],
        // (For Good Sport: accounts.js compares their Hunt Scores, and takes this out of the answer.)
        steamids: me.steamid && other.steamid ? [me.steamid, other.steamid] : null,
      } : {}),
    } };
  },

  setShowcase(me, body) {
    const ids = [...new Set((Array.isArray(body.ids) ? body.ids : []).map(String).filter((id) => /^[a-z0-9-]{1,40}$/.test(id)))].slice(0, SHOWCASE);
    this.sql.exec("UPDATE accounts SET showcase = ? WHERE id = ?", JSON.stringify(ids), me.id);
    return { body: { showcase: ids } };
  },

  /** Linking a Steam profile, step 1: a code to put in its summary (body.steamid: resolved by cheevio.js). */
  steamCode(me, body) {
    const steamid = String(body.steamid ?? "");
    if (!/^7656\d{13}$/.test(steamid)) return { status: 404, body: { error: "No Steam profile with that link or name." } };
    // The same code again for the same profile (someone who reloads the page mid-way keeps it).
    const code = me.steam_pending === steamid && me.steam_code ? me.steam_code
      : `cheevio-${[...crypto.getRandomValues(new Uint8Array(4))].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
    this.sql.exec("UPDATE accounts SET steam_pending = ?, steam_code = ? WHERE id = ?", steamid, code, me.id);
    return { body: { code, steamid } };
  },

  /** Step 2: the code is in that profile's summary: it's theirs. (One account per Steam profile: the latest proof wins.) */
  async steamVerify(me) {
    if (!me.steam_pending || !me.steam_code) return { status: 400, body: { error: "Start with your Steam profile link." } };
    let xml = "";
    try {
      const response = await fetch(`https://steamcommunity.com/profiles/${me.steam_pending}/?xml=1&l=english&_=${Date.now()}`,
        { headers: { "User-Agent": "Cheevio" } });
      if (response.ok) xml = await response.text();
    } catch {}
    if (!xml) return { status: 502, body: { error: "Steam didn't answer. Try again in a minute." } };
    const field = (tag) => (xml.match(new RegExp(`<${tag}>(?:<!\\[CDATA\\[)?([\\s\\S]*?)(?:\\]\\]>)?</${tag}>`)) ?? [])[1] ?? "";
    if (field("privacyState") && field("privacyState") !== "public") {
      return { status: 400, body: { error: "Your Steam profile is private, so Cheevio can't see the summary. Make it public for a minute." } };
    }
    if (!field("summary").toLowerCase().includes(me.steam_code.toLowerCase())) {
      return { status: 400, body: { error: "The code isn't in your Steam profile summary yet. (Saved? Steam can take a minute to show it.)" } };
    }
    const name = cleanText(field("steamID"), 64);
    const avatar = /^https:\/\/[^\s"<>]+$/.test(field("avatarFull").trim()) ? field("avatarFull").trim() : "";
    this.sql.exec("UPDATE accounts SET steamid = NULL, steam_name = NULL, steam_avatar = NULL WHERE steamid = ? AND id != ?", me.steam_pending, me.id);
    this.sql.exec("UPDATE accounts SET steamid = ?, steam_name = ?, steam_avatar = ?, steam_pending = NULL, steam_code = NULL WHERE id = ?",
      me.steam_pending, name, avatar, me.id);
    return { body: { steam: { steamid: me.steam_pending, name, avatar } } };
  },

  /** The latest from the accounts you follow and your friends: cheevo unlocks here (perfected games: cheevio.js). */
  feed(me, now) {
    const rows = this.sql.exec(`SELECT a.* FROM accounts a WHERE a.id IN (
        SELECT followee FROM follows WHERE follower = ?1
        UNION SELECT CASE WHEN a = ?1 THEN b ELSE a END FROM friends WHERE (a = ?1 OR b = ?1) AND status = 'friends')
      AND a.id NOT IN (SELECT blocked FROM blocks WHERE owner = ?1)`, me.id).toArray();
    const since = now - FEED_DAYS * 86400;
    const items = [];
    for (const row of rows) {
      let unlocked = {};
      try { unlocked = JSON.parse(row.data || "{}")?.feats?.unlocked ?? {}; } catch {}
      for (const [id, at] of Object.entries(unlocked)) {
        if (Number(at) > since) items.push({ who: row.name, item: `feat:${id}`, at: Number(at) });
      }
    }
    items.sort((a, b) => b.at - a.at);
    const kept = items.slice(0, FEED_ITEMS);
    const people = rows.map((row) => ({ ...this.card(row), steamid: row.steamid ?? "" }));
    return { body: { items: kept, people, reactions: this.reactionsFor(me, rows.map((row) => row.id)) } };
  },

  /** The GGs on these accounts' unlocks: { "<name>|<item>": { count, mine } }. */
  reactionsFor(me, ids) {
    const out = {};
    if (!ids.length) return out;
    const marks = ids.map(() => "?").join(",");
    for (const r of this.sql.exec(`SELECT a.name, r.item, COUNT(*) AS n, MAX(r.author = ?) AS mine FROM reactions r JOIN accounts a ON a.id = r.target
      WHERE r.target IN (${marks}) GROUP BY r.target, r.item`, me.id, ...ids).toArray()) {
      out[`${r.name}|${r.item}`] = { count: r.n, mine: Boolean(r.mine) };
    }
    return out;
  },
};
