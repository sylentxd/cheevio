/* Cheevio: news.js
   What's new (?news, js/app.js: showNews), written by hand for everyone, in a few plain words, the newest day first:
   [day, [[icon (NEWS_ICONS in js/app.js), name, a few words, where it is (an address; "mine:journey": that page of your ♡ profile)]], small fixes too?].
   Only what people will notice and use, 3 a day at most. Everything else is a "small fix": set the day's last value to true.
   A day with only small fixes is an empty list, and there is only one of those, on top: move its date, don't add another.
   New things go at the top and old ones are never taken out: what a visitor has seen is remembered as how many there were. */

window.cheevio.news = [
  ["2027-01-02", [
    ["cup", "Chat cheevos", "Seven new ones to find.", "?achievements"],
    ["bars", "Weekly challenge", "Eight new ones, from January 11.", "?board&among=challenge"],
  ], true],
  ["2027-01-01", [
    ["chat", "Chats", "Write to your friends, alone or in a group.", "?account"],
    ["photo", "Your own photo", "Add one to your profile.", "?account"],
  ], true],
  ["2026-12-31", [
    ["star", "Stars on your calendar", "On the days you perfected a game.", "mine:"],
  ], true],
  ["2026-12-29", [
    ["next", "What next?", "Your profile picks your next game.", "mine:"],
    ["bars", "Journey", "Your gaming story on one page.", "mine:journey"],
  ], true],
  ["2026-12-27", [
    ["invite", "Invite a friend", "You both get a badge.", "?account"],
  ], true],
  ["2026-12-26", [
    ["people", "This week, together", "One weekly goal for all hunters.", "./"],
    ["play", "Guess the year", "A new game in Play.", "?play=year"],
    ["eye", "Colorblind mode", "Turn it on in Settings.", "?settings"],
  ], true],
  ["2026-12-25", [
    ["look", "A new look", "Simpler, on phones too.", "./"],
  ], true],
  ["2026-12-24", [
    ["fire", "Campfire", "A calm page to leave open.", "?campfire"],
  ], true],
  ["2026-12-23", [
    ["play", "Play", "Guess a new game every day.", "?play"],
  ], true],
];
