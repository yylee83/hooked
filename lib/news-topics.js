// Finding the week's news topics from news podcasts' own episodes (Search's "In the news, explained",
// lib/news-explained.js). No outside calls here, so it can be tested on its own (scripts/check-news-topics.mjs).
//
// A topic is a name (a place, a person, an event: "Venezuela", "Strait of Hormuz", "Zohran Mamdani") that at least
// two different news shows mention in this week's episodes. Words in nearly every episode ("Trump") say nothing
// about what an episode is about, so they're left out, and so are hosts' names (they only appear on one show).

// Capitalized words that aren't topics on their own.
const COMMON = new Set(
  (
    "a an and are as at be but by can do for from has have he her his how i if in is it its just may me more my new no not now of " +
    "on one or our out over she so that the their them then there these they this those to up us was we what when where which who " +
    "why will with you your after again all also amid another any around back because before being between both could day days " +
    "did does down each even every first get gets go going good got had here into last left like long made make many most much " +
    "never next off old only other own people plus really right said say says see should since some still such take than then " +
    "through time too two under until very want way week well were while whole would year years yes yet today tonight tomorrow " +
    "yesterday morning evening weekend episode episodes podcast podcasts show shows listen listener listeners subscribe " +
    "subscription subscriptions guest guests host hosts hosted producer producers produced edited editor editors support " +
    "sponsor sponsors ad ads free full access unlock learn read follow join find sign email newsletter link links click visit " +
    "special update updates part interview conversation story stories news inside behind explained explainer breaking latest " +
    "live recap preview question questions answer answers big little real true why's what's here's there's it's that's let's " +
    "president presidents mr mrs ms dr sen rep gov secretary officials official administration government state states " +
    "federal national international world country countries city american americans america's us u.s usa u.s.a united " +
    "monday tuesday wednesday thursday friday saturday sunday january february march april june july august september " +
    "october november december jan feb mar apr jun jul aug sep sept oct nov dec " +
    "republican republicans democrat democrats democratic gop party white house congress senate court supreme " +
    "photo photos credit credits getty images reuters ap associated press"
  ).split(/\s+/)
);

// Names that cover too much to be a topic, whoever mentions them.
const TOO_BROAD = new Set([
  "trump", "donald trump", "president trump", "donald j trump", "biden", "joe biden", "america", "united states",
  "washington", "new york times", "the new york times", "npr", "bbc", "cnn", "fox", "fox news", "wall street journal",
  "washington post", "the economist", "economist", "vox", "slate", "cbc", "apple news", "apple", "spotify", "youtube",
  "white house", "congress", "senate", "house", "supreme court", "pentagon", "europe", "china", "earth",
  // Continents and bare holiday names: in the news every year, never a story on their own (YY saw "Asia", "Thanksgiving",
  // 2026-11-25). Seasonal stories with a fuller name stay: "Thanksgiving Day Parade", "Rockefeller Christmas Tree" (YY,
  // 2026-11-26: "I actually like the seasonal stuff").
  "asia", "africa", "south america", "north america", "middle east", "thanksgiving", "christmas", "hanukkah",
  "halloween", "easter", "new year", "new years", "holiday", "holidays",
]);

