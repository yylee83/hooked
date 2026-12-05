// Checks how Search's "In the news, explained" groups a week of news episodes into topics (lib/news-topics.js).
// Run: node scripts/check-news-topics.mjs
import assert from "node:assert/strict";
import { groupTopics, namesIn, mentions, PACES } from "../lib/news-topics.js";

const now = 1_800_000_000;
let n = 0;
const ep = (feedId, title, description = "") => ({ id: ++n, feedId, title, description, date: now - n * 3600 });

// Names: capitalized runs, with "of" inside, without sentence-start filler or possessives.
assert.deepEqual(namesIn("Why the Strait of Hormuz matters"), ["Strait of Hormuz"]);
assert.deepEqual(namesIn("Venezuela's oil. Plus: Zohran Mamdani's first week"), ["Venezuela", "Zohran Mamdani"]);
assert.deepEqual(namesIn("Today on the show, how it happened."), []);
assert.ok(mentions("The fight over the Strait of Hormuz", "Strait of Hormuz"));
assert.ok(!mentions("Iranian drones", "Iran"));

const week = [
  ep(1, "The Strait of Hormuz, explained", "Iran threatened to close the Strait of Hormuz. Sean Rameswaram talks to a shipping expert."),
  ep(2, "Why Iran Is Squeezing the Strait of Hormuz", "Michael Barbaro talks to a reporter. Unlock full access to New York Times podcasts."),
  ep(9, "Hormuz, Venezuela, and a measles outbreak", "Trump says the US will respond. Leila Fadel and Steve Inskeep."),
  ep(2, "Inside Venezuela's Election", "Trump weighed in. Michael Barbaro hosts."),
  ep(3, "What happens to Venezuela now", "Trump and Maduro. Martine Powers hosts Post Reports."),
  ep(1, "The Louvre heist", "Sean Rameswaram on how thieves robbed the Louvre in seven minutes."),
  ep(4, "How thieves robbed the Louvre", "A WSJ reporter on the Louvre. Trump said nothing."),
  ep(5, "The shutdown deal", "Trump and Congress. Hosted by Mary Louise Kelly."),
  ep(6, "Trump's tariffs at the Supreme Court", "Trump. Supreme Court."),
];
const topics = groupTopics(week, { trends: ["louvre"], now });
const names = topics.map((t) => t.topic);
console.log(topics.map((t) => `${t.topic} (${t.shows} shows: ${t.episodes.map((e) => e.title).join(" / ")})`).join("\n"));

assert.ok(names.includes("Strait of Hormuz"), "Hormuz is a topic, under its full name");
assert.ok(names.includes("Venezuela"));
assert.ok(names.includes("Louvre"));
assert.ok(!names.some((t) => /trump|barbaro|rameswaram|supreme|congress/i.test(t)), "no hosts or too-broad names");
assert.ok(!names.includes("Iran"), "Iran is the same story as Hormuz here");
assert.equal(names[0], "Strait of Hormuz", "most covered first");
const all = topics.flatMap((t) => t.episodes.map((e) => e.id));
assert.equal(all.length, new Set(all).size, "each episode in one topic");
assert.ok(topics.every((t) => t.shows >= 2), "two shows or more");

