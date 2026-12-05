# Search: "In … explained" with categories (design)

Agreed with Erin, 2026-12-04 (pending her approval of this doc).

## Changes after the first preview (2026-12-05)
- **Picker:** Erin switched to the dropdown from the mockups ("In [the news ▾], explained") in place of the wheel.
- **Never build while someone watches:** a 6-second limit, then fetching missing categories after the page opened, both
  showed visible delays on a cold preview. Search now waits for the news only and shows other categories once built.
- **Podcast Index refused requests** when six categories built back to back: builds now pause 5 seconds between
  categories, the five newer ones keep 6 stories (not 8), and a 429 is retried once.
- **Everyday names** (NFL, "Week 13", Hollywood…) are never stories, per category.

## Why
Erin: "as simple as possible for users to find interesting and topical content … a helpful guide when they are trying to
figure out what to listen to." Today "In the news, explained" only covers the news. People who come to Hooked for
sports, entertainment or tech get nothing topical from it.

## Goals
- The title becomes a **rolling wheel** (Erin picked it from three mockups: tabs, a dropdown, a wheel):
  "In [the news] explained". Flick it up or down, or tap a word, to switch category; the story pills underneath change
  to that category's stories at once.
- Six categories, in this order: **the news · entertainment · sports · tech · business · science** (Erin, from Apple's
  categories; "Entertainment" covers TV & Film, celebrity news, music and books, so the Booker Prize fits).
- Each category finds its stories **the way the news does today** (Erin chose this over Apple's charts and over Claude
  picking): a hand-picked list of shows, and a story is a name 2+ of them mention in the same few days.
- Each story keeps everything it has today: the catch-up episode, Go deeper, Play all, Follow topic.

## Non-goals
- No new database tables or migration; no new TestFlight build.
- "Follow topic" alerts and the daily topic job stay as they are (they read the news shows only).
- No per-person suggestions: everyone sees the same stories per category.

## Anti-goals
- A category landing on an empty section: a category with no stories that week is left off the wheel.
- Slowing Search down: /search stays made ahead of time; switching category never waits on the network.
- Hammering Podcast Index: categories rebuild one at a time, never all at once.

## Approaches (for where stories come from)
- **A. Hand-picked shows per category, same rules as the news. Chosen (Erin).** Precise and predictable; a one-time job
  choosing shows, maybe a check every few months (the news lists haven't changed since 2026-11-25). Quiet weeks can be
  thin, mostly in Science.
- B. Apple's category charts, picked automatically. More stories and no upkeep, but noisier. Not chosen.
- C. Claude picks the stories from the week's titles. Smartest grouping, but costly and hard to explain. Not chosen.

And for the picker (mockups shown 2026-12-04): **the rolling wheel, chosen (Erin)**, over tabs (Claude's
recommendation: one tap, all visible) and a dropdown in the title.

## The shows (approved by Erin, 2026-12-04)
Apple ids from Apple's lookup on 2026-12-04; check each name matches, as `newsShow` already does.

**Story finders**
- **the news**: today's 10 `NEWS_SHOWS`, unchanged.
- **entertainment**: Pop Culture Happy Hour 278974813 · The Big Picture 1439252196 · The Town with Matthew Belloni
  1612131897 · Strictly Business (Variety) 1367322664 · Las Culturistas 1092361338 · Awards Chatter 1039032256 · Critics at
  Large 1704902371 · Switched on Pop 934552872 · Popcast 120315823 · The Book Review 120315179
- **sports**: The Herd with Colin Cowherd 1042368254 · The Dan Le Batard Show 934820588 · The Rich Eisen Show 926642601 ·
  Get Up 1365129878 · First Take 428989929 · The Pat McAfee Show 1435183458 · Pablo Torre Finds Out 1685093486 · The Bill
  Simmons Podcast 1043699613 · Pardon My Take 1089022756
- **tech**: Tech Brew Ride Home 1355212895 · WSJ Tech News Briefing 74844126 · Bloomberg Tech 1611767434 · The Vergecast
  430333725 · Marketplace Tech 73330855 · The Information's TITV 1035041995 · Decoder with Nilay Patel 1011668648 · Pivot
  1073226719 · Big Technology Podcast 1522960417 · Hard Fork 1528594034
- **business**: Marketplace 201853034 · WSJ What's News 152016440 · The Indicator from Planet Money 1320118593 · Bloomberg
  Surveillance 296237493 · Squawk Pod 1480890290 · Odd Lots 1056200096 · The Prof G Pod 1498802610 · Planet Money 290783428
- **science**: Science Friday 73329284 · Short Wave 1482575855 · Nature Podcast 81934659 · Science Quickly 189330872 · The
  Naked Scientists 477154374 · Science Weekly 136697669 · Planetary Radio 91689834 · Unexplainable 1554578197 · BBC Inside
  Science 670199157 · Science Magazine Podcast 120329020

**Go deeper shelf additions** (one shared shelf, `lib/news-shelf.js`): The Rewatchables, Every Single Album, Kermode &
Mayo's Take, Song Exploder, You Must Remember This, 30 for 30 Podcasts, The Ringer NFL Show, The Lowe Post, Sharp Tech,
Money Stuff, How I Built This, Quirks and Quarks. (Science Vs is already on it.) A category's own story finders count for
Go deeper the way the news shows do today.

## Design
- **Data.** `lib/news-explained.js` gets a category list (`key`, wheel word, dek word, shows). `newsExplained(key)`
  builds and caches each category separately (3 hours, as today; the cache key includes the category). The news build
  is unchanged in behavior. Builds run one category after another, not in parallel.
- **Time limits.** Cached builds are served while a fresh one is made in the background, so only a category's very first
  build makes anyone wait. That first build must not hold up Search: a category not ready within a few seconds is left
  off the wheel for that visit and shows up once its build is cached (Claude's call).
- **Window.** The news keeps 4 days. The other categories look back **7 days** (Claude's call: most of their shows are
  weekly, and 4 days left too few overlaps); the date pill shows each category's own window.
- **Claude's check** (`lib/news-claude.js`) is told the category ("a sports story", "sports podcasts"), so it judges
  background for that kind of story; same rules otherwise. Answers are kept a day per story, as today, so cost grows
  with the number of stories (up to 8 per category).
- **Page.** `components/NewsExplained.js` (server) loads all six and passes the non-empty ones to the client. The whole
  section hides only if every category is empty.
- **Wheel.** A client component in the title: a short vertical scroll-snap list (one word showing, its neighbors faded
  above and below, thin lines around the middle), cobalt for the chosen word. Flick or tap a word to choose; arrow keys
  work; it's a listbox to screen readers ("Category, the news, 1 of 6"). Choosing swaps the pills and the dek
  ("This week's big stories, according to sports podcasts…") and closes any open story card. A small haptic tick on
  each step in the iPhone app (`lib/haptics.js`).
- **Default.** The news, every visit (Claude's call: keeps Search the same for everyone who doesn't touch the wheel).
- **/api/news-why** takes `?cat=` to explain one category's picks.
- Classes prefixed `news-x__wheel`. Mobile first (390px); the wheel stays short so it doesn't catch page scrolls.

## Constraints
- External calls through Podcast Index and Apple as today (`lib/podcastindex.js`, `lib/charts.js`); nothing new.
- The test for story grouping (`scripts/check-news-topics.mjs`) must still pass; add checks for the category window.
- Update `CLAUDE.md` (the /search line and the news section) in the same change.

## Left to the builder
Exact wheel markup and motion, how the category list is laid out in code, how the one-at-a-time builds are scheduled,
and the exact dek wording per category.