const norm = (s = "") =>
  String(s)
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[’']s\b/g, "")
    .replace(/[’']/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

// Words that belong inside a name but never make one alone (YY, 2026-11-28: "Black" stood in for "Black Friday", and
// "Macy's Thanksgiving" lost its "Day Parade"). They carry a name on ("Black Friday", "New Jersey", "Thanksgiving Day
// Parade", "Cyber Monday") instead of cutting it short, and a name made only of them is dropped.
const NAME_PARTS = new Set(
  (
    "monday tuesday wednesday thursday friday saturday sunday january february march april may june july august " +
    "september october november december day days night week weekend year new old white house court city state states " +
    "united national world party big little real first last"
  ).split(/\s+/)
);
// Everyday news nouns (YY, 2026-11-29: a chip said just "Talks"). "Ukraine Peace Talks" is a story; "Talks",
// "Economy" or "Peace Talks" alone could be anything. They work like NAME_PARTS, and a name ending in them also counts
// for its core ("Ukraine Peace Talks" is about "Ukraine"), so different headlines on one story meet.
const GENERIC = new Set(
  (
    "talks peace deal deals trade war wars economy economic market markets stocks stock prices price crisis vote votes " +
    "voting election elections ceasefire truce summit negotiations plan plans bill bills budget law laws policy " +
    "strike strikes protest protests storm storms aftermath shooting attack attacks trial case cases ruling verdict " +
    "investigation scandal report reports jobs shopping sales season weather travel holiday holidays deadline debate " +
    "fight battle crash collapse"
  ).split(/\s+/)
);
for (const w of GENERIC) NAME_PARTS.add(w);
// Ordinary words that are fine inside a name ("Black Friday", "Golden Globes") but never a story alone.
const NOT_ALONE = new Set("black red blue green gold golden silver dark".split(" "));

// Words joined inside a name: "Strait of Hormuz", "Bank of England", "Gulf of America".
const JOINERS = new Set(["of", "de", "al", "el", "la", "bin"]);

const capitalized = (w) => /^[A-Z][\p{L}\p{N}'’.-]*$/u.test(w) || /^[A-Z0-9]{2,}$/.test(w);

/** The names in a piece of text: runs of capitalized words, without sentence-starting filler. */
export function namesIn(text = "") {
  const out = [];
  // Split into sentences and clauses, so a name never runs across a full stop or a colon.
  for (const part of String(text).split(/[.!?:;|()\[\]"“”—–]+|\s-\s|,/)) {
    const toks = part.trim().split(/\s+/).filter(Boolean).map((t) => t.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ""));
    let run = [];
    const filler = (w) => JOINERS.has(w.toLowerCase()) || (COMMON.has(w.toLowerCase()) && !NAME_PARTS.has(w.toLowerCase()));
    const flush = () => {
      while (run.length && filler(run[run.length - 1])) run.pop();
      while (run.length && filler(run[0])) run.shift();
      // "Friday", "Black", "New": part of a name, never a name alone.
      if (run.every((w) => NAME_PARTS.has(w.toLowerCase()) || filler(w))) run = [];
      if (run.length === 1 && NOT_ALONE.has(run[0].toLowerCase())) run = [];
      if (run.length && run.length <= 4) {
        const name = run.join(" ").replace(/[’']s$/, "");
        if (name.length >= 3 && !/^\d+$/.test(name)) out.push(name);
      }
      run = [];
    };
    for (let t of toks) {
      if (!t) continue;
      t = t.replace(/’/g, "'"); // "What’s" is "what's": filler, not "What"
      // A contraction is a verb in a title-case headline ("Anthropic's IPO Didn't Stop"), never part of a name.
      if (/n['’]t$|['’](re|ll|ve|d|m)$/i.test(t)) {
        flush();
        continue;
      }
      const low = t.toLowerCase();
      if (capitalized(t) && (!COMMON.has(low) || NAME_PARTS.has(low))) run.push(t);
      else if (run.length && JOINERS.has(t.toLowerCase())) run.push(t);
      else flush();
    }
    flush();
  }
  return out;
}

const DAY = 86400;
// Chips stay short (YY, 2026-11-26: "Anthropic's IPO Didn't Stop" was too long): at most 3 words and 24 letters (22 until 2026-11-28, which cut "Thanksgiving Day Parade"), so a
// longer name gives way to the shortest name the story also goes by ("Anthropic").
const CHIP_WORDS = 3;
const CHIP_CHARS = 24;
const fits = (name) => name.split(/\s+/).length <= CHIP_WORDS && name.length <= CHIP_CHARS;
function chipName(c) {
  if (fits(c.topic)) return c.topic;
  const options = [...c.labels.values()].filter(fits).sort((a, b) => b.length - a.length);
  if (options[0]) return options[0];
  // Too long, with no shorter name: keep the end, where English puts the thing itself ("Macy's Thanksgiving Day Parade"
  // → "Thanksgiving Day Parade", not "Macy's Thanksgiving Day").
  const words = c.topic.split(/\s+/);
  for (let i = 1; i < words.length; i++) {
    const tail = words.slice(i).join(" ");
    if (fits(tail) && !JOINERS.has(words[i].toLowerCase())) return tail;
  }
  return words.slice(0, CHIP_WORDS).join(" ");
}

const contains = (hay, needle) => ` ${hay} `.includes(` ${needle} `);

/** Does this text talk about this topic (whole words)? */
export const mentions = (text, topic) => contains(norm(text), norm(topic));

// ---------- how newsworthy a story is right now (YY, 2026-11-26) ----------
//
// Like a "trending now" list on X or LinkedIn: a story ranks by how much it's being talked about AND how recently, so
// big-but-old stories give way to rising ones before they feel played out. Five parts:
//
//   1. Heat: every mention counts half as much for each HALF_LIFE (18 hours) it's old. A mention in an episode's title
//      counts double (the episode is about it, not just touching on it). Each show counts once, at its freshest
//      mention (breadth: six shows beat one show talking six times), plus a smaller amount for every extra episode.
//   2. Rising: mentions in the last 36 hours compared with how often it came up before that. A story picking up
//      speed gets up to 1.6×; one that's slowing down falls to as little as 0.6×.
//   3. New: a story first mentioned in the last 48 hours gets 1.3×.
//   4. Played out: a story that started 4+ days ago and gets under a third of its mentions lately gets 0.6×.
//   5. Gone quiet: no mention in 48 hours: 0.2×. News is urgent; a story nobody covered for two days isn't the news.
// Stale stories leave the row altogether (YY, 2026-12-01: "Jensen Huang" stayed all week; groupTopics below):
// only the last WINDOW (4 days) counts, a story no show mentioned in 48 hours is dropped, and one that started 3+
// days ago stays only while 2 or more shows still mention it in the last 36 hours (one passing mention isn't enough).
// Google Trends naming it adds 15%. The first chips are always stories mentioned in the last 36 hours, when there are
// any ("hot"), so the top of the row is what's happening now.
const HOUR = 3600;
const HALF_LIFE = 18 * HOUR;
const RECENT = 36 * HOUR;
export const WINDOW = 4 * DAY; // how far back chips look (7 days until 2026-12-01)
const QUIET = 48 * HOUR; // no mention this long: off the row
const OLD = 3 * DAY; // started this long ago: needs STILL_SHOWS shows in the last RECENT hours to stay
const STILL_SHOWS = 2;
// How fast a category's stories come and go (Erin, 2026-12-04). The news: daily shows, so the rules above. The other
// categories (sports, entertainment, tech, business, science) mostly have weekly shows: a week counts, a story stays
// until nobody has mentioned it for 5 days, and there's no "still covered today" rule.
export const PACES = {
  // window: how far back; fade: unmentioned this long ranks 0.2x; quiet: unmentioned this long leaves; old: see OLD.
  daily: { window: WINDOW, fade: 48 * HOUR, quiet: QUIET, old: OLD },
  weekly: { window: 7 * DAY, fade: 3 * DAY, quiet: 5 * DAY, old: Infinity },
};

export function storyScore(c, { now = Date.now() / 1000, trendKeys = [], pace = PACES.daily } = {}) {
  const eps = [...c.eps];
  const age = (e) => Math.max(0, now - (e.date || 0));
  const decay = (e) => Math.pow(0.5, age(e) / HALF_LIFE);
  const names = [...(c.names || [c.key])]; // every name it goes by ("strait of hormuz", "hormuz")
  const weight = (e) => (names.some((n) => contains(norm(e.title || ""), n)) ? 2 : 1);

  const perShow = new Map();
  for (const e of eps) perShow.set(e.feedId, Math.max(perShow.get(e.feedId) || 0, weight(e) * decay(e)));
  const breadth = [...perShow.values()].reduce((a, b) => a + b, 0);
  const depth = eps.reduce((a, e) => a + weight(e) * decay(e), 0) - breadth; // the extra episodes beyond one per show
  const heat = breadth * 3 + depth;

  const recent = eps.filter((e) => age(e) <= RECENT).reduce((a, e) => a + weight(e), 0);
  const before = eps.filter((e) => age(e) > RECENT);
  const earlier = before.reduce((a, e) => a + weight(e), 0);
  const oldest = Math.max(...eps.map(age));
  const newestAge = Math.min(...eps.map(age));
  // Mentions per day, now vs before (+1 so one mention doesn't look like a surge).
  const nowRate = recent / (RECENT / DAY);
  const pastRate = before.length ? earlier / Math.max(1, (oldest - RECENT) / DAY) : 0;
  const rise = Math.min(1.6, Math.max(0.6, Math.sqrt((nowRate + 1) / (pastRate + 1))));

  const isNew = oldest <= 48 * HOUR ? 1.3 : 1;
  const playedOut = oldest >= 4 * DAY && recent < (recent + earlier) / 3 ? 0.6 : 1;
  const quiet = newestAge > pace.fade ? 0.2 : 1;
  const trend = trendKeys.some((t) => contains(t, c.key) || contains(c.key, t)) ? 1.15 : 1;
  const score = heat * rise * isNew * playedOut * quiet * trend + c.key.split(" ").length * 0.05;
  const r = (x) => Math.round(x * 100) / 100;
  return {
    score: r(score),
    hot: newestAge <= RECENT,
    parts: { heat: r(heat), rise: r(rise), new: isNew > 1, playedOut: playedOut < 1, quiet: quiet < 1, trend: trend > 1, hoursSinceLast: Math.round(newestAge / HOUR) },
    // Why a stale story is left off the row altogether (null: it stays).
    stale:
      newestAge > pace.quiet
        ? `no mention in ${Math.round(newestAge / HOUR)}h`
        : oldest >= pace.old && new Set(eps.filter((e) => age(e) <= RECENT).map((e) => e.feedId)).size < STILL_SHOWS
          ? `started ${Math.round(oldest / DAY)} days ago, under ${STILL_SHOWS} shows in the last ${RECENT / HOUR}h`
          : null,
  };
}

/**
 * Group the week's news episodes into topics, most covered first.
 * episodes: [{ id, feedId, title, description, date }] (description as plain text).
 * Returns [{ topic, key, shows: number, episodes: [episode…] }], each episode in at most one topic.
 */
export function groupTopics(episodes, { trends = [], max = 8, now = Date.now() / 1000, dropped = [], pace = PACES.daily, skip = [], broad = [] } = {}) {
  // `skip`: the category's own show names; a name inside one ("Science", "Science Magazine") is never a story.
  const own = skip.map((n) => norm(n)).filter(Boolean);
  // `broad`: the category's everyday names (sports: "NFL", /^week \d+$/), never a story on their own (Erin, 2026-12-05).
  const tooBroad = (key) => broad.some((b) => (b instanceof RegExp ? b.test(key) : norm(b) === key));
  episodes = episodes.filter((e) => now - (e.date || 0) <= pace.window);
  const found = new Map(); // key → { names: Map(name → count), eps: Set, shows: Set, inTitle: number }
  for (const e of episodes) {
    const title = e.title || "";
    const text = `${title}. ${(e.description || "").slice(0, 500)}`;
    const keys = new Set();
    const all = namesIn(text).flatMap((name) => {
      const words = name.split(/\s+/);
      let end = words.length;
      while (end > 0 && GENERIC.has(words[end - 1].toLowerCase())) end--;
      const core = words.slice(0, end).join(" ");
      const head = words.slice(0, end).map((w) => w.toLowerCase());
      const ok =
        end > 0 &&
        end < words.length &&
        !head.every((w) => NAME_PARTS.has(w) || JOINERS.has(w)) &&
        !(head.length === 1 && NOT_ALONE.has(head[0]));
      return ok ? [name, core] : [name];
    });
    for (const name of all) {
      const key = norm(name);
      if (!key || TOO_BROAD.has(key) || tooBroad(key) || keys.has(key) || own.some((n) => contains(n, key))) continue;
      keys.add(key);
      if (!found.has(key)) found.set(key, { names: new Map(), eps: new Set(), shows: new Set(), inTitle: 0 });
      const f = found.get(key);
      f.names.set(name, (f.names.get(name) || 0) + 1);
      f.eps.add(e);
      f.shows.add(e.feedId);
      if (contains(norm(title), key)) f.inTitle++;
    }
  }

  // A name in most episodes is background noise, not a topic.
  const tooCommon = Math.max(4, episodes.length * 0.3);
  const cands = [...found.entries()]
    .filter(([, f]) => f.eps.size <= tooCommon)
    .map(([key, f]) => ({
      key,
      topic: [...f.names.entries()].sort((a, b) => b[1] - a[1])[0][0],
      eps: f.eps,
      shows: f.shows,
      inTitle: f.inTitle,
      own: f.eps.size,
      names: new Set([key]),
      labels: new Map([[key, [...f.names.entries()].sort((a, b) => b[1] - a[1])[0][0]]]),
    }));

  // "Hormuz" and "Strait of Hormuz" are one topic: fold names inside other names together.
  cands.sort((a, b) => b.key.length - a.key.length);
  const kept = [];
  for (const c of cands) {
    const into = kept.find((k) => contains(k.key, c.key) || contains(c.key, k.key));
    if (!into) {
      kept.push(c);
      continue;
    }
    // The name used for most episodes wins ("Venezuela" over "Venezuela's Election"); on a tie, the longer one.
    if (c.eps.size > into.own) {
      into.topic = c.topic;
      into.key = c.key;
      into.own = c.eps.size;
    }
    for (const e of c.eps) into.eps.add(e);
    for (const s of c.shows) into.shows.add(s);
    for (const n of c.names) into.names.add(n);
    for (const [k, v] of c.labels) into.labels.set(k, v);
    into.inTitle += c.inTitle;
  }
  // A topic needs two shows and an episode about it by name, or three shows talking about it.
  const strong = kept.filter((c) => (c.shows.size >= 2 && c.inTitle >= 1) || c.shows.size >= 3);

  const trendKeys = trends.map((t) => norm(t)).filter(Boolean);
  const scores = new Map(strong.map((c) => [c, storyScore(c, { now, trendKeys, pace })]));
  // Stale stories leave the row (see storyScore); `dropped` lists them for /api/news-why.
  for (const c of strong) if (scores.get(c).stale) dropped.push(`${chipName(c)} (${scores.get(c).stale})`);
  const fresh = strong.filter((c) => !scores.get(c).stale);
  const score = (c) => scores.get(c).score;
  const newest = (c) => Math.max(...[...c.eps].map((e) => e.date || 0));
  // What's happening now first, then by score.
  fresh.sort((a, b) => Number(scores.get(b).hot) - Number(scores.get(a).hot) || score(b) - score(a) || newest(b) - newest(a));

  // Each episode belongs to one topic, and a topic whose episodes are mostly taken already ("Iran" after
  // "Strait of Hormuz") is the same story: skip it.
  const used = new Set();
  const out = [];
  for (const c of fresh) {
    const eps = [...c.eps];
    const free = eps.filter((e) => !used.has(e));
    if (free.length < eps.length / 2 || new Set(free.map((e) => e.feedId)).size < 2) continue;
    free.forEach((e) => used.add(e));
    out.push({
      topic: chipName(c),
      key: c.key,
      names: [...c.names], // every name it went by ("strait of hormuz", "hormuz"), lower case
      shows: new Set(free.map((e) => e.feedId)).size,
      ...scores.get(c), // score, hot, rise, parts: why it ranks where it does (shown on /api/news-why)
      episodes: free.sort((a, b) => Number(contains(norm(b.title), c.key)) - Number(contains(norm(a.title), c.key)) || (b.date || 0) - (a.date || 0)),
    });
    if (out.length >= max) break;
  }
  return out;
}

/** A story's name in plain lower case ("strait of hormuz"): how stories are matched and followed. */
export const topicKey = (s) => norm(s);
