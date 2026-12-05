// The categories of Search's "In … explained" (Erin, 2026-12-04): a rolling wheel in the title switches between them.
// Each finds its stories the way the news does (lib/news-explained.js): a story is a name 2+ of its shows mention in
// the same few days. Erin chose hand-picked shows (over Apple's charts or Claude picking) and approved these lists;
// Apple ids from Apple's lookup on 2026-12-04, picked for how often each show comes out. The name must match the start
// of the show's title in Podcast Index (or is searched for). Plain data, so tests can import it.
//
// key: in addresses and caches. word: on the wheel ("In sports, explained"). kind: "a sports story", "sports podcasts".
// pace: "daily" for the news (4 days), "weekly" for the rest (7 days; lib/news-topics.js PACES).
// broad: names its shows say every week, never a story alone (Erin, 2026-12-05: sports showed NFL, MLB, MVP, Week 13,
// CFP; entertainment "Hollywood"). Specific players, matchups and titles still count ("Patrick Mahomes", "Super Bowl").

// Every weekly category: numbered weeks and seasons ("Week 13", "Season 2") are schedules, not stories.
const NUMBERED = /^(week|season|episode|part|chapter|round|game) \d+$/;

// Daily news shows that explain one story at a time, best explainers first (that order picks the "catch up").
export const NEWS_SHOWS = [
  { name: "Today, Explained", apple: "1346207297" },
  { name: "The Daily", apple: "1200361736" },
  { name: "Post Reports", apple: "1444873564" },
  { name: "The Journal.", apple: "1469394914" },
  { name: "Consider This from NPR", apple: "1503226625" },
  { name: "What Next", apple: "1414238719" },
  { name: "The Intelligence from The Economist", apple: "151230264" },
  { name: "Front Burner", apple: "1439621628" },
  { name: "Up First", apple: "1222114325" },
  { name: "Apple News Today", apple: "1513325580" },
];

export const CATEGORIES = [
  { key: "news", word: "the news", kind: "news", pace: "daily", shows: NEWS_SHOWS },
  {
    // TV & Film, celebrity news, music and books (the Booker Prize fits here).
    key: "entertainment",
    word: "entertainment",
    kind: "entertainment",
    pace: "weekly",
    broad: [NUMBERED, "hollywood", "tv", "television", "film", "movies", "box office", "streaming", "la", "los angeles"],
    shows: [
      { name: "Pop Culture Happy Hour", apple: "278974813" },
      { name: "The Big Picture", apple: "1439252196" },
      { name: "The Town with Matthew Belloni", apple: "1612131897" },
      { name: "Strictly Business", apple: "1367322664" },
      { name: "Las Culturistas", apple: "1092361338" },
      { name: "Awards Chatter", apple: "1039032256" },
      { name: "Critics at Large", apple: "1704902371" },
      { name: "Switched on Pop", apple: "934552872" },
      { name: "Popcast", apple: "120315823" },
      { name: "The Book Review", apple: "120315179" },
    ],
  },
  {
    key: "sports",
    word: "sports",
    kind: "sports",
    pace: "weekly",
    broad: [
      NUMBERED, "nfl", "nba", "mlb", "nhl", "wnba", "mls", "ncaa", "cfp", "sec", "acc", "big ten", "big 12", "mvp",
      "espn", "fanduel", "draftkings", "college football", "college basketball", "fantasy football", "playoffs",
      "sunday", "monday night football", "thursday night football", "sunday night football",
    ],
    shows: [
      { name: "The Herd with Colin Cowherd", apple: "1042368254" },
      { name: "The Dan Le Batard Show", apple: "934820588" },
      { name: "The Rich Eisen Show", apple: "926642601" },
      { name: "Get Up", apple: "1365129878" },
      { name: "First Take", apple: "428989929" },
      { name: "The Pat McAfee Show", apple: "1435183458" },
      { name: "Pablo Torre Finds Out", apple: "1685093486" },
      { name: "The Bill Simmons Podcast", apple: "1043699613" },
      { name: "Pardon My Take", apple: "1089022756" },
    ],
  },
  {
    key: "tech",
    word: "tech",
    kind: "tech",
    pace: "weekly",
    broad: [NUMBERED, "ai", "artificial intelligence", "silicon valley", "big tech", "the verge", "wsj", "bloomberg"],
    shows: [
      { name: "Tech Brew Ride Home", apple: "1355212895" },
      { name: "WSJ Tech News Briefing", apple: "74844126" },
      { name: "Bloomberg Tech", apple: "1611767434" },
      { name: "The Vergecast", apple: "430333725" },
      { name: "Marketplace Tech", apple: "73330855" },
      { name: "The Information's TITV", apple: "1035041995" },
      { name: "Decoder with Nilay Patel", apple: "1011668648" },
      { name: "Pivot", apple: "1073226719" },
      { name: "Big Technology Podcast", apple: "1522960417" },
      { name: "Hard Fork", apple: "1528594034" },
    ],
  },
  {
    key: "business",
    word: "business",
    kind: "business",
    pace: "weekly",
    broad: [NUMBERED, "wall street", "stock market", "dow", "s p 500", "nasdaq", "bloomberg", "cnbc", "wsj", "economy"],
    shows: [
      { name: "Marketplace", apple: "201853034" },
      { name: "WSJ What's News", apple: "152016440" },
      { name: "The Indicator from Planet Money", apple: "1320118593" },
      { name: "Bloomberg Surveillance", apple: "296237493" },
      { name: "Squawk Pod", apple: "1480890290" },
      { name: "Odd Lots", apple: "1056200096" },
      { name: "The Prof G Pod", apple: "1498802610" },
      { name: "Planet Money", apple: "290783428" },
    ],
  },
  {
    key: "science",
    word: "science",
    kind: "science",
    pace: "weekly",
    broad: [NUMBERED, "scientists", "researchers", "science"],
    shows: [
      { name: "Science Friday", apple: "73329284" },
      { name: "Short Wave", apple: "1482575855" },
      { name: "Nature Podcast", apple: "81934659" },
      { name: "Science Quickly", apple: "189330872" },
      { name: "The Naked Scientists", apple: "477154374" },
      { name: "Science Weekly", apple: "136697669" },
      { name: "Planetary Radio", apple: "91689834" },
      { name: "Unexplainable", apple: "1554578197" },
      { name: "BBC Inside Science", apple: "670199157" },
      { name: "Science Magazine Podcast", apple: "120329020" },
    ],
  },
];

/** The category with this key, or undefined. */
export const categoryOf = (key) => CATEGORIES.find((c) => c.key === key);
