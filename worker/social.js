/* Cheevio: social.js
   The social side of Cheevio accounts (accounts.js keeps the accounts themselves). Every account has a
   public profile (?p=<name> on the site): its cheevos, a showcase of up to SHOWCASE of them, a Steam
   profile once proven (a code put in its Steam profile summary), followers, friends, a guestbook and GG
   reactions on its unlocks. Kept in the same Durable Object as the accounts (one for the whole site):

     follows    who follows whom (one way)
     friends    a friendship (a < b), "pending" (asked by `asker`) or "friends"
     comments   guestbook entries on a profile (parent: the entry a reply is under)
     mentions   the accounts @named in a comment (who was told, and when)
     reports    who reported which comment, for the owner's page (seen: the owner looked and let it be)
     reactions  a GG on one of a profile's unlocks (item: "feat:<id>" or "perfect:<appid>"), one per person
     blocks     who blocked whom: a blocked account can't follow, befriend, write or react to the blocker
     help       games an account wants help with (Hunting buddies: its friends see them)
     help_offers  a friend's "I can help" on one of those
     helped     who offered whom help with what, kept after the request is taken out (Better Together)
     chats      the help chat of two friends (a < b) about one game (asker: whose request it was; read_a, read_b: the last
                message each has seen; hide_a, hide_b: up to where it's off their list), and chat_messages in it. Gone CHAT_DAYS after the last message (tidy).
     chat_reports  who reported which chat: only then the owner can read it, up to when it was reported (adminChats)
     thanks     who thanked whom for the help with which game ("We did it": Helped N hunters on a profile)
     hunt_votes  how hard a game is (1 to 10) and the hours it took, by those who have it perfect: one per Steam profile
     hunt_missable  the achievements hunters who have them say can be missed: one mark per Steam profile
     hunt_marks     the same for the other kinds (MARK_KINDS): "online" (needs other players), "gone" (can't be unlocked anymore);
                    and "works": this hunter unlocked it (created: when) after others said it's gone (noteStillWorks)
     warnings   the owner's warnings to an account (in its bell, and counted on the owner's page)
     account_notes  the owner's private notes on an account
     bin, binned  comments the owner deleted, for BIN_DAYS: one bin row a delete, and in binned each row it took
     hunter_numbers  the last hunter number given
   Everyone sees an account by its name (what it signs in with too; card). Each also has a number, in the order
   they joined (never changed or given again): old ?hunter=<number> links, and { name: "Hunter #42" }, still find it
   (findAccount). Who sees its Steam side is its own choice (steam_show, seesSteam).
   Notifications aren't kept on their own: they're read out of these tables (alertsOf), newer than alerts_seen.

   POST /account/<action> (see accounts.js); without signing in (a sign-in, when there is one, adds how the
   viewer stands with the profile):
     profile  { name }              → { profile, viewer }
     people   { name, kind }        → { people: [{ name, number, avatar, banner, online, cheevos, following, followsYou, self }] }
                                       kind: followers, following, friends (avatar: only when their Steam side shows to you)
     gg-list  { name, item }        → { people: [{ name, number, at }] }   who gave a GG on one of their unlocks, the latest first
     by-steam { steamid }           → { account: { name, number, cheevos, followers, friends } or null, viewer }
                                       the account a Steam profile is proven to (the site's ?u= page shows it); null when its owner hides that
   signed in:
     follow / unfollow / friend-add / friend-remove / block / unblock   { name } → { viewer }
     friends  {}                    → { friends, incoming, outgoing }  (names)
     comment  { name, text, reply } → { comment }   reply: the id of the guestbook entry it answers (one level deep)
     comment-edit { id, text }      → { comment }   the author's own entry or reply, edited (its @names re-read)
     comment-delete { id }          → {}   (the author's, or anything on your own profile; its replies go with it)
     comment-pin { id, on }         → { pinned }   one entry kept on top of your own guestbook (its id, or 0)
     layout   { main, side, off }   → { layout }   your Overview: its cards' order in each column, and the hidden ones (LAYOUT)
     comment-react { id, emoji, on } → { reactions }   an emoji (one of COMMENT_EMOJIS) on a guestbook entry
     react    { name, item, on }    → { count, mine }
     showcase { ids }               → { showcase }
     favorite-add { appid } / favorite-remove { appid } → { favorites: [{ appid, name, header }] }   at most FAVORITES
     hunt-add { appid } / hunt-remove { appid } → { hunts: [{ appid, name, header, wants }] }   "Hunting right now": at most HUNTS
     hunt-wants { appid, achievements } → { hunts }   the achievements shown under a pinned game: up to HUNT_WANTS picked
                                       (their ids; none: the next ones, picked by accounts.js). Named by accounts.js, and kept.
     perfects-show { mode, appids } → { perfectsShow }   which perfect games the Overview shows: "recent" (the usual),
                                       "oldest", or "chosen" (appids: at most PERFECT_PICKS, in order; accounts.js keeps
                                       only the ones that are perfect)
     help-add { appid, note, achievements } / help-remove { appid }   → { help }   at most HELP_MAX games, each with up to
                                       HELP_WANTS achievements (their ids; none: the whole game). Again for the same game: changed.
                                       (names and pictures: looked up by accounts.js as a game is added, and kept)
     steam-show { who }             → { steamShow }  who sees their Steam side: "everyone", "friends" (the default) or "nobody"
     help-offer { name, appid, on } → { mine }       "I can help", on a friend's game
     chat { name, appid }           → { chat: { who, game, wants, asked, done, over, closed, mySteam, messages } }   the help chat with
                                       a friend about a game (chatWith), and its messages seen from now on
     chat-say { name, appid, text } → { chat }       a message in it (at most CHAT_MAX characters)
     chat-done { name, appid }      → { chat }       "We did it", by the one who asked: the request goes, and the helper is thanked
     chat-hide { name, appid }      → {}             off your list, until someone writes again
     chat-report { name, appid }    → {}             the chat shown to the owner, as it is now
     buddies  {}                    → { items, linked, listed }   friends' games that need help, and that you own (accounts.js)
     my-games {}                    → { linked, games }   every game on your Steam account: [{ appid, name }] (accounts.js; null: couldn't be read)
     alerts   {}                    → { items, seen }  your notifications (ALERT_DAYS back), and all seen from now on
     alerts-mute { muted }          → { muted }   the kinds of notification you don't want (ALERT_GROUPS): not listed, not counted
     here     {}                    → { alerts, chats }   how many new notifications, and new chat messages (rooms.js); they have Cheevio open, on any page (asked once a minute): their online status
     online   { show }              → { online }   show their online status on their profile, or not (nothing is kept then)
     banner   { id }                → { banner }   the profile banner's colours (one of BANNERS, or "frost" for an xmasHunter; "": black)
     lights   { on }                → { lights }   the Xmas lights on the profile's banner (on unless turned off; an xmasHunter's only)
     steam-code { steamid }         → { code, steamid }   (cheevio.js turns the profile link into the steamid)
     steam-verify {}                → { steam }           the code found in that profile's summary
     steam-unlink {}                → {}
     board-hide { hide }            → { hidden, by }  the linked Steam profile left off the boards (true: still counted, nothing lost) or back (false); none: only asks
                                       (by: "self", or "owner" when Cheevio took it off: then only Cheevio can put it back)
     feed     {}                    → { items, people, social }   the latest from the accounts you follow and your friends: their unlocks
                                       (items), and whom they followed, befriended or wrote to (social: FEED_SOCIAL)
     ach-comments { appid, ach_id } → { comments, count }   (public) one achievement's global thread, with replies and reactions
                                       (helped: { count, mine }; has: true when its writer has the achievement, and you may see that)
     ach-counts { appid }           → { counts }   (public) how many comments each of a game's achievements has: { <ach_id>: n }
     hunt-notes { appid }           → { votes: { count, hard, hours }, mine: { hard, hours } or null, missable: { <ach_id>: { count, mine } },
                                       marks: { online: (as missable), gone: (its count is 0 until GONE_SHOWN hunters say so: see marksOf) } }
                                       (public) what hunters say about a game: how hard (the average), the hours to perfect it (the middle vote),
                                       and what can be missed
     comments-older { name, before } → { comments, left, before }   (public) a guestbook's entries before that one (COMMENTS_SHOWN
                                       at a time), how many are left after them, and where to go on from
     comment-report { id }          → {}   someone else's comment, anywhere, told to the owner (once each, REPORTS_A_DAY at most)
     ach-comment { appid, ach_id, text, reply } → { comment }   a comment on it (reply: the entry it answers, one level deep)
     ach-comment-edit { id, text }  → { comment }   the author's own, edited (its @names re-read)
     ach-comment-delete { id }      → {}   (the author's; its replies go with it)
     ach-comment-react { id, emoji, on } → { reactions }   an emoji on one of its entries
     ach-comment-helped { id, on }  → { helped }   "This helped me", on someone else's: the most helpful come first
     hunt-vote { appid, hard, hours } → { votes, mine }   your vote on a game you have perfect and played (checked by accounts.js: huntOk, played); hard 0: taken back
     hunt-miss { appid, ach_id, on, kind } → { mark: { count, mine } }   "this can be missed" (or another of MARK_KINDS), or taken back:
                                       on an achievement you have, "gone" on any of a game you play (huntOk too)
   @name in a comment's text tells that account (a notification): at most MENTIONS_MAX names, read when the comment is written or edited.
   The profile (your own), follow, friend-add, friend-remove, comment, comment-react, react, help-offer and alerts answers may carry `earned`: the ids of the cheevos
   about two accounts that you have earned (js/app.js unlocks them: noteEarned).
   Steam facts (Hunt Score, perfected games, game names) are added by cheevio.js, which has the Scoreboard. */

import { RegExpMatcher, englishDataset, englishRecommendedTransformers } from "obscenity";

const NAME = /^[A-Za-z0-9_-]{3,20}$/;
const KNOWN_NAME = /^(?=.{1,32}$)[\p{L}\p{N}_.-]+(?: [\p{L}\p{N}_.-]+)*$/u;   // any name an account can have (accounts.js: KNOWN_NAME)
// The owner's Steam profile (cheevio.js and js/app.js use it too): the account linked to it is the owner's,
// badge or not (their mark as its picture, everywhere).
export const OWNER_STEAMID = "76561198236452270";
// The owner's Cheevio account (its name, lower case: name_key in accounts.js; the OWNER_ACCOUNT variable overrides it).
export const OWNER_ACCOUNT = "sylent";
// The owner's log (adminLog): how long a line is kept, and the words of a comment or note in it.
const LOG_DAYS = 365;
const LOG_WORDS_DAYS = 90;
const LOG_WORDS = "('comment-delete', 'comment-ok', 'help-delete', 'help-ok', 'message')";   // (a warning's reason stays, as a ban's)
const GROWTH_DAYS = 30;
const PROBLEM_DAYS = 14;      // the owner's list of what went wrong (problems.js): how long one stays after it last came
const PROBLEMS_MAX = 200;
const PROBLEM_BAD = 20;       // this many times within a day: "bad" (red, and in the owner's bell)
const WORDS_MAX = 300;        // the owner's own words for the filter
const MESSAGE_MAX = 300;      // a message to one account
const BIN_DAYS = 7;           // comments the owner deleted can be put back this long
const BIN_SHOWN = 2;          // the words of this many of them are listed
const HOURS_MAX = 5000;       // a vote on the hours a game took
const MARKS_A_DAY = 100;      // "this can be missed" and the other marks, by one account
const MARK_KINDS = ["miss", "online", "gone"];   // can be missed (in hunt_missable), needs other players, can't be unlocked anymore
const GONE_SHOWN = 5;         // hunters who must say "can't be unlocked anymore" before anyone sees it (the page's words say 5 too)
const VOTE_ACCOUNT_AGE = 7 * 86400;   // a Cheevio account at least this old votes on how hard a game is, and says "gone"
// So "gone" stays true: said only by an account old enough (VOTE_ACCOUNT_AGE), about so many achievements a day, not by who unlocked it
// lately; it counts for a year (say it again to renew it), and each hunter who unlocks it meanwhile takes one away.
const GONE_A_DAY = 5;
const GONE_LATELY = 90 * 86400;
const GONE_LASTS = 365 * 86400;
const CHAT_MAX = 500;         // characters in a help chat's message (js/app.js: CHAT_MAX is the same)
const CHAT_DAYS = 30;         // a help chat goes this long after its last message
const CHAT_SHOWN = 200;       // messages of one listed, the latest
const CHAT_A_DAY = 300;       // messages by one account
const NOTES_MAX = 50;         // the owner's private notes on one account
// The owner's backup: these tables, without the columns that could open an account (and never the sessions, passkeys or
// wrong tries). A part is at most BACKUP_ROWS rows, or about BACKUP_BYTES.
// (Not the chats: nobody but those in them reads those, unless one is reported. Nor the profile photos.)
const BACKUP_TABLES = ["accounts", "old_names", "hunter_numbers", "follows", "friends", "comments", "mentions", "reports", "reactions",
  "comment_reactions", "blocks", "help", "help_offers", "helped", "thanks", "hunt_votes", "hunt_missable", "hunt_marks", "owner_notes", "warnings", "account_notes", "bin", "binned", "my_words", "admin_log", "active_days", "switched_off"];
const BACKUP_SECRET = /pass|recover|token|secret|^(?:failed|locked_until|usage|steam_code|steam_pending)$/i;
const BACKUP_ROWS = 1000;
const BACKUP_BYTES = 2_000_000;
const BACKUP_STEP = 1e12;     // a part's number: its table × this, plus the last row's id before it
// What a frozen account (adminFreeze) can still do, past the public looks: look around, take its own things back, and
// choose who sees it. Not its sign-ins, its name or its deletion: it may be frozen because someone else has it.
const FROZEN_CAN = ["me", "save", "passkeys", "devices", "export", "logout", "friends", "here", "feed", "buddies", "my-games", "alerts", "alerts-mute",
  "online", "steam-show", "board-hide", "unfollow", "friend-remove", "block", "unblock", "comment-delete", "ach-comment-delete", "help-remove", "chat", "chat-hide", "chat-report", "photo-remove",
  "rooms", "room", "room-mute", "room-hide", "room-leave", "room-report", "room-delete", "chat-from"];
export const SHOWCASE = 6;
// The banner colours an account can pick (js/app.js: BANNERS has the colours themselves).
const BANNERS = ["crimson", "ember", "gold", "forest", "teal", "ocean", "violet", "plum", "slate", "midnight", "aurora", "dusk",
  "rose", "copper", "lime", "ice", "blood-moon", "toxic", "sunset", "steel", "sakura", "deep-sea", "mint", "mono"];
/** Joined in December 2026 (UTC): the "Xmas 2026" badge, the Frost banner and the Xmas lights are theirs only (js/app.js has it too). */
const xmasHunter = (created) => created >= Date.UTC(2026, 11, 1) / 1000 && created < Date.UTC(2027, 0, 1) / 1000;
const COMMENT_MAX = 280;              // characters, in a guestbook (js/app.js has both)
const ACH_COMMENT_MAX = 600;          // characters, under an achievement (tips take more words)
const MENTIONS_MAX = 5;               // @names told in one comment
const HELPED = "helped";              // "This helped me": kept with the emojis on a comment, but not one of them
const COMMENTS_SHOWN = 50;
const COMMENT_GAP = 15;               // seconds between one account's comments
const REPORTS_A_DAY = 20;             // comments one account reports in a day
const COMMENTS_A_DAY = 30;            // one account's comments, anywhere, in a day
const FOLLOWS_MAX = 500;
const FRIENDS_MAX = 300;
const FEED_DAYS = 30;
const FEED_ITEMS = 80;
// Cheevio's own emojis, ":name:" in texts (js/app.js: OWN_EMOJIS, which has a few newer ones too): Full Set takes all of these.
const OWN_EMOJIS = ["smile", "grin", "laugh", "lol", "wink", "tongue", "cool", "love", "blush", "cry", "sad", "angry",
  "surprised", "sleepy", "think", "dead", "skull", "party", "zip", "gg", "fire", "trophy", "medal", "diamond", "perfect",
  "levelup", "unlocked", "locked", "gamepad", "hourglass", "broken",
  "sweat", "facepalm", "sus", "ghost", "heart", "crown", "gem", "coin", "dice", "sword", "bug", "popcorn", "coffee", "check", "progress", "f"];
// The ones added since: Full Set doesn't ask for them.
const NEWER_EMOJIS = ["pog", "kappa", "ez", "sadge", "clown", "salt", "w", "l", "99", "1hp", "backlog", "touchgrass", "missable", "lag", "flamey", "rng", "sniped", "loot", "potion", "brb"];
// The emojis a guestbook entry, comment or chat message (rooms.js) can get, each once per person: all that can be written (js/app.js: WRITE_EMOJIS and
// COMMENT_EMOJIS). The first ones have a name, the other standard ones are their own; "gg" is the old text.
export const COMMENT_EMOJIS = ["gg", "heart", "fire", "laugh", "party", "wow", "trophy", "clap", "thumbsup", "hundred", "skull", "eyes", "sob",
  "sunglasses", "salute", "rocket", ...[...OWN_EMOJIS, ...NEWER_EMOJIS].map((name) => `own-${name}`),
  "😀", "🤣", "😊", "😍", "🤔", "😢", "😡", "🙌", "🥇", "⭐", "✨", "🎮", "🕹️", "👾",
  "🤝", "😤", "😅", "😉", "😇", "🥰", "😜", "🥳", "🤩", "🤯", "😱", "🥶", "😴", "🙄",
  "😬", "🥲", "😈", "🤡", "👻", "🤖", "💪", "🙏", "👋", "🤞", "🫶", "💔", "🎯", "👑",
  "💎", "⚔️", "🎲"];
// The old set's (until 2026-12-16), on guestbook entries: as the new one nearest (js/app.js: OLD_EMOJIS too).
const OLD_EMOJIS = { rage: "angry", shock: "surprised", champ: "trophy" };
const LEFT_ON_READ = 30 * 86400;      // seconds a friend request waited (Left on Read)
const FAVORITES = 21;                 // (js/app.js: FAVORITES is the same)
const HUNTS = 7;                      // games pinned as "Hunting right now" (js/app.js: HUNTS is the same)
export const HUNT_WANTS = 4;          // achievements picked under one of them (js/app.js: HUNT_WANTS is the same)
const PERFECT_PICKS = 13;             // perfect games picked for the Overview's wall (js/app.js: PERFECT_PICKS is the same)
const PERFECTS_MODES = ["recent", "oldest", "chosen"];
const REPLIES_MAX = 50;               // under one guestbook entry
// The cards on a profile's Overview, by column, in their usual order (js/app.js: drawOverview makes them).
const LAYOUT = {
  main: ["perfects", "hunting", "favorites", "showcase", "latest", "guestbook"],
  side: ["type", "neighbours", "mutual", "help", "progress", "friends", "steam"],
};
const NEIGHBOURS = 8;                 // hunters shown who joined the same week as a profile's (neighboursOf)
const MUTUAL_SHOWN = 12;              // friends in common shown (mutualOf)
const HELP_MAX = 5;                   // games an account can ask help with at once
const HELP_NOTE_MAX = 140;
export const HELP_WANTS = 3;          // achievements picked in one of those games (js/app.js: HELP_WANTS is the same)
const STEAM_SHOW = ["everyone", "friends", "nobody"];
const ALERT_DAYS = 30;                // how far back notifications go (friend requests waiting: however old)
const ALERTS_SHOWN = 60;
// Actions that can't change anyone's notifications: the counts kept in memory stay (newAlerts).
const ALERT_READS = ["profile", "people", "by-steam", "who-online", "friends", "feed", "here", "online", "banner", "showcase",
  "favorite-add", "favorite-remove", "buddies", "my-games", "gg-list", "comment-pin", "layout", "steam-show", "steam-code", "steam-verify", "steam-unlink", "board-hide",
  "hunt-add", "hunt-remove", "hunt-wants", "perfects-show", "ach-comments", "ach-counts", "comments-older", "comment-report", "ach-comment-helped",
  "hunt-notes", "hunt-vote", "hunt-miss", "chat", "chat-hide", "chat-report"];   // (chat, chat-hide, chat-report: they clear what they change)
// What an account can turn off (js/app.js: ALERT_GROUPS names them), and the notifications (ALERTS) in each.
const ALERT_GROUPS = { follows: ["follow"], requests: ["request", "friend"], guestbook: ["comment"], replies: ["reply", "ach-reply"],
  mentions: ["mention"], reactions: ["gg", "emoji"], help: ["offer", "thanks"], plans: ["plan"] };
