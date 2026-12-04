# "In … explained" categories Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Search's "In the news, explained" gets a rolling wheel of six categories, each with its own stories found from its own hand-picked shows.

**Architecture:** A plain-data category list (`lib/news-categories.js`) feeds the existing pipeline in `lib/news-explained.js`, which builds and caches each category separately and one at a time. Story grouping (`lib/news-topics.js`) takes a pace (daily news vs weekly shows). The server section passes every ready category to a client wheel that swaps the pills.

**Tech Stack:** Next.js 16 App Router (server components, `unstable_cache`, `after`), plain JS, `app/globals.css`.

**Spec:** `docs/superpowers/specs/2026-12-04-explained-categories-design.md`

## Global Constraints
- Categories and order: `news` "the news" · `entertainment` "entertainment" · `sports` "sports" · `tech` "tech" · `business` "business" · `science` "science".
- Shows and Apple ids exactly as the spec's "The shows" section; news keeps `NEWS_SHOWS` unchanged.
- News window 4 days; other categories 7 days. Builds cached 3 hours, one category at a time.
- No migration, no TestFlight change; `/search` stays made ahead of time. Classes prefixed `news-x__wheel`.
- Follow-topic job (`thisWeek()` with no argument) keeps reading the news shows only.

## Review Focus
- Every category empty except one: the wheel shows that one word and still works (no wheel needed with one; show it as plain text).
- News empty but others not: section still shows, starting on the first non-empty category.
- A category's first build slower than the deadline: Search renders without it; nothing throws.
- Switching category while a story card is open: the card closes, and the pills are the new category's.
- Weekly-show stories (mentions 3–6 days old) survive in a 7-day category but not in news.

---

### Task 1: Story grouping takes a pace

**Files:** Modify `lib/news-topics.js`; Test `scripts/check-news-topics.mjs`

**Interfaces:** Produces `PACES = { daily: { window, quiet, old }, weekly: { window, quiet, old } }` and `groupTopics(episodes, { …, pace = PACES.daily })`; `storyScore(c, { …, pace })`. Daily = today's constants (window 4 days, quiet 48h, old 3 days). Weekly = window 7 days, quiet 5 days, old `Infinity` (no "still covered in the last 36h" rule); the 0.2× quiet factor uses `pace.quiet`.

- [ ] Test (append): three shows mentioning "Caitlin Clark" 80–100 hours ago → absent with default pace, present with `{ pace: PACES.weekly }`; six shows 120h ago → present weekly; 8 days ago → absent weekly. Existing assertions unchanged.
- [ ] Run `node scripts/check-news-topics.mjs`: fails (PACES not exported).
- [ ] Implement; replace the module constants' uses inside `groupTopics`/`storyScore` with `pace.*`. Keep `WINDOW` exported (= daily window).
- [ ] Run: passes. Commit.

### Task 2: Category list and shelf

**Files:** Create `lib/news-categories.js`; Modify `lib/news-shelf.js`, `lib/news-explained.js` (import `NEWS_SHOWS` from the new file); Test `scripts/check-news-categories.mjs`

**Interfaces:** Produces `CATEGORIES: [{ key, word, kind, pace: "daily"|"weekly", shows: [{ name, apple }] }]` (`kind` is the dek/Claude word: "news", "entertainment", "sports", "tech", "business", "science"), `NEWS_SHOWS` (= news category's shows), `categoryOf(key) => category | undefined`.

- [ ] Test: keys in the Global Constraints order; news is daily, the rest weekly; news shows equal today's 10; every Apple id is digits and unique within its category; each category has 8+ shows; `categoryOf("sports").shows` includes `{ name: "Pablo Torre Finds Out", apple: "1685093486" }`; `onShelf("The Rewatchables")`, `onShelf("30 for 30 Podcasts")`, `onShelf("Quirks and Quarks")` true.
- [ ] Run: fails. Implement (plain JS, no `server-only`, so tests and the local mock can import it). Run: passes. Commit.

### Task 3: Build per category, one at a time

**Files:** Modify `lib/news-explained.js`, `lib/news-claude.js`, `app/api/news-why/route.js`

**Interfaces:** Consumes Tasks 1–2. Produces `newsExplained(key = "news") => { key, since, builtAt, topics, why }` (empty topics on failure) and `explainedCategories({ wait = 6000 }) => [{ key, word, kind, since, builtAt, topics }]` (only categories with topics, in order). `thisWeek(category = news)`. `claudeEditor({ …, kind })`.

- [ ] `build(key)`: `thisWeek(cat)` reads the category's shows; window from its pace (`since` for the date pill = now − pace.window); `groupTopics(…, { pace })`; `ctx.newsIds` = the category's own show ids. Cache: `unstable_cache(build, ["news-explained", "v14"], { revalidate: 3 * 3600 })` called with the key.
- [ ] One at a time: a module-level promise chain; `build` waits its turn before starting.
- [ ] `explainedCategories`: start all six, race each against `wait` ms; keep what's ready; pass the unfinished promises to `after()` so their builds still finish and get cached.
- [ ] Claude: system prompt and user prompt say "a {kind} story" / "{kind} podcasts" (news: "news story" / "news podcasts", wording otherwise unchanged).
- [ ] `/api/news-why?cat=sports` explains that category (default news).
- [ ] `npm run lint`, `node scripts/check-news-topics.mjs`, `node scripts/check-news-categories.mjs`, `npm run build`. Commit.

### Task 4: The wheel

**Files:** Create `components/CategoryWheel.js`; Modify `components/NewsExplained.js`, `components/NewsTopics.js`, `app/globals.css`, `CLAUDE.md`, `docs/PLAN.md`

**Interfaces:** Consumes `explainedCategories`. `CategoryWheel({ options: [{ key, word }], value, onChange })`; `NewsExplained` (server) renders a client `NewsExplainedClient({ categories })` holding the chosen key.

- [ ] Title: "In [wheel] explained" (one category: plain word); date pill and dek follow the chosen category: "This week's big stories, according to {kind} podcasts. Tap one to catch up, then go deeper." (news keeps "news podcasts").
- [ ] Wheel: vertical scroll-snap list, 3 rows visible (28px each), lines around the middle, cobalt chosen word, faded neighbors; scroll settles → `onChange`; tap a word scrolls to it; `role="listbox"` with `aria-label="Category"`, options `role="option"` `aria-selected`; Up/Down keys; `haptic()` on each change.
- [ ] `NewsTopics` gets `key={category}` so an open card closes on switch.
- [ ] Local check: build with a stand-in Podcast Index (scratchpad) that returns, for every show in `CATEGORIES`, a week of episodes sharing two names per category; Playwright at 390×844: flick to sports → sports pills; tap a pill → card; switch → card gone; screenshot; no console errors.
- [ ] Docs: `CLAUDE.md` /search line and news section; `docs/PLAN.md` note. Commit, push, PR (no database change, no TestFlight build).
