/* Cheevio: rooms.js
   Chats between hunters (accounts.js mixes these methods into the Accounts Durable Object; social.js has the older help chats,
   which are listed here too). A chat is a room: of two (pair: their ids, sorted), or a group of up to GROUP_MAX.

     rooms           state "open", "ask" (a message request, by `asker`, not answered yet) or "ignored" (still "waiting" to its asker);
                     accepted: a request that was, so those two can write without being friends; rev: goes up with every change
     room_people     who's in it: the last message they've seen, muted, and since which message they're in it (they see nothing older);
                     hidden: taken off their list up to that message, back with the next one
     room_messages   kind "" (words), "game" or "ach" (shared: data), "plan" (a planned time; data.off: cancelled), or what someone
                     did: "start", "join", "leave", "title", "moved" or "off" (a plan). reply: the message it answers; gone: when its
                     writer deleted it (its words go at once, or while the chat waits with a report: when the owner is done with it)
     room_reactions  an emoji on a message, each once a person
     room_plans      when a plan is; room_answers: who's in (yes) or can't
     room_reports    who reported which chat: only then the owner can read it, up to when it was reported (adminRooms)

   A chat goes CHAT_DAYS after its last message (tidyRooms). Not in the backup.

   POST /account/<action>, signed in:
     rooms       {}                  → { rooms, asks }       your chats, help chats too, the latest first (asks: message requests waiting)
     room        { id or name, rev } → { room } or { same }  a chat, seen from now on (same: nothing changed since `rev`)
     room-say    { id or name, text, reply } or { …, appid, achievements: [id] } (shared) or { …, appid, at } (a plan) → { room }
     room-react  { id, message, emoji, on } → { room }
     room-in     { id, message, yes }       → { room }   "I'm in" or "Can't" on a plan
     room-delete { id, message }     → { room }          your own message, gone for everyone
     room-plan   { id, message, at } or { …, cancel: true } → { room }   your own plan, moved (the others are asked again) or cancelled
     room-answer { id, yes }         → { room } or {}    a message request: accepted or ignored
     room-mute   { id, on }          → { room }
     room-group  { names, title }    → { room }          a new group with these friends
     room-add    { id, names }       → { room }
     room-title  { id, title }       → { room }
     room-leave  { id }              → {}
     room-hide   { id }              → {}                off your list, until someone writes again
     room-report { id }              → {}
     chat-from   { who }             → { chatFrom }      who can write to you: "everyone" (others ask first), "friends" (the usual) or "nobody" */

import { cleanText } from "./social.js";

const ACTIONS = ["rooms", "room", "room-say", "room-react", "room-in", "room-delete", "room-plan", "room-answer", "room-mute", "room-group", "room-add", "room-title", "room-leave", "room-hide", "room-report", "chat-from"];
export const isRoomAction = (action) => ACTIONS.includes(action);

const MESSAGE_MAX = 500;      // characters (js/chats.js has it too)
const MESSAGES_A_DAY = 300;   // by one account, help chats included
const SHOWN = 200;            // messages of a chat, the latest
const LISTED = 50;
const CHAT_DAYS = 30;
const GROUP_MAX = 6;          // you and 5 friends
const GROUPS_A_DAY = 10;
const ASKS_A_DAY = 3;         // message requests by one account
const TITLE_MAX = 40;
const CHAT_FROM = ["everyone", "friends", "nobody"];
const EMOJIS = ["gg", "thumbsup", "laugh", "heart", "fire", "wow"];   // (js/chats.js draws these)
const PLAN_SOON = 5 * 60, PLAN_FAR = 60 * 86400;
export const PLAN_BEFORE = 30 * 60;   // the reminder comes this long before
const LINK = /https?:|www\.|\b[a-z0-9-]+\.[a-z]{2,}\/|\b[a-z0-9-]+\.(?:com|net|org|gg|io|ru|xyz|me|tv|co|link|site|online|shop|top|info|app|dev|eu|uk|de)\b/i;
const from = (row) => row.chat_from || "friends";
const snippet = (row) => (row.kind ? parse(row.data).name ?? "" : String(row.text ?? "").replace(/\|\|[^]*?\|\|/g, "(spoiler)").slice(0, 120));   // (a few words of what's answered)
const parse = (text) => { try { return JSON.parse(text || "{}"); } catch { return {}; } };
const no = (status, error) => ({ status, body: { error } });