/** The groups an account turned off. */
export const mutedOf = (row) => { try { return JSON.parse(row?.alerts_muted || "[]"); } catch { return []; } };
// The notifications, a query each (one UNION of them all is too much for Cloudflare's SQLite: at most 5 parts).
// ?1: the account, ?2: only after this.
const ALERTS = {
  follow: "SELECT follower AS who, created AS at, '' AS item, '' AS text, '' AS place FROM follows WHERE followee = ?1 AND created > ?2",
  request: `SELECT asker AS who, created AS at, '' AS item, '' AS text, '' AS place FROM friends
    WHERE (a = ?1 OR b = ?1) AND status = 'pending' AND asker != ?1 AND created > ?2`,
  friend: `SELECT CASE WHEN a = ?1 THEN b ELSE a END AS who, created AS at, '' AS item, '' AS text, '' AS place FROM friends
    WHERE (a = ?1 OR b = ?1) AND status = 'friends' AND asker = ?1 AND created > ?2`,
  comment: "SELECT author AS who, created AS at, '' AS item, text, '' AS place FROM comments WHERE profile = ?1 AND author != ?1 AND parent IS NULL AND created > ?2",
  // A reply on your entry, or on your profile (item "mine": on your own entry).
  reply: `SELECT r.author AS who, r.created AS at, CASE WHEN c.author = ?1 THEN 'mine' ELSE '' END AS item, r.text, (SELECT name FROM accounts WHERE id = r.profile) AS place
    FROM comments r JOIN comments c ON c.id = r.parent WHERE (c.author = ?1 OR r.profile = ?1) AND r.author != ?1 AND c.profile NOT LIKE 'ach:%' AND r.created > ?2`,
  // A reply to your achievement comment. place carries the thread key "ach:<appid>:<ach id>": the page links to the game.
  "ach-reply": `SELECT r.author AS who, r.created AS at, '' AS item, r.text, r.profile AS place
    FROM comments r JOIN comments c ON c.id = r.parent WHERE c.author = ?1 AND r.author != ?1 AND c.profile LIKE 'ach:%' AND r.created > ?2`,
  // @named in a comment. place: the thread key "ach:…", or the guestbook owner's name. (A reply to their own
  // comment already tells them: no second notification for the same words.)
  mention: `SELECT c.author AS who, c.created AS at, '' AS item, c.text,
    CASE WHEN c.profile LIKE 'ach:%' THEN c.profile ELSE (SELECT name FROM accounts WHERE id = c.profile) END AS place
    FROM mentions m JOIN comments c ON c.id = m.comment
    WHERE m.account = ?1 AND c.author != ?1 AND COALESCE(m.gone, 0) = 0 AND m.created > ?2
      AND NOT EXISTS (SELECT 1 FROM comments parent WHERE parent.id = c.parent AND parent.author = m.account)`,
  gg: "SELECT author AS who, created AS at, item, '' AS text, '' AS place FROM reactions WHERE target = ?1 AND created > ?2",
  emoji: `SELECT r.author AS who, r.created AS at, r.emoji AS item, c.text, (SELECT name FROM accounts WHERE id = c.profile) AS place
    FROM comments c JOIN comment_reactions r ON r.comment = c.id WHERE c.author = ?1 AND r.author != ?1 AND c.profile NOT LIKE 'ach:%' AND r.created > ?2`,
  offer: `SELECT o.author AS who, o.created AS at, CAST(o.appid AS TEXT) AS item, h.name AS text, '' AS place FROM help_offers o
    JOIN help h ON h.account = o.account AND h.appid = o.appid WHERE o.account = ?1 AND o.created > ?2`,
  // A planned time (rooms.js) you're in, half an hour before. item: the chat, text: the game, place: when it is.
  plan: `SELECT m.author AS who, MAX(p.at - 1800, a.created) AS at, CAST(m.room AS TEXT) AS item, json_extract(m.data, '$.name') AS text, CAST(p.at AS TEXT) AS place
    FROM room_answers a JOIN room_plans p ON p.message = a.message JOIN room_messages m ON m.id = a.message JOIN room_people x ON x.room = m.room AND x.account = a.account
    WHERE a.account = ?1 AND a.yes = 1 AND MAX(p.at - 1800, a.created) > ?2 AND p.at - 1800 <= CAST(strftime('%s', 'now') AS INTEGER)`,
  thanks: "SELECT account AS who, created AS at, CAST(appid AS TEXT) AS item, name AS text, '' AS place FROM thanks WHERE author = ?1 AND created > ?2",
};
// What the accounts you follow and your friends (FEED_PEOPLE) did with others, for the feed: all of it public on
// their profiles. Nothing done to you: that's a notification. ?1: your id, ?2: since when. (Cloudflare allows few
// UNIONs in one query: one query each.)
const FEED_PEOPLE = `SELECT followee FROM follows WHERE follower = ?1
  UNION SELECT CASE WHEN a = ?1 THEN b ELSE a END FROM friends WHERE (a = ?1 OR b = ?1) AND status = 'friends'`;
const FEED_SOCIAL = {
  follow: "SELECT follower AS who, followee AS whom, created AS at, '' AS text FROM follows WHERE created > ?2",
  // (Once, even with both of them yours.)
  friend: `SELECT CASE WHEN a IN (${FEED_PEOPLE}) THEN a ELSE b END AS who, CASE WHEN a IN (${FEED_PEOPLE}) THEN b ELSE a END AS whom, created AS at, '' AS text
    FROM friends WHERE status = 'friends' AND created > ?2`,
  comment: "SELECT author AS who, profile AS whom, created AS at, text FROM comments WHERE author != profile AND parent IS NULL AND profile NOT LIKE 'ach:%' AND created > ?2",
};
const ONLINE_SECONDS = 130;           // the page says "here" every minute: two missed and they're offline
const ONLINE_LISTED = 30;             // members named in the top bar's "who's online" (the rest: "and N more")
const LAST_SEEN_EVERY = 600;          // seconds between writes of when an account was last here (in between: in memory)
const ITEM = /^(feat:[a-z0-9-]{1,40}|perfect:\d{1,10})$/;