// Fresh news wins (2026-11-26): six shows on a story a day and a half ago lose to three shows on one this morning.
const at = (feedId, title, hoursAgo) => ({ id: ++n, feedId, title, description: "", date: now - hoursAgo * 3600 });
const days = [
  ...[1, 2, 3, 4, 5, 6].map((f) => at(f, `What Jensen Huang said`, 38 + f)),
  ...[1, 2, 3].map((f) => at(f, `The Louvre heist`, 2 + f)),
  ...[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((f) => at(f, `Episode ${f} of something else`, 30 + f)),
];
const order = groupTopics(days, { now }).map((t) => t.topic);
assert.deepEqual(order.slice(0, 2), ["Louvre", "Jensen Huang"], "this morning's story before yesterday's");

// Stale stories leave (YY, 2026-12-01: "Jensen Huang" lingered all week).
// Only the last 4 days count: six shows five days ago aren't a chip at all.
const filler4 = Array.from({ length: 20 }, (_, i) => at(i + 1, `Episode ${i + 1} of more things`, 4 + i));
const old5 = [1, 2, 3, 4, 5, 6].map((f) => at(f, `What Jensen Huang said`, 120 + f));
const louvre = [1, 2, 3].map((f) => at(f, `The Louvre heist`, 2 + f));
assert.deepEqual(groupTopics([...old5, ...louvre, ...filler4], { now }).map((t) => t.topic), ["Louvre"], "older than 4 days: gone");
// No show for 2 days: gone, however big it was.
const quiet3 = [1, 2, 3, 4, 5, 6].map((f) => at(f, `The Jensen Huang return`, 50 + f));
const dropped = [];
const qq = groupTopics([...quiet3, ...louvre, ...filler4], { now, dropped }).map((t) => t.topic);
assert.ok(!qq.includes("Jensen Huang"), `quiet for 2 days: gone (${qq})`);
assert.ok(dropped.some((d) => d.startsWith("Jensen Huang (no mention")), `listed as dropped: ${dropped}`);
// Started 3+ days ago: one passing mention today doesn't keep it...
const lingering = [...[1, 2, 3, 4].map((f) => at(f, `The Jensen Huang return`, 76 + f)), { ...at(5, "Tech news", 10), description: "Plus, Jensen Huang." }];
assert.ok(!groupTopics([...lingering, ...louvre, ...filler4], { now }).some((t) => t.topic === "Jensen Huang"), "one show today isn't enough");
// ...but two shows still covering it today do.
const ongoing = [...lingering, at(6, "Jensen Huang on Capitol Hill", 8)];
assert.ok(groupTopics([...ongoing, ...louvre, ...filler4], { now }).some((t) => t.topic === "Jensen Huang"), "still news: stays");

// Rising beats played out (2026-11-26): a story five shows have covered every day for five days, now down to one
// show today, gives way to a new one three shows picked up in the last day.
const filler2 = Array.from({ length: 30 }, (_, i) => i + 1).map((f) => at(f, `Episode ${f} of other things`, 20 + f));
const worn = [
  ...[1, 2, 3, 4, 5].flatMap((f) => [at(f, "The Gaza ceasefire", 100 + f), at(f, "Gaza ceasefire talks", 50 + f)]),
  at(1, "Gaza ceasefire, day 5", 10),
];
const rising = [1, 2, 3].map((f) => at(f, "The Nvidia antitrust case", 4 + f * 3));
const ranked = groupTopics([...worn, ...rising, ...filler2], { now });
console.log(ranked.map((t) => `${t.topic}: ${t.score} ${JSON.stringify(t.parts)}`).join("\n"));
assert.equal(ranked[0].topic, "Nvidia", "the rising story leads");
// (Its first two days fall outside the 4-day window since 2026-12-01, so it's younger than 3 days here and stays, lower.)
assert.ok(ranked.findIndex((t) => t.topic.startsWith("Gaza")) > 0, "the worn story is still a chip, just lower");

// Quiet for a day and a half: behind anything mentioned today, however big it was.
const quietBig = [1, 2, 3, 4, 5, 6].map((f) => at(f, "The Louvre heist", 38 + f));
const smallNow = [1, 2].map((f) => at(f, "The Venezuela vote", 2 + f));
const q = groupTopics([...quietBig, ...smallNow, ...filler2], { now });
assert.equal(q[0].topic, "Venezuela", "today's story first");
assert.ok(q[0].hot && !q.find((t) => t.topic === "Louvre").hot);

// Seasonal stories stay (YY, 2026-11-26), but a bare "Thanksgiving" is never a chip.
const parade = [1, 2, 3].map((f) => at(f, "Inside the Thanksgiving Day Parade", 3 + f));
const seasonal = groupTopics([...parade, ...filler2], { now }).map((t) => t.topic);
assert.ok(seasonal.some((t) => /parade/i.test(t)), "the parade is a chip");
assert.ok(!seasonal.includes("Thanksgiving"), "not just Thanksgiving");

// Short chips (YY, 2026-11-26): no headline fragments.
assert.equal(namesIn("Anthropic's IPO Didn't Stop the Selloff")[0], "Anthropic's IPO", "a contraction ends the name");
const ipo = [
  at(1, "Anthropic's IPO Didn't Stop the Selloff", 5),
  at(2, "Inside the Anthropic IPO", 6),
  at(3, "What Anthropic's IPO means for you", 7),
];
const chips = groupTopics([...ipo, ...filler2], { now }).map((t) => t.topic);
assert.ok(chips.some((t) => /^Anthropic/.test(t)), "an Anthropic chip");
assert.ok(chips.every((t) => t.split(" ").length <= 3 && t.length <= 24 && !/didn/i.test(t)), `short chips: ${chips}`);

// Whole phrases, no stray words (YY, 2026-11-28: chips said "Black" and "What").
assert.deepEqual(namesIn("What’s really behind Black Friday deals"), ["Black Friday"]);
assert.deepEqual(namesIn("Macy’s Thanksgiving Day Parade, explained"), ["Macy's Thanksgiving Day Parade"]);
assert.deepEqual(namesIn("Cyber Monday and New Jersey"), ["Cyber Monday", "New Jersey"]);
assert.deepEqual(namesIn("What’s Next. Black. Friday Night. Last Week"), []);
const shopping = [
  at(1, "What’s Behind Black Friday’s Slump", 3),
  at(2, "Black Friday, explained", 4),
  at(3, "What’s on sale this Black Friday", 5),
  at(4, "What’s next for the Fed", 6),
  at(5, "What’s Mamdani doing", 7),
];
const bf = groupTopics([...shopping, ...filler2], { now }).map((t) => t.topic);
assert.ok(bf.includes("Black Friday"), `Black Friday chip: ${bf}`);
assert.ok(!bf.some((t) => /^(black|what|friday)$/i.test(t)), `no one-word fragments: ${bf}`);

const macys = [1, 2, 3].map((f) => at(f, "Macy’s Thanksgiving Day Parade, explained", 3 + f));
const mc = groupTopics([...macys, ...filler2], { now }).map((t) => t.topic);
assert.ok(mc.includes("Thanksgiving Day Parade"), `parade chip keeps the parade: ${mc}`);

// No bare news nouns (YY, 2026-11-29: a chip said just "Talks").
assert.deepEqual(namesIn("Peace Talks stall. Talks resume. Trade War"), []);
assert.deepEqual(namesIn("Black Friday Economy"), ["Black Friday Economy"]);
const talks = [
  at(1, "Thanksgiving Storm Aftermath, Black Friday Economy, Ukraine Talks", 3),
  at(2, "Peace Talks Stall Again", 4),
  at(3, "Where Talks Stand", 5),
  at(4, "Ukraine Peace Talks, explained", 6),
  at(5, "Trade Talks and the Economy", 7),
];
const tk = groupTopics([...talks, ...filler2], { now }).map((t) => t.topic);
assert.ok(!tk.some((t) => /^(talks|peace talks|economy|trade talks)$/i.test(t)), `no vague chips: ${tk}`);
assert.ok(tk.some((t) => /ukraine/i.test(t)), `Ukraine is the story: ${tk}`);
const shop = [1, 2, 3].map((f) => at(f, f === 1 ? "The Black Friday Economy" : "Black Friday, explained", 3 + f));
assert.ok(groupTopics([...shop, ...filler2], { now }).some((t) => t.topic === "Black Friday"), "Black Friday Economy counts for Black Friday");

// Weekly categories (Erin, 2026-12-04: sports, entertainment, tech, business, science): most of their shows come out
// once a week, so a story mentioned 3 to 6 days ago still counts there, but not in the news.
const clark = [1, 2, 3].map((f) => at(f, "Caitlin Clark's next move", 80 + f * 6));
assert.ok(!groupTopics([...clark, ...filler2], { now }).some((t) => t.topic === "Caitlin Clark"), "news: quiet for 3 days, gone");
assert.ok(groupTopics([...clark, ...filler2], { now, pace: PACES.weekly }).some((t) => t.topic === "Caitlin Clark"), "weekly: still a story");
const fiveDays = [1, 2, 3, 4, 5, 6].map((f) => at(f, "The Caitlin Clark trade", 108 + f));
assert.ok(groupTopics([...fiveDays, ...filler2], { now, pace: PACES.weekly }).some((t) => t.topic === "Caitlin Clark"), "weekly: 4 to 5 days ago counts");
const eightDays = [1, 2, 3].map((f) => at(f, "The Caitlin Clark trade", 192 + f));
assert.ok(!groupTopics([...eightDays, ...filler2], { now, pace: PACES.weekly }).some((t) => t.topic === "Caitlin Clark"), "weekly: 8 days ago is gone");
assert.equal(PACES.daily.window, 4 * 86400);
assert.equal(PACES.weekly.window, 7 * 86400);

// A category's own show names are never stories (2026-12-04: "Science Magazine Podcast" and "BBC Inside Science" in
// their own titles made a "Science Magazine" story).
const selfNamed = [1, 2].flatMap((k) => [at(1, `Episode ${k} from Science Magazine Podcast`, 3 + k), at(2, `Episode ${k} from BBC Inside Science`, 5 + k)]);
assert.ok(groupTopics([...selfNamed, ...filler2], { now }).some((t) => /^science/i.test(t.topic)), "without skip, the show names look like a story");
assert.ok(!groupTopics([...selfNamed, ...filler2], { now, skip: ["Science Magazine Podcast", "BBC Inside Science"] }).some((t) => /^science/i.test(t.topic)), "skip: show names aren't stories");

// Names a category's shows say every week aren't stories (Erin, 2026-12-05: sports showed NFL, MLB, MVP, Week 13, CFP).
const leagues = ["NFL", "MLB", "MVP", "Week 13", "CFP"].flatMap((name) => [1, 2, 3].map((f) => at(f, `${name} talk, explained`, 3 + f)));
const mahomes = [1, 2, 3].map((f) => at(f, "Patrick Mahomes' injury", 4 + f));
const sportsChips = groupTopics([...leagues, ...mahomes, ...filler2], { now, pace: PACES.weekly, broad: ["nfl", "mlb", "mvp", "cfp", /^week \d+$/] }).map((t) => t.topic);
assert.ok(sportsChips.includes("Patrick Mahomes"), `a player stays: ${sportsChips}`);
for (const b of ["NFL", "MLB", "MVP", "Week 13", "CFP"]) assert.ok(!sportsChips.includes(b), `${b} isn't a story: ${sportsChips}`);

console.log("news topics: all checks passed");