export function roomTables(sql) {
  if (!sql.exec("SELECT 1 FROM pragma_table_info('accounts') WHERE name = 'chat_from'").toArray().length) sql.exec("ALTER TABLE accounts ADD COLUMN chat_from TEXT");
  sql.exec(`CREATE TABLE IF NOT EXISTS rooms (id INTEGER PRIMARY KEY AUTOINCREMENT, pair TEXT UNIQUE, title TEXT, asker TEXT, state TEXT DEFAULT 'open',
    accepted INTEGER DEFAULT 0, rev INTEGER DEFAULT 1, created INTEGER, last INTEGER)`);
  sql.exec("CREATE INDEX IF NOT EXISTS rooms_last ON rooms (last)");
  sql.exec("CREATE INDEX IF NOT EXISTS rooms_asker ON rooms (asker, created)");
  sql.exec("CREATE TABLE IF NOT EXISTS room_people (room INTEGER, account TEXT, seen INTEGER DEFAULT 0, muted INTEGER DEFAULT 0, since INTEGER DEFAULT 0, PRIMARY KEY (room, account))");
  if (!sql.exec("SELECT 1 FROM pragma_table_info('room_people') WHERE name = 'hidden'").toArray().length) sql.exec("ALTER TABLE room_people ADD COLUMN hidden INTEGER DEFAULT 0");
  sql.exec("CREATE INDEX IF NOT EXISTS room_people_account ON room_people (account)");
  sql.exec("CREATE TABLE IF NOT EXISTS room_messages (id INTEGER PRIMARY KEY AUTOINCREMENT, room INTEGER, author TEXT, kind TEXT DEFAULT '', text TEXT, data TEXT, created INTEGER)");
  for (const column of ["reply INTEGER", "gone INTEGER DEFAULT 0"]) {
    if (!sql.exec("SELECT 1 FROM pragma_table_info('room_messages') WHERE name = ?", column.split(" ")[0]).toArray().length) sql.exec(`ALTER TABLE room_messages ADD COLUMN ${column}`);
  }
  sql.exec("CREATE INDEX IF NOT EXISTS room_messages_room ON room_messages (room, id)");
  sql.exec("CREATE INDEX IF NOT EXISTS room_messages_author ON room_messages (author, created)");
  sql.exec("CREATE TABLE IF NOT EXISTS room_reactions (message INTEGER, account TEXT, emoji TEXT, PRIMARY KEY (message, account, emoji))");
  sql.exec("CREATE TABLE IF NOT EXISTS room_plans (message INTEGER PRIMARY KEY, at INTEGER)");
  sql.exec("CREATE TABLE IF NOT EXISTS room_answers (message INTEGER, account TEXT, yes INTEGER, created INTEGER, PRIMARY KEY (message, account))");
  sql.exec("CREATE INDEX IF NOT EXISTS room_answers_account ON room_answers (account)");
  sql.exec("CREATE TABLE IF NOT EXISTS room_reports (room INTEGER, account TEXT, created INTEGER, seen INTEGER DEFAULT 0, PRIMARY KEY (room, account))");
}

/** What was in chats, or on messages, that are gone. */
function dropRoomOrphans(sql) {
  for (const table of ["room_people", "room_messages", "room_reports"]) sql.exec(`DELETE FROM ${table} WHERE room NOT IN (SELECT id FROM rooms)`);
  for (const table of ["room_reactions", "room_plans", "room_answers"]) sql.exec(`DELETE FROM ${table} WHERE message NOT IN (SELECT id FROM room_messages)`);
}

/** An account's chats, gone with it: those of two whole, in a group only what it wrote. */
export function dropRooms(sql, id) {
  sql.exec("UPDATE rooms SET rev = rev + 1 WHERE id IN (SELECT room FROM room_people WHERE account = ?)", id);
  sql.exec("DELETE FROM rooms WHERE pair IS NOT NULL AND id IN (SELECT room FROM room_people WHERE account = ?)", id);
  for (const table of ["room_people", "room_reactions", "room_answers", "room_reports"]) sql.exec(`DELETE FROM ${table} WHERE account = ?`, id);
  sql.exec("DELETE FROM room_messages WHERE author = ?", id);
  sql.exec("DELETE FROM rooms WHERE id NOT IN (SELECT room FROM room_people)");
  dropRoomOrphans(sql);
}