/** Text from a person: no control characters, no runs of blank lines, trimmed, at most `max`. */
export const cleanText = (text, max) => String(text ?? "").replace(/[\u0000-\u0009\u000b-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, "")
  .replace(/\n{3,}/g, "\n\n").trim().slice(0, max);

// --- The word filter on guestbook comments ---------------------------------------------------------------------
// The obscenity package's English list (it sees through l33t, s p a c e s and r-e-p-e-a-t-s, and leaves words that
// only contain one alone, like Scunthorpe). A match flags the comment for the owner's page (?admin=comments): it's
// still posted. "serious": a slur (SLURS); "language": the rest (swearing, sex words). English only.
const SLURS = new Set(["abo", "abeed", "africoon", "arabush", "boonga", "chingchong", "chink", "dyke", "fag", "kike", "negro", "nigger",
  "retard", "spastic", "tranny", "rape"]);
let wordMatcher = null;

/** The filter's verdict on a comment: "" when clean, else JSON { level: "serious" or "language", words }. */
export function commentFlag(text) {
  wordMatcher ??= new RegExpMatcher({ ...englishDataset.build(), ...englishRecommendedTransformers });
  const words = [...new Set(wordMatcher.getAllMatches(String(text ?? ""), true)
    .map((match) => englishDataset.getPayloadWithPhraseMetadata(match).phraseMetadata?.originalWord).filter(Boolean))];
  if (!words.length) return "";
  return JSON.stringify({ level: words.some((word) => SLURS.has(word)) ? "serious" : "language", words });
}

/** Text as the owner's words are compared: small letters, no accents, single spaces. */
const fold = (text) => String(text ?? "").normalize("NFD").replace(/\p{M}+/gu, "").toLowerCase().replace(/\s+/g, " ").trim();
/** Finds one of the owner's words in folded text: as a word of its own, or with a * at its end, however it goes on. */
function wordFinder(word) {
  const open = word.endsWith("*");
  const plain = fold(word.replace(/\*+$/, "")).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?<![\\p{L}\\p{N}])${plain}${open ? "" : "(?![\\p{L}\\p{N}])"}`, "u");
}

/** The social tables (called from the Accounts constructor). */
export function socialTables(sql) {
  for (const [column, type] of [["steamid", "TEXT"], ["steam_name", "TEXT"], ["steam_avatar", "TEXT"],
    ["steam_pending", "TEXT"], ["steam_code", "TEXT"], ["showcase", "TEXT"], ["badge", "TEXT"], ["banner", "TEXT"],
    ["last_seen", "INTEGER"], ["hide_online", "INTEGER DEFAULT 0"], ["here_at", "INTEGER"],
    ["bio", "TEXT"], ["title", "TEXT"], ["favorites", "TEXT"], ["alerts_seen", "INTEGER"], ["pinned", "INTEGER"], ["layout", "TEXT"], ["number", "INTEGER"], ["steam_show", "TEXT"], ["hunts", "TEXT"], ["perfects_show", "TEXT"],
    ["comment_ban", "INTEGER DEFAULT 0"], ["comment_ban_why", "TEXT"], ["frozen", "INTEGER DEFAULT 0"], ["frozen_why", "TEXT"], ["alerts_muted", "TEXT"],
    // The Cheevio level's own parts (cheevio.js works out the Steam-side ones): playtime since the level
    // existed (xp_last: the library's minutes at the last look, the baseline), the visit streak, GGs given.
    ["xp_play", "INTEGER"], ["xp_last", "INTEGER"], ["xp_visit", "INTEGER"], ["xp_visit_day", "INTEGER"],
    ["xp_streak", "INTEGER"], ["xp_gg", "INTEGER"], ["xp_gg_day", "INTEGER"], ["lights_off", "INTEGER"], ["xp_all", "INTEGER"],
    ["photo", "TEXT"], ["photo_day", "INTEGER"], ["photo_n", "INTEGER"]]) {
    if (!sql.exec("SELECT 1 FROM pragma_table_info('accounts') WHERE name = ?", column).toArray().length) {
      sql.exec(`ALTER TABLE accounts ADD COLUMN ${column} ${type}`);
    }
  }
  sql.exec("CREATE INDEX IF NOT EXISTS accounts_steamid ON accounts (steamid)");
  sql.exec("CREATE INDEX IF NOT EXISTS accounts_here ON accounts (here_at)");   // who's online (whoOnline)
  sql.exec("CREATE UNIQUE INDEX IF NOT EXISTS accounts_number ON accounts (number)");
  sql.exec("CREATE INDEX IF NOT EXISTS accounts_created ON accounts (created)");   // (Joined the same week: neighboursOf)
  // Profile photos: JPEG, at most one of each state an account: 'wait' (only its owner and Cheevio's owner see it) and
  // 'live' (everyone; its id is also in accounts.photo, which the lists read). Not in the backup.
  sql.exec("CREATE TABLE IF NOT EXISTS photos (id TEXT PRIMARY KEY, account TEXT, state TEXT, bytes BLOB, created INTEGER, UNIQUE (account, state))");
  sql.exec("CREATE TABLE IF NOT EXISTS hunter_numbers (last INTEGER)");
  giveNumbers(sql);
  sql.exec("CREATE TABLE IF NOT EXISTS follows (follower TEXT, followee TEXT, created INTEGER, PRIMARY KEY (follower, followee))");
  sql.exec("CREATE INDEX IF NOT EXISTS follows_followee ON follows (followee)");
  sql.exec("CREATE TABLE IF NOT EXISTS friends (a TEXT, b TEXT, status TEXT, asker TEXT, created INTEGER, PRIMARY KEY (a, b))");
  sql.exec("CREATE INDEX IF NOT EXISTS friends_b ON friends (b)");
  sql.exec("CREATE TABLE IF NOT EXISTS comments (id INTEGER PRIMARY KEY AUTOINCREMENT, profile TEXT, author TEXT, text TEXT, created INTEGER)");
  sql.exec("CREATE INDEX IF NOT EXISTS comments_profile ON comments (profile, created)");
  sql.exec("CREATE INDEX IF NOT EXISTS comments_author ON comments (author, created)");
  if (!sql.exec("SELECT 1 FROM pragma_table_info('comments') WHERE name = 'parent'").toArray().length) sql.exec("ALTER TABLE comments ADD COLUMN parent INTEGER");
  sql.exec("CREATE INDEX IF NOT EXISTS comments_parent ON comments (parent)");
  sql.exec("CREATE TABLE IF NOT EXISTS mentions (comment INTEGER, account TEXT, created INTEGER, PRIMARY KEY (comment, account))");
  if (!sql.exec("SELECT 1 FROM pragma_table_info('mentions') WHERE name = 'gone'").toArray().length) sql.exec("ALTER TABLE mentions ADD COLUMN gone INTEGER DEFAULT 0");
  sql.exec("CREATE INDEX IF NOT EXISTS mentions_account ON mentions (account, created)");
  // The word filter's verdict on each comment (commentFlag): NULL not checked yet, "" clean, else JSON { level, words };
  // flag_ok: the owner looked and let it be.
  if (!sql.exec("SELECT 1 FROM pragma_table_info('comments') WHERE name = 'flag'").toArray().length) sql.exec("ALTER TABLE comments ADD COLUMN flag TEXT");
  if (!sql.exec("SELECT 1 FROM pragma_table_info('comments') WHERE name = 'flag_ok'").toArray().length) sql.exec("ALTER TABLE comments ADD COLUMN flag_ok INTEGER DEFAULT 0");
  if (!sql.exec("SELECT 1 FROM pragma_table_info('comments') WHERE name = 'edited'").toArray().length) sql.exec("ALTER TABLE comments ADD COLUMN edited INTEGER");   // (when)
  sql.exec("CREATE TABLE IF NOT EXISTS reports (comment INTEGER, account TEXT, created INTEGER, seen INTEGER DEFAULT 0, PRIMARY KEY (comment, account))");
  sql.exec("CREATE INDEX IF NOT EXISTS reports_account ON reports (account, created)");
  sql.exec("CREATE TABLE IF NOT EXISTS reactions (target TEXT, item TEXT, author TEXT, created INTEGER, PRIMARY KEY (target, item, author))");
  sql.exec("CREATE INDEX IF NOT EXISTS reactions_author ON reactions (author)");
  sql.exec("CREATE TABLE IF NOT EXISTS comment_reactions (comment INTEGER, emoji TEXT, author TEXT, created INTEGER, PRIMARY KEY (comment, emoji, author))");
  // (The old set's emojis on entries: as the new ones nearest; one already given with the new one: dropped.)
  for (const [old, now] of Object.entries(OLD_EMOJIS)) {
    sql.exec("UPDATE OR IGNORE comment_reactions SET emoji = ? WHERE emoji = ?", `own-${now}`, `own-${old}`);
    sql.exec("DELETE FROM comment_reactions WHERE emoji = ?", `own-${old}`);
  }
  sql.exec("CREATE INDEX IF NOT EXISTS comment_reactions_author ON comment_reactions (author)");
  sql.exec("CREATE TABLE IF NOT EXISTS blocks (owner TEXT, blocked TEXT, created INTEGER, PRIMARY KEY (owner, blocked))");
  sql.exec("CREATE INDEX IF NOT EXISTS blocks_blocked ON blocks (blocked)");
  sql.exec("CREATE TABLE IF NOT EXISTS help (account TEXT, appid INTEGER, name TEXT, header TEXT, note TEXT, created INTEGER, PRIMARY KEY (account, appid))");
  if (!sql.exec("SELECT 1 FROM pragma_table_info('help') WHERE name = 'wants'").toArray().length) sql.exec("ALTER TABLE help ADD COLUMN wants TEXT");
  // The word filter on its note, as on comments (flag, flag_ok), and when the note was last changed.
  for (const [column, type] of [["flag", "TEXT"], ["flag_ok", "INTEGER DEFAULT 0"], ["noted", "INTEGER"]]) {
    if (!sql.exec("SELECT 1 FROM pragma_table_info('help') WHERE name = ?", column).toArray().length) sql.exec(`ALTER TABLE help ADD COLUMN ${column} ${type}`);
  }
  // The owner's page: what the owner did (account: whose, so it can be forgotten with them), the emergency switches
  // turned off, and how many accounts had Cheevio open each UTC day (a number only, no names).
  sql.exec("CREATE TABLE IF NOT EXISTS admin_log (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER, what TEXT, who TEXT, note TEXT, account TEXT)");
  sql.exec("CREATE TABLE IF NOT EXISTS my_words (word_key TEXT PRIMARY KEY, word TEXT, stop INTEGER, added INTEGER)");
  sql.exec("CREATE TABLE IF NOT EXISTS owner_notes (id INTEGER PRIMARY KEY AUTOINCREMENT, account TEXT, text TEXT, created INTEGER)");
  sql.exec("CREATE INDEX IF NOT EXISTS owner_notes_account ON owner_notes (account, created)");
  // (steamid: whose game it is, so one Steam profile has one vote, whichever account it's linked to.)
  sql.exec("CREATE TABLE IF NOT EXISTS hunt_votes (appid INTEGER, steamid TEXT, account TEXT, hard INTEGER, hours INTEGER, created INTEGER, PRIMARY KEY (appid, steamid))");
  sql.exec("CREATE INDEX IF NOT EXISTS hunt_votes_account ON hunt_votes (account)");
  sql.exec("CREATE TABLE IF NOT EXISTS hunt_missable (appid INTEGER, ach_id TEXT, steamid TEXT, account TEXT, created INTEGER, PRIMARY KEY (appid, ach_id, steamid))");
  sql.exec("CREATE INDEX IF NOT EXISTS hunt_missable_account ON hunt_missable (account, created)");
  sql.exec("CREATE TABLE IF NOT EXISTS hunt_marks (appid INTEGER, ach_id TEXT, kind TEXT, steamid TEXT, account TEXT, created INTEGER, PRIMARY KEY (appid, ach_id, kind, steamid))");
  sql.exec("CREATE INDEX IF NOT EXISTS hunt_marks_account ON hunt_marks (account, created)");
  sql.exec("CREATE TABLE IF NOT EXISTS warnings (id INTEGER PRIMARY KEY AUTOINCREMENT, account TEXT, why TEXT, created INTEGER)");
  sql.exec("CREATE INDEX IF NOT EXISTS warnings_account ON warnings (account, created)");
  sql.exec("CREATE TABLE IF NOT EXISTS account_notes (id INTEGER PRIMARY KEY AUTOINCREMENT, account TEXT, text TEXT, created INTEGER)");
  sql.exec("CREATE INDEX IF NOT EXISTS account_notes_account ON account_notes (account, created)");
  // The bin. what: "one", "person" (account: whose) or "text" (who: the words looked for). binned: kind is the table a row
  // came from, or "pin" (the profile it was pinned on); author: whose row; main: not only a reply that went along.
  sql.exec("CREATE TABLE IF NOT EXISTS bin (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER, what TEXT, who TEXT, account TEXT)");
  sql.exec("CREATE TABLE IF NOT EXISTS binned (bin INTEGER, kind TEXT, comment INTEGER, profile TEXT, author TEXT, main INTEGER, row TEXT)");
  sql.exec("CREATE INDEX IF NOT EXISTS binned_bin ON binned (bin, kind)");
  // (day_from, day_count: how often within a day; bad_at: when that last became PROBLEM_BAD.)
  sql.exec(`CREATE TABLE IF NOT EXISTS problems (id INTEGER PRIMARY KEY AUTOINCREMENT, problem_key TEXT UNIQUE, what TEXT, text TEXT, first INTEGER, last INTEGER,
    count INTEGER, day_from INTEGER, day_count INTEGER, bad_at INTEGER)`);
  sql.exec("CREATE TABLE IF NOT EXISTS switched_off (which TEXT PRIMARY KEY)");
  sql.exec("CREATE TABLE IF NOT EXISTS active_days (day TEXT PRIMARY KEY, n INTEGER)");
  sql.exec("CREATE TABLE IF NOT EXISTS help_offers (account TEXT, appid INTEGER, author TEXT, created INTEGER, PRIMARY KEY (account, appid, author))");
  sql.exec("CREATE INDEX IF NOT EXISTS help_offers_author ON help_offers (author)");
  sql.exec(`CREATE TABLE IF NOT EXISTS chats (id INTEGER PRIMARY KEY AUTOINCREMENT, a TEXT, b TEXT, appid INTEGER, asker TEXT, name TEXT, header TEXT, wants TEXT,
    created INTEGER, last INTEGER, done INTEGER DEFAULT 0, read_a INTEGER DEFAULT 0, read_b INTEGER DEFAULT 0, UNIQUE (a, b, appid))`);
  for (const column of ["hide_a", "hide_b"]) {
    if (!sql.exec("SELECT 1 FROM pragma_table_info('chats') WHERE name = ?", column).toArray().length) sql.exec(`ALTER TABLE chats ADD COLUMN ${column} INTEGER DEFAULT 0`);
  }
  sql.exec("CREATE INDEX IF NOT EXISTS chats_b ON chats (b)");
  sql.exec("CREATE INDEX IF NOT EXISTS chats_last ON chats (last)");
  sql.exec("CREATE TABLE IF NOT EXISTS chat_messages (id INTEGER PRIMARY KEY AUTOINCREMENT, chat INTEGER, author TEXT, text TEXT, created INTEGER)");
  sql.exec("CREATE INDEX IF NOT EXISTS chat_messages_chat ON chat_messages (chat, id)");
  sql.exec("CREATE INDEX IF NOT EXISTS chat_messages_author ON chat_messages (author, created)");
  sql.exec("CREATE TABLE IF NOT EXISTS chat_reports (chat INTEGER, account TEXT, created INTEGER, seen INTEGER DEFAULT 0, PRIMARY KEY (chat, account))");
  sql.exec("CREATE TABLE IF NOT EXISTS thanks (account TEXT, appid INTEGER, author TEXT, name TEXT, created INTEGER, PRIMARY KEY (account, appid, author))");
  sql.exec("CREATE INDEX IF NOT EXISTS thanks_author ON thanks (author)");
  if (!sql.exec("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'helped'").toArray().length) {
    sql.exec("CREATE TABLE helped (account TEXT, appid INTEGER, author TEXT, created INTEGER, PRIMARY KEY (account, appid, author))");
    sql.exec("CREATE INDEX helped_author ON helped (author)");
    sql.exec("INSERT INTO helped SELECT account, appid, author, created FROM help_offers");   // (the offers from before this table)
  }
}

/** A hunter number for each account without one, in the order they joined: the next one ever (a deleted account's isn't given again). */
export function giveNumbers(sql) {
  for (const { id } of sql.exec("SELECT id FROM accounts WHERE number IS NULL ORDER BY created, rowid").toArray()) {
    if (!sql.exec("SELECT last FROM hunter_numbers").toArray().length) sql.exec("INSERT INTO hunter_numbers (last) VALUES (0)");
    sql.exec("UPDATE hunter_numbers SET last = last + 1");
    sql.exec("UPDATE accounts SET number = (SELECT last FROM hunter_numbers) WHERE id = ?", id);
  }
}

/** Replies to guestbook entries that are gone, and the emojis on any that are. */
function dropOrphans(sql) {
  sql.exec("DELETE FROM comments WHERE parent IS NOT NULL AND parent NOT IN (SELECT id FROM comments)");
  sql.exec("DELETE FROM comment_reactions WHERE comment NOT IN (SELECT id FROM comments)");
  sql.exec("DELETE FROM mentions WHERE comment NOT IN (SELECT id FROM comments)");
  sql.exec("DELETE FROM reports WHERE comment NOT IN (SELECT id FROM comments)");
}

/** Help chats' messages and reports, gone with the chat they were in. */
function dropChatOrphans(sql) {
  sql.exec("DELETE FROM chat_messages WHERE chat NOT IN (SELECT id FROM chats)");
  sql.exec("DELETE FROM chat_reports WHERE chat NOT IN (SELECT id FROM chats)");
}

/** In the bin: replies to entries that are nowhere any more, what was on them, and deletes with nothing left in them. */
function dropBinOrphans(sql) {
  sql.exec(`DELETE FROM binned WHERE kind = 'comments' AND json_extract(row, '$.parent') IS NOT NULL
    AND json_extract(row, '$.parent') NOT IN (SELECT id FROM comments) AND json_extract(row, '$.parent') NOT IN (SELECT comment FROM binned WHERE kind = 'comments')`);
  sql.exec("DELETE FROM binned WHERE kind <> 'comments' AND comment NOT IN (SELECT comment FROM binned WHERE kind = 'comments')");
  sql.exec("DELETE FROM bin WHERE id NOT IN (SELECT bin FROM binned)");
}

const dayOf = (seconds) => new Date(seconds * 1000).toISOString().slice(0, 10);
const flagOf = (flag) => { try { return flag ? JSON.parse(flag) : null; } catch { return null; } };
/** An account's comment ban: null, or { until (0: for good), why }. comment_ban: 0 none, 1 for good, else when it ends. */
export function banOf(row, now = Math.floor(Date.now() / 1000)) {
  const until = Number(row?.comment_ban) || 0;
  return !until || (until > 1 && until <= now) ? null : { until: until === 1 ? 0 : until, why: row.comment_ban_why || "" };
}
export const frozenOf = (row) => (row?.frozen ? { why: row.frozen_why || "" } : null);
const withReason = (text, why) => (why ? `${text} Reason: ${why}` : text);
/** The answer to a frozen account trying `action`, or null when it may. */
export function frozenAnswer(me, action) {
  if (!me?.frozen || FROZEN_CAN.includes(action)) return null;
  return { status: 403, body: { error: withReason("Your account is frozen: you can look around, but not change anything.", me.frozen_why) } };
}

/** Everything social about an account, gone (its deletion). */
export function dropSocial(sql, id) {
  for (const table of ["photos", "owner_notes", "warnings", "account_notes", "hunt_votes", "hunt_missable", "hunt_marks"]) sql.exec(`DELETE FROM ${table} WHERE account = ?`, id);
  // (Out of the bin too: what it wrote, what was on its profile, and the replies and emojis on those.)
  sql.exec("DELETE FROM binned WHERE author = ? OR profile = ?", id, id);
  dropBinOrphans(sql);
  sql.exec("UPDATE admin_log SET who = 'a deleted account', note = '', account = NULL WHERE account = ?", id);
  sql.exec("DELETE FROM follows WHERE follower = ? OR followee = ?", id, id);
  sql.exec("DELETE FROM friends WHERE a = ? OR b = ?", id, id);
  sql.exec("DELETE FROM comment_reactions WHERE author = ? OR comment IN (SELECT id FROM comments WHERE profile = ? OR author = ?)", id, id, id);
  sql.exec("DELETE FROM comments WHERE profile = ? OR author = ?", id, id);
  sql.exec("DELETE FROM mentions WHERE account = ? OR comment NOT IN (SELECT id FROM comments)", id);
  sql.exec("DELETE FROM reports WHERE account = ?", id);
  dropOrphans(sql);
  sql.exec("DELETE FROM reactions WHERE target = ? OR author = ?", id, id);
  sql.exec("DELETE FROM blocks WHERE owner = ? OR blocked = ?", id, id);
  sql.exec("DELETE FROM help WHERE account = ?", id);
  sql.exec("DELETE FROM help_offers WHERE account = ? OR author = ?", id, id);
  sql.exec("DELETE FROM helped WHERE account = ? OR author = ?", id, id);
  sql.exec("DELETE FROM thanks WHERE account = ? OR author = ?", id, id);
  sql.exec("DELETE FROM chats WHERE a = ? OR b = ?", id, id);
  dropChatOrphans(sql);
}

const PHOTO_SIDE = 256;        // a profile photo: a square JPEG of exactly this (the page makes it so: js/app.js, photoSquare)
const PHOTO_BYTES = 60 * 1024;
const PHOTOS_A_DAY = 5;        // sent by one account
/** A profile photo's bytes from base64, or null when it isn't a JPEG of PHOTO_SIDE squared (its size read from the JPEG's own header). */
export function photoBytes(text) {
  if (typeof text !== "string" || text.length > PHOTO_BYTES * 4 / 3 + 4) return null;
  let bytes;
  try { bytes = Uint8Array.from(atob(text), (char) => char.charCodeAt(0)); } catch { return null; }
  const at = (i) => (bytes[i] << 8) | bytes[i + 1];
  if (at(0) !== 0xffd8 || at(bytes.length - 2) !== 0xffd9) return null;
  for (let i = 2; i + 9 < bytes.length && bytes[i] === 0xff; i += 2 + at(i + 2)) {
    if (bytes[i + 1] >= 0xc0 && bytes[i + 1] <= 0xc2) return at(i + 5) === PHOTO_SIDE && at(i + 7) === PHOTO_SIDE ? bytes : null;
  }
  return null;
}
const photoData = (row) => (row ? `data:image/jpeg;base64,${btoa(Array.from(new Uint8Array(row.bytes), (byte) => String.fromCharCode(byte)).join(""))}` : "");

/** A Steam game's number, or 0. */
const gameId = (value) => { const id = Number(value); return Number.isInteger(id) && id > 0 && id < 1e10 ? id : 0; };

const PUBLIC_ACTIONS = ["profile", "people", "by-steam", "gg-list", "who-online", "ach-comments", "ach-counts", "comments-older", "hunt-notes"];
const SIGNED_IN_ACTIONS = ["follow", "unfollow", "friend-add", "friend-remove", "block", "unblock", "friends", "comment",
  "comment-delete", "comment-react", "react", "showcase", "steam-code", "steam-verify", "steam-unlink", "feed", "banner", "lights", "here", "online",
  "favorite-add", "favorite-remove", "help-add", "help-remove", "help-offer", "buddies", "my-games", "alerts", "comment-pin", "layout", "steam-show",
  "board-hide", "hunt-add", "hunt-remove", "hunt-wants", "perfects-show",
  "ach-comment", "ach-comment-edit", "ach-comment-delete", "ach-comment-react", "comment-report",
  "comment-edit", "ach-comment-helped", "alerts-mute", "hunt-vote", "hunt-miss", "chat", "chat-say", "chat-done", "chat-hide", "chat-report", "photo", "photo-remove"];
export const isSocialAction = (action) => PUBLIC_ACTIONS.includes(action) || SIGNED_IN_ACTIONS.includes(action);
export const isPublicSocialAction = (action) => PUBLIC_ACTIONS.includes(action);

/**
 * An Overview as its owner arranged it: every card of LAYOUT once, in its own column. null: the usual one. A card
 * their layout doesn't have yet (new since they arranged it): right after the one it follows in LAYOUT, so
 * "Hunting right now" comes under "Perfect games".
 */
function cleanLayout(asked) {
  const list = (value) => (Array.isArray(value) ? value.map(String) : []);
  const order = (column) => {
    const ids = [...new Set(list(asked?.[column]).filter((id) => LAYOUT[column].includes(id)))];
    LAYOUT[column].forEach((id, at) => {
      if (ids.includes(id)) return;
      const after = LAYOUT[column].slice(0, at).reverse().find((other) => ids.includes(other));
      ids.splice(after ? ids.indexOf(after) + 1 : 0, 0, id);
    });
    return ids;
  };
  const layout = { main: order("main"), side: order("side"), off: [...LAYOUT.main, ...LAYOUT.side].filter((id) => list(asked?.off).includes(id)) };
  return JSON.stringify(layout) === JSON.stringify({ ...LAYOUT, off: [] }) ? null : layout;
}

/** Which perfect games an Overview shows: { mode, appids } (appids: for "chosen" only, at most PERFECT_PICKS). */
function cleanPerfectsShow(asked) {
  const mode = PERFECTS_MODES.includes(asked?.mode) ? asked.mode : "recent";
  const appids = mode === "chosen" && Array.isArray(asked.appids)
    ? [...new Set(asked.appids.map(Number).filter((id) => Number.isInteger(id) && id > 0 && id < 1e10))].slice(0, PERFECT_PICKS) : [];
  return { mode, appids };
}

/** The achievements a help request is about: [{ id, name, text, icon, percent }] (none: the whole game). */
const wantsOf = (row) => { try { return JSON.parse(row.wants || "[]"); } catch { return []; } };

/** The social methods of the Accounts Durable Object (mixed into it in accounts.js). `this.sql`: its database. */
export const socialMethods = {
  /** A social action; `me`: the signed-in account (or null, for the public ones). */
  social(action, body, me, now) {
    if (!ALERT_READS.includes(action)) this.alertCounts?.clear();
    switch (action) {
      case "profile": return this.profileOf(body, me, now);
      case "people": return this.peopleOf(body, me, now);
      case "by-steam": return this.bySteam(body, me);
      case "gg-list": return this.ggList(body, me);
      case "who-online": return this.whoOnline(me, now);
      case "ach-comments": return this.achComments(body, me);
      case "ach-counts": return this.achCounts(body, me);
      case "hunt-notes": return this.huntNotes(body, me);
      case "hunt-vote": return this.huntVote(me, body, now);
      case "hunt-miss": return this.huntMiss(me, body, now);
      case "comments-older": return this.olderComments(body, me);
      case "comment-report": return this.reportComment(me, body, now);
      case "friends": return this.friendLists(me);
      case "comment": return this.addComment(me, body, now);
      case "comment-edit": return this.editComment(me, body, now);
      case "comment-delete": return this.deleteComment(me, body);
      case "ach-comment": return this.addAchComment(me, body, now);
      case "ach-comment-edit": return this.editComment(me, body, now, true);
      case "ach-comment-delete": return this.deleteAchComment(me, body);
      case "ach-comment-react": return this.reactAchComment(me, body, now);
      case "ach-comment-helped": return this.helpedByComment(me, body, now);
      case "alerts-mute": {
        const muted = Object.keys(ALERT_GROUPS).filter((id) => Array.isArray(body.muted) && body.muted.includes(id));
        this.sql.exec("UPDATE accounts SET alerts_muted = ? WHERE id = ?", muted.length ? JSON.stringify(muted) : null, me.id);
        return { body: { muted } };
      }
      case "comment-pin": {
        const id = Number(body.id) || 0;
        if (body.on && !this.count("SELECT COUNT(*) AS n FROM comments WHERE id = ? AND profile = ? AND parent IS NULL", id, me.id)) {
          return { status: 404, body: { error: "No such message on your guestbook." } };
        }
        this.sql.exec("UPDATE accounts SET pinned = ? WHERE id = ?", body.on ? id : null, me.id);
        return { body: { pinned: body.on ? id : 0 } };
      }
      case "layout": {
        const layout = cleanLayout(body);
        this.sql.exec("UPDATE accounts SET layout = ? WHERE id = ?", layout && JSON.stringify(layout), me.id);
        return { body: { layout } };
      }
      case "comment-react": return this.reactComment(me, body, now);
      case "showcase": return this.setShowcase(me, body);
      case "banner": {
        const id = String(body.id);
        const banner = BANNERS.includes(id) || (id === "frost" && xmasHunter(me.created)) ? id : "";
        this.sql.exec("UPDATE accounts SET banner = ? WHERE id = ?", banner, me.id);
        return { body: { banner } };
      }
      case "lights": {
        if (!xmasHunter(me.created)) return { status: 403, body: { error: "The Xmas lights are only for people who joined in December 2026." } };
        this.sql.exec("UPDATE accounts SET lights_off = ? WHERE id = ?", body.on ? 0 : 1, me.id);
        return { body: { lights: Boolean(body.on) } };
      }
      case "photo": return this.setPhoto(me, body, now);
      case "photo-remove":
        this.dropPhoto(me.id);
        return { body: { photo: "", photoWait: "" } };
      case "here": return this.noteHere(me, now);
      case "online": {
        this.sql.exec("UPDATE accounts SET hide_online = ?, last_seen = ? WHERE id = ?", body.show ? 0 : 1, body.show ? now : null, me.id);
        if (!body.show) this.hereAt?.delete(me.id);   // (still counted as a member here, never named: here_at stays)
        return { body: { online: body.show ? { now: true, last: now } : { hidden: true } } };
      }
      case "steam-show": {
        const who = String(body.who ?? "");
        if (!STEAM_SHOW.includes(who)) return { status: 400, body: { error: "Everyone, friends or nobody." } };
        this.sql.exec("UPDATE accounts SET steam_show = ? WHERE id = ?", who, me.id);
        return { body: { steamShow: who } };
      }
      case "steam-code": return this.steamCode(me, body);
      case "steam-verify": return this.steamVerify(me).then((answer) => {
        // (Another Steam profile now: the one before, if it hid itself, back on the scoreboard. See accounts.js.)
        if (me.steamid && answer.body?.steam && answer.body.steam.steamid !== me.steamid) answer.unhide = me.steamid;
        return answer;
      });
      case "steam-unlink":
        this.sql.exec("UPDATE accounts SET steamid = NULL, steam_name = NULL, steam_avatar = NULL, steam_pending = NULL, steam_code = NULL, xp_last = NULL WHERE id = ?", me.id);
        return { body: {}, unhide: me.steamid || null };   // (not verified any more: back on the scoreboard, if it hid itself)
      case "board-hide":
        // Off the scoreboard, or back on: for a verified Steam profile only (accounts.js asks cheevio.js). No `hide`: only asks.
        if (!me.steamid) return { status: 403, body: { error: "Link your Steam profile first: only a verified profile can hide itself from the scoreboard." } };
        return { body: {}, boardHide: { steamid: me.steamid, hide: typeof body.hide === "boolean" ? body.hide : null } };
      case "feed": return this.feed(me, now);
      case "favorite-add": return this.setFavorite(me, body, true);
      case "favorite-remove": return this.setFavorite(me, body, false);
      case "hunt-add": return this.setHunt(me, body, true);
      case "hunt-remove": return this.setHunt(me, body, false);
      case "hunt-wants": {
        const appid = Number(body.appid) || 0;
        const list = this.huntsOf(me);
        const game = list.find((item) => item.appid === appid);
        if (!game) return { status: 404, body: { error: "That game isn't one you're hunting." } };
        game.wants = (Array.isArray(body.wants) ? body.wants : []).slice(0, HUNT_WANTS);   // (named by accounts.js)
        if (!game.wants.length) delete game.wants;
        this.sql.exec("UPDATE accounts SET hunts = ? WHERE id = ?", JSON.stringify(list), me.id);
        return { body: { hunts: list } };
      }
      case "perfects-show": {
        const perfectsShow = cleanPerfectsShow(body);
        this.sql.exec("UPDATE accounts SET perfects_show = ? WHERE id = ?", perfectsShow.mode === "recent" ? null : JSON.stringify(perfectsShow), me.id);
        return { body: { perfectsShow } };
      }
      case "help-add": return this.askHelp(me, body, now);
      case "help-remove": {
        const appid = Number(body.appid) || 0;
        this.sql.exec("DELETE FROM help WHERE account = ? AND appid = ?", me.id, appid);
        this.sql.exec("DELETE FROM help_offers WHERE account = ? AND appid = ?", me.id, appid);
        return { body: { help: this.helpOf(me, me) } };
      }
      case "buddies": return this.buddies(me);
      case "my-games": return { body: { steamid: me.steamid || "" } };   // (the games: accounts.js)
      case "alerts": return this.alertsOf(me, now);
    }
    // The rest are about another account.
    const other = this.findAccount(body.name);
    if (!other) return { status: 404, body: { error: "No such hunter." } };
    if (other.id === me.id) return { status: 400, body: { error: "That's you." } };
    const blockedBy = this.blocks(other.id, me.id);
    const extra = [];   // cheevos earned by this very action
    const late = (row) => { if (row?.status === "pending" && row.asker === other.id && now - row.created >= LEFT_ON_READ) extra.push("left-on-read"); };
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
        late(row);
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
        late(this.sql.exec("SELECT * FROM friends WHERE a = ? AND b = ?", a, b).toArray()[0]);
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
        dropOrphans(this.sql);
        this.sql.exec("DELETE FROM reactions WHERE target = ? AND author = ?", me.id, other.id);
        // (Their help chats stay, ended, until they run out: what was said there can still be reported.)
        for (const table of ["help_offers", "helped", "thanks"]) {
          this.sql.exec(`DELETE FROM ${table} WHERE (account = ? AND author = ?) OR (account = ? AND author = ?)`, me.id, other.id, other.id, me.id);
        }
        break;
      }
      case "unblock":
        this.sql.exec("DELETE FROM blocks WHERE owner = ? AND blocked = ?", me.id, other.id);
        break;
      case "react": return this.react(me, other, body, blockedBy, now);
      case "help-offer": {
        const appid = Number(body.appid) || 0;
        if (!this.areFriends(me.id, other.id)) return { status: 403, body: { error: "Only friends can offer help." } };
        if (!this.count("SELECT COUNT(*) AS n FROM help WHERE account = ? AND appid = ?", other.id, appid)) {
          return { status: 404, body: { error: "They don't need help with this one anymore." } };
        }
        for (const table of ["help_offers", "helped"]) {
          if (body.on) this.sql.exec(`INSERT OR IGNORE INTO ${table} (account, appid, author, created) VALUES (?, ?, ?, ?)`, other.id, appid, me.id, now);
          else this.sql.exec(`DELETE FROM ${table} WHERE account = ? AND appid = ? AND author = ?`, other.id, appid, me.id);
        }
        if (body.on) this.sql.exec("UPDATE chats SET done = 0 WHERE a = ? AND b = ? AND appid = ?", ...[me.id, other.id].sort(), appid);   // (asked again)
        return { body: { mine: Boolean(body.on), earned: this.earnedBy(me) } };
      }
      case "chat": return this.chatWith(me, other, body);
      case "chat-say": return this.chatSay(me, other, body, now);
      case "chat-done": return this.chatDone(me, other, body, now);
      case "chat-hide": return this.chatHide(me, other, body);
      case "chat-report": return this.chatReport(me, other, body, now);
      default: return { status: 404, body: { error: "No such thing." } };
    }
    return { body: { viewer: this.viewerOf(other, me), earned: [...this.earnedBy(me), ...extra] } };
  },

  /** The cheevos that take two accounts, as far as `me` has earned them: Companionship, Dear Hunter, Pen Pals, thx u2, Conversation Starter,
   *  Hall of Fame, Mixed Feelings, Next Door, Return Address,
   *  I Got You, Fam, Player 2; Full Set; and the friendly ones (Plus One to High Five). */
  earnedBy(me) {
    const has = (query) => this.sql.exec(query, me.id).toArray().length > 0;
    return [
      has(`SELECT 1 FROM follows x JOIN follows y ON y.follower = x.followee AND y.followee = x.follower
        WHERE x.follower = ?1 AND x.followee != ?1 LIMIT 1`) && "companionship",
      has("SELECT 1 FROM comments WHERE author = ?1 AND profile != ?1 AND profile NOT LIKE 'ach:%' LIMIT 1") && "dear-hunter",
      has(`SELECT 1 FROM comments x JOIN comments y ON y.author = x.profile AND y.profile = x.author
        WHERE x.author = ?1 AND x.profile != ?1 LIMIT 1`) && "pen-pals",
      has(`SELECT 1 FROM reactions x JOIN reactions y ON y.author = x.target AND y.target = x.author
        WHERE x.author = ?1 AND x.target != ?1 LIMIT 1`) && "thx-u2",
      has(`SELECT 1 FROM comments c JOIN comment_reactions r ON r.comment = c.id
        WHERE c.author = ?1 AND r.author != ?1 AND c.profile NOT LIKE 'ach:%' GROUP BY c.id HAVING COUNT(DISTINCT r.author) >= 3 LIMIT 1`) && "conversation-starter",
      // Hall of Fame: their message, pinned on someone else's guestbook (right now).
      has("SELECT 1 FROM accounts a JOIN comments c ON c.id = a.pinned WHERE c.author = ?1 AND a.id != ?1 LIMIT 1") && "hall-of-fame",
      // Mixed Feelings: 5 different emojis on one of their messages, from others.
      has(`SELECT 1 FROM comments c JOIN comment_reactions r ON r.comment = c.id
        WHERE c.author = ?1 AND r.author != ?1 AND c.profile NOT LIKE 'ach:%' GROUP BY c.id HAVING COUNT(DISTINCT r.emoji) >= 5 LIMIT 1`) && "mixed-feelings",
      // Next Door: they follow the hunter numbered one above or below them.
      has(`SELECT 1 FROM follows f JOIN accounts m ON m.id = f.follower JOIN accounts a ON a.id = f.followee
        WHERE f.follower = ?1 AND m.number IS NOT NULL AND a.number IS NOT NULL AND ABS(a.number - m.number) = 1 LIMIT 1`) && "next-door",
      // Return Address: 5+ messages from others in their guestbook, and a reply of theirs under every one.
      has(`SELECT 1 FROM comments c WHERE c.profile = ?1 AND c.author != ?1 AND c.parent IS NULL GROUP BY c.profile
        HAVING COUNT(*) >= 5 AND SUM(NOT EXISTS (SELECT 1 FROM comments r WHERE r.parent = c.id AND r.author = ?1)) = 0`) && "return-address",
      has("SELECT 1 FROM helped WHERE author = ?1 LIMIT 1") && "i-got-you",
      has("SELECT 1 FROM helped WHERE account = ?1 LIMIT 1") && "player-2",
      this.usedEveryEmoji(me) && "full-set",
      has(`SELECT 1 FROM comments WHERE profile = ?1 AND author != ?1 GROUP BY profile HAVING COUNT(DISTINCT author) >= 5`) && "fan-mail",
      has(`SELECT 1 FROM accounts WHERE id = ?1 AND json_valid(showcase) AND json_array_length(showcase) >= ${SHOWCASE}`) && "trophy-cabinet",
      // The friendly ones: friends, follows, a new hunter's guestbook, GGs, and who came by their profile link.
      has("SELECT 1 FROM friends WHERE (a = ?1 OR b = ?1) AND status = 'friends' LIMIT 1") && "plus-one",
      has("SELECT 1 FROM friends WHERE asker = ?1 LIMIT 1") && "ice-breaker",
      has("SELECT 1 WHERE (SELECT COUNT(*) FROM friends WHERE (a = ?1 OR b = ?1) AND status = 'friends') >= 10") && "inner-circle",
      has("SELECT 1 WHERE (SELECT COUNT(*) FROM follows WHERE follower = ?1 AND followee != ?1) >= 10") && "neighbourly",
      has(`SELECT 1 FROM comments c JOIN accounts a ON a.id = c.profile
        WHERE c.author = ?1 AND c.profile != ?1 AND c.created - a.created BETWEEN 0 AND 604800 LIMIT 1`) && "welcome-wagon",
      has("SELECT 1 FROM accounts WHERE invited_by = ?1 LIMIT 1") && "recruiter",
      has("SELECT 1 FROM reactions WHERE author = ?1 AND target != ?1 GROUP BY created / 86400 HAVING COUNT(DISTINCT target) >= 5 LIMIT 1") && "cheerleader",
      // High Five: an unlock of theirs and one of a friend's, told by the app on the same day (UTC).
      has(`SELECT 1 FROM app_unlocks m JOIN friends f ON f.status = 'friends' AND (f.a = ?1 OR f.b = ?1)
        JOIN app_unlocks o ON o.account = CASE WHEN f.a = ?1 THEN f.b ELSE f.a END AND o.at / 86400 = m.at / 86400
        WHERE m.account = ?1 LIMIT 1`) && "high-five",
    ].filter(Boolean);
  },

  /** Whether `me` has used every one of Cheevio's own emojis: in their messages and help notes, or as a reaction. */
  usedEveryEmoji(me) {
    const left = new Set(OWN_EMOJIS);
    for (const { emoji } of this.sql.exec("SELECT DISTINCT emoji FROM comment_reactions WHERE author = ? AND emoji LIKE 'own-%'", me.id).toArray()) left.delete(emoji.slice(4));
    for (const query of ["SELECT text FROM comments WHERE author = ? AND text LIKE '%:%:%' ORDER BY created DESC LIMIT 500",
      "SELECT note AS text FROM help WHERE account = ?"]) {
      for (const { text } of this.sql.exec(query, me.id).toArray()) for (const name of left) if (text?.includes(`:${name}:`)) left.delete(name);
    }
    return !left.size;
  },

  /**
   * The games someone offered `me` help with, or `me` offered, both with a Steam profile linked: whether both have them
   * perfect by now is accounts.js's to say (Better Together). `asked`: whose request it was, as a SteamID64.
   */
  helpedPairs(me) {
    if (!me.steamid) return [];
    return this.sql.exec(`SELECT h.appid, h.created AS at, a.steamid AS asked, o.steamid AS offered
      FROM helped h JOIN accounts a ON a.id = h.account JOIN accounts o ON o.id = h.author
      WHERE (h.account = ?1 OR h.author = ?1) AND a.steamid IS NOT NULL AND o.steamid IS NOT NULL ORDER BY h.created DESC LIMIT 60`, me.id).toArray();
  },

  byName(name) {
    const key = String(name ?? "").trim().toLowerCase();
    if (!KNOWN_NAME.test(key)) return null;
    // (A name given up lately still leads to the account that had it: old ?p= links. See accounts.js holdName.)
    return this.sql.exec("SELECT * FROM accounts WHERE name_key = ?", key).toArray()[0]
      ?? this.sql.exec(`SELECT accounts.* FROM old_names JOIN accounts ON accounts.id = old_names.account
        WHERE old_names.name_key = ? AND old_names.until > ?`, key, Math.floor(Date.now() / 1000)).toArray()[0] ?? null;
  },
  /** The cheevos an account keeps: { id: time }. */
  keptFeats(account) {
    try { return JSON.parse(account?.data || "{}")?.feats?.unlocked ?? {}; } catch { return {}; }
  },
  count(query, ...args) { return this.sql.exec(query, ...args).toArray()[0]?.n ?? 0; },
  blocks(owner, blocked) { return this.sql.exec("SELECT 1 FROM blocks WHERE owner = ? AND blocked = ?", owner, blocked).toArray().length > 0; },
  nameOf(id) { return this.sql.exec("SELECT name FROM accounts WHERE id = ?", id).toArray()[0]?.name ?? null; },
  /** The account asked for by its name, or as "Hunter #42" (its number: old links). */
  findAccount(name) {
    const number = /^(?:hunter\s*)?#(\d{1,9})$/i.exec(String(name ?? "").trim())?.[1];
    if (number) return this.sql.exec("SELECT * FROM accounts WHERE number = ?", Number(number)).toArray()[0] ?? null;
    return this.byName(name);
  },
  /** A shared link's preview (cheevio.js: sharedWho): { name, photo, steamid }, the Steam profile only when everyone may see it; or null. */
  shareCard(name) {
    const row = this.findAccount(name);
    return row ? { name: row.name, photo: row.photo ?? "", steamid: row.steamid && this.seesSteam(row, null) ? row.steamid : "" } : null;
  },
  /** The ids of `me`'s friends (`me`: this request's own row, so they're looked up once a request). */
  friendIds(me) {
    const sets = this.friendSets ??= new WeakMap();
    if (!me) return new Set();
    if (!sets.has(me)) {
      sets.set(me, new Set(this.sql.exec("SELECT CASE WHEN a = ?1 THEN b ELSE a END AS id FROM friends WHERE (a = ?1 OR b = ?1) AND status = 'friends'", me.id)
        .toArray().map((row) => row.id)));
    }
    return sets.get(me);
  },
  /** An account as lists show it. (row: its name and number, and its photo's id where the list shows faces) */
  card(row) { return { name: row.name, number: row.number, ...(row.photo ? { photo: row.photo } : {}) }; },
  /**
   * A new profile photo: it waits for Cheevio's owner (the one that's up stays till then); the owner's own goes up at once.
   * { photo (the id of the one that's up), photoWait (the waiting one itself, as a data: address: nobody else gets it) }.
   */
  setPhoto(me, body, now) {
    const stopped = this.mayNotWrite(me, now, "add a photo", "Photos");
    if (stopped) return stopped;
    const bytes = photoBytes(body.jpeg);
    if (!bytes) return { status: 400, body: { error: "That picture didn't work. Try another one." } };
    const day = Math.floor(now / 86400);
    const sent = me.photo_day === day ? me.photo_n : 0;
    if (sent >= PHOTOS_A_DAY && !this.isOwner(me)) return { status: 429, body: { error: "That's enough new photos for today. Try again tomorrow." } };
    this.sql.exec("UPDATE accounts SET photo_day = ?, photo_n = ? WHERE id = ?", day, sent + 1, me.id);
    const id = crypto.randomUUID();
    this.sql.exec("INSERT OR REPLACE INTO photos (id, account, state, bytes, created) VALUES (?, ?, 'wait', ?, ?)", id, me.id, bytes, now);
    if (this.isOwner(me)) this.photoUp(id);
    this.alertCounts?.clear();   // (the owner's bell: watchOf)
    return { body: this.photosOf(me.id) };
  },
  /** A waiting photo goes up, in place of the one that was. */
  photoUp(id) {
    const row = this.sql.exec("SELECT account FROM photos WHERE id = ? AND state = 'wait'", id).toArray()[0];
    if (!row) return null;
    this.sql.exec("DELETE FROM photos WHERE account = ? AND state = 'live'", row.account);
    this.sql.exec("UPDATE photos SET state = 'live' WHERE id = ?", id);
    this.sql.exec("UPDATE accounts SET photo = ? WHERE id = ?", id, row.account);
    return row.account;
  },
  dropPhoto(account) {
    this.sql.exec("DELETE FROM photos WHERE account = ?", account);
    this.sql.exec("UPDATE accounts SET photo = NULL WHERE id = ?", account);
    this.alertCounts?.clear();
  },
  photosOf(account) {
    const rows = this.sql.exec("SELECT id, state, bytes FROM photos WHERE account = ?", account).toArray();
    return { photo: rows.find((row) => row.state === "live")?.id ?? "", photoWait: photoData(rows.find((row) => row.state === "wait")) };
  },
  /** A photo that's up, for everyone (cheevio.js: /photo/<id>): its bytes, or null. */
  photo(id) { return this.sql.exec("SELECT bytes FROM photos WHERE id = ? AND state = 'live'", id).toArray()[0]?.bytes ?? null; },
  /** The owner's look at the photos: the waiting ones (with the picture, the oldest first) and the latest that are up. */
  adminPhotos() {
    const rows = (state, order, limit) => this.sql.exec(`SELECT p.id, p.created AS at, a.name, a.number${state === "wait" ? ", p.bytes" : ""} FROM photos p JOIN accounts a ON a.id = p.account
      WHERE p.state = '${state}' ORDER BY p.created ${order} LIMIT ${limit}`).toArray();
    return { body: { total: this.count("SELECT COUNT(*) AS n FROM photos WHERE state = 'wait'"),
      waiting: rows("wait", "ASC", 30).map(({ bytes, ...row }) => ({ ...row, picture: photoData({ bytes }) })), up: rows("live", "DESC", 100) } };
  },
  /** The owner lets a waiting photo up (`ok`), or turns it down; or takes down one that's up. Its account's bell says so. */
  adminPhoto(id, ok, why = "") {
    const row = this.sql.exec("SELECT p.state, p.account, a.name FROM photos p JOIN accounts a ON a.id = p.account WHERE p.id = ?", String(id ?? "")).toArray()[0];
    if (!row) return { status: 404, body: { error: "That photo is gone: they changed or removed it." } };
    if (ok && row.state !== "wait") return this.adminPhotos();
    const reason = String(why).replace(/[\u0000-\u001f\u007f\s]+/g, " ").trim().slice(0, 120);
    if (ok) this.photoUp(id);
    else {
      this.sql.exec("DELETE FROM photos WHERE id = ?", id);
      if (row.state === "live") this.sql.exec("UPDATE accounts SET photo = NULL WHERE id = ?", row.account);
    }
    this.ringBell(row.account, ok ? "Your new photo is up. Everyone can see it now." : withReason(row.state === "live" ? "Your photo was taken down." : "Your new photo wasn't accepted.", reason));
    this.adminNote(ok ? "photo-ok" : row.state === "live" ? "photo-down" : "photo-no", row.name, reason && !ok ? `Reason: ${reason}` : "", row.account);
    return this.adminPhotos();
  },
  /** The same, with their Steam photo when the viewer may see their Steam side (seesSteam).
      (row needs id, name, number, steam_avatar, steam_show; comments join them in.) */
  face(row, me) {
    const card = this.card(row);
    if (row.steam_avatar && this.seesSteam(row, me)) card.avatar = row.steam_avatar;
    return card;
  },
  /**
   * The Cheevio level's parts this account keeps itself (the Steam-side ones are worked out in
   * cheevio.js, the site cheevos' XP is counted on the page, where their rare and hidden marks live):
   * playtime since the level existed, the visit streak, GGs given, and the unlocked cheevos' ids.
   */
  xpOf(row, unlocked) {
    return { play: row.xp_play ?? 0, visit: row.xp_visit ?? 0, streak: row.xp_streak ?? 0,
      gg: row.xp_gg ?? 0, feats: Object.keys(unlocked) };
  },
  /**
   * The hunters who joined the same week as this account (Monday to Monday, UTC): { week (its start, Unix
   * seconds), count (all of them), list (the NEIGHBOURS nearest numbers, in order) }. null: not known when it joined.
   */
  neighboursOf(row, me) {
    if (!(row.created > 0)) return null;
    const day = Math.floor(row.created / 86400);
    const week = (day - (day + 3) % 7) * 86400;   // (1 January 1970 was a Thursday)
    const range = [week, week + 7 * 86400, row.id];
    const count = this.count("SELECT COUNT(*) AS n FROM accounts WHERE created >= ? AND created < ? AND id <> ? AND number IS NOT NULL", ...range);
    const list = count ? this.sql.exec(`SELECT id, name, number FROM accounts WHERE created >= ? AND created < ? AND id <> ? AND number IS NOT NULL
      ORDER BY ABS(number - ?), number LIMIT ?`, ...range, row.number ?? 0, NEIGHBOURS).toArray() : [];
    return { week, count, list: list.sort((a, b) => a.number - b.number).map((other) => this.card(other, me)) };
  },
  /** The friends `me` has in common with this account: { count, list (MUTUAL_SHOWN at most, the lowest numbers first) }; null for itself or signed out. */
  mutualOf(row, me) {
    if (!me || me.id === row.id) return null;
    const mine = this.friendIds(me);
    const shared = mine.size ? this.sql.exec("SELECT CASE WHEN a = ?1 THEN b ELSE a END AS id FROM friends WHERE (a = ?1 OR b = ?1) AND status = 'friends'", row.id)
      .toArray().map((other) => other.id).filter((id) => mine.has(id)) : [];
    const list = shared.length ? this.sql.exec("SELECT id, name, number FROM accounts WHERE id IN (SELECT value FROM json_each(?)) ORDER BY number LIMIT ?",
      JSON.stringify(shared), MUTUAL_SHOWN).toArray() : [];
    return { count: shared.length, list: list.map((other) => this.card(other, me)) };
  },
  /** Whether `me` (or null: signed out) may see an account's Steam side: its profile there, Hunt Score and games. */
  seesSteam(row, me) {
    if (me?.id === row.id || row.steam_show === "everyone") return true;
    return row.steam_show !== "nobody" && this.friendIds(me).has(row.id);
  },

  areFriends(one, two) {
    const [a, b] = [one, two].sort();
    return this.sql.exec("SELECT 1 FROM friends WHERE a = ? AND b = ? AND status = 'friends'", a, b).toArray().length > 0;
  },

  // --- Favorite games and Hunting buddies (body.game: { appid, name, header }, looked up by accounts.js) ---

  favoritesOf(row) { try { return JSON.parse(row.favorites || "[]"); } catch { return []; } },

  huntsOf(row) { try { return JSON.parse(row.hunts || "[]"); } catch { return []; } },

  /** Pin a game as "Hunting right now", or take it out: at most HUNTS. */
  setHunt(me, body, on) {
    const appid = Number(on ? body.game?.appid : body.appid) || 0;
    const list = this.huntsOf(me).filter((game) => game.appid !== appid);
    if (on) {
      if (!appid) return { status: 400, body: { error: "Pick a game." } };
      if (list.length >= HUNTS) return { status: 400, body: { error: `You're hunting ${HUNTS} games already. Take one out first.` } };
      list.push(body.game);
    }
    this.sql.exec("UPDATE accounts SET hunts = ? WHERE id = ?", JSON.stringify(list), me.id);
    return { body: { hunts: list } };
  },

  setFavorite(me, body, on) {
    const appid = Number(on ? body.game?.appid : body.appid) || 0;
    const list = this.favoritesOf(me).filter((game) => game.appid !== appid);
    if (on) {
      if (!appid) return { status: 400, body: { error: "Pick a game." } };
      if (list.length >= FAVORITES) return { status: 400, body: { error: `You have ${FAVORITES} favorites already. Take one out first.` } };
      list.push(body.game);
    }
    this.sql.exec("UPDATE accounts SET favorites = ? WHERE id = ?", JSON.stringify(list), me.id);
    return { body: { favorites: list } };
  },

  askHelp(me, body, now) {
    const game = body.game;
    if (!game?.appid) return { status: 400, body: { error: "Pick a game." } };
    const note = cleanText(String(body.note ?? "").replace(/\s+/g, " "), HELP_NOTE_MAX);
    if (this.count("SELECT COUNT(*) AS n FROM help WHERE account = ? AND appid != ?", me.id, game.appid) >= HELP_MAX) {
      return { status: 400, body: { error: `You're asking for help with ${HELP_MAX} games already. Take one out first.` } };
    }
    const before = this.sql.exec("SELECT note FROM help WHERE account = ? AND appid = ?", me.id, game.appid).toArray()[0]?.note ?? "";
    if (note && note !== before) {   // (a note is read by others, as a comment is; asking without one, always)
      const stopped = this.mayNotWrite(me, now) ?? this.stoppedWord(note);
      if (stopped) return stopped;
    }
    const wants = JSON.stringify((Array.isArray(body.wants) ? body.wants : []).slice(0, HELP_WANTS));   // (looked up by accounts.js)
    this.sql.exec(`INSERT INTO help (account, appid, name, header, note, created, wants, flag, noted) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?6)
      ON CONFLICT (account, appid) DO UPDATE SET flag_ok = CASE WHEN note IS excluded.note THEN flag_ok ELSE 0 END,
        noted = CASE WHEN note IS excluded.note THEN noted ELSE excluded.noted END, flag = excluded.flag, note = excluded.note, wants = excluded.wants`,
      me.id, game.appid, game.name, game.header, note, now, wants, this.flagFor(note));
    return { body: { help: this.helpOf(me, me) } };
  },

  /** The games an account wants help with, for itself (and who offered) or a friend (and whether they offered). */
  helpOf(row, me) {
    return this.sql.exec("SELECT * FROM help WHERE account = ? ORDER BY created DESC", row.id).toArray().map((game) => {
      const offers = this.sql.exec(`SELECT a.id, a.name, a.number FROM help_offers o JOIN accounts a ON a.id = o.author
        WHERE o.account = ? AND o.appid = ? ORDER BY o.created`, row.id, game.appid).toArray();
      return { appid: game.appid, name: game.name, header: game.header, note: game.note, wants: wantsOf(game), at: game.created,
        ...(row.id === me.id ? { offers: offers.map((offer) => ({ ...this.card(offer, me), unread: this.chatUnread(me, offer.id, game.appid) })) }
          : { mine: offers.some((offer) => offer.id === me.id), unread: this.chatUnread(me, row.id, game.appid) }) };
    });
  },

  // --- The help chat: two friends, about one game one of them asked help with --------------------------------

  /** The chat of these two about a game (its row), or undefined. */
  chatRow(me, otherId, appid) {
    const [a, b] = [me.id, otherId].sort();
    return this.sql.exec("SELECT * FROM chats WHERE a = ? AND b = ? AND appid = ?", a, b, appid).toArray()[0];
  },
  /** How many messages there `me` hasn't seen. */
  chatUnread(me, otherId, appid) {
    const row = this.chatRow(me, otherId, appid);
    return row ? this.count("SELECT COUNT(*) AS n FROM chat_messages WHERE chat = ? AND author != ? AND id > ?", row.id, me.id, row.a === me.id ? row.read_a : row.read_b) : 0;
  },
  /**
   * How two accounts stand about a game: { row, asker (the account whose request it is), help (that request, while it's
   * there and the other offers), friends } or { error }. A chat starts only between friends, one of whom offered the other
   * help; once there it stays until it runs out, and takes messages as long as they're friends.
   */
  chatStand(me, other, appid) {
    const offered = (to, by) => this.sql.exec("SELECT h.* FROM help h JOIN help_offers o ON o.account = h.account AND o.appid = h.appid WHERE h.account = ? AND h.appid = ? AND o.author = ?",
      to.id, appid, by.id).toArray()[0];
    const row = this.chatRow(me, other.id, appid);
    const mine = offered(me, other);
    const help = mine ?? offered(other, me);
    const friends = this.areFriends(me.id, other.id);
    if (!row && !friends) return { error: { status: 403, body: { error: "Only friends can chat." } } };
    if (!row && !help) return { error: { status: 404, body: { error: "This chat is gone." } } };
    return { row, help, friends, asker: help ? help.account : row.asker };
  },
  chatAnswer(me, other, appid) {
    const { error, row, help, friends, asker } = this.chatStand(me, other, appid);
    if (error) return error;
    const messages = row ? this.sql.exec("SELECT id, author, text, created FROM chat_messages WHERE chat = ? ORDER BY id DESC LIMIT ?", row.id, CHAT_SHOWN).toArray().reverse() : [];
    const last = messages.at(-1)?.id ?? 0, seen = (row?.a === me.id ? row?.read_a : row?.read_b) ?? 0;   // (seen: before this look)
    if (row && last > seen) {
      this.sql.exec(`UPDATE chats SET ${row.a === me.id ? "read_a" : "read_b"} = ? WHERE id = ?`, last, row.id);
      this.alertCounts?.delete(me.id);
    }
    const done = !help && Boolean(row?.done);
    return { body: { chat: { who: this.card(other, me), online: this.onlineOf(other, me, Math.floor(Date.now() / 1000)), seen, game: { appid, name: help?.name ?? row.name, header: help?.header ?? row.header }, wants: wantsOf(help ?? row),
      asked: asker === me.id, done, over: !help && !done, closed: friends ? "" : `You and ${other.name} aren't friends, so this chat has ended.`, mySteam: me.steamid || "",
      messages: messages.map((message) => ({ id: message.id, mine: message.author === me.id, at: message.created, text: message.text })) } } };
  },
  chatWith(me, other, body) {
    return this.chatAnswer(me, other, gameId(body.appid));
  },
  /** The chat's row, made when there's none yet, with the request as it is now. */
  keepChat(me, other, appid, { help, asker }, now) {
    const [a, b] = [me.id, other.id].sort();
    if (help) {
      this.sql.exec(`INSERT INTO chats (a, b, appid, asker, name, header, wants, created, last) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?8)
        ON CONFLICT (a, b, appid) DO UPDATE SET asker = excluded.asker, name = excluded.name, header = excluded.header, wants = excluded.wants`,
        a, b, appid, asker, help.name, help.header, help.wants, now);
    }
    return this.chatRow(me, other.id, appid);
  },
  chatSay(me, other, body, now) {
    const appid = gameId(body.appid);
    const stand = this.chatStand(me, other, appid);
    if (stand.error) return stand.error;
    if (!stand.friends) return { status: 403, body: { error: `You and ${other.name} aren't friends, so this chat has ended.` } };
    const text = cleanText(body.text, CHAT_MAX);
    if (!text) return { status: 400, body: { error: "Write something first." } };
    const stopped = this.mayNotWrite(me, now) ?? this.stoppedWord(text);
    if (stopped) return stopped;
    if (this.count("SELECT COUNT(*) AS n FROM chat_messages WHERE author = ? AND created > ?", me.id, now - 86400) >= CHAT_A_DAY) {
      return { status: 429, body: { error: "That's enough messages for today." } };
    }
    const row = this.keepChat(me, other, appid, stand, now);
    this.sql.exec("INSERT INTO chat_messages (chat, author, text, created) VALUES (?, ?, ?, ?)", row.id, me.id, text, now);
    this.sql.exec("UPDATE chats SET last = ? WHERE id = ?", now, row.id);
    return this.chatAnswer(me, other, appid);
  },
  /** "We did it": the request goes (with everyone's offers on it), and who helped is thanked. */
  chatDone(me, other, body, now) {
    const appid = gameId(body.appid);
    const stand = this.chatStand(me, other, appid);
    if (stand.error) return stand.error;
    if (!stand.help || stand.asker !== me.id) return { status: 400, body: { error: "That request isn't there anymore." } };
    const row = this.keepChat(me, other, appid, stand, now);
    this.sql.exec("UPDATE chats SET done = ? WHERE id = ?", now, row.id);
    this.sql.exec("INSERT OR IGNORE INTO thanks (account, appid, author, name, created) VALUES (?, ?, ?, ?, ?)", me.id, appid, other.id, stand.help.name, now);
    this.sql.exec("DELETE FROM help WHERE account = ? AND appid = ?", me.id, appid);
    this.sql.exec("DELETE FROM help_offers WHERE account = ? AND appid = ?", me.id, appid);
    return this.chatAnswer(me, other, appid);
  },
  chatHide(me, other, body) {
    const row = this.chatRow(me, other.id, gameId(body.appid));
    if (row) {
      const side = row.a === me.id ? "a" : "b", { top } = this.sql.exec("SELECT COALESCE(MAX(id), 0) AS top FROM chat_messages WHERE chat = ?", row.id).one();
      this.sql.exec(`UPDATE chats SET hide_${side} = ?1, read_${side} = ?1 WHERE id = ?2`, top, row.id);
      this.alertCounts?.delete(me.id);
    }
    return { body: {} };
  },
  chatReport(me, other, body, now) {
    const row = this.chatRow(me, other.id, gameId(body.appid));
    if (!row || !this.count("SELECT COUNT(*) AS n FROM chat_messages WHERE chat = ? AND author = ?", row.id, other.id)) {
      return { status: 400, body: { error: `${other.name} hasn't written anything here.` } };
    }
    this.sql.exec("INSERT INTO chat_reports (chat, account, created) VALUES (?1, ?2, ?3) ON CONFLICT (chat, account) DO UPDATE SET created = ?3, seen = 0", row.id, me.id, now);
    this.alertCounts?.clear();   // (the owner's bell: watchOf)
    return { body: {} };
  },

  /** The owner's page: the chats someone reported, not looked at yet, each up to when it was reported. No other chat can be read. */
  adminChats() {
    const chats = this.sql.exec(`SELECT c.id, c.appid, c.name AS game, MAX(r.created) AS at, x.name AS one, y.name AS two, GROUP_CONCAT(w.name, ', ') AS reporters
      FROM chat_reports r JOIN chats c ON c.id = r.chat JOIN accounts x ON x.id = c.a JOIN accounts y ON y.id = c.b JOIN accounts w ON w.id = r.account
      WHERE r.seen = 0 GROUP BY c.id ORDER BY at DESC LIMIT 50`).toArray();
    return { body: { chats: [...this.adminRooms(), ...chats.map(({ one, two, reporters, ...chat }) => ({ ...chat, people: [one, two], by: reporters.split(", "),
      messages: this.sql.exec(`SELECT a.name AS who, m.text, m.created AS at FROM chat_messages m JOIN accounts a ON a.id = m.author
        WHERE m.chat = ? AND m.created <= ? ORDER BY m.id DESC LIMIT ?`, chat.id, chat.at, CHAT_SHOWN).toArray().reverse() }))].sort((a, b) => b.at - a.at) } };
  },
  /** The owner looked at a reported chat: closed to them again. */
  adminChatDone(id) {
    if (/^r\d+$/.test(String(id))) return this.adminRoomDone(Number(String(id).slice(1)));
    const row = this.sql.exec("SELECT id FROM chats WHERE id = ?", Number(id) || 0).toArray()[0];
    if (!row) return { status: 404, body: { error: "That chat is gone." } };
    this.sql.exec("UPDATE chat_reports SET seen = 1 WHERE chat = ?", row.id);
    this.alertCounts?.clear();
    this.adminNote("chat-ok");   // (no names: a deleted account's would stay)
    return { body: { ok: true } };
  },

  /** Your friends' games that need help. (accounts.js keeps the ones you own, and takes `steamid` out of the answer.) */
  buddies(me) {
    const items = this.sql.exec(`SELECT h.appid, h.name AS game, h.header, h.note, h.wants, h.created, a.id, a.name, a.number,
        EXISTS (SELECT 1 FROM help_offers o WHERE o.account = h.account AND o.appid = h.appid AND o.author = ?1) AS mine
      FROM friends f JOIN accounts a ON a.id = (CASE WHEN f.a = ?1 THEN f.b ELSE f.a END) JOIN help h ON h.account = a.id
      WHERE (f.a = ?1 OR f.b = ?1) AND f.status = 'friends' ORDER BY h.created DESC LIMIT 200`, me.id).toArray()
      .map((row) => ({ who: this.card(row, me), appid: row.appid, name: row.game, header: row.header, note: row.note, wants: wantsOf(row), at: row.created, mine: Boolean(row.mine),
        ...(row.mine ? { unread: this.chatUnread(me, row.id, row.appid) } : {}) }));
    return { body: { items, steamid: me.steamid || "" } };
  },

  // --- Notifications --------------------------------------------------------------------------------------

  /**
   * What others did about `me` after `since` (friend requests waiting: after `pendingSince`), nobody they blocked:
   * one answer per kind of notification (ALERTS), each `what` of its rows. Not the kinds they turned off.
   */
  alertRows(me, since, pendingSince, what, tail = "") {
    const off = new Set(mutedOf(me).flatMap((id) => ALERT_GROUPS[id] ?? []));
    return Object.entries(ALERTS).filter(([kind]) => !off.has(kind)).flatMap(([kind, query]) => this.sql.exec(`SELECT ${what} FROM (${query}) x JOIN accounts p ON p.id = x.who
      WHERE x.who NOT IN (SELECT blocked FROM blocks WHERE owner = ?1) ${tail}`, me.id, kind === "request" ? pendingSince : since)
      .toArray().map((row) => ({ ...row, kind })));
  },

  /** How many are new (`alerts`), the last new GG (`gg`) and guestbook message (`mail`). Asked every minute by each open page: kept in memory until something changes (social). */
  newAlerts(me, now) {
    const counts = this.alertCounts ??= new Map();
    // (A plan's reminder comes with time alone: looked at again then.)
    if (!counts.has(me.id) || now >= (this.alertsUntil?.get(me.id) ?? Infinity)) {
      (this.alertsUntil ??= new Map()).set(me.id, this.nextPlan(me, now));
      const since = Math.max(me.alerts_seen ?? 0, now - ALERT_DAYS * 86400);
      const alerts = this.alertRows(me, since, me.alerts_seen ?? 0, "COUNT(*) AS n").reduce((sum, { n }) => sum + n, 0)
        + this.count("SELECT COUNT(*) AS n FROM owner_notes WHERE account = ? AND created > ?", me.id, since)
        + this.count("SELECT COUNT(*) AS n FROM warnings WHERE account = ? AND created > ?", me.id, since)
        + (this.isOwner(me) ? this.watchOf(me.alerts_seen ?? 0).total : 0);
      const last = (kind, group) => (mutedOf(me).includes(group) ? null : this.sql.exec(`SELECT x.at, x.item, x.text, p.id, p.name, p.number FROM (${ALERTS[kind]}) x JOIN accounts p ON p.id = x.who
        WHERE x.who NOT IN (SELECT blocked FROM blocks WHERE owner = ?1) ORDER BY x.at DESC LIMIT 1`, me.id, since).toArray()[0]);
      const gg = last("gg", "reactions");
      const mail = last("comment", "guestbook");
      counts.set(me.id, { alerts, chats: this.roomsNew(me), ...(gg ? { gg: { who: this.card(gg), at: gg.at, item: gg.item } } : {}),
        ...(mail ? { mail: { who: this.card(mail), at: mail.at, text: mail.text } } : {}) });
    }
    return counts.get(me.id);
  },

  alertsOf(me, now) {
    const notes = this.sql.exec(`SELECT 'owner' AS kind, text, created AS at FROM owner_notes WHERE account = ?1 AND created > ?2
      UNION ALL SELECT 'warning', why, created FROM warnings WHERE account = ?1 AND created > ?2 ORDER BY at DESC LIMIT 20`, me.id, now - ALERT_DAYS * 86400)
      .toArray().map((row) => ({ ...row, item: "", place: "" }));   // (from Cheevio: nobody's card)
    const items = [...this.alertRows(me, now - ALERT_DAYS * 86400, 0, "x.*, p.id, p.name, p.number", `ORDER BY x.at DESC LIMIT ${ALERTS_SHOWN}`), ...notes]
      .sort((a, b) => b.at - a.at).slice(0, ALERTS_SHOWN)
      .map((row) => ({ kind: row.kind, who: row.kind === "owner" || row.kind === "warning" ? { name: "" } : this.card(row, me), at: row.at, item: row.item, text: row.text, place: row.place }));
    this.sql.exec("UPDATE accounts SET alerts_seen = ? WHERE id = ?", now, me.id);
    const { total, ...watch } = this.isOwner(me) ? this.watchOf(0) : { total: 0 };
    if (watch.photos) watch.photoFrom = this.sql.exec("SELECT a.name FROM photos p JOIN accounts a ON a.id = p.account WHERE p.state = 'wait' ORDER BY p.created DESC LIMIT 2").toArray().map((row) => row.name);
    return { body: { items, seen: me.alerts_seen ?? 0, ...(total ? { watch } : {}), earned: this.earnedBy(me) } };
  },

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
      write: this.writeTo(me, other),   // (the Message button: rooms.js)
    };
  },

  /**
   * `me` has Cheevio open, on any page. here_at, in the database, every time (who's online: whoOnline; it outlasts a
   * restart, which memory doesn't); their public "last online" (last_seen) in memory, and every LAST_SEEN_EVERY in the
   * database. Hidden: here_at only (counted, never named).
   */
  noteHere(me, now) {
    // (`account`: for the top bar's count of members, in accounts.js; not in the answer. A hidden one counts too, unnamed.)
    const body = {};
    // (Never in the way of being online: a count that fails is only left out.)
    try { Object.assign(body, this.newAlerts(me, now)); } catch (error) { console.error("alerts:", error); }
    // (Their first minute here today: one more for the owner's Growth.)
    if (dayOf(me.here_at ?? 0) !== dayOf(now)) this.sql.exec("INSERT INTO active_days (day, n) VALUES (?, 1) ON CONFLICT (day) DO UPDATE SET n = n + 1", dayOf(now));
    this.sql.exec("UPDATE accounts SET here_at = ? WHERE id = ?", now, me.id);
    if (me.hide_online) return { body, account: me.id };
    (this.hereAt ??= new Map()).set(me.id, now);
    if (now - (me.last_seen ?? 0) >= LAST_SEEN_EVERY) this.sql.exec("UPDATE accounts SET last_seen = ? WHERE id = ?", now, me.id);
    return { body, account: me.id };
  },

  /**
   * The members online right now, for the top bar's list: { people: [card], more, members } (the most recently here
   * first, at most ONLINE_LISTED; `more`: the others named; `members`: all of them, the unnamed too). Named: not a
   * member who hides being online, nor one who blocked you, or whom you blocked. From here_at (noteHere), so the
   * count and the names always agree.
   */
  whoOnline(me, now) {
    const here = this.sql.exec(`SELECT id, name, number, COALESCE(hide_online, 0) AS hidden FROM accounts
      WHERE here_at > ? ORDER BY here_at DESC`, now - ONLINE_SECONDS).toArray();
    const people = [];
    let more = 0;
    for (const row of here) {
      if (row.hidden) continue;
      if (me && row.id !== me.id && (this.blocks(row.id, me.id) || this.blocks(me.id, row.id))) continue;
      if (people.length >= ONLINE_LISTED) { more++; continue; }
      people.push(this.card(row, me));
    }
    return { body: { people, more, members: here.length } };
  },

  /** How many members are online right now (the top bar's pill, through /pulse): the same count as whoOnline's. */
  membersHere(now) {
    return this.sql.exec("SELECT COUNT(*) AS n FROM accounts WHERE here_at > ?", now - ONLINE_SECONDS).one().n;
  },

  /** An account's online status: { now, last (Unix seconds, or null) }; hidden: null, or { hidden } to themselves. */
  onlineOf(row, me, now) {
    const self = me?.id === row.id;
    if (row.hide_online) return self ? { hidden: true } : null;
    if (me && !self && this.blocks(row.id, me.id)) return null;
    const last = Math.max(this.hereAt?.get(row.id) ?? 0, row.last_seen ?? 0, row.here_at ?? 0);
    return { now: self || now - last < ONLINE_SECONDS, last: last || null };
  },

  /**
   * The Duo, Trio, Squad badge: { party, brought }, how many came together (0: no badge) and how many this account brought.
   * Only verified Steam profiles count, each once, and never the account's own.
   */
  partyOf(row) {
    const brought = this.count("SELECT COUNT(DISTINCT steamid) AS n FROM accounts WHERE invited_by = ? AND steamid != '' AND steamid != ?", row.id, row.steamid ?? "");
    const came = row.steamid && row.invited_by
      && this.count("SELECT COUNT(*) AS n FROM accounts WHERE id = ? AND COALESCE(steamid, '') != ?", row.invited_by, row.steamid);
    return { party: brought ? brought + 1 : came ? 2 : 0, brought };
  },

  /** A public profile: everything ?hunter=<number> shows (Steam facts added in cheevio.js). */
  profileOf(body, me, now) {
    const row = this.findAccount(body.name);
    if (!row) return { status: 404, body: { error: "No such hunter." } };
    const data = row.data ? JSON.parse(row.data) : {};
    const unlocked = data?.feats?.unlocked && typeof data.feats.unlocked === "object" ? data.feats.unlocked : {};
    const { comments, total: commentsTotal } = this.guestbookOf(row, me);
    const reactions = {};
    for (const r of this.sql.exec(`SELECT item, COUNT(*) AS n, MAX(author = ?) AS mine FROM reactions WHERE target = ? GROUP BY item`,
      me?.id ?? "", row.id).toArray()) reactions[r.item] = { count: r.n, mine: Boolean(r.mine) };
    // (Their Steam side hidden: which perfect games got a GG too, only how many in all.)
    const steamShown = this.seesSteam(row, me);
    if (!steamShown) {
      for (const [item, { count }] of Object.entries(reactions)) {
        if (!item.startsWith("perfect:")) continue;
        delete reactions[item];
        reactions["perfect:0"] = { count: (reactions["perfect:0"]?.count ?? 0) + count, mine: false };
      }
    }
    const counts = {
      followers: this.count("SELECT COUNT(*) AS n FROM follows WHERE followee = ?", row.id),
      following: this.count("SELECT COUNT(*) AS n FROM follows WHERE follower = ?", row.id),
      friends: this.count("SELECT COUNT(*) AS n FROM friends WHERE (a = ? OR b = ?) AND status = 'friends'", row.id, row.id),
    };
    const layout = row.layout ? cleanLayout(JSON.parse(row.layout)) : null;
    // (Favorites and help show nowhere else on a profile: hidden from the Overview, they aren't sent to others.)
    const hidden = (id) => me?.id !== row.id && Boolean(layout?.off.includes(id));
    return { body: {
      profile: { ...this.card(row, me), ...(me?.id === row.id ? { steamShow: row.steam_show || "friends" } : {}), created: row.created, layout, unlocked, showcase: JSON.parse(row.showcase || "[]"),
        ...(me?.id === row.id ? { photoWait: this.photosOf(row.id).photoWait } : {}),
        badge: row.badge || "", banner: row.banner || "", ...(xmasHunter(row.created) ? { lights: !row.lights_off } : {}), online: this.onlineOf(row, me, now),
        steam: row.steamid && steamShown ? { steamid: row.steamid, name: row.steam_name ?? "", avatar: row.steam_avatar ?? "" } : null,
        // (The Cheevio level only where their Steam side shows: its parts count Steam things.)
        ...(steamShown ? { xp: this.xpOf(row, unlocked) } : {}),
        favorites: hidden("favorites") ? [] : this.favoritesOf(row),
        hunts: hidden("hunting") ? [] : this.huntsOf(row),
        perfectsShow: (() => { try { return cleanPerfectsShow(JSON.parse(row.perfects_show || "null")); } catch { return cleanPerfectsShow(null); } })(),
        // (Hunting buddies: for themselves and their friends.)
        help: me && !hidden("help") && (me.id === row.id || this.areFriends(me.id, row.id)) ? this.helpOf(row, me) : null,
        neighbours: hidden("neighbours") ? null : this.neighboursOf(row, me),
        mutual: hidden("mutual") ? null : this.mutualOf(row, me),
        helpedCount: this.count("SELECT COUNT(DISTINCT account) AS n FROM thanks WHERE author = ?", row.id),
        ...this.partyOf(row),
        counts, comments, commentsTotal, reactions },
      viewer: this.viewerOf(row, me),
      ...(me?.id === row.id ? { earned: this.earnedBy(me), ...(unlocked["better-together"] ? {} : { helped: this.helpedPairs(me) }) } : {}),   // (helped: for accounts.js, which takes it out)
    } };
  },

  /**
   * A guestbook's latest entries (COMMENTS_SHOWN of them), each with its replies, the oldest first: with the pinned
   * one first, however old; or with `before` (an id) the ones before that, without the pinned one.
   * `total`: all its entries, or with `before` all from there on.
   */
  guestbookOf(row, me, before = 0) {
    const asComment = (c) => ({ id: c.id, text: c.text, created: c.created, ...(c.edited ? { edited: true } : {}),
      author: this.face({ id: c.author, name: c.name, number: c.number, photo: c.author_photo, steam_avatar: c.author_avatar, steam_show: c.author_steam_show }, me),
      canDelete: Boolean(me && (me.id === c.author || me.id === row.id)) });
    const COLUMNS = "c.id, c.parent, c.text, c.created, c.edited, c.author, a.name, a.number,"
      + " a.photo AS author_photo, a.steam_avatar AS author_avatar, a.steam_show AS author_steam_show";
    const FROM = "FROM comments c JOIN accounts a ON a.id = c.author";
    const pinned = row.pinned || 0;
    const entries = "c.profile = ?1 AND c.parent IS NULL AND (?2 = 0 OR (c.id < ?2 AND c.id != ?3))";
    const comments = this.sql.exec(`SELECT ${COLUMNS} ${FROM} WHERE ${entries} ORDER BY c.id = ?3 DESC, c.id DESC LIMIT ?4`,
      row.id, before, pinned, COMMENTS_SHOWN).toArray().map((c) => ({ ...asComment(c), pinned: c.id === row.pinned, replies: [] }));
    const byId = new Map(comments.map((c) => [c.id, c]));
    for (const r of this.sql.exec(`SELECT ${COLUMNS} ${FROM} WHERE c.profile = ? AND c.parent IS NOT NULL ORDER BY c.created, c.id`, row.id).toArray()) {
      byId.get(r.parent)?.replies.push(asComment(r));
    }
    const emojis = this.commentReactions(me, comments.map((c) => c.id));
    for (const comment of comments) comment.reactions = emojis[comment.id] ?? {};
    return { comments, total: this.count(`SELECT COUNT(*) AS n ${FROM} WHERE ${entries}`, row.id, before, pinned) };
  },

  /** "Show older messages" under a guestbook. */
  olderComments(body, me) {
    const row = this.findAccount(body.name);
    if (!row) return { status: 404, body: { error: "No such hunter." } };
    const before = Math.floor(Number(body.before)) || 0;
    if (before < 1) return { status: 400, body: { error: "Older than which message?" } };
    const { comments, total } = this.guestbookOf(row, me, before);
    return { body: { comments, left: total - comments.length, before: comments.at(-1)?.id ?? before } };
  },

  /** The account a Steam profile is proven to (its Steam stats page shows it), or null. */
  bySteam(body, me) {
    const steamid = String(body.steamid ?? "");
    const row = /^7656\d{13}$/.test(steamid) ? this.sql.exec("SELECT * FROM accounts WHERE steamid = ?", steamid).toArray()[0] : null;
    if (!row || !this.seesSteam(row, me)) return { body: { account: null, viewer: null } };
    const data = row.data ? JSON.parse(row.data) : {};
    const unlocked = data?.feats?.unlocked && typeof data.feats.unlocked === "object" ? data.feats.unlocked : {};
    return { body: {
      account: { ...this.card(row, me), steamid: row.steamid, cheevos: Object.keys(unlocked).length,
        xp: this.xpOf(row, unlocked),
        followers: this.count("SELECT COUNT(*) AS n FROM follows WHERE followee = ?", row.id),
        friends: this.count("SELECT COUNT(*) AS n FROM friends WHERE (a = ? OR b = ?) AND status = 'friends'", row.id, row.id) },
      viewer: this.viewerOf(row, me),
    } };
  },

  peopleOf(body, me, now) {
    const row = this.findAccount(body.name);
    if (!row) return { status: 404, body: { error: "No such hunter." } };
    // (Their cheevos counted here: up to 500 accounts' whole data isn't read out for it.)
    const COLUMNS = `a.id, a.name, a.number, a.photo, a.banner, a.steam_avatar, a.steam_show, a.hide_online, a.last_seen, a.here_at,
      CASE WHEN json_valid(a.data) THEN (SELECT COUNT(*) FROM json_each(a.data, '$.feats.unlocked')) ELSE 0 END AS cheevos`;
    const queries = {
      followers: `SELECT ${COLUMNS} FROM follows f JOIN accounts a ON a.id = f.follower WHERE f.followee = ? ORDER BY f.created DESC LIMIT 500`,
      following: `SELECT ${COLUMNS} FROM follows f JOIN accounts a ON a.id = f.followee WHERE f.follower = ? ORDER BY f.created DESC LIMIT 500`,
      friends: `SELECT ${COLUMNS} FROM friends f JOIN accounts a ON a.id = (CASE WHEN f.a = ?1 THEN f.b ELSE f.a END)
        WHERE (f.a = ?1 OR f.b = ?1) AND f.status = 'friends' ORDER BY f.created DESC LIMIT 500`,
    };
    const query = queries[body.kind];
    if (!query) return { status: 400, body: { error: "Followers, following or friends." } };
    const ids = (sql) => new Set(me ? this.sql.exec(sql, me.id).toArray().map((item) => item.id) : []);
    const following = ids("SELECT followee AS id FROM follows WHERE follower = ?");
    const followers = ids("SELECT follower AS id FROM follows WHERE followee = ?");
    return { body: { people: this.sql.exec(query, row.id).toArray().map((item) => ({ ...this.face(item, me), banner: item.banner || "",
      online: this.onlineOf(item, me, now), cheevos: item.cheevos,
      following: following.has(item.id), followsYou: followers.has(item.id), self: me?.id === item.id })) } };
  },

  /** Who gave a GG on one of an account's unlocks. */
  ggList(body, me) {
    const row = this.findAccount(body.name);
    const item = String(body.item ?? "");
    if (!row || !ITEM.test(item)) return { status: 404, body: { error: "Nothing here." } };
    // (A perfect game's GGs only for who may see their Steam side: else they'd tell which games are perfect.)
    if (item.startsWith("perfect:") && !this.seesSteam(row, me)) return { body: { people: [] } };
    return { body: { people: this.sql.exec(`SELECT r.created AS at, a.id, a.name, a.number FROM reactions r JOIN accounts a ON a.id = r.author
      WHERE r.target = ? AND r.item = ? ORDER BY r.created DESC LIMIT 100`, row.id, item).toArray().map((person) => ({ ...this.card(person, me), at: person.at })) } };
  },

  friendLists(me) {
    const rows = this.sql.exec(`SELECT f.status, f.asker, a.* FROM friends f JOIN accounts a ON a.id = (CASE WHEN f.a = ?1 THEN f.b ELSE f.a END)
      WHERE f.a = ?1 OR f.b = ?1 ORDER BY f.created DESC`, me.id).toArray();
    return { body: {
      friends: rows.filter((r) => r.status === "friends").map((r) => this.face(r, me)),
      incoming: rows.filter((r) => r.status === "pending" && r.asker !== me.id).map((r) => this.card(r, me)),
      outgoing: rows.filter((r) => r.status === "pending" && r.asker === me.id).map((r) => this.card(r, me)),
    } };
  },

  addComment(me, body, now) {
    const stopped = this.mayNotWrite(me, now);
    if (stopped) return stopped;
    const other = this.findAccount(body.name);
    if (!other) return { status: 404, body: { error: "No such hunter." } };
    if (this.blocks(other.id, me.id)) return { status: 403, body: { error: "You can't write here." } };
    const text = cleanText(body.text, COMMENT_MAX);
    if (!text) return { status: 400, body: { error: "Write something first." } };
    const refused = this.stoppedWord(text);
    if (refused) return refused;
    // A reply: under an entry of this same guestbook (a reply to a reply goes under the entry too).
    let parent = null;
    if (body.reply) {
      const asked = this.sql.exec("SELECT * FROM comments WHERE id = ? AND profile = ?", Number(body.reply) || 0, other.id).toArray()[0];
      const entry = asked?.parent ? this.sql.exec("SELECT * FROM comments WHERE id = ?", asked.parent).toArray()[0] : asked;
      if (!entry) return { status: 404, body: { error: "That message is gone." } };
      if (this.blocks(entry.author, me.id)) return { status: 403, body: { error: "You can't reply to this one." } };
      if (this.count("SELECT COUNT(*) AS n FROM comments WHERE parent = ?", entry.id) >= REPLIES_MAX) {
        return { status: 400, body: { error: "That message has all the replies it can take." } };
      }
      parent = entry.id;
    }
    const last = this.sql.exec("SELECT MAX(created) AS at FROM comments WHERE author = ?", me.id).toArray()[0]?.at ?? 0;
    if (now - last < COMMENT_GAP) return { status: 429, body: { error: "Slow down a little, then try again." } };
    if (this.count("SELECT COUNT(*) AS n FROM comments WHERE author = ? AND created > ?", me.id, now - 86400) >= COMMENTS_A_DAY) {
      return { status: 429, body: { error: "That's enough comments for today." } };
    }
    this.sql.exec("INSERT INTO comments (profile, author, text, created, parent, flag) VALUES (?, ?, ?, ?, ?, ?)", other.id, me.id, text, now, parent, this.flagFor(text));
    const id = this.sql.exec("SELECT last_insert_rowid() AS id").toArray()[0].id;
    this.noteMentions(id, text, me, now);
    return { body: { comment: { id, text, created: now, author: this.face(me, me), canDelete: true }, earned: this.earnedBy(me) } };
  },

  /**
   * The owner's page: the newest comments anywhere (before `before`, an id, for the next page), with who wrote them
   * where the word filter's flag and how many people reported it; `flagged`: only the flagged or reported ones not let be yet. Comments from before the
   * filter are checked first (a few thousand at a time).
   */
  adminComments(before = 0, flagged = false, by = "", has = "") {
    const text = String(has).trim().slice(0, 100);   // (only those with this in them)
    const writer = by ? this.findAccount(by)?.id ?? "nobody" : "";   // (`by`: only what this one wrote)
    for (const row of this.sql.exec("SELECT id, text FROM comments WHERE flag IS NULL LIMIT 3000").toArray()) {
      this.sql.exec("UPDATE comments SET flag = ? WHERE id = ?", this.flagFor(row.text), row.id);
    }
    const from = Number(before) || 0;
    const REPORTED = "c.id IN (SELECT comment FROM reports WHERE COALESCE(seen, 0) = 0)";
    const WAITING = `((c.flag <> '' AND COALESCE(c.flag_ok, 0) = 0) OR ${REPORTED})`;
    const rows = this.sql.exec(`SELECT c.id, c.text, c.created, c.parent, CASE WHEN COALESCE(c.flag_ok, 0) = 0 THEN c.flag ELSE '' END AS flag, c.profile AS thread,
      (SELECT COUNT(*) FROM reports r WHERE r.comment = c.id AND COALESCE(r.seen, 0) = 0) AS reports, w.name AS author, w.comment_ban, w.comment_ban_why, p.name AS profile
      FROM comments c LEFT JOIN accounts w ON w.id = c.author LEFT JOIN accounts p ON p.id = c.profile
      WHERE (? = 0 OR c.id < ?) AND (? = 0 OR ${WAITING}) AND (? = '' OR c.author = ?)
        AND (? = '' OR instr(lower(c.text), lower(?)) > 0)
      ORDER BY c.id DESC LIMIT 50`, from, from, flagged ? 1 : 0, writer, writer, text, text).toArray();
    return {
      comments: rows.map(({ flag, thread, comment_ban, comment_ban_why, ...row }) => ({ ...row, appid: Number(/^ach:(\d+):/.exec(thread)?.[1]) || null,
        banned: banOf({ comment_ban, comment_ban_why }), flag: flagOf(flag) })),
      ...(by ? { theirs: this.count("SELECT COUNT(*) AS n FROM comments WHERE author = ?", writer) } : {}),
      ...(text ? { found: this.count("SELECT COUNT(*) AS n FROM comments WHERE instr(lower(text), lower(?)) > 0", text) } : {}),
      total: this.count("SELECT COUNT(*) AS n FROM comments"),
      chats: this.count("SELECT COUNT(DISTINCT chat) AS n FROM chat_reports WHERE seen = 0"),
      flagged: this.count(`SELECT COUNT(*) AS n FROM comments c WHERE ${WAITING}`),
      serious: this.count(`SELECT COUNT(*) AS n FROM comments c WHERE (c.flag LIKE '%"serious"%' AND COALESCE(c.flag_ok, 0) = 0) OR ${REPORTED}`),
    };
  },

  /** The owner looked at a flagged or reported comment and lets it be (off the flagged list). */
  adminCommentOk(id) {
    this.logComment("comment-ok", id);
    this.alertCounts?.clear();
    this.sql.exec("UPDATE comments SET flag_ok = 1 WHERE id = ?", Number(id) || 0);
    this.sql.exec("UPDATE reports SET seen = 1 WHERE comment = ?", Number(id) || 0);
    return { body: { ok: true } };
  },

  /** The owner deletes a comment (and its replies), as its writer could. */
  adminDeleteComment(id) {
    const row = this.sql.exec("SELECT * FROM comments WHERE id = ?", Number(id) || 0).toArray()[0];
    if (!row) return { status: 404, body: { error: "No such comment." } };
    this.logComment("comment-delete", row.id);
    this.binComments("one", "", row.author, "id = ?", row.id);
    return { body: { deleted: row.id } };
  },

  /**
   * The comments `where` picks, with the replies under them, into the bin (with their emojis, @names, reports and pins).
   * → how many it picked.
   */
  binComments(what, who, account, where, value) {
    const now = Math.floor(Date.now() / 1000);
    const picked = this.sql.exec(`SELECT * FROM comments WHERE ${where}`, value).toArray();
    if (!picked.length) return 0;
    const all = new Map(picked.map((row) => [row.id, { row, main: 1 }]));
    for (const { id } of picked) {
      for (const row of this.sql.exec("SELECT * FROM comments WHERE parent = ?", id).toArray()) if (!all.has(row.id)) all.set(row.id, { row, main: 0 });
    }
    this.sql.exec("INSERT INTO bin (at, what, who, account) VALUES (?, ?, ?, ?)", now, what, who, account);
    const bin = this.sql.exec("SELECT MAX(id) AS id FROM bin").toArray()[0].id;
    const keep = (kind, comment, profile, author, main, row) => this.sql.exec("INSERT INTO binned (bin, kind, comment, profile, author, main, row) VALUES (?, ?, ?, ?, ?, ?, ?)",
      bin, kind, comment, profile, author, main, JSON.stringify(row));
    for (const [id, { row, main }] of all) {
      keep("comments", id, row.profile, row.author, main, row);
      for (const [table, whose] of [["comment_reactions", "author"], ["mentions", "account"], ["reports", "account"]]) {
        for (const extra of this.sql.exec(`SELECT * FROM ${table} WHERE comment = ?`, id).toArray()) keep(table, id, row.profile, extra[whose], 0, extra);
        this.sql.exec(`DELETE FROM ${table} WHERE comment = ?`, id);
      }
      for (const pin of this.sql.exec("SELECT id FROM accounts WHERE id = ? AND pinned = ?", row.profile, id).toArray()) keep("pin", id, row.profile, pin.id, 0, {});
      this.sql.exec("UPDATE accounts SET pinned = NULL WHERE id = ? AND pinned = ?", row.profile, id);
      this.sql.exec("DELETE FROM comments WHERE id = ?", id);
    }
    this.trimBin(now);
    this.alertCounts?.clear();
    return picked.length;
  },
  trimBin(now = Math.floor(Date.now() / 1000)) {
    this.sql.exec("DELETE FROM binned WHERE bin IN (SELECT id FROM bin WHERE at <= ?)", now - BIN_DAYS * 86400);
    dropBinOrphans(this.sql);
  },

  /** The bin, the latest delete first: { bin: [{ id, at, until, what, who, count, comments: [{ author, text }] }] }. */
  adminBin() {
    this.trimBin();
    return { body: { bin: this.sql.exec("SELECT b.*, a.name FROM bin b LEFT JOIN accounts a ON a.id = b.account ORDER BY b.id DESC").toArray().map((row) => ({
      id: row.id, at: row.at, until: row.at + BIN_DAYS * 86400, what: row.what, who: row.what === "text" ? row.who : row.name ?? "",
      count: this.count("SELECT COUNT(*) AS n FROM binned WHERE bin = ? AND kind = 'comments'", row.id),
      comments: this.sql.exec(`SELECT json_extract(c.row, '$.text') AS text, COALESCE(a.name, '(deleted account)') AS author FROM binned c LEFT JOIN accounts a ON a.id = c.author
        WHERE c.bin = ? AND c.kind = 'comments' ORDER BY c.main DESC, c.comment DESC LIMIT ${BIN_SHOWN}`, row.id).toArray(),
    })) } };
  },

  /**
   * One delete put back: each comment where it was, with all that was on it. Not on the guestbook of someone who has
   * blocked its writer since (those are dropped). A reply whose entry is itself deleted stays in the bin.
   */
  adminBinBack(id) {
    this.trimBin();
    const bin = this.sql.exec("SELECT b.*, a.name FROM bin b LEFT JOIN accounts a ON a.id = b.account WHERE b.id = ?", Number(id) || 0).toArray()[0];
    if (!bin) return { status: 404, body: { error: "That's not in the bin any more." } };
    const put = (table, row) => {
      const known = new Set(this.sql.exec("SELECT name FROM pragma_table_info(?)", table).toArray().map((column) => column.name));
      const names = Object.keys(row).filter((name) => known.has(name));
      this.sql.exec(`INSERT OR IGNORE INTO ${table} (${names.map((name) => `"${name}"`).join(", ")}) VALUES (${names.map(() => "?").join(", ")})`, ...names.map((name) => row[name]));
    };
    const drop = (comment) => this.sql.exec("DELETE FROM binned WHERE bin = ? AND comment = ?", bin.id, comment);
    let back = 0;
    let waiting = 0;
    const kept = this.sql.exec("SELECT comment, profile, author, row FROM binned WHERE bin = ? AND kind = 'comments' ORDER BY json_extract(row, '$.parent') IS NOT NULL, comment", bin.id).toArray();
    for (const { comment, profile, author, row } of kept) {
      const said = JSON.parse(row);
      if (this.blocks(profile, author)) { drop(comment); continue; }
      if (said.parent && !this.count("SELECT COUNT(*) AS n FROM comments WHERE id = ?", said.parent)) { waiting++; continue; }
      put("comments", said);
      for (const extra of this.sql.exec("SELECT kind, author, row FROM binned WHERE bin = ? AND comment = ? AND kind <> 'comments'", bin.id, comment).toArray()) {
        if (extra.kind === "pin") this.sql.exec("UPDATE accounts SET pinned = ? WHERE id = ? AND pinned IS NULL", comment, extra.author);
        else put(extra.kind, JSON.parse(extra.row));
      }
      drop(comment);
      back++;
    }
    dropBinOrphans(this.sql);
    this.alertCounts?.clear();
    if (!back) {
      return { status: 409, body: { error: waiting ? "The comment it answered is deleted too. Put that one back first." : "The person whose guestbook it was on has blocked its writer since, so it can't go back." } };
    }
    this.adminNote("bin-back", bin.what === "text" ? `"${bin.who}"` : bin.name ?? "a deleted account", `${back} ${back === 1 ? "comment" : "comments"}`, bin.account);
    return { body: { back, bin: this.adminBin().body.bin } };
  },
  /** One delete's comments, gone for good now. */
  adminBinEmpty(id) {
    const bin = this.sql.exec("SELECT b.*, a.name FROM bin b LEFT JOIN accounts a ON a.id = b.account WHERE b.id = ?", Number(id) || 0).toArray()[0];
    if (bin) {
      const n = this.count("SELECT COUNT(*) AS n FROM binned WHERE bin = ? AND kind = 'comments'", bin.id);
      this.sql.exec("DELETE FROM binned WHERE bin = ?", bin.id);
      this.adminNote("bin-empty", bin.what === "text" ? `"${bin.who}"` : bin.name ?? "a deleted account", `${n} ${n === 1 ? "comment" : "comments"}`, bin.account);
    }
    return this.adminBin();
  },

  /** What's kept only so long, let go (cheevio.js: once an hour): the bin, the log and the chats. */
  tidy() {
    this.trimBin();
    this.trimLog();
    this.sql.exec("DELETE FROM chats WHERE last < ?", Math.floor(Date.now() / 1000) - CHAT_DAYS * 86400);
    dropChatOrphans(this.sql);
    this.tidyRooms();
  },

  /** The owner deletes everything an account wrote in comments, with the replies under them (spam). */
  adminCommentsClear(name) {
    const account = this.sql.exec("SELECT id, name FROM accounts WHERE name_key = ?", String(name ?? "").toLowerCase()).toArray()[0];
    if (!account) return { status: 404, body: { error: "No account with that name." } };
    const deleted = this.binComments("person", "", account.id, "author = ?", account.id);
    this.adminNote("comments-clear", account.name, `${deleted} ${deleted === 1 ? "comment" : "comments"}`, account.id);
    return { body: { deleted } };
  },

  /** The owner's page: the help requests with a note, the flagged ones first, then the newest. */
  adminHelp() {
    for (const row of this.sql.exec("SELECT account, appid, note FROM help WHERE flag IS NULL LIMIT 3000").toArray()) {   // (from before the filter)
      this.sql.exec("UPDATE help SET flag = ? WHERE account = ? AND appid = ?", this.flagFor(row.note), row.account, row.appid);
    }
    const rows = this.sql.exec(`SELECT h.appid, h.name AS game, h.note, COALESCE(h.noted, h.created) AS created, a.name, a.comment_ban, a.comment_ban_why,
        CASE WHEN COALESCE(h.flag_ok, 0) = 0 THEN h.flag ELSE '' END AS flag
      FROM help h JOIN accounts a ON a.id = h.account WHERE COALESCE(h.note, '') <> '' ORDER BY flag <> '' DESC, created DESC LIMIT 200`).toArray();
    return { body: { total: this.count("SELECT COUNT(*) AS n FROM help WHERE COALESCE(note, '') <> ''"),
      help: rows.map(({ comment_ban, comment_ban_why, flag, ...row }) => ({ ...row, flag: flagOf(flag), banned: banOf({ comment_ban, comment_ban_why }) })) } };
  },

  /** A help request's flagged note let be (`remove` false), or the request taken down, with its offers. */
  adminHelpDone(name, appid, remove) {
    const row = this.sql.exec("SELECT h.*, a.name AS who FROM help h JOIN accounts a ON a.id = h.account WHERE a.name_key = ? AND h.appid = ?",
      String(name ?? "").toLowerCase(), Number(appid) || 0).toArray()[0];
    if (!row) return { status: 404, body: { error: "That help request is gone." } };
    if (remove) {
      this.sql.exec("DELETE FROM help WHERE account = ? AND appid = ?", row.account, row.appid);
      this.sql.exec("DELETE FROM help_offers WHERE account = ? AND appid = ?", row.account, row.appid);
    } else this.sql.exec("UPDATE help SET flag_ok = 1 WHERE account = ? AND appid = ?", row.account, row.appid);
    this.alertCounts?.clear();
    this.adminNote(remove ? "help-delete" : "help-ok", row.who, `${row.name}: "${row.note}"`, row.account);
    return { body: { ok: true } };
  },

  /** The owner's words, with what finds each (kept in memory until one changes). */
  ownWords() {
    return this.wordsKept ??= this.sql.exec("SELECT word, stop FROM my_words ORDER BY added DESC, word").toArray()
      .map((row) => ({ word: row.word, stop: Boolean(row.stop), find: wordFinder(row.word) }));
  },
  /** The word filter's verdict (commentFlag), with the owner's own words found in it (`mine`). */
  flagFor(text) {
    const flag = commentFlag(text);
    const folded = fold(text);
    const mine = this.ownWords().filter((row) => row.find.test(folded)).map((row) => row.word);
    return mine.length ? JSON.stringify({ level: "language", words: [], ...flagOf(flag), mine }) : flag;
  },
  /** The answer when a text has a word the owner doesn't let be posted, or null. */
  stoppedWord(text) {
    const folded = fold(text);
    return this.ownWords().some((row) => row.stop && row.find.test(folded))
      ? { status: 400, body: { error: "That can't be posted: it has a word or link that isn't allowed here." } } : null;
  },
  adminWords() {
    return { body: { words: this.ownWords().map(({ word, stop }) => ({ word, stop })) } };
  },
  /** A word added, or an added one's `stop` changed. For what's written from now on. */
  adminWordSet(asked, stop) {
    const word = cleanText(asked, 40).replace(/\s+/g, " ").replace(/\*{2,}$/, "*");
    const key = fold(word);
    if (key.replace(/[^\p{L}\p{N}]/gu, "").length < 2) return { status: 400, body: { error: "A word of at least 2 letters." } };
    if (/\*/.test(word.slice(0, -1))) return { status: 400, body: { error: "The * only works at the end." } };
    const known = this.count("SELECT COUNT(*) AS n FROM my_words WHERE word_key = ?", key);
    if (!known && this.count("SELECT COUNT(*) AS n FROM my_words") >= WORDS_MAX) return { status: 400, body: { error: `${WORDS_MAX} words already. Remove one first.` } };
    this.sql.exec("INSERT INTO my_words (word_key, word, stop, added) VALUES (?, ?, ?, ?) ON CONFLICT (word_key) DO UPDATE SET stop = excluded.stop",
      key, word, stop ? 1 : 0, Math.floor(Date.now() / 1000));
    this.wordsKept = null;
    this.adminNote("word-add", word, stop ? "Can't be posted" : "Flagged");
    return this.adminWords();
  },
  adminWordRemove(word) {
    if (this.count("SELECT COUNT(*) AS n FROM my_words WHERE word_key = ?", fold(word))) {
      this.sql.exec("DELETE FROM my_words WHERE word_key = ?", fold(word));
      this.wordsKept = null;
      this.adminNote("word-remove", word);
    }
    return this.adminWords();
  },

  /** The owner deletes every comment with `has` in it, with the replies under them. */
  adminCommentsClearText(has) {
    const text = String(has ?? "").trim().slice(0, 100);
    if (text.length < 3) return { status: 400, body: { error: "Type at least 3 letters." } };
    const deleted = this.binComments("text", text, null, "instr(lower(text), lower(?)) > 0", text);
    this.adminNote("text-clear", `"${text.slice(0, 60)}"`, `${deleted} ${deleted === 1 ? "comment" : "comments"}`);
    return { body: { deleted } };
  },

  /** A note from the owner in one account's bell (ALERT_DAYS, as the rest of it). */
  ringBell(id, text) {
    const now = Math.floor(Date.now() / 1000);
    this.sql.exec("DELETE FROM owner_notes WHERE created < ?", now - ALERT_DAYS * 86400);
    this.sql.exec("INSERT INTO owner_notes (account, text, created) VALUES (?, ?, ?)", id, text, now);
    this.alertCounts?.clear();
  },
  adminMessage(name, asked) {
    const account = this.sql.exec("SELECT id, name FROM accounts WHERE name_key = ?", String(name ?? "").toLowerCase()).toArray()[0];
    if (!account) return { status: 404, body: { error: "No account with that name." } };
    const text = cleanText(asked, MESSAGE_MAX);
    if (!text) return { status: 400, body: { error: "Write something first." } };
    this.ringBell(account.id, text);
    this.adminNote("message", account.name, `"${text}"`, account.id);
    return { body: { sent: true } };
  },

  /** An account's warnings, the latest first (seen: its bell was opened since), and the owner's notes on it. */
  warningsOf(id) {
    return this.sql.exec("SELECT w.id, w.created AS at, w.why, COALESCE(a.alerts_seen, 0) >= w.created AS seen FROM warnings w JOIN accounts a ON a.id = w.account WHERE a.id = ? ORDER BY w.id DESC", id)
      .toArray().map((row) => ({ ...row, seen: Boolean(row.seen) }));
  },
  notesOn(id) {
    return this.sql.exec("SELECT id, created AS at, text FROM account_notes WHERE account = ? ORDER BY id DESC", id).toArray();
  },
  /** Warn an account, with a reason (in its bell). */
  adminWarn(name, asked) {
    const account = this.sql.exec("SELECT id, name, name_key FROM accounts WHERE name_key = ?", String(name ?? "").toLowerCase()).toArray()[0];
    if (!account) return { status: 404, body: { error: "No account with that name." } };
    if (this.isOwner(account)) return { status: 400, body: { error: "That's you." } };
    const why = cleanText(asked, 120).replace(/\s+/g, " ").trim();
    if (!why) return { status: 400, body: { error: "Write the reason first." } };
    this.sql.exec("INSERT INTO warnings (account, why, created) VALUES (?, ?, ?)", account.id, why, Math.floor(Date.now() / 1000));
    this.alertCounts?.clear();
    this.adminNote("warn", account.name, `Reason: ${why}`, account.id);
    return { body: { warnings: this.warningsOf(account.id) } };
  },
  adminWarnRemove(name, id) {
    const account = this.sql.exec("SELECT id, name FROM accounts WHERE name_key = ?", String(name ?? "").toLowerCase()).toArray()[0];
    if (!account) return { status: 404, body: { error: "No account with that name." } };
    const row = this.sql.exec("SELECT why FROM warnings WHERE id = ? AND account = ?", Number(id) || 0, account.id).toArray()[0];
    if (row) {
      this.sql.exec("DELETE FROM warnings WHERE id = ?", Number(id));
      this.alertCounts?.clear();
      this.adminNote("warn-remove", account.name, row.why, account.id);
    }
    return { body: { warnings: this.warningsOf(account.id) } };
  },
  /** The owner's private note on an account (its words aren't in the log). */
  adminAccountNote(name, asked) {
    const account = this.sql.exec("SELECT id, name FROM accounts WHERE name_key = ?", String(name ?? "").toLowerCase()).toArray()[0];
    if (!account) return { status: 404, body: { error: "No account with that name." } };
    const text = cleanText(asked, MESSAGE_MAX);
    if (!text) return { status: 400, body: { error: "Write something first." } };
    if (this.count("SELECT COUNT(*) AS n FROM account_notes WHERE account = ?", account.id) >= NOTES_MAX) return { status: 400, body: { error: `${NOTES_MAX} notes is the most. Remove one first.` } };
    this.sql.exec("INSERT INTO account_notes (account, text, created) VALUES (?, ?, ?)", account.id, text, Math.floor(Date.now() / 1000));
    this.adminNote("note-add", account.name, "", account.id);
    return { body: { notes: this.notesOn(account.id) } };
  },
  adminAccountNoteRemove(name, id) {
    const account = this.sql.exec("SELECT id, name FROM accounts WHERE name_key = ?", String(name ?? "").toLowerCase()).toArray()[0];
    if (!account) return { status: 404, body: { error: "No account with that name." } };
    if (this.count("SELECT COUNT(*) AS n FROM account_notes WHERE id = ? AND account = ?", Number(id) || 0, account.id)) {
      this.sql.exec("DELETE FROM account_notes WHERE id = ?", Number(id));
      this.adminNote("note-remove", account.name, "", account.id);
    }
    return { body: { notes: this.notesOn(account.id) } };
  },

  /**
   * The owner's first look: what waits (watchOf), the switches, the last 7 days (oldest first; today is the last),
   * who joined this week, and the bans that end within two weeks (cheevio.js adds the notices).
   */
  adminToday(now = Math.floor(Date.now() / 1000)) {
    const { total, ...waits } = this.watchOf(0);
    const days = this.adminGrowth(now).body.days.slice(-7);
    return { body: { ...waits, switches: this.switches(),
      serious: this.count(`SELECT COUNT(*) AS n FROM comments WHERE flag LIKE '%"serious"%' AND COALESCE(flag_ok, 0) = 0
        AND id NOT IN (SELECT comment FROM reports WHERE COALESCE(seen, 0) = 0)`),
      joined: days.map((day) => day.joined), active: days.map((day) => day.active), comments: days.map((day) => day.comments),
      newest: this.sql.exec("SELECT name, number, created, COALESCE(steam_name, '') AS steam FROM accounts WHERE created >= ? ORDER BY created DESC, number DESC LIMIT 5", now - 7 * 86400).toArray(),
      coming: this.sql.exec("SELECT 'ban' AS kind, name AS who, comment_ban AS at, '' AS text FROM accounts WHERE comment_ban > ? AND comment_ban <= ? ORDER BY comment_ban LIMIT 5", now, now + 14 * 86400).toArray() } };
  },

  /** Problems from the Worker (problems.js): [{ key, what, text, first, last, count }], each added to the one it is already. */
  noteProblems(list) {
    const now = Math.floor(Date.now() / 1000);
    for (const item of (Array.isArray(list) ? list : []).slice(0, 100)) {
      const row = this.sql.exec("SELECT * FROM problems WHERE problem_key = ?", item.key).toArray()[0];
      const sameDay = row && item.last - row.day_from < 86400;
      const today = (sameDay ? row.day_count : 0) + item.count;
      // (The spending guard switching the server off is bad the first time.)
      const bad = today >= PROBLEM_BAD || (item.what === "Spending guard" && /switched off/.test(item.text));
      const badAt = !bad ? row?.bad_at ?? 0 : sameDay && row.bad_at >= row.day_from ? row.bad_at : item.last;
      this.sql.exec(`INSERT INTO problems (problem_key, what, text, first, last, count, day_from, day_count, bad_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
        ON CONFLICT (problem_key) DO UPDATE SET text = ?3, last = ?5, count = count + ?6, day_from = ?7, day_count = ?8, bad_at = ?9`,
        item.key, item.what, item.text, item.first, item.last, item.count, sameDay ? row.day_from : item.first, today, badAt);
      if (bad && badAt === item.last) this.alertCounts?.clear();
    }
    this.sql.exec("DELETE FROM problems WHERE last < ?", now - PROBLEM_DAYS * 86400);
    this.sql.exec("DELETE FROM problems WHERE id NOT IN (SELECT id FROM problems ORDER BY last DESC LIMIT ?)", PROBLEMS_MAX);
  },
  adminProblems() {
    const day = Math.floor(Date.now() / 1000) - 86400;
    return { body: { problems: this.sql.exec("SELECT id, what, text, first, last, count, bad_at FROM problems ORDER BY last DESC").toArray()
      .map(({ bad_at, ...row }) => ({ ...row, bad: bad_at > day })) } };
  },
  adminProblemClear(id) {
    if (Number(id)) this.sql.exec("DELETE FROM problems WHERE id = ?", Number(id));
    else this.sql.exec("DELETE FROM problems");
    this.alertCounts?.clear();
    return this.adminProblems();
  },

  /** One part of the owner's backup, after `from` (0: the start): { part: { table, rows }, next (null: that was the last) }. */
  adminBackup(from) {
    const at = Math.max(0, Math.floor(Number(from) || 0));
    if (!at) this.adminNote("backup");
    const index = Math.floor(at / BACKUP_STEP);
    const table = BACKUP_TABLES[index];
    if (!table) return { status: 400, body: { error: "No such part." } };
    const columns = this.sql.exec(`SELECT name FROM pragma_table_info('${table}')`).toArray().map((row) => row.name).filter((name) => !BACKUP_SECRET.test(name));
    const rows = [];
    let bytes = 0;
    let last = 0;
    let more = false;
    for (const { backup_row: row, ...rest } of this.sql.exec(`SELECT rowid AS backup_row, ${columns.map((name) => `"${name}"`).join(", ")} FROM ${table}
      WHERE rowid > ? ORDER BY rowid LIMIT ${BACKUP_ROWS + 1}`, at % BACKUP_STEP)) {
      if (rows.length === BACKUP_ROWS || bytes > BACKUP_BYTES) { more = true; break; }
      rows.push(rest);
      bytes += JSON.stringify(rest).length;
      last = row;
    }
    const next = more ? index * BACKUP_STEP + last : index + 1 < BACKUP_TABLES.length ? (index + 1) * BACKUP_STEP : null;
    return { body: { part: { table, rows }, next } };
  },

  /** Whether this is the owner's own account. */
  isOwner(account) {
    return Boolean(account?.name_key) && account.name_key === String(this.env?.OWNER_ACCOUNT || OWNER_ACCOUNT).toLowerCase();
  },

  /** What waits for the owner's look, from after `since`: { reports (comments), flagged (not reported too), help, chats (reported), problems (server), photos (waiting), total }. */
  watchOf(since) {
    const reports = this.count("SELECT COUNT(DISTINCT comment) AS n FROM reports WHERE COALESCE(seen, 0) = 0 AND created > ?", since);
    const flagged = this.count(`SELECT COUNT(*) AS n FROM comments WHERE flag <> '' AND COALESCE(flag_ok, 0) = 0 AND COALESCE(edited, created) > ?
      AND id NOT IN (SELECT comment FROM reports WHERE COALESCE(seen, 0) = 0)`, since);
    const help = this.count("SELECT COUNT(*) AS n FROM help WHERE flag <> '' AND COALESCE(flag_ok, 0) = 0 AND COALESCE(noted, created) > ?", since);
    // (In the list: bad within a day. In the count of new ones: since then.)
    const problems = this.count("SELECT COUNT(*) AS n FROM problems WHERE bad_at > ?", Math.max(since, Math.floor(Date.now() / 1000) - 86400));
    const chats = this.count("SELECT COUNT(DISTINCT chat) AS n FROM chat_reports WHERE seen = 0 AND created > ?", since)
      + this.count("SELECT COUNT(DISTINCT room) AS n FROM room_reports WHERE seen = 0 AND created > ?", since);
    const photos = this.count("SELECT COUNT(*) AS n FROM photos WHERE state = 'wait' AND created > ?", since);
    return { reports, flagged, help, chats, problems, photos, total: reports + flagged + help + chats + problems + photos };
  },

  /** Why `me` can't write anything others read just now (a ban, or comments switched off for all but the owner), or null. */
  mayNotWrite(me, now, what = "write comments", these = "Comments") {
    const ban = banOf(me, now);
    if (ban) {
      const until = ban.until ? ` until ${new Date(ban.until * 1000).toUTCString().slice(5, 16)}` : " on Cheevio";
      return { status: 403, body: { error: withReason(`You can't ${what}${until}.`, ban.why) } };
    }
    if (!this.switches().comments && !this.isOwner(me)) return { status: 403, body: { error: `${these} are off for a little while. Try again later.` } };
    return null;
  },

  /** The emergency switches: { join, comments }, true as usual. */
  switches() {
    const off = this.sql.exec("SELECT which FROM switched_off").toArray().map((row) => row.which);
    return { join: !off.includes("join"), comments: !off.includes("comments") };
  },
  adminSwitch(which, on) {
    if (!["join", "comments"].includes(which)) return { status: 400, body: { error: "No such switch." } };
    if (this.switches()[which] !== on) {
      this.sql.exec(on ? "DELETE FROM switched_off WHERE which = ?" : "INSERT INTO switched_off (which) VALUES (?)", which);
      this.adminNote(`${which}-${on ? "on" : "off"}`);
    }
    return { body: this.switches() };
  },

  /** New accounts, accounts that had Cheevio open, and comments, for each of the last GROWTH_DAYS (UTC). */
  adminGrowth(now = Math.floor(Date.now() / 1000)) {
    const from = (Math.floor(now / 86400) - GROWTH_DAYS + 1) * 86400;
    const perDay = (table) => new Map(this.sql.exec(`SELECT created / 86400 AS day, COUNT(*) AS n FROM ${table} WHERE created >= ? GROUP BY created / 86400`, from)
      .toArray().map((row) => [dayOf(row.day * 86400), row.n]));
    const [joined, comments] = [perDay("accounts"), perDay("comments")];
    const active = new Map(this.sql.exec("SELECT day, n FROM active_days").toArray().map((row) => [row.day, row.n]));
    const since = [...active.keys()].sort()[0] ?? "";
    return { body: { accounts: this.count("SELECT COUNT(*) AS n FROM accounts"), activeSince: since,
      days: Array.from({ length: GROWTH_DAYS }, (_, i) => dayOf(from + i * 86400)).map((day) => ({ day, joined: joined.get(day) ?? 0,
        active: since && day >= since ? active.get(day) ?? 0 : null, comments: comments.get(day) ?? 0 })) } };
  },

  /** A line in the owner's log. `account`: whose id it's about (its name and words go from the log with the account). */
  adminNote(what, who = "", note = "", account = null) {
    this.trimLog();
    this.sql.exec("INSERT INTO admin_log (at, what, who, note, account) VALUES (?, ?, ?, ?, ?)", Math.floor(Date.now() / 1000), what,
      String(who ?? "").slice(0, 64), String(note ?? "").slice(0, 300), account);
  },
  logComment(what, id) {
    const row = this.sql.exec("SELECT c.text, c.author, a.name FROM comments c LEFT JOIN accounts a ON a.id = c.author WHERE c.id = ?", Number(id) || 0).toArray()[0];
    if (row) this.adminNote(what, row.name ?? "a deleted account", `"${row.text.slice(0, 250)}${row.text.length > 250 ? "…" : ""}"`, row.author);
  },
  trimLog() {
    const now = Math.floor(Date.now() / 1000);
    this.sql.exec("DELETE FROM admin_log WHERE at < ?", now - LOG_DAYS * 86400);
    this.sql.exec(`UPDATE admin_log SET note = '' WHERE at < ? AND note <> '' AND what IN ${LOG_WORDS}`, now - LOG_WORDS_DAYS * 86400);
  },
  /** The owner's log, newest first (before line `before`). */
  adminLog(before = 0) {
    this.trimLog();
    const from = Number(before) || 0;
    return { body: { log: this.sql.exec("SELECT id, at, what, who, note FROM admin_log WHERE (? = 0 OR id < ?) ORDER BY id DESC LIMIT 50", from, from).toArray() } };
  },

  deleteComment(me, body) {
    const row = this.sql.exec("SELECT * FROM comments WHERE id = ?", Number(body.id) || 0).toArray()[0];
    if (!row || (row.author !== me.id && row.profile !== me.id)) return { status: 404, body: { error: "No such comment." } };
    this.sql.exec("DELETE FROM mentions WHERE comment = ? OR comment IN (SELECT id FROM comments WHERE parent = ?)", row.id, row.id);
    this.sql.exec("DELETE FROM reports WHERE comment = ? OR comment IN (SELECT id FROM comments WHERE parent = ?)", row.id, row.id);
    this.sql.exec("DELETE FROM comment_reactions WHERE comment = ?", row.id);
    this.sql.exec("DELETE FROM comment_reactions WHERE comment IN (SELECT id FROM comments WHERE parent = ?)", row.id);
    this.sql.exec("DELETE FROM comments WHERE id = ? OR parent = ?", row.id, row.id);
    this.sql.exec("UPDATE accounts SET pinned = NULL WHERE id = ? AND pinned = ?", row.profile, row.id);
    return { body: {} };
  },

  /** Someone else's comment (a guestbook's or an achievement's) told to the owner: once each. Who told isn't shown to anyone. */
  reportComment(me, body, now) {
    const row = this.sql.exec("SELECT id, author FROM comments WHERE id = ?", Number(body.id) || 0).toArray()[0];
    if (!row) return { status: 404, body: { error: "That comment is gone." } };
    if (row.author === me.id) return { status: 400, body: { error: "That one is yours: you can delete it." } };
    if (this.count("SELECT COUNT(*) AS n FROM reports WHERE account = ? AND created > ?", me.id, now - 86400) >= REPORTS_A_DAY) {
      return { status: 429, body: { error: "That's enough reports for today." } };
    }
    this.sql.exec("INSERT OR IGNORE INTO reports (comment, account, created) VALUES (?, ?, ?)", row.id, me.id, now);
    this.alertCounts?.clear();   // (the owner's bell: watchOf)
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
    return { body: { reactions: this.commentReactions(me, [row.id])[row.id] ?? {}, earned: body.on ? this.earnedBy(me) : [] } };
  },

  /** The emojis on these guestbook entries: { <comment id>: { <emoji>: { count, mine } } }. */
  commentReactions(me, ids) {
    const out = {};
    if (!ids.length) return out;
    // (The ids as one list: Cloudflare takes at most 100 values in a query.)
    for (const r of this.sql.exec(`SELECT comment, emoji, COUNT(*) AS n, MAX(author = ?) AS mine FROM comment_reactions
      WHERE comment IN (SELECT value FROM json_each(?)) AND emoji != ? GROUP BY comment, emoji`, me?.id ?? "", JSON.stringify(ids), HELPED).toArray()) {
      (out[r.comment] ??= {})[r.emoji] = { count: r.n, mine: Boolean(r.mine) };
    }
    return out;
  },

  /** How many people each of these comments helped: { <comment id>: { count, mine } }. */
  helpedOn(me, ids) {
    return Object.fromEntries(this.sql.exec(`SELECT comment, COUNT(*) AS n, MAX(author = ?) AS mine FROM comment_reactions
      WHERE comment IN (SELECT value FROM json_each(?)) AND emoji = ? GROUP BY comment`, me?.id ?? "", JSON.stringify(ids), HELPED).toArray()
      .map((row) => [row.comment, { count: row.n, mine: Boolean(row.mine) }]));
  },

  // --- Achievement comments: one global thread per achievement, in the same comments table --------
  // The thread's "profile" is `ach:<appid>:<ach_id>` (never an account id), so guestbook queries
  // (which join profile to accounts) never pick these up, and the existing indexes, word filter,
  // rate limits, reactions and admin moderation all apply unchanged.

  /** The comments on one achievement's thread, with replies and reactions. Public. */
  achComments(body, me) {
    const appid = Number(body.appid) || 0;
    const achId = String(body.ach_id ?? "").slice(0, 100);
    if (!appid || !achId) return { status: 400, body: { error: "No achievement given." } };
    const thread = `ach:${appid}:${achId}`;
    // Not the ones by people you blocked.
    const hidden = new Set(me ? this.sql.exec("SELECT blocked FROM blocks WHERE owner = ?", me.id).toArray().map((row) => row.blocked) : []);
    const rows = this.sql.exec(`SELECT c.id, c.text, c.created, c.parent, c.edited, c.author, a.name AS author_name, a.number AS author_number, a.steamid,
      a.photo AS author_photo, a.steam_avatar AS author_avatar, a.steam_show AS author_steam_show
      FROM comments c LEFT JOIN accounts a ON a.id = c.author
      WHERE c.profile = ? ORDER BY c.created`, thread).toArray()
      .filter((row) => !hidden.has(row.author));   // (and the replies under theirs: below)
    const ids = rows.map((r) => r.id);
    const reactions = this.commentReactions(me, ids);
    const helped = this.helpedOn(me, ids);
    const steamids = {};   // whose achievement to look up, for "has it": only those whose Steam side the viewer may see
    const byId = new Map();
    const top = [];
    for (const row of rows) {
      const entry = {
        id: row.id,
        text: row.text,
        created: row.created,
        ...(row.edited ? { edited: true } : {}),
        author: this.face({ id: row.author, name: row.author_name || "", number: row.author_number || 0,
          photo: row.author_photo, steam_avatar: row.author_avatar, steam_show: row.author_steam_show }, me),
        reactions: reactions[row.id] ?? {},
        helped: helped[row.id] ?? { count: 0, mine: false },
        canDelete: Boolean(me && row.author === me.id),
        replies: [],
      };
      if (row.steamid && this.seesSteam({ id: row.author, steam_show: row.author_steam_show }, me)) steamids[row.id] = row.steamid;
      byId.set(row.id, entry);
      if (row.parent && byId.has(row.parent)) byId.get(row.parent).replies.push(entry);
      else if (!row.parent) top.push(entry);
    }
    // (`unlocked`: for accounts.js, which marks who has the achievement; never sent to the page.)
    return { body: { comments: top, count: top.reduce((sum, entry) => sum + 1 + entry.replies.length, 0) }, unlocked: { appid, id: achId, steamids } };
  },

  /** How many comments each achievement of a game has, counted as achComments shows them. Public. */
  achCounts(body, me) {
    const appid = Number(body.appid) || 0;
    if (!Number.isSafeInteger(appid) || appid < 1) return { status: 400, body: { error: "No game given." } };
    // (From "ach:<appid>:" up to "ach:<appid>;", the character after ":": this game's threads, straight from the index.)
    const start = `ach:${appid}:`;
    const counts = {};
    for (const row of this.sql.exec(`SELECT c.profile AS thread, COUNT(*) AS n FROM comments c LEFT JOIN comments p ON p.id = c.parent
      WHERE c.profile >= ?1 AND c.profile < ?2 AND (c.parent IS NULL OR p.id IS NOT NULL)
        AND NOT EXISTS (SELECT 1 FROM blocks b WHERE b.owner = ?3 AND b.blocked IN (c.author, p.author))
      GROUP BY c.profile`, start, `ach:${appid};`, me?.id ?? "").toArray()) counts[row.thread.slice(start.length)] = row.n;
    return { body: { counts } };
  },

  // --- What hunters say about a game: how hard, how long, and what can be missed -------------------
  // Voted and marked only by who did it: accounts.js asks Cheevio's own copy of their Steam games (body.huntOk).

  /** A game's votes: { count, hard: the average, hours: the middle one }. (Frozen accounts' don't count.) */
  huntVotes(appid) {
    const { count, hard } = this.sql.exec("SELECT COUNT(*) AS count, AVG(hard) AS hard FROM hunt_votes WHERE appid = ? AND account NOT IN (SELECT id FROM accounts WHERE frozen = 1)", appid).toArray()[0];
    if (!count) return { count: 0, hard: 0, hours: 0 };
    // (The middle vote, or the two in the middle halved: one wild number doesn't move it.)
    const middle = this.sql.exec("SELECT hours FROM hunt_votes WHERE appid = ? AND account NOT IN (SELECT id FROM accounts WHERE frozen = 1) ORDER BY hours LIMIT ? OFFSET ?", appid, 2 - (count % 2), Math.floor((count - 1) / 2)).toArray();
    return { count, hard: Math.round(hard * 10) / 10, hours: Math.round(middle.reduce((sum, row) => sum + row.hours, 0) / middle.length) };
  },
  huntVoteOf(appid, me) {
    return (me && this.sql.exec("SELECT hard, hours FROM hunt_votes WHERE appid = ? AND account = ?", appid, me.id).toArray()[0]) || null;
  },
  huntNotes(body, me) {
    const appid = gameId(body.appid);
    if (!appid) return { status: 400, body: { error: "No game given." } };
    const { gone, miss, online, said } = this.marksOf(appid, me);
    const answer = { body: { votes: this.huntVotes(appid), mine: this.huntVoteOf(appid, me), missable: miss, marks: { online, gone } } };
    if (me?.steamid && said) answer.goneCheck = { steamid: me.steamid, appid };   // (accounts.js: did they unlock one since?)
    return answer;
  },

  /**
   * A game's marks: { miss, online, gone: { <ach_id>: { count, mine } }, said: whether anyone's "gone" counts now }.
   * Frozen accounts' don't count. "gone": see GONE_LASTS; under GONE_SHOWN its count is 0, so a few can't scare others off.
   */
  marksOf(appid, me, now = Math.floor(Date.now() / 1000)) {
    const marks = { miss: {}, online: {}, gone: {}, said: false };
    const from = now - GONE_LASTS;
    const rows = this.sql.exec(`SELECT m.ach_id, m.kind, COUNT(*) AS n, MAX(m.account = ?1) AS mine FROM (
        SELECT ach_id, 'miss' AS kind, account FROM hunt_missable WHERE appid = ?2
        UNION ALL SELECT ach_id, kind, account FROM hunt_marks w WHERE appid = ?2 AND (kind = 'online' OR (kind = 'gone' AND created > ?3)
          OR (kind = 'works' AND created > (SELECT MIN(created) FROM hunt_marks g WHERE g.appid = ?2 AND g.ach_id = w.ach_id AND g.kind = 'gone' AND g.created > ?3)))
      ) m JOIN accounts a ON a.id = m.account WHERE COALESCE(a.frozen, 0) = 0 GROUP BY m.ach_id, m.kind`, me?.id ?? "", appid, from).toArray();
    const works = Object.fromEntries(rows.filter((row) => row.kind === "works").map((row) => [row.ach_id, row.n]));
    for (const { ach_id, kind, n, mine } of rows) {
      if (!marks[kind]) continue;
      const left = kind === "gone" ? n - (works[ach_id] ?? 0) : n;
      const mark = { count: kind === "gone" && left < GONE_SHOWN ? 0 : left, mine: Boolean(mine) };
      if (kind === "gone") marks.said = true;
      if (mark.count || mark.mine) marks[kind][ach_id] = mark;
    }
    return marks;
  },

  /**
   * A verified hunter's unlocks in a game ({ <ach_id>: when }), as Cheevio's own copy has them: one made after someone said that
   * achievement is gone is noted ("works"), and takes one away; their own "gone" on it goes. The marks then, or null when nothing changed.
   */
  async noteStillWorks(steamid, appid, unlocks) {
    const me = this.sql.exec("SELECT * FROM accounts WHERE steamid = ?", steamid).toArray()[0];
    if (!me || me.frozen) return null;
    const from = Math.floor(Date.now() / 1000) - GONE_LASTS;
    let changed = false;
    for (const { ach_id, since } of this.sql.exec("SELECT ach_id, MIN(created) AS since FROM hunt_marks WHERE appid = ? AND kind = 'gone' AND created > ? GROUP BY ach_id", appid, from).toArray()) {
      const at = unlocks[ach_id];
      if (!(at > since) || this.count("SELECT COUNT(*) AS n FROM hunt_marks WHERE appid = ? AND ach_id = ? AND kind = 'works' AND steamid = ?", appid, ach_id, steamid)) continue;
      this.sql.exec("DELETE FROM hunt_marks WHERE appid = ? AND ach_id = ? AND kind = 'gone' AND steamid = ? AND created < ?", appid, ach_id, steamid, at);
      this.sql.exec("INSERT OR REPLACE INTO hunt_marks (appid, ach_id, kind, steamid, account, created) VALUES (?, ?, 'works', ?, ?, ?)", appid, ach_id, steamid, me.id, at);
      changed = true;
    }
    if (!changed) return null;
    const { online, gone } = this.marksOf(appid, me);
    return { online, gone };
  },

  huntVote(me, body, now) {
    const appid = gameId(body.appid);
    if (!appid) return { status: 400, body: { error: "No game given." } };
    if (body.hard === 0) this.sql.exec("DELETE FROM hunt_votes WHERE appid = ? AND account = ?", appid, me.id);
    else {
      const [hard, hours] = [body.hard, body.hours];
      if (!Number.isInteger(hard) || hard < 1 || hard > 10) return { status: 400, body: { error: "Pick a number from 1 to 10." } };
      if (!Number.isInteger(hours) || hours < 1 || hours > HOURS_MAX) return { status: 400, body: { error: `Hours: a whole number from 1 to ${HOURS_MAX}.` } };
      if (!me.steamid) return { status: 403, body: { error: "Link your Steam profile to your Cheevio account first, on your profile page." } };
      if (!body.huntOk) return { status: 403, body: { error: "Only hunters who perfected this game can vote. Just did? Refresh your profile and try again." } };
      if (!body.played) return { status: 403, body: { error: "Steam shows no playtime for you in this game. Is your playtime hidden on Steam? Make it public, refresh your profile and try again." } };
      if (now - me.created < VOTE_ACCOUNT_AGE) return { status: 403, body: { error: "Your Cheevio account is too new to vote. Try again when it's a week old." } };
      // (One vote each: their own from another Steam profile, linked before, goes.)
      this.sql.exec("DELETE FROM hunt_votes WHERE appid = ? AND account = ?", appid, me.id);
      this.sql.exec("INSERT OR REPLACE INTO hunt_votes (appid, steamid, account, hard, hours, created) VALUES (?, ?, ?, ?, ?, ?)", appid, me.steamid, me.id, hard, hours, now);
    }
    return { body: { votes: this.huntVotes(appid), mine: this.huntVoteOf(appid, me) } };
  },

  huntMiss(me, body, now) {
    const kind = body.kind ?? "miss";   // (none: a page from before the other kinds)
    if (!MARK_KINDS.includes(kind)) return { status: 400, body: { error: "No such mark." } };
    const appid = gameId(body.appid);
    const achId = String(body.ach_id ?? "").slice(0, 100);
    if (!appid || !achId) return { status: 400, body: { error: "No achievement given." } };
    if (kind === "miss") this.sql.exec("DELETE FROM hunt_missable WHERE appid = ? AND ach_id = ? AND account = ?", appid, achId, me.id);
    else this.sql.exec("DELETE FROM hunt_marks WHERE appid = ? AND ach_id = ? AND kind = ? AND account = ?", appid, achId, kind, me.id);
    if (body.on) {
      if (!me.steamid) return { status: 403, body: { error: "Link your Steam profile to your Cheevio account first, on your profile page." } };
      if (!body.huntOk) {
        return { status: 403, body: { error: kind === "gone" ? "Only hunters with an achievement in this game can say so. Just got one? Refresh your profile and try again."
          : "Only hunters who have this achievement can mark it. Just got it? Refresh your profile and try again." } };
      }
      if (kind === "gone") {
        if (body.unlockedAt > now - GONE_LATELY) return { status: 403, body: { error: "You unlocked this one lately, so it still works." } };
        if (now - me.created < VOTE_ACCOUNT_AGE) return { status: 403, body: { error: "Your Cheevio account is too new for this one. Try again when it's a week old." } };
        if (this.count("SELECT COUNT(*) AS n FROM hunt_marks WHERE account = ? AND kind = 'gone' AND created > ?", me.id, now - 86400) >= GONE_A_DAY) {
          return { status: 429, body: { error: `You can say this about ${GONE_A_DAY} achievements a day. Try again tomorrow.` } };
        }
        // (Their own unlock from before doesn't speak against them any more.)
        this.sql.exec("DELETE FROM hunt_marks WHERE appid = ? AND ach_id = ? AND kind = 'works' AND steamid = ?", appid, achId, me.steamid);
      }
      if (this.count("SELECT COUNT(*) AS n FROM hunt_missable WHERE account = ? AND created > ?", me.id, now - 86400)
        + this.count("SELECT COUNT(*) AS n FROM hunt_marks WHERE account = ? AND created > ?", me.id, now - 86400) >= MARKS_A_DAY) {
        return { status: 429, body: { error: "That's enough marks for today." } };
      }
      if (kind === "miss") this.sql.exec("INSERT OR REPLACE INTO hunt_missable (appid, ach_id, steamid, account, created) VALUES (?, ?, ?, ?, ?)", appid, achId, me.steamid, me.id, now);
      else this.sql.exec("INSERT OR REPLACE INTO hunt_marks (appid, ach_id, kind, steamid, account, created) VALUES (?, ?, ?, ?, ?, ?)", appid, achId, kind, me.steamid, me.id, now);
    }
    return { body: { mark: this.marksOf(appid, me, now)[kind][achId] ?? { count: 0, mine: false } } };
  },

  /** The accounts @named in a comment's text (at most MENTIONS_MAX, not the writer): their ids. */
  mentionsIn(text, me) {
    // (After a formatting mark too, as in **@name**.)
    const names = [...new Set([...String(text ?? "").matchAll(/(?:^|[\s*~|])@([A-Za-z0-9_.-]{3,20})/g)]
      .map((match) => match[1].toLowerCase()))].slice(0, MENTIONS_MAX);
    const ids = [];
    for (const name of names) {
      const row = this.byName(name) ?? this.byName(name.replace(/\.+$/, ""));   // (the end of a sentence: "@name.")
      if (row && row.id !== me.id && !ids.includes(row.id)) ids.push(row.id);
    }
    return ids;
  },

  /** The @names in a comment told, kept in step with its text (written, or edited). */
  noteMentions(comment, text, me, now) {
    // (Taken out of the text: kept as `gone`, so putting the @name back doesn't tell them again. And never more
    // than MENTIONS_MAX people told by one comment, however often it's edited.)
    this.sql.exec("UPDATE mentions SET gone = 1 WHERE comment = ?", comment);
    for (const account of this.mentionsIn(text, me)) {
      // (An old @name keeps its first time, so an edit doesn't tell them again; a new one is told now.)
      if (this.count("SELECT COUNT(*) AS n FROM mentions WHERE comment = ? AND account = ?", comment, account)) {
        this.sql.exec("UPDATE mentions SET gone = 0 WHERE comment = ? AND account = ?", comment, account);
      } else if (this.count("SELECT COUNT(*) AS n FROM mentions WHERE comment = ?", comment) < MENTIONS_MAX) {
        this.sql.exec("INSERT INTO mentions (comment, account, created, gone) VALUES (?, ?, ?, 0)", comment, account, now);
      }
    }
  },

  /** A comment on an achievement's thread. Signed in. Same limits as the guestbook, but longer (ACH_COMMENT_MAX). */
  addAchComment(me, body, now) {
    const stopped = this.mayNotWrite(me, now);
    if (stopped) return stopped;
    const appid = Number(body.appid) || 0;
    const achId = String(body.ach_id ?? "").slice(0, 100);
    if (!appid || !achId) return { status: 400, body: { error: "No achievement given." } };
    const thread = `ach:${appid}:${achId}`;
    const text = cleanText(body.text, ACH_COMMENT_MAX);
    if (!text) return { status: 400, body: { error: "Write something first." } };
    const refused = this.stoppedWord(text);
    if (refused) return refused;
    // A reply: under an entry of this same thread (one level deep, as the guestbook).
    let parent = null;
    if (body.reply) {
      const asked = this.sql.exec("SELECT * FROM comments WHERE id = ? AND profile = ?",
        Number(body.reply) || 0, thread).toArray()[0];
      const entry = asked?.parent ? this.sql.exec("SELECT * FROM comments WHERE id = ?", asked.parent).toArray()[0] : asked;
      if (!entry) return { status: 404, body: { error: "That message is gone." } };
      if (this.blocks(entry.author, me.id)) return { status: 403, body: { error: "You can't reply to this one." } };
      if (this.count("SELECT COUNT(*) AS n FROM comments WHERE parent = ?", entry.id) >= REPLIES_MAX) {
        return { status: 400, body: { error: "That message has all the replies it can take." } };
      }
      parent = entry.id;
    }
    const last = this.sql.exec("SELECT MAX(created) AS at FROM comments WHERE author = ?", me.id).toArray()[0]?.at ?? 0;
    if (now - last < COMMENT_GAP) return { status: 429, body: { error: "Slow down a little, then try again." } };
    if (this.count("SELECT COUNT(*) AS n FROM comments WHERE author = ? AND created > ?", me.id, now - 86400) >= COMMENTS_A_DAY) {
      return { status: 429, body: { error: "That's enough comments for today." } };
    }
    this.sql.exec("INSERT INTO comments (profile, author, text, created, parent, flag) VALUES (?, ?, ?, ?, ?, ?)",
      thread, me.id, text, now, parent, this.flagFor(text));
    const id = this.sql.exec("SELECT last_insert_rowid() AS id").toArray()[0].id;
    this.noteMentions(id, text, me, now);
    return { body: { comment: { id, text, created: now, author: this.face(me, me), canDelete: true, replies: [], reactions: {},
      helped: { count: 0, mine: false } } }, unlocked: { appid, id: achId, steamids: me.steamid ? { [id]: me.steamid } : {} } };
  },

  /** Edit a comment, a guestbook's or an achievement's (`ach`): the author's own. New @names in the text are told (old ones keep their first time). */
  editComment(me, body, now, ach = false) {
    const stopped = this.mayNotWrite(me, now);
    if (stopped) return stopped;
    const row = this.sql.exec("SELECT * FROM comments WHERE id = ?", Number(body.id) || 0).toArray()[0];
    if (!row || String(row.profile).startsWith("ach:") !== ach || row.author !== me.id) {
      return { status: 404, body: { error: "No such comment." } };
    }
    const text = cleanText(body.text, ach ? ACH_COMMENT_MAX : COMMENT_MAX);
    if (!text) return { status: 400, body: { error: "Write something first." } };
    const refused = this.stoppedWord(text);
    if (refused) return refused;
    if (text === row.text) return { body: { comment: { id: row.id, text, edited: Boolean(row.edited) } } };   // (nothing changed)
    this.sql.exec("UPDATE comments SET text = ?, flag = ?, flag_ok = 0, edited = ? WHERE id = ?", text, this.flagFor(text), now, row.id);
    this.sql.exec("DELETE FROM reports WHERE comment = ? AND seen = 1", row.id);   // (other words now: can be reported again)
    this.noteMentions(row.id, text, me, now);
    return { body: { comment: { id: row.id, text, edited: true } } };
  },

  /** Delete an achievement comment (and its replies): the author's own. */
  deleteAchComment(me, body) {
    const row = this.sql.exec("SELECT * FROM comments WHERE id = ?", Number(body.id) || 0).toArray()[0];
    if (!row || !String(row.profile).startsWith("ach:") || row.author !== me.id) {
      return { status: 404, body: { error: "No such comment." } };
    }
    this.sql.exec("DELETE FROM mentions WHERE comment = ? OR comment IN (SELECT id FROM comments WHERE parent = ?)", row.id, row.id);
    this.sql.exec("DELETE FROM reports WHERE comment = ? OR comment IN (SELECT id FROM comments WHERE parent = ?)", row.id, row.id);
    this.sql.exec("DELETE FROM comment_reactions WHERE comment = ?", row.id);
    this.sql.exec("DELETE FROM comment_reactions WHERE comment IN (SELECT id FROM comments WHERE parent = ?)", row.id);
    this.sql.exec("DELETE FROM comments WHERE id = ? OR parent = ?", row.id, row.id);
    return { body: {} };
  },

  /** An emoji on an achievement comment (on, or taken back). */
  reactAchComment(me, body, now) {
    const row = this.sql.exec("SELECT * FROM comments WHERE id = ?", Number(body.id) || 0).toArray()[0];
    if (!row || !String(row.profile).startsWith("ach:")) return { status: 404, body: { error: "No such comment." } };
    const emoji = String(body.emoji ?? "");
    if (!COMMENT_EMOJIS.includes(emoji)) return { status: 400, body: { error: "Nothing to react with." } };
    if (this.blocks(row.author, me.id)) return { status: 403, body: { error: "You can't react here." } };
    if (body.on) this.sql.exec("INSERT OR IGNORE INTO comment_reactions (comment, emoji, author, created) VALUES (?, ?, ?, ?)", row.id, emoji, me.id, now);
    else this.sql.exec("DELETE FROM comment_reactions WHERE comment = ? AND emoji = ? AND author = ?", row.id, emoji, me.id);
    return { body: { reactions: this.commentReactions(me, [row.id])[row.id] ?? {} } };
  },

  /** "This helped me" on someone else's achievement comment (on, or taken back). */
  helpedByComment(me, body, now) {
    const row = this.sql.exec("SELECT * FROM comments WHERE id = ?", Number(body.id) || 0).toArray()[0];
    if (!row || !String(row.profile).startsWith("ach:")) return { status: 404, body: { error: "No such comment." } };
    if (row.author === me.id) return { status: 400, body: { error: "That one is yours." } };
    if (this.blocks(row.author, me.id)) return { status: 403, body: { error: "You can't react here." } };
    if (body.on) this.sql.exec("INSERT OR IGNORE INTO comment_reactions (comment, emoji, author, created) VALUES (?, ?, ?, ?)", row.id, HELPED, me.id, now);
    else this.sql.exec("DELETE FROM comment_reactions WHERE comment = ? AND emoji = ? AND author = ?", row.id, HELPED, me.id);
    return { body: { helped: this.helpedOn(me, [row.id])[row.id] ?? { count: 0, mine: false } } };
  },

  react(me, other, body, blockedBy, now) {
    const item = String(body.item ?? "");
    if (!ITEM.test(item)) return { status: 400, body: { error: "Nothing to react to." } };
    if (blockedBy) return { status: 403, body: { error: "You can't react here." } };
    // Only on what's really theirs: a cheevo their account keeps, a perfect game their linked Steam profile has
    // (body.perfectOk: checked by accounts.js accountRequest, never the page's word).
    // (A perfect game only for who may see their Steam side: the answer would tell which games are perfect.)
    if (body.on && (item.startsWith("feat:") ? !Object.hasOwn(this.keptFeats(other), item.slice(5))
      : body.perfectOk !== true || !this.seesSteam(other, me))) {
      return { status: 404, body: { error: "That isn't on their profile." } };
    }
    if (body.on) {
      const fresh = !this.count("SELECT COUNT(*) AS n FROM reactions WHERE target = ? AND item = ? AND author = ?", other.id, item, me.id);
      this.sql.exec("INSERT OR IGNORE INTO reactions (target, item, author, created) VALUES (?, ?, ?, ?)", other.id, item, me.id, now);
      // A GG given: +50 XP for the giver, the first one each UTC day (a taken-back GG keeps its XP).
      if (fresh && me.xp_gg_day !== Math.floor(now / 86400)) {
        this.sql.exec("UPDATE accounts SET xp_gg = COALESCE(xp_gg, 0) + 50, xp_gg_day = ? WHERE id = ?", Math.floor(now / 86400), me.id);
      }
    } else this.sql.exec("DELETE FROM reactions WHERE target = ? AND item = ? AND author = ?", other.id, item, me.id);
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
    // Only cheevos the account keeps (so only real ones, and only earned ones).
    const kept = this.keptFeats(me);
    const ids = [...new Set((Array.isArray(body.ids) ? body.ids : []).map(String).filter((id) => /^[a-z0-9-]{1,40}$/.test(id) && Object.hasOwn(kept, id)))].slice(0, SHOWCASE);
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
    this.sql.exec("UPDATE accounts SET steamid = NULL, steam_name = NULL, steam_avatar = NULL, xp_last = NULL WHERE steamid = ? AND id != ?", me.steam_pending, me.id);
    // (Another profile: its playtime from before isn't new. The level starts counting from its first look: xpPlaytime.)
    if (me.steamid !== me.steam_pending) this.sql.exec("UPDATE accounts SET xp_last = NULL WHERE id = ?", me.id);
    this.sql.exec("UPDATE accounts SET steamid = ?, steam_name = ?, steam_avatar = ?, steam_pending = NULL, steam_code = NULL WHERE id = ?",
      me.steam_pending, name, avatar, me.id);
    return { body: { steam: { steamid: me.steam_pending, name, avatar } } };
  },

  /** The latest from the accounts you follow and your friends: cheevo unlocks here (perfected games: cheevio.js). */
  feed(me, now) {
    const rows = this.sql.exec(`SELECT a.* FROM accounts a WHERE a.id IN (${FEED_PEOPLE})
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
    const people = rows.map((row) => ({ ...this.card(row, me), steamid: this.seesSteam(row, me) ? row.steamid ?? "" : "" }));
    const social = Object.entries(FEED_SOCIAL).flatMap(([kind, query]) => this.sql.exec(`SELECT x.at, x.text, p.id, p.name, p.number, o.name AS whom_name
        FROM (${query}) x JOIN accounts p ON p.id = x.who JOIN accounts o ON o.id = x.whom
      WHERE x.who IN (${FEED_PEOPLE}) AND x.whom != ?1 AND x.who NOT IN (SELECT blocked FROM blocks WHERE owner = ?1)
        AND x.whom NOT IN (SELECT blocked FROM blocks WHERE owner = ?1) AND x.whom NOT IN (SELECT owner FROM blocks WHERE blocked = ?1)
      ORDER BY x.at DESC LIMIT 30`, me.id, since).toArray().map((row) => {
        return { kind, who: this.card(row), whom: row.whom_name, at: row.at, text: row.text };
      }))
      .sort((a, b) => b.at - a.at).slice(0, 40);
    return { body: { items: kept, people, social, reactions: this.reactionsFor(me, rows) } };
  },

  /** The GGs on these accounts' unlocks: { "<name>|<item>": { count, mine } }. */
  reactionsFor(me, rows) {
    const ids = rows.map((row) => row.id);
    const open = new Set(rows.filter((row) => this.seesSteam(row, me)).map((row) => row.id));   // (whose Steam side they may see)
    const out = {};
    if (!ids.length) return out;
    for (const r of this.sql.exec(`SELECT a.id, a.name, r.item, COUNT(*) AS n, MAX(r.author = ?) AS mine FROM reactions r JOIN accounts a ON a.id = r.target
      WHERE r.target IN (SELECT value FROM json_each(?)) GROUP BY r.target, r.item`, me.id, JSON.stringify(ids)).toArray()) {
      if (r.item.startsWith("perfect:") && !open.has(r.id)) continue;
      out[`${r.name}|${r.item}`] = { count: r.n, mine: Boolean(r.mine) };
    }
    return out;
  },
};