export const roomMethods = {
  roomAct(action, body, me, now) {
    switch (action) {
      case "rooms": return this.roomList(me, now);
      case "room": return this.roomOpen(me, body, now);
      case "room-say": return this.roomSay(me, body, now);
      case "room-group": return this.roomGroup(me, body, now);
      case "chat-from": {
        const who = String(body.who ?? "");
        if (!CHAT_FROM.includes(who)) return no(400, "Everyone, friends or nobody.");
        this.sql.exec("UPDATE accounts SET chat_from = ? WHERE id = ?", who, me.id);
        return { body: { chatFrom: who } };
      }
    }
    const room = this.roomOf(me, body.id);
    if (!room) return no(404, "This chat is gone.");
    switch (action) {
      case "room-react": return this.roomReact(me, room, body, now);
      case "room-in": return this.roomIn(me, room, body, now);
      case "room-delete": return this.roomDelete(me, room, body, now);
      case "room-plan": return this.roomPlan(me, room, body, now);
      case "room-answer": return this.roomAnswer(me, room, body, now);
      case "room-mute":
        this.sql.exec("UPDATE room_people SET muted = ? WHERE room = ? AND account = ?", body.on ? 1 : 0, room.id, me.id);
        this.alertCounts?.delete(me.id);
        return this.roomShow(me, this.roomOf(me, room.id), now);
      case "room-add": return this.roomAdd(me, room, body, now);
      case "room-title": return this.roomTitle(me, room, body, now);
      case "room-leave": return this.roomLeave(me, room, now);
      case "room-hide":
        this.sql.exec("UPDATE room_people SET hidden = m.top, seen = m.top FROM (SELECT COALESCE(MAX(id), 0) AS top FROM room_messages WHERE room = ?1) m WHERE room = ?1 AND account = ?2", room.id, me.id);
        this.alertCounts?.delete(me.id);
        return { body: {} };
      case "room-report": return this.roomReport(me, room, now);
      default: return no(404, "No such thing.");
    }
  },

  /** A chat `me` is in: its row, with theirs in it (seen, muted, since). Not one they ignored the request of. */
  roomOf(me, id) {
    return this.sql.exec(`SELECT r.*, p.seen, p.muted, p.since FROM rooms r JOIN room_people p ON p.room = r.id
      WHERE r.id = ? AND p.account = ? AND NOT (r.state = 'ignored' AND r.asker <> p.account)`, Number(id) || 0, me.id).toArray()[0] ?? null;
  },
  pairOf(one, two) { return [one.id, two.id].sort().join(" "); },
  /** The others in a chat (their account rows), in the order they came in. */
  roomOthers(me, room) {
    return this.sql.exec("SELECT a.* FROM room_people p JOIN accounts a ON a.id = p.account WHERE p.room = ? AND p.account <> ? ORDER BY p.rowid", room.id, me.id).toArray();
  },
  /** Whether `me` can write to `other`, in `room` (null: none yet): { can, ask (it'd be a message request), waiting, why }. */
  pairStand(me, other, room) {
    if (this.blocks(me.id, other.id) || this.blocks(other.id, me.id)) return { can: false, why: room ? "This chat has ended." : `You can't write to ${other.name}.` };
    if (from(me) === "nobody") return { can: false, why: "You turned chats off. You can turn them on in Settings." };
    if (from(other) === "nobody") return { can: false, why: `${other.name} isn't taking messages.` };
    if (this.areFriends(me.id, other.id)) return { can: true };
    if (room && room.state !== "open") return room.asker === me.id ? { can: false, waiting: true, why: `${other.name} can read your message. You can write more once they accept.` } : { can: true };
    if (room) return room.accepted ? { can: true } : { can: false, why: `You and ${other.name} aren't friends, so this chat has ended.` };
    return from(other) === "everyone" ? { can: true, ask: true } : { can: false, why: `Only friends can write to ${other.name}.` };
  },
  /** What a profile's Message button does for `me`: "chat", "ask", or "" (none). */
  writeTo(me, other) {
    const room = this.sql.exec("SELECT * FROM rooms WHERE pair = ?", this.pairOf(me, other)).toArray()[0];
    if (room && !(room.state === "ignored" && room.asker !== me.id)) return "chat";
    const stand = this.pairStand(me, other, null);
    return stand.can ? (stand.ask ? "ask" : "chat") : "";
  },

  roomOpen(me, body, now) {
    if (body.id) {
      const room = this.roomOf(me, body.id);
      if (!room) return no(404, "This chat is gone.");
      if (body.rev && Number(body.rev) === room.rev) return { body: { same: true } };
      return this.roomShow(me, room, now, !body.rev);
    }
    const other = this.findAccount(body.name);
    if (!other) return no(404, "No such hunter.");
    if (other.id === me.id) return no(400, "That's you.");
    const row = this.sql.exec("SELECT id FROM rooms WHERE pair = ?", this.pairOf(me, other)).toArray()[0];
    const room = row && this.roomOf(me, row.id);
    if (room) return this.roomShow(me, room, now, true);
    const { can, ask = false, why = "" } = this.pairStand(me, other, null);
    return { body: { room: { id: 0, rev: 0, group: false, title: other.name, people: [this.roomFace(other, me, now)], messages: [], can, ask, why }, ...(can && !ask ? this.roomHints(me, other) : {}) } };
  },
  roomFace(row, me, now) { return { ...this.card(row), online: this.onlineOf(row, me, now) }; },
  /** For an empty chat's first words: the Steam profiles accounts.js may look at (withSteam takes them out again). */
  roomHints(me, other) {
    return { hints: { mine: me.steamid || "", theirs: other.steamid && this.seesSteam(other, me) ? other.steamid : "" } };
  },

  /** A chat as the page draws it, and seen by `me` from now on (seen: up to which message they had before). */
  roomShow(me, room, now) {
    const others = this.roomOthers(me, room);
    const cards = new Map([me, ...others].map((row) => [row.id, row]));
    const hidden = new Set(room.pair ? [] : others.filter((row) => this.blocks(me.id, row.id) || this.blocks(row.id, me.id)).map((row) => row.id));   // (in a group: nothing from who you blocked)
    const rows = this.sql.exec("SELECT * FROM room_messages WHERE room = ? AND id > ? ORDER BY id DESC LIMIT ?", room.id, room.since, SHOWN).toArray().reverse();
    const last = rows.at(-1)?.id ?? 0;
    if (last > room.seen) {
      this.sql.exec("UPDATE room_people SET seen = ? WHERE room = ? AND account = ?", last, room.id, me.id);
      this.alertCounts?.delete(me.id);
    }
    const on = (table, columns) => {
      const found = new Map();
      if (rows.length) {
        for (const row of this.sql.exec(`SELECT message, account, ${columns} FROM ${table} WHERE message IN (SELECT id FROM room_messages WHERE room = ? AND id >= ?)`, room.id, rows[0].id).toArray()) {
          if (!found.has(row.message)) found.set(row.message, []);
          found.get(row.message).push(row);
        }
      }
      return found;
    };
    const reactions = on("room_reactions", "emoji"), answers = on("room_answers", "yes");
    const nameOf = (id) => cards.get(id)?.name ?? this.nameOf(id) ?? "Someone";
    const byId = new Map(rows.map((row) => [row.id, row]));
    const answered = (id) => {   // (not what was deleted, from before they came in, or by who they blocked)
      const row = byId.get(id) ?? this.sql.exec("SELECT * FROM room_messages WHERE id = ? AND room = ?", id, room.id).toArray()[0];
      return !row || row.gone || row.id <= room.since || hidden.has(row.author) ? { gone: true } : { id: row.id, who: nameOf(row.author), text: snippet(row) };
    };
    const messages = rows.filter((row) => !hidden.has(row.author)).map((row) => {
      if (row.gone) return { id: row.id, mine: row.author === me.id, who: nameOf(row.author), at: row.created, kind: "gone", text: "" };
      const given = reactions.get(row.id) ?? [], said = answers.get(row.id) ?? [];
      return { id: row.id, mine: row.author === me.id, who: nameOf(row.author), at: row.created, ...(row.kind ? { kind: row.kind } : {}), text: row.text ?? "",
        ...(row.data ? { data: parse(row.data) } : {}), ...(row.reply ? { reply: answered(row.reply) } : {}),
        ...(given.length ? { reactions: EMOJIS.map((emoji) => ({ emoji, who: given.filter((item) => item.emoji === emoji) })).filter((item) => item.who.length)
          .map(({ emoji, who }) => ({ emoji, count: who.length, mine: who.some((item) => item.account === me.id), names: who.map((item) => nameOf(item.account)) })) } : {}),
        ...(row.kind === "plan" ? { in: said.filter((item) => item.yes).map((item) => nameOf(item.account)), out: said.filter((item) => !item.yes).map((item) => nameOf(item.account)),
          yes: said.find((item) => item.account === me.id)?.yes ?? null } : {}) };
    });
    const other = room.pair ? others[0] : null;
    const stand = room.pair ? (other ? this.pairStand(me, other, room) : { can: false, why: "This chat has ended." }) : others.length ? { can: true } : { can: false, why: "Everyone else left this group." };
    const shared = messages.some((message) => message.kind === "game" || message.kind === "ach");
    return { body: { room: { id: room.id, rev: room.rev, group: !room.pair, title: room.pair ? other?.name ?? "" : room.title || others.map((row) => row.name).join(", ") || "Group",
      people: others.map((row) => this.roomFace(row, me, now)), messages, muted: Boolean(room.muted), seen: room.seen, can: stand.can, waiting: Boolean(stand.waiting), why: stand.why ?? "",
      request: room.state === "ask" && room.asker !== me.id && !this.areFriends(me.id, room.asker), full: others.length + 1 >= GROUP_MAX },
      // (For the progress on shared games, accounts.js: only of those who show `me` their Steam side. Taken out there.)
      ...(shared ? { steamids: Object.fromEntries([me, ...others].filter((row) => row.steamid && (row.id === me.id || this.seesSteam(row, me))).map((row) => [row.name, row.steamid])) } : {}) } };
  },

  /** Words, a shared game or achievement, or a plan. (body.game, body.wants: looked up by accounts.js, never the page's word.) */
  roomSay(me, body, now) {
    const stopped = this.mayNotWrite(me, now, "write messages", "Chats");
    if (stopped) return stopped;
    let room = body.id ? this.roomOf(me, body.id) : null;
    if (body.id && !room) return no(404, "This chat is gone.");
    let other = null;
    if (!room) {
      other = this.findAccount(body.name);
      if (!other) return no(404, "No such hunter.");
      if (other.id === me.id) return no(400, "That's you.");
      const row = this.sql.exec("SELECT * FROM rooms WHERE pair = ?", this.pairOf(me, other)).toArray()[0];
      room = row ? { ...row, since: 0 } : null;   // (an ignored request answered after all, too)
    } else if (room.pair) other = this.roomOthers(me, room)[0] ?? null;
    if (room?.pair && !other) return no(403, "This chat has ended.");
    const stand = other ? this.pairStand(me, other, room) : { can: this.roomOthers(me, room).length > 0, why: "Everyone else left this group." };
    if (!stand.can) return no(403, stand.why);
    const text = cleanText(body.text, MESSAGE_MAX);
    const kind = body.game ? (body.at ? "plan" : body.wants?.length ? "ach" : "game") : "";
    if (!kind && !text) return no(400, "Write something first.");
    const word = text && this.stoppedWord(text);
    if (word) return word;
    const at = Math.floor(Number(body.at) || 0);
    if (kind === "plan" && (at < now + PLAN_SOON || at > now + PLAN_FAR)) return no(400, "Pick a time from 5 minutes to 60 days from now.");
    if (stand.ask) {
      if (kind) return no(400, "Say hi first. You can share things once they accept.");
      if (LINK.test(text)) return no(400, "A first message can't have links.");
      if (this.count("SELECT COUNT(*) AS n FROM rooms WHERE asker = ? AND created > ?", me.id, now - 86400) >= ASKS_A_DAY) return no(429, `That's enough message requests for today (${ASKS_A_DAY}). Friends can always be written to.`);
    }
    const enough = this.roomEnough(me, now);
    if (enough) return enough;
    if (!room) {
      this.sql.exec("INSERT INTO rooms (pair, asker, state, created, last) VALUES (?, ?, ?, ?, ?)", this.pairOf(me, other), stand.ask ? me.id : null, stand.ask ? "ask" : "open", now, now);
      room = this.sql.exec("SELECT * FROM rooms WHERE pair = ?", this.pairOf(me, other)).toArray()[0];
      for (const id of [me.id, other.id]) this.sql.exec("INSERT INTO room_people (room, account) VALUES (?, ?)", room.id, id);
    } else if (room.pair && room.state !== "open") this.roomAccept(room);   // (written back to, or friends by now)
    const data = kind ? { appid: body.game.appid, name: body.game.name, header: body.game.header, ...(kind === "ach" ? { ach: body.wants[0] } : {}), ...(kind === "plan" ? { at } : {}) } : null;
    const reply = !kind && body.reply ? this.roomMessage(room, body.reply)?.id ?? null : null;
    const message = this.roomWrite(room, me, kind, text, data, now, reply);
    if (kind === "plan") {
      this.sql.exec("INSERT INTO room_plans (message, at) VALUES (?, ?)", message, at);
      this.sql.exec("INSERT INTO room_answers (message, account, yes, created) VALUES (?, ?, 1, ?)", message, me.id, now);
    }
    return this.roomShow(me, this.roomOf(me, room.id), now);
  },
  /** That's enough for today (the answer), or null. */
  roomEnough(me, now) {
    const sent = this.count("SELECT COUNT(*) AS n FROM room_messages WHERE author = ? AND created > ?", me.id, now - 86400)
      + this.count("SELECT COUNT(*) AS n FROM chat_messages WHERE author = ? AND created > ?", me.id, now - 86400);
    return sent >= MESSAGES_A_DAY ? no(429, "That's enough messages for today.") : null;
  },
  /** Your own message, gone for everyone. (While the chat waits with a report, the owner can still read it there.) */
  roomDelete(me, room, body, now) {
    const message = this.roomMessage(room, body.message);
    if (!message || message.author !== me.id || !["", "game", "ach", "plan"].includes(message.kind)) return no(404, "That message is gone.");
    const waits = this.count("SELECT COUNT(*) AS n FROM room_reports WHERE room = ? AND seen = 0", room.id);
    this.sql.exec(`UPDATE room_messages SET gone = ?${waits ? "" : ", text = NULL, data = NULL"} WHERE id = ?`, now, message.id);
    for (const table of ["room_reactions", "room_plans", "room_answers"]) this.sql.exec(`DELETE FROM ${table} WHERE message = ?`, message.id);
    this.roomChanged(room);
    return this.roomShow(me, this.roomOf(me, room.id), now);
  },
  /** Your own plan, before it starts: moved (the others say again whether they're in), or cancelled. */
  roomPlan(me, room, body, now) {
    const shut = this.mayNotWrite(me, now, "write messages", "Chats") ?? this.roomShut(me, room) ?? this.roomEnough(me, now);
    if (shut) return shut;
    const message = this.roomMessage(room, body.message), data = parse(message?.data);
    if (message?.kind !== "plan" || message.author !== me.id || data.off) return no(404, "That plan is gone.");
    if (data.at <= now) return no(400, "This time has passed.");
    const at = Math.floor(Number(body.at) || 0);
    if (body.cancel) {
      this.sql.exec("DELETE FROM room_plans WHERE message = ?", message.id);
      this.sql.exec("DELETE FROM room_answers WHERE message = ?", message.id);
      data.off = true;
    } else {
      if (at < now + PLAN_SOON || at > now + PLAN_FAR) return no(400, "Pick a time from 5 minutes to 60 days from now.");
      if (at === data.at) return this.roomShow(me, room, now);
      this.sql.exec("UPDATE room_plans SET at = ? WHERE message = ?", at, message.id);
      this.sql.exec("DELETE FROM room_answers WHERE message = ? AND account <> ?", message.id, me.id);
      data.at = at;
    }
    this.sql.exec("UPDATE room_messages SET data = ? WHERE id = ?", JSON.stringify(data), message.id);
    this.roomWrite(room, me, body.cancel ? "off" : "moved", "", { name: data.name, at: data.at }, now);
    return this.roomShow(me, this.roomOf(me, room.id), now);
  },
  roomAccept(room) {
    this.sql.exec("UPDATE rooms SET state = 'open', accepted = 1 WHERE id = ?", room.id);
  },
  /** One more message in a chat (its id). */
  roomWrite(room, me, kind, text, data, now, reply = null) {
    const { id } = this.sql.exec("INSERT INTO room_messages (room, author, kind, text, data, created, reply) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id", room.id, me.id, kind, text, data && JSON.stringify(data), now, reply).one();
    this.sql.exec("UPDATE rooms SET last = ? WHERE id = ?", now, room.id);
    this.roomChanged(room);
    return id;
  },
  roomChanged(room) {
    this.sql.exec("UPDATE rooms SET rev = rev + 1 WHERE id = ?", room.id);
    for (const { account } of this.sql.exec("SELECT account FROM room_people WHERE room = ?", room.id).toArray()) this.alertCounts?.delete(account);
  },
  /** A message of this chat that `me` can see, by its id. */
  roomMessage(room, id) {
    return this.sql.exec("SELECT * FROM room_messages WHERE id = ? AND room = ? AND id > ? AND gone = 0", Number(id) || 0, room.id, room.since).toArray()[0];
  },
  /** Why `me` can't do more than read in this chat, or null. */
  roomShut(me, room) {
    if (!room.pair) return null;
    const other = this.roomOthers(me, room)[0];
    const stand = other ? this.pairStand(me, other, room) : { can: false, why: "This chat has ended." };
    return stand.can ? null : no(403, stand.why);
  },
  roomReact(me, room, body, now) {
    const shut = this.mayNotWrite(me, now, "write messages", "Chats") ?? this.roomShut(me, room);
    if (shut) return shut;
    const message = this.roomMessage(room, body.message);
    if (!message || !EMOJIS.includes(body.emoji)) return no(404, "That message is gone.");
    if (body.on) this.sql.exec("INSERT OR IGNORE INTO room_reactions (message, account, emoji) VALUES (?, ?, ?)", message.id, me.id, body.emoji);
    else this.sql.exec("DELETE FROM room_reactions WHERE message = ? AND account = ? AND emoji = ?", message.id, me.id, body.emoji);
    this.roomChanged(room);
    return this.roomShow(me, this.roomOf(me, room.id), now);
  },
  roomIn(me, room, body, now) {
    const shut = this.roomShut(me, room);
    if (shut) return shut;
    const message = this.roomMessage(room, body.message);
    if (message?.kind !== "plan" || parse(message.data).off) return no(404, "That plan is gone.");
    this.sql.exec("INSERT INTO room_answers (message, account, yes, created) VALUES (?1, ?2, ?3, ?4) ON CONFLICT (message, account) DO UPDATE SET yes = ?3, created = ?4", message.id, me.id, body.yes ? 1 : 0, now);
    this.roomChanged(room);
    return this.roomShow(me, this.roomOf(me, room.id), now);
  },
  roomAnswer(me, room, body, now) {
    if (room.state !== "ask" || room.asker === me.id) return no(400, "That request isn't there anymore.");
    if (body.yes) this.roomAccept(room); else this.sql.exec("UPDATE rooms SET state = 'ignored' WHERE id = ?", room.id);
    if (body.yes) this.roomChanged(room); else this.alertCounts?.delete(me.id);   // (ignored: nothing shows it to who asked)
    return body.yes ? this.roomShow(me, this.roomOf(me, room.id), now) : { body: {} };
  },

  /** The accounts `me` can put in a group, of these names: { rows } or { error }. */
  roomInvited(me, names, there = []) {
    const rows = [];
    for (const name of [...new Set((Array.isArray(names) ? names : []).map(String))].slice(0, GROUP_MAX)) {
      const row = this.findAccount(name);
      if (!row || row.id === me.id || there.some((one) => one.id === row.id) || rows.some((one) => one.id === row.id)) continue;
      if (!this.areFriends(me.id, row.id)) return { error: no(403, `You can only add friends: ${row.name} isn't one yet.`) };
      if (from(row) === "nobody" || there.some((one) => this.blocks(row.id, one.id) || this.blocks(one.id, row.id))) return { error: no(403, `${row.name} can't be added.`) };
      rows.push(row);
    }
    if (!rows.length) return { error: no(400, "Pick a friend to add.") };
    if (rows.length + there.length + 1 > GROUP_MAX) return { error: no(400, `A group is you and up to ${GROUP_MAX - 1} friends.`) };
    return { rows };
  },
  roomGroup(me, body, now) {
    const title = cleanText(String(body.title ?? "").replace(/\s+/g, " "), TITLE_MAX);
    const stopped = this.mayNotWrite(me, now, "write messages", "Chats") ?? (from(me) === "nobody" ? no(403, "You turned chats off. You can turn them on in Settings.") : null) ?? (title ? this.stoppedWord(title) : null);
    if (stopped) return stopped;
    const { rows, error } = this.roomInvited(me, body.names);
    if (error) return error;
    if (rows.length < 2) return no(400, "Pick at least two friends.");
    if (this.count("SELECT COUNT(DISTINCT room) AS n FROM room_messages WHERE author = ? AND kind = 'start' AND created > ?", me.id, now - 86400) >= GROUPS_A_DAY) return no(429, "That's enough new groups for today.");
    const room = this.sql.exec("INSERT INTO rooms (title, state, created, last) VALUES (?, 'open', ?, ?) RETURNING *", title, now, now).one();
    for (const { id } of [me, ...rows]) this.sql.exec("INSERT INTO room_people (room, account) VALUES (?, ?)", room.id, id);
    this.roomWrite(room, me, "start", "", null, now);
    return this.roomShow(me, this.roomOf(me, room.id), now);
  },
  roomAdd(me, room, body, now) {
    if (room.pair) return no(400, "Make a group first.");
    const stopped = this.mayNotWrite(me, now, "write messages", "Chats");
    if (stopped) return stopped;
    const { rows, error } = this.roomInvited(me, body.names, this.roomOthers(me, room));
    if (error) return error;
    const since = this.sql.exec("SELECT MAX(id) AS id FROM room_messages WHERE room = ?", room.id).one().id ?? 0;
    for (const row of rows) this.sql.exec("INSERT INTO room_people (room, account, seen, since) VALUES (?, ?, ?, ?)", room.id, row.id, since, since);
    this.roomWrite(room, me, "join", rows.map((row) => row.name).join(", "), null, now);
    return this.roomShow(me, this.roomOf(me, room.id), now);
  },
  roomTitle(me, room, body, now) {
    if (room.pair) return no(400, "Only a group has a name.");
    const title = cleanText(String(body.title ?? "").replace(/\s+/g, " "), TITLE_MAX);
    const stopped = this.mayNotWrite(me, now, "write messages", "Chats") ?? (title ? this.stoppedWord(title) : null);
    if (stopped) return stopped;
    this.sql.exec("UPDATE rooms SET title = ? WHERE id = ?", title, room.id);
    this.roomWrite(room, me, "title", title, null, now);
    return this.roomShow(me, this.roomOf(me, room.id), now);
  },
  roomLeave(me, room, now) {
    if (room.pair) return no(400, "Only a group can be left.");
    this.sql.exec("DELETE FROM room_people WHERE room = ? AND account = ?", room.id, me.id);
    this.alertCounts?.delete(me.id);
    if (this.count("SELECT COUNT(*) AS n FROM room_people WHERE room = ?", room.id)) this.roomWrite(room, me, "leave", "", null, now);
    else { this.sql.exec("DELETE FROM rooms WHERE id = ?", room.id); dropRoomOrphans(this.sql); }
    return { body: {} };
  },
  roomReport(me, room, now) {
    if (!this.count("SELECT COUNT(*) AS n FROM room_messages WHERE room = ? AND author <> ? AND id > ? AND kind IN ('', 'game', 'ach', 'plan', 'title')", room.id, me.id, room.since)) return no(400, "Nobody else has written anything here.");
    this.sql.exec("INSERT INTO room_reports (room, account, created) VALUES (?1, ?2, ?3) ON CONFLICT (room, account) DO UPDATE SET created = ?3, seen = 0", room.id, me.id, now);
    this.alertCounts?.clear();   // (the owner's bell: watchOf)
    return { body: {} };
  },

  /** New messages in `me`'s chats (not the muted ones), and message requests: the Chats button's count. Help chats too. */
  roomsNew(me) {
    return this.count(`SELECT COUNT(*) AS n FROM room_people p JOIN rooms r ON r.id = p.room JOIN room_messages m ON m.room = r.id AND m.id > p.seen AND m.gone = 0 AND m.author <> ?1
        WHERE p.account = ?1 AND p.muted = 0 AND (r.state = 'open' OR (r.state = 'ask' AND r.asker <> ?1)) AND NOT EXISTS (SELECT 1 FROM blocks WHERE owner = ?1 AND blocked = m.author)`, me.id)
      + this.count(`SELECT COUNT(*) AS n FROM chats c JOIN chat_messages m ON m.chat = c.id AND m.author <> ?1 AND m.id > CASE WHEN c.a = ?1 THEN c.read_a ELSE c.read_b END
        WHERE (c.a = ?1 OR c.b = ?1) AND NOT EXISTS (SELECT 1 FROM blocks WHERE owner = ?1 AND blocked = m.author)`, me.id);
  },
  roomList(me, now) {
    const rows = this.sql.exec(`SELECT r.*, p.seen, p.muted, p.since,
        (SELECT COUNT(*) FROM room_messages m WHERE m.room = r.id AND m.id > p.seen AND m.gone = 0 AND m.author <> ?1) AS fresh,
        (SELECT MAX(id) FROM room_messages m WHERE m.room = r.id AND m.id > p.since) AS top
      FROM room_people p JOIN rooms r ON r.id = p.room WHERE p.account = ?1 AND NOT (r.state = 'ignored' AND r.asker <> ?1)
        AND (p.hidden = 0 OR EXISTS (SELECT 1 FROM room_messages m WHERE m.room = r.id AND m.id > p.hidden)) ORDER BY r.last DESC LIMIT ?2`, me.id, LISTED).toArray();
    const list = rows.map((room) => {
      const others = this.roomOthers(me, room);
      if (room.pair && (!others.length || this.blocks(me.id, others[0].id))) return null;
      const last = room.top ? this.sql.exec("SELECT author, CASE WHEN gone THEN 'gone' ELSE kind END AS kind, CASE WHEN gone THEN '' ELSE text END AS text, data, created FROM room_messages WHERE id = ?", room.top).one() : null;
      const veiled = last && last.author !== me.id && this.blocks(me.id, last.author);
      return { id: room.id, group: !room.pair, title: room.pair ? others[0].name : room.title || others.map((row) => row.name).join(", ") || "Group",
        people: others.slice(0, 2).map((row) => this.roomFace(row, me, now)), at: room.last, muted: Boolean(room.muted), unread: room.fresh,
        request: room.state === "ask" && room.asker !== me.id && !this.areFriends(me.id, room.asker),
        last: last && !veiled ? { kind: last.kind, text: last.text ?? "", mine: last.author === me.id, who: others.find((row) => row.id === last.author)?.name ?? this.nameOf(last.author) ?? "Someone", name: last.kind === "gone" ? "" : parse(last.data).name ?? "", ...(last.kind === "moved" ? { planned: parse(last.data).at } : {}) } : null };
    }).filter(Boolean);
    const help = this.sql.exec(`SELECT c.*, CASE WHEN a = ?1 THEN b ELSE a END AS other FROM chats c WHERE (a = ?1 OR b = ?1) AND EXISTS (SELECT 1 FROM chat_messages WHERE chat = c.id AND id > CASE WHEN c.a = ?1 THEN c.hide_a ELSE c.hide_b END) ORDER BY last DESC LIMIT 20`, me.id).toArray().map((chat) => {
      const other = this.sql.exec("SELECT * FROM accounts WHERE id = ?", chat.other).toArray()[0];
      if (!other || this.blocks(me.id, other.id)) return null;
      const last = this.sql.exec("SELECT author, text FROM chat_messages WHERE chat = ? ORDER BY id DESC LIMIT 1", chat.id).one();
      return { help: chat.appid, game: chat.name, title: other.name, people: [this.roomFace(other, me, now)], at: chat.last, unread: this.chatUnread(me, other.id, chat.appid),
        last: { kind: "", text: last.text, mine: last.author === me.id, who: other.name } };
    }).filter(Boolean);
    return { body: { rooms: [...list, ...help].sort((a, b) => b.at - a.at).slice(0, LISTED), asks: list.filter((room) => room.request).length } };
  },

  /** When the next reminder of a plan `me` is in comes (Unix seconds; Infinity: none), so the kept counts are looked at again then. */
  nextPlan(me, now) {
    return this.sql.exec(`SELECT MIN(p.at) AS at FROM room_answers a JOIN room_plans p ON p.message = a.message WHERE a.account = ? AND a.yes = 1 AND p.at > ?`, me.id, now + PLAN_BEFORE).one().at - PLAN_BEFORE || Infinity;
  },

  tidyRooms() {
    this.sql.exec("DELETE FROM rooms WHERE last < ? AND id NOT IN (SELECT m.room FROM room_messages m JOIN room_plans p ON p.message = m.id WHERE p.at > ?)",
      ...[CHAT_DAYS * 86400, 0].map((ago) => Math.floor(Date.now() / 1000) - ago));   // (not one with a plan still to come)
    dropRoomOrphans(this.sql);
  },

  /** The owner's page: the chats someone reported, as adminChats (social.js) gives the help chats: each up to when it was reported. */
  adminRooms() {
    return this.sql.exec(`SELECT r.id, r.pair, r.title, MAX(w.created) AS at, GROUP_CONCAT(a.name, ', ') AS reporters, MIN(COALESCE(p.since, 0)) AS since
      FROM room_reports w JOIN rooms r ON r.id = w.room JOIN accounts a ON a.id = w.account LEFT JOIN room_people p ON p.room = r.id AND p.account = w.account
      WHERE w.seen = 0 GROUP BY r.id ORDER BY at DESC LIMIT 50`).toArray().map(({ pair, title, reporters, since, ...room }) => ({ id: `r${room.id}`, at: room.at, game: pair ? "" : title || "Group",
      people: this.sql.exec("SELECT a.name FROM room_people p JOIN accounts a ON a.id = p.account WHERE p.room = ? ORDER BY p.rowid", room.id).toArray().map((row) => row.name), by: reporters.split(", "),
      messages: this.sql.exec(`SELECT a.name AS who, m.kind, m.text, m.data, m.gone, m.created AS at FROM room_messages m JOIN accounts a ON a.id = m.author
        WHERE m.room = ? AND m.created <= ? AND m.id > ? AND m.kind NOT IN ('start', 'join', 'leave', 'moved', 'off') AND (m.gone = 0 OR m.text IS NOT NULL) ORDER BY m.id DESC LIMIT ?`, room.id, room.at, since, SHOWN).toArray().reverse()
        .map(({ kind, data, gone, ...row }) => ({ ...row, text: (gone ? "(deleted) " : "") + (kind === "title" ? `(named the group) ${row.text}` : kind ? `(${kind === "plan" ? "planned" : "shared"} ${parse(data).name}) ${row.text ?? ""}`.trim() : row.text) })) }));
  },
  adminRoomDone(id) {
    if (!this.count("SELECT COUNT(*) AS n FROM rooms WHERE id = ?", id)) return no(404, "That chat is gone.");
    this.sql.exec("UPDATE room_reports SET seen = 1 WHERE room = ?", id);
    this.sql.exec("UPDATE room_messages SET text = NULL, data = NULL WHERE room = ? AND gone > 0", id);   // (deleted meanwhile: kept only for this)
    this.alertCounts?.clear();
    this.adminNote("chat-ok");
    return { body: { ok: true } };
  },

  /** For the data export: every message in their chats that they can see. */
  exportRooms(id) {
    return this.sql.exec(`SELECT r.id AS chat, r.title, r.pair, m.author, m.kind, m.text, m.data, m.created AS at, a.name AS who FROM room_people p JOIN rooms r ON r.id = p.room
      JOIN room_messages m ON m.room = r.id AND m.id > p.since JOIN accounts a ON a.id = m.author
      WHERE p.account = ?1 AND m.gone = 0 AND NOT (r.state = 'ignored' AND r.asker <> ?1) ORDER BY m.id`, id).toArray().map((row) => ({ chat: row.chat, group: row.pair ? null : row.title || "", from: row.author === id ? "you" : row.who,
      kind: row.kind || "message", text: row.text ?? "", ...(row.data ? { shared: parse(row.data).name ?? "" } : {}), at: row.at }));
  },
};
