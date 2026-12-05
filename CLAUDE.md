# Hooked: guide for anyone (and any Claude) working on this project

@AGENTS.md

**Read `docs/PLAN.md` first**, especially "Where we left off". Erin and YY merged two versions of the app. The plan records the
decisions that replace older notes below (name, invite-only sign-up, data model, migrations,
TypeScript for new code) and the order of work.

## What this is

**Hooked** (hookedonpods.com; `hooked-nu.vercel.app` and `www.` forward to it) is "Letterboxd for podcasts." People find podcast episodes, log them
(hooked or not hooked, optional 0.5–5 stars, and "What did you think?", a one-line review), keep a diary
of what they listened to, follow friends, send and discuss episodes, and make **Briefs**: topic
collections that can be cut down to just the parts of each episode where the topic comes up. **On screen they are called "Lists"** (YY, 2026-11-22); pages live at `/lists/…` (old `/briefs/…` links forward there, `next.config.mjs`), while the code, API routes and database still say briefs.

Hooked is **Erin and YY (Youyoung Lee)**'s project, built together; the repo just lives under YY's GitHub
account. YY is not a developer, so explain changes in plain language, without code jargon. The current focus is the **review/logging experience**. Keep things simple, and
don't add surfaces to Home without asking: she has removed clutter before (the "For you" row moved
off Home).

## How it's built and shipped

- **Next.js 16 (App Router, Turbopack), React 19**, plain JavaScript (no TypeScript), and one
  stylesheet: `app/globals.css`. No CSS framework.
- **The domain** is `hookedonpods.com` (bought on GoDaddy; its DNS points at Vercel: A records for `@`, a CNAME for
  `www`). `NEXT_PUBLIC_SITE_URL` is `https://hookedonpods.com` in Production; Supabase's sign-in Site URL matches it.
- **GitHub → Vercel.** The repo is `yylee83/hooked` (public). Every push to `main` deploys to
  production automatically within about a minute. **Work on a branch** and let Vercel give you a
  preview URL; merge to `main` only when it's ready to go live.
- Vercel is on the **Hobby** plan. Keep the repo **public**: on Hobby, commits from non-owners to a
  private repo are blocked from deploying.
- **Fetching addresses that come from outside** (pasted links, image or transcript URLs from podcast feeds)
  always goes through `safeFetch` in `lib/safe-fetch.js`. It blocks private and internal addresses (on every
  redirect) and caps time, redirects and size. Plain `fetch` is only for fixed, known services.
- **Never put secrets in the code.** They live only in Vercel → Settings → Environment Variables.
  The Podcast Index secret and the Supabase service-role key must stay server-only: never prefix
  them with `NEXT_PUBLIC_`, and never import them into a client component.

## Outside services

| Service | Used for | Where in code |
|---|---|---|
| Podcast Index API | Shows, episodes, search, transcripts (SHA-1 signed requests) | `lib/podcastindex.js` |
| Apple Podcasts search/lookup (free, no key) | Popularity-aware search, matching pasted Apple links | `lib/itunes.js`, `lib/links.js` |
| Apple top-shows chart RSS | "Trending right now" (Home), Top episodes and taste picker | `lib/charts.js` |
| Spotify public pages / oEmbed | Matching pasted Spotify links | `lib/links.js` |
| Google Trends RSS (Wikipedia fallback) | Only nudges the order of "In the news, explained" on Search (the trends bar is gone, 2026-11-25); the past 48 hours, saved in `trending_topics` | `lib/trends.js` |
| Supabase | Auth (email + password, magic link), Postgres with row-level security | `lib/supabase/*`, `lib/store.js`, `lib/social.js` |
| Resend | Notification emails (follows, replies, sends, thumbs up and +), report emails to the team; weekly digest (dormant until `DIGEST_FROM` is added) | `lib/notify-email.js`, `lib/digest.js`, `app/api/cron/*` |
| Google Analytics (GA4, `G-76H27FH7CE`) | Visit stats, live site only (`VERCEL_ENV=production`); ad features off; mentioned on `/privacy`; events `sign_up` and `join_waitlist` | `components/Analytics.js`, `lib/analytics.js` |

### Environment variables

- `PODCASTINDEX_API_KEY`, `PODCASTINDEX_API_SECRET`: required, server-only
- `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`: required. Since 2026-11-11 the "anon key" variable holds
  Supabase's **publishable** key (`sb_publishable_…`, safe for the browser); the legacy JWT keys are disabled on both
  projects. `NEXT_PUBLIC_` values are baked in at build time: after changing one, redeploy production and rebuild
  previews.
- `SUPABASE_SERVICE_ROLE_KEY`: server-only, holds the **secret** key (`sb_secret_…`). Never print it, even in a test
  command's output: show a key's prefix at most (the shell is zsh, which doesn't word-split `$var`). Saves trending topics for the 48-hour view (`lib/trends.js`); without it,
  Trending shows only what Google lists right now. Also used by the weekly digest.
- `ANTHROPIC_API_KEY`: server-only, optional. Claude (`claude-opus-5-5`, low effort) checks the "Go deeper" picks on
  Search's "In the news, explained", writes their one-line reasons, names each story and adds a one-line summary
  (`lib/news-claude.js`; answers kept a day per story). Without it, the ranking alone picks and there's no summary.
- `CRON_SECRET`: protects the scheduled jobs (daily catalog refresh, weekly digest). Vercel sends it automatically.
- `RESEND_API_KEY`: notification emails (and the weekly digest, which also needs `DIGEST_FROM`, not set). `EMAIL_FROM`
  (optional sender, default `Hooked on Pods <hello@hookedonpods.com>`). Only the live site emails real people; previews
  and local runs send only to `EMAIL_TEST_TO`, if set (the test database holds real addresses).
- Test-only overrides, which point external calls at a local mock: `PODCASTINDEX_BASE_URL`, `CHARTS_FEED_URL`,
  `ITUNES_SEARCH_URL`, `ITUNES_LOOKUP_URL`, `APPLE_PODCASTS_URL`, `SPOTIFY_BASE_URL`, `TRENDS_FEED_URL`, `WIKI_FEED_URL`, and
  `SAFE_FETCH_ALLOW_PRIVATE=1` (lets `safeFetch` reach local mocks; never set it on Vercel)

For local development, put the required keys in `.env.local` (it's gitignored), then run `npm install` and `npm run dev`.

## Database (Supabase)

- **Every schema change is a migration**: a new numbered file in `supabase/migrations/`
  (`YYYYMMDDHHMMSS_short_name.sql`). Never edit an existing migration, and never change the database by
  hand or through the SQL Editor. `20261031000000_baseline.sql` is the schema as it was when we started.
- Before pushing, run `npm run db:check`: it applies every migration to an empty in-memory database.
- **Set permissions in the migration.** A new table the app uses directly needs its own `grant … to authenticated` (only what
  it needs), along with row-level security and policies. Don't rely on Supabase granting access to new tables: live
  still did on 2026-11-30, but Supabase has announced the end of that. Most `scripts/check-*.mjs` tests copy the automatic
  grants, so they pass even when a grant is missing (`brief_sends` has none of its own).
- **Two files must never share a number.** Supabase tracks migrations by number only, so the second one is silently
  skipped. Before merging, check main for the same number, and give yours a number later than main's newest.
- **Back up live** (needs Erin's OK, since it reads live; she runs it): `node scripts/backup-live.mjs`. It's read-only, copies every table in small
  pages (one huge query failed on 2026-11-30, probably on the 2-minute limit), checks row counts, and saves to
  `~/claude/hooked-backups`, never inside a git project. The file is private: never share or commit it. It has no
  passwords, isn't a one-click restore, and isn't a single moment in time. It's the only backup we know of: Supabase
  listed none for live on 2026-11-30. Back up before anything that changes or deletes data.
- For migrations that change saved data, also rehearse on a backup:
  `node scripts/rehearse-migrations.mjs <backup.json> <last applied migration> <checks.sql>`.
  It loads every table in memory, applies the newer migrations and runs the checks (see `scripts/checks/`).
- **PRs that don't change the database (most UX tweaks):** no database step. Try the preview and merge. Say in each PR
  which kind it is.
- **PRs that need a new TestFlight build (Erin, 2026-12-02):** the iPhone app opens the live site, so website changes
  reach it as soon as they're merged (close and reopen the app). Only changes to `ios/`, `capacitor.config.json` or the
  `@capacitor/...` packages need YY to make a new build in Xcode (Product → Archive → Distribute → TestFlight). Mark those
  PRs **"Needs a new TestFlight build"** at the top, next to the database kind, and say what changes in the app; every
  other PR can say "No new TestFlight build needed" or leave it out. Previews only open in a browser, never in the app.
- **Every database change, in this order:** push it to **test** → try it on the preview → merge the PR → `git pull` on main →
  push it to **live** straight away (`supabase db push --remote`; check that Target says `hooked` and only the expected
  files are listed) → run `supabase migration list --remote` to confirm. Put "test updated" and "live updated"
  checkboxes in the PR. Erin runs live pushes. Merging updates the site but never the database: two merged changes were
  missing on live until 2026-11-30, and sending lists failed. (The folder must be linked once with
  `supabase link --project-ref ltdjzjbqhojhtahewgtd`.)
- **Start of each session: check both databases** (this reads no user data): `supabase migration list --remote` for live, and the same with
  `--workdir ~/claude/hooked-test-link` for test. Without `--remote`, CLI 3.x checks a local database we don't have.
  Matching numbers don't prove the right file ran (see above): if in doubt, check that the tables exist.
- **Two databases.** The live site uses `hooked` (`ltdjzjbqhojhtahewgtd`). Preview links use `hooked-test`
  (`wxbpizgeauuomagbmwja`), with the same migrations (caught up 2026-11-30) and an older copy of live data that includes real people (Vercel's
  Supabase settings are split: Production → live, Preview → test). Try new migrations on the test
  database first: link a separate working folder to it (`supabase link --project-ref wxbpizgeauuomagbmwja
  --workdir <folder>`) so the main folder stays linked to live. Don't copy live into it again, and
  don't reset it: just add the missing migrations (check its Target says `hooked-test`). An unfinished PR's migration
  on test can block or hide others: if its number changes, sort out test's history first. On previews, sign in with an email link or "Forgot password?"
  (copied accounts have no password).
- **Invite-only sign-up.** Anyone can browse, but only emails in `allowed_emails` can create an
  account. Supabase Auth checks this itself (the `hook_invite_gate` "Before User Created" hook), so it
  covers passwords, email links and Google. **To invite someone:** Supabase → Table Editor →
  `allowed_emails` → Insert row → their email in lower case. Never write email addresses into a
  migration: the repo is public.
- **Invite links (YY, 2026-11-24):** everyone has one link, `/i/<code>` (`app/i/[code]/page.js`), on Find people's
  "Bring your friends" card (`components/InviteCard.js`: phone share menu, else Copy link / Messages / Email). No limit;
  "Make a new link" retires the old one. The code rides along in the sign-up details (`user_metadata.invite`, also kept
  on the device as `hooked:invite`), and `hook_invite_gate` lets it in, adds the email to `allowed_emails` and records
  `invite_uses`; when the new profile is made, they follow whoever sent the link (`follow_inviter`), which notifies that
  person. Migration `20261124180000_invite_links.sql`, test `node scripts/check-invites.mjs`.
- **Everyone follows the team (YY, 2026-11-29):** when a profile is made, the database makes it follow everyone in
  `team_members` (Erin and YY; `follow_team`), however they signed up. Before this it only happened on the "Follow a few
  people" step, which most sign-ups never reach. Unfollowing later sticks. Migration `20261129120000_follow_team.sql`
  (also caught up earlier sign-ups who never unfollowed), test `node scripts/check-follow-team.mjs`.
- **Sign-in emails** (confirm, sign-in link, reset): our templates in `supabase/templates/` (pasted into each project's
  dashboard) link to `/auth/confirm` (one "Sign in" button that POSTs to `/auth/callback`, so it works on any device and mail
  scanners can't use it up) and carry a code the "Check your email" screen accepts. See `docs/AUTH_EMAILS.md`.
- **Shows and episodes** (`shows`, `episodes`, our own 8-character ids): every save that mentions an
  episode fills in `episode_ref` / `show_ref` by itself (triggers in `*_refs_on_save.sql`), creating a basic
  entry if needed. `lib/catalog.js` upgrades entries from Podcast Index, and brings in shows Podcast Index lacks from
  their own feed (through Apple) or as Spotify-only entries. See `docs/DATA_MODEL.md`.
- **Our ids are the keys**: logs, Up next, sends, replies, reactions and notifications by `episode_ref`, hooked shows
  by `show_ref`, and nothing else: since Stage D (#79) these rows keep no copies of titles, covers or Podcast Index numbers
  (notifications still do: each is a snapshot). Read details through the episode (`episodeOf` / `LOG_EPISODE` / `withEpisode`
  in `lib/log-episode.js`); a save without our id is refused, so get it first (`ensureRefs` / `ourEpisodeId`). A log's show is `episodes.show_id`, through
  `episodes!logs_episode_ref_fkey(show_id)`. In the app, compare episodes and shows with `sameEpisode`, `findLog`,
  `inUpNext`, `sameShow` and `findHookedShow` (`lib/store.js`), and build links with `episodeHref` / `showHref` /
  `logHref` (`lib/addresses.js`).
- Trending functions: `trending_conversations` and `trending_episodes` run with the owner's rights and return totals only (sends and Up next are private).
- Tables: `allowed_emails` (the invite list; no app access), `trending_topics` (48 hours of Google Trends; only the server writes), `profiles` (handle, display_name, now_playing, email_digest, interests), `logs`
  (one per user+episode; `hooked` is optional and no longer asked: **hooked is for shows**, Decision 6), `hooked_shows` (one per user+show; `sort_at` is the order you chose, newest first, see Hooked on order below), `list_items` (the **Up next** queue), `follows`,
  `recommendations` (in-app sends), `reactions`, `comments`, `notifications` (filled by triggers),
  `listening_progress` (where you stopped in each episode; private), `finished_episodes` (finished in the player, not
  logged yet; private), `briefs` (`draft` ones are seen only by their author; server pages read without a sign-in, so
  they never show drafts), and the team-only history: `listening_sessions` and `search_events` (see below).
- **Embeds need explicit foreign-key hints**, because several tables point at `profiles`, e.g.
  `profiles!logs_user_id_fkey(...)`, `profiles!comments_author_id_fkey(...)`. A missing hint
  silently breaks reviews on episode pages (this has happened before).
- Code that reads optional columns should still work if a migration hasn't been run yet.
- **Security review (2026-11-26, migration `20261126120000_security_fixes.sql`, test `node scripts/check-security.mjs`):**
  saving a list only looks episodes up, never creates them (the app brings new ones in through `/api/catalog/ensure`
  first, `withOurIds` in `lib/briefs-client.js`); `profiles.now_playing` is rebuilt by the database from our own
  episode (`profiles_guard`), so it can't carry made-up titles or pictures; `logs.sent_to` is always empty (old ones kept team-only in `log_sends_archive`; "Already
  sent" comes from your own `recommendations`); sign-in redirects go through `safePath` (`lib/safe-path.js`), never a
  hand-rolled "starts with /" check. Any user-written JSON that others see should be rebuilt from our tables the same way.

## Where things are

- **Pages** (`app/`): `/` Home (signed out, it opens with "Podcasts are better with friends." and what Hooked does (listen and track, follow friends, find your next favorite) with Make a profile / Sign in, `components/HomeIntro.js`, Erin 2026-12-02; the box used to sit lower down; then "Trending on Hooked" at the top (renamed from "Trending episodes", Erin 2026-12-02): a swipe row of the episodes with the most activity in the past 14 days, from the `trending_episodes` database function (logs, replies, sends, thumbs and +, Up next adds; totals only), `components/TrendingEpisodes.js`; then New episodes, a slim Up next line (after New episodes, Erin 2026-12-02), listening now, the friends feed (Friends listening now, then Sent to you (Erin, 2026-12-02), then "From people you follow" shows 15, then Show more adds 15, up to 60), then Top conversations (renamed from Trending conversations, YY 2026-11-22; up to 15, and past 7 the list scrolls inside a 1000px box with a bottom fade (YY 2026-11-29: keep the box, just longer); never taller than 70% of the screen, and the page keeps scrolling past the box's ends (YY 2026-12-02: it trapped the page on a phone); each card shows when the review was written, "· 2d", and newer reviews rank higher (half as much every 3 days); Erin, 2026-11-21; it was at the top from 2026-11-20), built on Erin's `trending_conversations`: a list of reviews and the replies around them, from `trending_conversations` and then recent reviews with the most replies and thumbs; each opens the review's replies on the episode page, `?from=<handle>&talk=1#thread` (`components/FeaturedDiscussions.js`); the Up next line leads back to My log → Up next (`components/UpNextHome.js`); "New from your shows" swipe row (title changed 2026-11-28, Erin; episodes you logged, started (a saved spot), finished in the player or are playing now are left out, Erin 2026-11-30, `lib/new-eps-skip.js`, test `node scripts/check-new-eps-skip.mjs`; it includes shows rated 4+ or played 10+ minutes; "12m / 7h / 3d ago" like Apple) of small cards from shows you hooked, rated 4+ stars or played 10+ minutes of (`my_listening`) (`components/NewEpisodes.js`,
  `/api/new-episodes`; signed out or none of those: no row at all (YY, 2026-11-22: it repeated Trending episodes); icon-only `PlayButton` /
  `QueueButton` with `icon`; the last row is remembered on the device (`hooked:new-eps`, with whose it was; cleared on sign-out) and shown at
  once while the fresh one loads; the top of each hooked show's own feed is read too (`feedNewest` in `lib/catalog.js`, kept 10 minutes), so an episode shows up before Podcast Index lists it: it's saved as one of ours, Podcast Index is asked to re-read the feed (`pubNotify`), and its number later joins the same entry by the feed's episode id), "Listening on Hooked now" for signed-out visitors and in place of an empty "Friends
  listening now" (`components/ListeningOnHooked.js`, `/api/listening-now`: episodes and counts only, never names),
  Sent to you as slim rows that drop off once queued or logged (one row per episode: everyone who sent it and each different note; × dismisses them all), "Friends listening now" (played in the last day; friends on the same episode share one card, "@erin and @adrienne", 3+ "@erin and 2 more"), friends' activity ("From people you follow"); no Just logged (removed 2026-11-21) and no Apple chart),
  `/search` ("In the news, explained": chips of the week's big stories with the dates ("Nov 19–25"); tap one to open its card
  (`components/NewsTopics.js`): a one-line summary, a fresh "Catch up" episode, one or two "Go deeper" episodes with a
  reason each, Play all (the catch-up now, the deeper ones to the top of Up next) and Follow topic. Stories come from
  grouping the past week of daily news shows' episodes by the names two or more shows share (`lib/news-topics.js`, test
  `node scripts/check-news-topics.mjs`). "Go deeper" = team pins (Supabase `news_picks`: pin or block an episode, block a
  show, per story or `*`), episodes the news show links in its notes, then an episode search kept to the trusted shelf
  (`lib/news-shelf.js`), the news shows, or big shows on Apple's top 100 / well rated on Hooked; ranked with Hooked
  finishes and ratings (`news_quality`), then checked by Claude (`lib/news-claude.js`). Stories without one are hidden.
  Made every 3 hours, `lib/news-explained.js`, `components/NewsExplained.js`. **Categories (Erin, 2026-12-04)**: the title reads "In
  [the news ▾], explained"; the blue words open a menu (`components/CategoryMenu.js`, `components/NewsExplainedClient.js`;
  Erin, 2026-12-05: a dropdown, after first trying a rolling wheel): the news · entertainment · sports · tech · business
  · science. Each has its own hand-picked shows (`lib/news-categories.js`, Erin approved the lists; Apple ids; test
  `node scripts/check-news-categories.mjs`) and finds stories the same way (2+ of its shows); the news looks back 4 days,
  the others 7 (`PACES` in `lib/news-topics.js`: mostly weekly shows), with 6 stories at most (the news 8), and a light Go deeper: one Podcast Index search per story (`searchEpisodesLight`), keeping only trusted-shelf or the category's own shows (the full search makes 50+ requests per story; about 25 requests per category now). A category's
  own show names, and its everyday names (`broad`: NFL, "Week 13", Hollywood, AI, Wall Street…), are never stories.
  Built and cached per category (3 hours), one at a time with a 5-second pause (back to back, Podcast Index refused
  requests, 2026-12-05; `ask` in `lib/podcastindex.js` also retries a 429 once). **Never built while someone watches**
  (Erin: it must be instant): Search's saved page waits for the news and takes the others only if already built
  (`explainedCategories`); when some are missing (after a deploy), the page quietly POSTs `/api/news-warm`, which builds
  them in the background (about 25 Podcast Index requests each) and Search's regular refresh shows them, so they appear
  within about half an hour, then every visit is instant. Don't force-refresh Search from there (`revalidatePath`
  also throws away the news saved while Search was made, so it rebuilt over and over). A category with no stories is left off the menu
  (its empty answer is kept 3 hours; the news retries). The menu starts on the news every visit. Go deeper's shelf has
  shows for the new categories too. `/api/news-why?cat=sports` explains one category; failed builds log why ("10 of 10
  shows not found (Podcast Index returned 429)"). Follow topic alerts still read the news shows only. **Follow topic** (YY, 2026-11-25): any
  person or subject ("Marc Maron"), from a news card or a "Follow “…”" pill on search results (`components/FollowTopic.js`,
  `lib/topic-follows.js`, table `topic_follows`); "Topics you follow" (× to stop) tops /notifications. A daily job
  (`/api/cron/topic-follows`, 13:00 UTC) adds ONE bundled 'topic' notification per topic per day, "9 new episodes about
  Jensen Huang" (YY: alerts were too many), opening the list at `/search/topic?q=…&since=…&until=…` (`lib/topic-alerts.js`,
  `lib/topic-alert-words.js`; the topic's own show, e.g. Maron's WTF, is left out), and the 14:00 email job puts it in that day's one email. Replaced the Google Trends bar, YY 2026-11-25;
  `/trending` forwards to Search), Popular on Hooked, For you, Top on Apple Podcasts; also paste-a-link; "Filter:" pills
  All · Episodes · Shows under the box (Friends removed, YY 2026-11-30), and People and Briefs sections in All),
  `/lists` (a briefs-only search, "Featured briefs" swipe row of built-in briefs in pink, listener briefs in a blue grid), `/lists/new` (new briefs use whole episodes for now; the "Just the parts" choice comes back later; the name comes first (YY, 2026-11-30), then one box searches a show, person or topic: matching shows come first and tapping one, or pasting a show's Apple/Spotify link, lists its newest episodes to tick, `/api/briefs/show`; YY, 2026-11-30, after a friend got stuck making a kids' list; **whole shows** too (YY, 2026-11-30): tick a show in the Shows results, or "+ Add the whole show", saves `{kind: "show", showRef, feedId}`; the database keeps only shows we have and rebuilds their name and cover (`fill_refs_briefs`, migration `20261130230000_list_shows.sql`, test `node scripts/check-list-shows.mjs`); list pages show a show card, and Play all plays each show's newest episode (`withNewest` in `lib/briefs-server.js`); each item can carry its own **caption** (YY, 2026-12-01; a box under each row of "Your list", up to 200 characters, banned words refused, migration `20261201170000_list_captions.sql`), shown under it like the built-in lists' captions) and `/lists/b/[id]` (+ `/edit`; signed in, the builder saves a draft as you go, and a draft's edit page loads it in
  the browser, `components/DraftEditor.js`), `/me` My log (the big blue Up next card above the tabs, where "Listening now" used to be: first episode with a play button, the next few covers, "See all" opens the Up next tab, `components/UpNextCard.js`; tabs: Episodes,
  Shows (YY, 2026-11-26: Shows back, after Episodes; see below), Up next (your queue first, then "Keep listening" under it (YY, 2026-12-04): episodes started and not finished, from your saved spots, `components/KeepListening.js`; never episodes you've logged), Downloads (always last); the Shows tab: hooked shows, then "Also listened to": shows you logged or played but aren't hooked on, with a Hook show pill, `components/HookedShows.js` with `inTab`; `/me/hooked` shows the same for old links)); Wrapped is its own page, `/me/wrapped` (`components/WrappedPage.js`), opened from a slim one-line pill under the stats ("What do your listening habits say about you?", a slowly moving pink and yellow tie-dye and a twinkling star; no shine, YY 2026-11-26) (old `/me#stats` links forward there), `/episode/[id]`, `/show/[id]`, `/log/[id]` (the log sheet: "+ Hook this show" under the
  show name (`HookShowPill`, saves straight away), Your rating, What did you think?; no per-episode hooked question; `[id]` is our short id, and Podcast Index numbers redirect to it), `/u/[handle]` (a public profile; "Hooked on N shows" shows 4 show tiles, then a small "+N more" link (like My log's; the 4 are the first in the order the person chose) opens every hooked show in place, `components/ProfileShows.js`, Erin 2026-12-04),
  `/people`, `/notifications`, `/welcome` (taste picker), `/login`, `/reset-password`, `/privacy` and `/terms` (a starting
  draft, 2026-11-24, for a lawyer to review; linked from sign-up, the My log gear and the history note: **when the app
  starts collecting or sharing something new, update `/privacy` and its date in the same change**).
- **Sign-up and the steps after it (YY, 2026-11-23):** the form asks for email, handle, an optional Name and a required "I'm 13
  or older" tick box (kept in the account's sign-up details as `over_13`). Then three skippable steps: `/welcome/shows`
  (pick favorite shows: saved as hooked shows; search through `/api/shows`, `components/FavoriteShows.js`) →
  `/welcome/people` (Follow a few people) → `/welcome/about` (how you heard about Hooked; city picked from suggestions as you type, `/api/places` over
  `lib/places-data.json`, built by `scripts/make-places.mjs` from GeoNames, CC BY 4.0;
  `components/QuickQuestions.js`) → Home. Every sign-up goes through these steps, whichever Sign in button it started
  from (YY, 2026-11-29); the page they were headed to rides along as `?next=` and they land there at the end
  (`lib/welcome-next.js`). Answers are private, in `signup_answers` (own row only; the team reads it in Supabase).
- **Buttons on episodes** (`components/Social.js`): `LogButton` ("Log it", or your stars / "✓ Logged"), `QueueButton`
  ("+ Up next"), `HookShowButton`; on episode pages also `AddToBriefButton` ("+ Brief", `components/AddToBrief.js`: add to one
  of your briefs or start a draft; helpers in `lib/briefs-client.js`). Done states are yellow (`btn--butter`). `SignInButton` (`components/Account.js`)
  sits in page headers when signed out.
- **Account menu (Erin, 2026-12-02)**: your initials at the top right of Home, Search (and its results) and Lists open a
  small menu (`components/AccountMenu.js`): your name and @handle (opens your profile), **Invite friends** (pink; the same
  invite link as Find people's card, in the `LinkSheet` share sheet), Find people, Your Wrapped, Settings (`/me?settings=1`
  opens My log's gear panel; on My log itself an `OPEN_SETTINGS` event does), Send feedback (an email to hello@), Sign out,
  then Privacy · Terms. Signed out, the same spot is the Sign in button. Home's Find friends icon shows only when signed in
  (`FindFriendsLink` in `components/Friends.js`; Erin, 2026-12-04: removed for signed-out visitors). Tapping your initials used to open My log (it's in the bottom bar).
- **API routes** (`app/api/`): `resolve` (paste a link), `episode`, `for-you`, `top-episodes`,
  `genres`, `new-episodes`, `listening-now`, `briefs/draft`, `briefs/add`, `og/episode` (share images), `cron/digest`, `unsubscribe`.
- **Client state**: `lib/store.js` (useSyncExternalStore). Saves to Supabase. **Logging, Up next and hooking a show
  need an account** (Erin, 2026-11-21): signed out, those buttons open sign-in and come back (`useSignInFirst` /
  `signInHref` in `lib/sign-in-first.js`; the log page redirects), the player doesn't ask "Log it?", and the store
  refuses the save (`needsAccount`). Signed out, people browse and listen. Anything saved in a browser before that is
  still moved into the account on sign-in.
- **Player**: `components/Player.js` (queue/clips, skip −15/+30 (the lock screen skips 10 each way, to match the "10" its buttons show), speed, drag the playhead,
  auto-advance through Up next; an episode on Up next comes off it as soon as it starts playing, from anywhere, and
  finishing any episode (not a brief) starts the next one on Up next; the next one is looked up two minutes before the
  end, so it starts at once on a locked phone). It remembers where you stopped in `lib/progress.js` (this browser) and,
  signed in, syncs that with `listening_progress` (`lib/progress-sync.js`): on opening Hooked or coming back to the
  tab, the player shows what you played last on any device, 5 seconds early. Newest wins, by the time each device
  saved it; something playing is never interrupted. An episode started with only Podcast Index's number gets our id
  as soon as it plays (`addRef`); `ensureRefs` (`lib/catalog-client.js`) remembers answers, so it's asked once per visit. A resumed episode shows the length measured from its audio
  (`savedLength`), not the feed's. Its X doesn't close it: it tucks the player into a small tab in the bottom-left corner (cover with bouncing sound
  bars while playing, a caret), which opens it again; it keeps playing, stays tucked across pages and reloads (`hooked:player-min`), and
  opens back up when you press Play on something (Up next moving on by itself doesn't). A **Log it** pill sits at the bottom right (yellow "Logged" once logged); logging
  doesn't stop playback. The bottom bar stays pinned on iPhone after the keyboard closes (`useBottomPinned`,
  `components/BottomNav.js`).
- **Downloads (YY, 2026-11-25)**: "Download" on episode pages (`DownloadButton`, `components/Downloads.js`) saves the
  audio on the device: the browser fetches it straight from the show's host (never through our server, so the show's
  download counts stay right) and keeps it in Cache Storage (`hooked-downloads-v1`, list in `hooked:downloads`;
  `lib/downloads.js`). The service worker `public/sw.js` plays saved copies (with the byte ranges iPhone needs) at
  `/downloads/audio/<id>`, and with no signal shows `public/offline.html`, which plays your downloads; it leaves every
  other request alone. The player uses a saved copy by itself (`localAudioUrl`). When a download finishes, the next download plays (in the Downloads tab's order, carrying on down and wrapping round, skipping ones played to the end since the page opened and ones you've logged; `nextDownload`), then Up next once they're all done; a downloaded Up next item plays from its saved details with no signal. The offline page does the same with downloads, then says "That's all your downloads." (YY, 2026-11-25). Hosts that don't allow other sites to
  read their files (no CORS) show "Can't save this one". The list is its own My log tab, "Downloads" (YY, 2026-11-25). iPhone Safari
  may clear a site's saved files after about a week without opening it (until Hooked is a Home Screen app).
- **Autolog (Erin, 2026-12-02)**: near the end of an episode you've mostly heard, Hooked logs it for you (no stars),
  then asks "✓ Logged · How was it?" (`components/FinishPrompt.js`): stars and "What did you think?" save only on **Save**;
  "+ Hook show" and Save are the same size; Undo log deletes it and marks it skipped so it isn't autologged again. When:
  3 minutes left or the last 10%, whichever comes later, and never later than the last minute (`autologAt` in
  `lib/autolog-rule.js`; Erin, 2026-12-03, was 4 minutes / 15%), once at least half was heard in Hooked's player on that device (`lib/heard.js`; jumps don't
  count). Signed in, setting on (`profiles.autolog`, default on; My log gear "Log episodes automatically when I finish
  them", `setAutolog` in `lib/store.js`), never an episode already logged. Missed or ✕'d prompts wait on My log under
  "Rate what you just heard" (stars and/or a one-line "What did you think?" box, then Save, like the player's prompt; Erin,
  2026-12-03: it used to offer only stars, plus a "Write a review" link that vanished once you tapped one). **Asked when
  you're back (Erin, 2026-12-03):** most listening is with the phone locked or in another app, so the prompt used to go
  straight to My log and never show (Erin saw "Logged" but no prompt). Now one that arrived while Hooked wasn't on screen
  (or was still open when iPhone closed Hooked) is marked `away`, and the next time you open Hooked or come back to it on
  that device, the newest one from the last 12 hours is asked in the player; only one, only once, never after ✕
  (`lib/ask-on-return.js`, `askOnReturn` in `lib/finished.js`, called by the player once your account has loaded; test
  `node scripts/check-ask-on-return.mjs`). The same goes for "Log it?" below. Autologs are ordinary logs: they show in feeds and
  count toward Trending like any log (Erin: more activity is the point). If autolog is off or can't save, the old
  last-minute "Log it?" below still runs. Migration `20261202180000_autolog.sql`, test `node scripts/check-autolog.mjs`.
- **Settings card (Erin, 2026-12-02, from the mockup)**: My log's gear (and Settings in the account menu) shows a white
  "Settings" card of on/off switch rows (`SettingSwitch` in `components/MyLog.js`, real `role="switch"` buttons): autolog
  (with a small grey note), notification emails, weekly email, then Log out, Privacy · Terms and Delete account. Every
  row's text is the same size (Erin). Add new settings as `SettingSwitch` rows (`ProfileSwitch` for a profiles column).
- **"Log it?" after listening** (`lib/finished.js`): the last minute of an episode (not a brief's clip) counts as
  finished. If you're looking, the player turns into "✓ Finished · log it?" (`components/FinishPrompt.js`: optional stars,
  a small **Hook show** pill, then **Log it**; it stays ("Saving…") until saved, then shows "✓ Logged" briefly); ✕, or finishing with the screen off (asked when you're back, see Autolog), puts it under "Finished, not logged" at the top of My log's
  Episodes tab (`components/FinishedNotLogged.js`) for 3 days, where Skip ends it. Logged episodes are never asked about.
  Signed in, the list syncs across devices through `finished_episodes` (`lib/finished-sync.js`; private, own rows only).
- **Hooked is for shows, stars rate episodes** (Decision 6): no screen reads a log's `hooked`. Feeds say "rated" / "logged"
  (`logVerb`), averages come from `starStats` (`lib/format.js`), and % hooked counts hooked shows among a show's listeners.
- **Reactions** (`lib/social.js`, `components/LogThread.js`): small black icons, no bubbles.
  Thumbs up (`agree`) and thumbs down (`disagree`; the two cancel each other out) vote on the review, under it
  (`LogThread`). + (`adding`: wants to listen, and adds the episode to Up next) is `ReviewAdd`, next to the episode
  in lists of reviews (Home, profiles); episode pages leave it out (they have their own "+ Up next"). Older "same", "ooh" and "great" all count as thumbs up.
  `reviewScore()` ranks reviews on episode pages (adding it > thumbs up > replies; thumbs down counts against, YY 2026-12-02; your own review stays first). If someone
  who tapped + later logs the episode, the review "got them to listen" (that can be worked out from the data).
- **Shared review links (YY, 2026-12-02)**: `?from=<handle>` on an episode page points at that person's review. Only
  when they sent the link themselves (`s=1`: their own Share sheet, or a send; older own shares carry `v` and no `r`;
  `sentByAuthor` in `lib/og-paths.js`) does the page say "@x thinks you'd enjoy this". Any other `?from=` (a profile,
  a notification, someone else sharing it) opens the page on that review in "What listeners think", highlighted with
  its replies open (`focus` on `EpisodeLogs`); talk=1 keeps "started this conversation". Every review on an episode
  page has a share icon (`ReviewShareButton`, `components/Share.js`): someone else's gets a `r=1` link
  (`reviewSharePath`) whose preview picture is the review (`reviewImage` in `app/api/og/episode/route.js`).
- **Reviews on episode pages (YY, 2026-12-02)**: each shows when it was written ("· 2d", `timeAgo`). Past 3 reviews,
  the list scrolls inside a box (at most 70% of the screen; the page keeps scrolling past its ends) (`ReviewScroll` in `components/Account.js`): the first 3 in full plus the top of the
  4th, a fade at the bottom until the end, like Top conversations on Home. 3 or fewer: a plain list.
- **Listening and search history (team only)**: `lib/history.js` records each play in the player (where it started from,
  how far, skips, finished) and each search with the first result tapped (`components/SearchRecorder.js`, results inside
  `[data-search-results]`). Signed-in people only, written through `record_listen` / `record_search` / `record_search_tap`;
  the app can't read any of it back, except each person's own totals through `my_listening` (`lib/my-listening.js`), which lead Wrapped and the "hrs listened" on My log (YY, 2026-11-20: stats come from real listening, logs underneath; before 10 minutes played, Wrapped falls back to logs). Erin and YY read the `insights_*` views in Supabase (finish rate, drop-off, listening
  trend, top searches, search misses, brief ideas). Kept a year (`prune_history`, daily job). Notice: `components/HistoryNote.js`.
  Matching between people uses public logs only. New functions: revoke from `anon, authenticated` too, not just `public`
  (Supabase grants them by default; `scripts/check-history.mjs` mimics that).
- **Team stats page (YY, 2026-11-25)**: `/stats` (`components/TeamStats.js`), not linked anywhere, for the people in
  `team_members` (Erin and YY; filled once by handle in the migration; add or remove in Supabase → Table Editor). One
  database function, `team_stats(days, tz)`, returns counts (no emails) and refuses everyone
  else: active people, sign-ups, invites, waitlist, minutes in the app and listening per person a day, plays, logs,
  reviews, replies, thumbs, sends, shares, follows, a day-by-day chart, top episodes, shows and searches, how people
  heard, and the 15 most active people by handle (days here, listening, time in the app, logs, reviews, replies). For product, UX and sales (YY, 2026-11-25): retention by sign-up week (back in week 2 / week 5), daily habit (average day vs month), the first-week funnel, where plays start (`listening_sessions.source`), three kinds of superusers (listeners, critics, connectors), word of mouth (sends then played / logged), and taste (categories by listening, countries with their top categories, cities). **Time in the app**: `components/AppTime.js` (in the root layout) adds one row to `app_minutes` per signed-in
  person per minute while Hooked is on screen and they tapped, scrolled or typed in the last 2 minutes
  (`record_app_minute`; never read back; kept a year by `prune_history`). Migration `20261125220000_team_stats.sql`,
  test `node scripts/check-team-stats.mjs`. **Growth (Erin, 2026-12-02)**: a second function, `team_growth(tz)`, adds the
  "Growth" section: share who ever logged (any log, and one added by hand) and the typical time to a first log, share
  following at least one real friend (not the team or their inviter, which are automatic), and a "Week by week" chart like
  Day by day (8 weeks; chips: Logs, Autologged, People logging, Logs per person logging, Logs per active person; Erin). `logs.auto` marks autologs (sent only as true by
  `logToDb`, so it survives a later rating; earlier logs count as not autologged). Retention columns read "Back after a week /
  after a month". Migration `20261202200000_team_growth.sql`, test `node scripts/check-team-growth.mjs`.
- **Hooked on order (Erin, 2026-12-04)**: My log → Hooked on → "Edit order" (blue, next to "+N more") turns the tiles
  into a grid you drag with a finger or mouse (arrow keys too); the first 4 are the ones your profile and My log show, the
  rest dimmed. Done saves through `reorder_hooked_shows(refs)` (runs as you, so row-level security keeps it to your own
  rows), Cancel drops it (`components/HookedOrder.js`, `reorderHookedShows` in `lib/store.js`). The order is
  `hooked_shows.sort_at` (`sortAt` in the store; `at` stays when you hooked it, which My log's groups and For You
  read); a newly hooked show gets now(), so it goes first (Erin). Reads fall back to newest first without the column.
  Migration `20261204190000_hooked_shows_order.sql`, test `node scripts/check-hooked-order.mjs`.
- **Taste profile: For You and Wrapped (YY, 2026-11-29)**: one private profile per person, `my_taste` in the database
  (`lib/taste.js`), scoring shows from everything they do (finishing beats stars; points halve every 60 days). For You
  (`components/ForYou.js`, `/api/for-you`) gathers picks from loved shows, friends and topics; scores them, mixes (one per show, at most 3 per source, always one new show) and leans toward the sources
  each person actually plays (`pick_events`, recorded by `record_picks`; private like listening history). "Not for
  me" hides a show for 90 days (`not_for_me`). Wrapped's "Your taste": habits line, explorer or regular, shows you never
  miss, finish rate, stars vs everyone. No outside AI reads activity for this. **Taste twins
  and "fans of your shows also loved" are off for now** (YY, 2026-11-29: ~13 users is too few): `my_taste` still works
  them out from **public logs only** (Erin's 2026-11-11 rule), but nothing shows them; `components/ForYou.js` just
  doesn't send them to `/api/for-you`. Plan: Claude Doc "Hooked:
  smarter Wrapped and For You". Migration `20261129220000_taste_profile.sql`, test `node scripts/check-taste.mjs`. **Learning from listening (YY, 2026-12-04)**: `my_taste` also scores how much of each episode you heard (75%+ nearly
  like finishing, 40%+ a little), halves episodes you jumped through (30%+ skipped), adds binges (3+ episodes of a show in
  7 days) and old episodes dug up (2+ months old), counts stopping early without coming back in 3 days and Home's grey X
  a little against the show, and no longer double counts an autolog with no stars. It returns `loved_episodes`, whose
  titles give **the guests you keep hearing** (`lib/guest-names.js`, plain rules; checked with Podcast Index's person
  search in `lib/guests.js`: tagged as guest/host, or named by 3+ shows): For You's "More with Tig Notaro" picks (source
  `guests`) and a Wrapped line (`/api/taste/guests`). Home uses the profile too: New from your shows adds shows scoring
  3+ and drops hidden ones; Trending on Hooked moves shows you like up (up to 2x) and leaves out hidden ones. Wrapped adds
  "Your binge of the month" and a show you gave up on. Migration `20261204180000_taste_from_listening.sql`, tests
  `node scripts/check-taste-listening.mjs`, `node scripts/check-guest-names.mjs`.
- **"Not interested" on Home (YY, 2026-11-30; a listener asked for Spotify's thumbs down)**: a small grey X after the
  play and + buttons on Trending episodes cards only (signed in; YY: not on New from your shows) hides the episode in one tap (for
  good, `not_interested_episodes`; YY didn't want a "…" menu first, and chose an X over a thumbs down). The card turns into "Got it" with Undo and "Hide the
  whole show" (the same `not_for_me` as For You: 90 days, and it lowers the show in the taste profile) until you leave Home. Those
  episodes and shows are left out of Trending episodes and For You (`lib/not-interested.js`, `components/NotInterested.js`;
  read with `my_not_interested`). Migration `20261201180000_not_interested.sql`, test `node scripts/check-not-interested.mjs`.
- **Shares (team only, 2026-11-22)**: each tap on "Share anywhere" for an episode or brief (share menu, Copy link, Messages,
  Email, WhatsApp, X; a closed share menu doesn't count) is saved in `share_events` through `record_share` (`recordShare` in
  `lib/history.js`, called from `components/Share.js`); in-app sends are `recommendations`. Same rules as history: signed in
  only, never read back, kept a year. Views: `insights_shares_daily`, `insights_shares_top` (inside and outside together).
  Both trending functions count an outside share of an episode as sharing, like a send. Test: `node scripts/check-shares.mjs`.
- **Unread notifications (YY, 2026-11-22)**: a pink count on the bell (YY first asked for red, then kept pink) (Home, My log) and on the My log tab in the bottom bar,
  from one shared count (`lib/unread.js`, asked on opening, signing in, changing pages, coming back to the tab and every
  minute). On opening Hooked with something new, a small note at the top ("@ana followed you and 2 more",
  `NotificationToast` in `components/Notifications.js`) shows once per notification (`hooked:note-toast`). Opening
  /notifications marks them read and clears the counts. Follows, sends, replies and reactions all create notifications.
- **@mentions in replies (YY, 2026-11-26, like Letterboxd)**: typing @ in a reply box suggests people (the review's author
  and repliers first, then people you follow, then any handle), and "@ana" in a reply links to that profile
  (`components/Mentions.js`). The database notifies up to 5 people per reply ('mention' notifications, in
  `notify_comment`; a mentioned person isn't also sent "also replied"; blocks drop it), and they're emailed like replies.
  Not in reviews themselves. Migration `20261126180000_reply_mentions.sql`, test `node scripts/check-mentions.mjs`.
- **Sending lists (YY, 2026-11-29)**: signed in, a list's Share button opens a sheet with "Send in Hooked" (people you
  follow + an optional note, the same `SendInHooked` block as the episode Share sheet: a "To:" box like Messages, type a
  name for suggestions, picked people as pills with ×; YY, 2026-11-29: a pill per person got overwhelming) above "Share anywhere" (Share…,
  Copy link, Messages, Email); signed out it opens the phone's share menu as before (`BriefShareButton`,
  `components/Share.js`; `sendList` in `lib/store.js`). Saved in `brief_sends` (private to the two people; a listener's
  list by `brief_id`, a built-in one by `brief_slug`; drafts refused, `HKL01`; clean words and blocks as for episode
  sends), which makes a 'list' notification (`notifications.brief_id` / `brief_slug`, `lib/list-notes.js`), emailed like
  sends. Migration `20261129180000_list_sends.sql`, test `node scripts/check-list-sends.mjs`.
- **Notification emails (YY, 2026-11-24)**: `lib/notify-email.js`. Follows, replies, sends, thumbs up and + (not
  thumbs down) are emailed, at most one email an hour per person, bundled; never something already read, nothing older
  than 3 days. The app pings `/api/notify-email` right after the action (`lib/notify-ping.js`), and a daily catch-up
  (`/api/cron/notify-email`, 14:00 UTC; Hobby crons run once a day) sends what was held back. Switch: `profiles.email_notify`
  (My log gear; email footer link `/api/unsubscribe?k=notify`). `notifications.emailed_at`, `notify_emails` (last sent;
  server only). Test: `node scripts/check-notify-emails.mjs`.
- **Clean language (YY, 2026-11-24)**: reviews, replies, send notes, list titles/descriptions/topics, handles and display names can't be saved
  with a word from the `banned_words` table: the database refuses it (`words_check` triggers, code `HKW01`), and the app
  shows "Please edit out “…”. Hooked keeps it clean." (`lib/clean-words.js`). Whole words only, plus stretched letters
  and simple swaps ($ → s, 1 → i); a word in the episode's or show's own title may be quoted ("Bitch Sesh"); only new or
  changed text is checked. **To add or remove a word:** Supabase → Table Editor → `banned_words` (lower case; end with `*`
  to also block longer words starting with it). Handles and names also block `inside_names` words anywhere inside
  ("shittalker"; `banned_name_in`, asked by the sign-up form too). Test: `node scripts/check-banned-words.mjs`.
- **Reports and blocks (YY, 2026-11-24)**: a small "…" (`components/MoreMenu.js`) on others' reviews, replies, lists and
  profiles, signed in only: Report (reason picker; private `reports` table, the database copies the words in; emailed to
  hello@ by `lib/report-email.js`) or Block (`blocks`; unfollows both ways, the database refuses follows, replies,
  reactions and sends between them, `HKB01`, and skips notifications; the app hides their reviews and replies via
  `isBlocked` in `lib/store.js`). Team view: `insights_reports`. How to act on a report: `docs/MODERATION.md`. Test:
  `node scripts/check-reports-blocks.mjs`.
- **Show pages list brand-new episodes from the show's own feed (Erin, 2026-12-01)**: Podcast Index can take hours to list
  a new episode (Flightless Bird was on Apple first). A show page also reads the top of the show's feed (the same
  `feedNewest` as New episodes, kept 10 minutes), saves what Podcast Index lacks as ours and asks it to re-read the feed;
  those go first (last when sorted oldest). It waits at most 2.5 seconds, then shows Podcast Index's list alone
  (`earlyShowEpisodes` in `lib/catalog.js`, `lib/show-early.js`, test `node scripts/check-show-early.mjs`).
- **Delete account (YY, 2026-12-01; Apple requires it for the iPhone app)**: My log gear → "Delete account" under Log out
  (`DeleteAccount` in `components/MyLog.js`; type your handle to confirm). **Reddit style** (YY): reviews, replies and
  published lists stay, shown as by "[deleted]"; everything private goes; a tick box "Also delete my reviews, replies and
  lists" removes those too. `/api/account/delete` calls the database function `delete_account(user, keep_posts)` (service
  role only; it finds every table pointing at `profiles` by itself, so new tables are covered), then deletes the sign-in
  account. A kept profile gets `deleted_at` and the handle `deleted-<8 hex>` (no one can pick it: handles have no
  hyphen, and a check refuses it); `profiles` no longer has a foreign key to `auth.users`: a trigger on `auth.users`
  deletes the profile unless it's a kept "[deleted]" one. **Showing a person:** use `atHandle` / `personHref` /
  `isDeletedHandle` from `lib/deleted-person.js` ("[deleted]", no profile link), and leave deleted handles out of people
  lists (`.not("handle", "like", "deleted-%")`). Migration `20261202120000_keep_deleted_reviews.sql`, test
  `node scripts/check-account-delete.mjs`. Needs `SUPABASE_SERVICE_ROLE_KEY`.
- **iPhone app (YY, 2026-12-02; Capacitor)**: a native shell that opens https://hookedonpods.com, so merged site
  changes reach it without an App Store release. `capacitor.config.json`, the Xcode project in `ios/` (iPhone only,
  portrait, keeps playing when locked), `mobile/www/` (the "Can't reach Hooked" page). Inside the app the user agent
  ends with `HookedApp`. Icon and opening screen come from `node scripts/make-app-icons.mjs`. On a Mac: `npm run ios`
  opens it in Xcode. See `docs/IOS_APP.md`. In the app (YY, 2026-12-02): real haptics (`lib/haptics.js`), the
  **the app's own audio player (YY, 2026-12-03)**: inside the app the sound plays through the phone
  (`ios/App/App/HookedAudioPlugin.swift`), dressed up as an `<audio>` element for `components/Player.js` by
  `lib/native-audio.js`, so the lock screen shows back 15 / forward 30 and sound keeps going between apps. The phone side
  also runs the lock-screen buttons, the sleep timer, counts seconds heard (autolog) and starts the next Up next episode
  by itself (the page tells it which ahead of time, `setNext`), since iPhone can pause the page in the background; the
  page catches up from its events (`adopt`). Downloads still play in the page's own `<audio>`. Old app builds without the
  plugin keep the web player and its 10s skips. And downloads fetched by the phone itself (`lib/downloads.js`), so blocked hosts like Conan save.
  Plugins are reached through `window.Capacitor.Plugins`, never imported. Native changes need a new build in Xcode (see
  "PRs that need a new TestFlight build" above).
- **Sleep timer (YY, 2026-12-02, like Spotify)**: a moon next to the player's X (`SleepButton` in
  `components/Player.js`): 5, 15, 30, 45 minutes, 1 hour or End of episode; yellow with the minutes left while on.
  Pauses on time (checked on each audio update too, so a locked phone stops on time); End of episode pauses instead of
  moving on to Up next. Only for this visit.
- **"No longer free" (Erin, 2026-12-02)**: a listener couldn't play Hysterical: its episodes 2-8 moved to Audible and left
  its free feed, but Podcast Index still listed them and their audio said "not found". Show pages label episodes that
  left the show's own feed (only when the whole feed was read, it has items and at least one matches; `goneFromFeed` in
  `lib/feed-gone.js`, `readFeedIndex` in `lib/feeds.js`, `showFeedGone` in `lib/catalog.js`, one cached read shared with
  brand-new episodes; test `node scripts/check-feed-gone.mjs`). When audio won't load, the player asks
  `/api/episode/check-audio`, which fetches the episode's own audio (from our tables or Podcast Index, never the app's)
  and on 401/403/404/410 sets `episodes.unavailable_at` (server only; cleared when it plays again); the player says
  "This episode isn't free to play anymore…", and show and episode pages show "No longer free" (`unavailableRefs`).
  Migration `20261202220000_episode_unavailable.sql`.
- **Talk tab on show pages (YY, 2026-12-03), a test on two shows only**: The Official Gilded Age Podcast and The Pitt
  Podcast (`talkOn` in `lib/show-talk.js`, by Apple id, or exact name when the Apple id is unknown; YY: "don't want to
  overwhelm"). Every other show page is unchanged. They carry a pink "Fan Talk" pill (`components/TalkBadge.js`; YY 2026-12-03: on a computer hovering explains it and clicking opens Talk; on a phone tapping shows the note instead) under
  the show's author (opens Talk) and in search results (Shows, Popular on Hooked). Those two show pages have two tabs,
  Episodes and Talk (`?tab=talk`; the pink number is the show's reviews + replies). Talk gathers every written review
  of the show's episodes in one feed (`components/ShowTalk.js`): Top / Latest, each review labeled "on <episode>" (opens
  that episode) with its newest reply, and "N replies →" opens the review with its replies on the episode page
  (`?from=<handle>`), where the conversation lives. Signed in, reviews of episodes you haven't logged are blurred until
  you tap (or "Show all"), in case of spoilers. The Episodes list shows only a count, "5 comments", never the words (YY:
  spoilers), linking to the episode's reviews (`#reviews`); episode pages end their reviews with a white "Fan Talk: the whole show" card ("42 comments on 12 episodes · 9 fans", counts only; `FanTalkCard` in `components/Account.js`, `talkSummary`; YY picked it 2026-12-04 over a pink pill or tabs).
  Read on the server by `showTalk` (`lib/supabase/public.js`), shaped by `lib/show-talk.js`; no migration. Test
  `node scripts/check-show-talk.mjs`.
  For the first 24 hours after each new episode comes out (by its release time), Home's "Trending on Hooked" row starts with the newest episode of The Official Gilded Age Podcast, with a small
  Fan Talk pill tilted like a sticker, poking past the top-right corner of its cover and "Newest episode" as its activity line (YY, 2026-12-03; `/api/featured-talk`, `FEATURED_TALK_APPLE` in
  `lib/show-talk.js`, kept 10 minutes; left out if you're not interested in it or the show).
- **Share a show (YY, 2026-12-03)**: every show page has a small Share pill on the author's line, at the right (YY moved it there from beside "Hooked on this?", 2026-12-03: no row of its own) (`ShowShareButton`
  in `components/Share.js`): the phone's share menu, else Copy link / Messages / Email / WhatsApp. The preview picture
  is the show's cover. Not counted in `share_events` (it only knows episodes and lists; that would need a migration).
- **Show page episodes (Erin, 2026-11-27, like Apple)**: one pill that flips between "Newest ↓" and "Oldest ↑" (`?sort=oldest`: the server fetches
  the whole list, up to Podcast Index's 1,000, and flips it; "Load more" keeps it; the links replace the page so Back
  doesn't step through toggles, `noteReplace` in `components/BackButton.js`) and "Hide logged" (signed in, when you've
  logged one of the listed episodes; remembered on the device as `hooked:hide-logged`; `components/ShowEpisodes.js`). Hide logged sits to the left of the sort on the same line (Erin, 2026-12-04: it was under it), and "2 logged hidden · Show" goes under that line while it's on.
- **Search this show (Erin, 2026-12-04)**: a "Search this show" box above every show's episodes (find all the Buffy
  episodes of House of R). `?q=` makes the server fetch the whole list (like Oldest first: Podcast Index's newest 1,000,
  plus brand-new feed episodes) and keep the matches with Search's rules: words in the title first, then "Also
  mentioned" for ones only in the description, newest first, 100 at a time ("Show more matches"); Clear drops `?q=`.
  Past 1,000 episodes it says "Searched the 1,000 most recent episodes." `lib/show-search.js`, test
  `node scripts/check-show-search.mjs`. No migration.
- **Back buttons** (Erin, 2026-11-24): every "← Back" (show, episode, list, list editor, hooked shows) and the log
  sheet's Cancel go back to the screen you were on (`components/BackButton.js`: `BackButton`, `useGoBack`). With no
  earlier Hooked screen in the tab (a shared link, a new tab), they go to a fixed page instead, in place of the current screen (not added after it, or an episode and its show send you back and forth) (a show's goes to Search, an
  episode's to its show). The trail of screens is kept by `BackTracker` in the root layout (`hooked:trail` in
  sessionStorage), because Next.js rewrites the browser's own history entries. New back links should use `BackButton`.
- **Search and Briefs search boxes** use `next/form`, so searching changes the page without reloading the site and the player keeps playing. Any new form that changes pages should do the same.
- **Plain /search and /lists are made ahead of time** (`app/search/page.js`, kept 30 minutes; `app/lists/page.js`, 10
  minutes), so the bottom-bar tabs open fully loaded. Searches and filters live at `/search/find?q=…` and
  `/lists/find?q=…`: **link and submit forms there directly**. Inside the app, a link to `/search?q=…` reuses the
  ready-made page and shows no results (broke live 2026-11-21 to 22); `next.config.mjs` only keeps old `/search?q=…`
  links working when opened from outside. Their shared lists are in
  `components/SearchSections.js`.
- **"With Tig Notaro" (YY, 2026-11-30)**: a name search (2–4 words, letters only) adds a section between Shows and
  Episodes: episodes the feed tags with that person (podcast:person, with Guest/Host when given), or whose title or
  first lines name them. Free: it reuses the same cached Podcast Index `/search/byperson` answer as Episodes
  (`lib/credits.js`); 3 in All (not repeated under Episodes), See all at `/search/find?q=…&type=credits` ("Guests" pill).
  Podchaser was looked at instead and dropped: no free tier any more ($30/mo Starter, REST only), YY 2026-11-30.
- **Show suggestions as you type (YY, 2026-12-03)**: Search's box (`components/SearchBox.js`, on /search and
  /search/find) lists up to 5 show names under it while you type; tapping one opens the show, Search still searches.
  `/api/suggest` matches against `lib/show-directory.json`, ~20,000 well-known shows from Apple's US charts (overall,
  every category and subcategory, top 200 each; popularity from chart spots), then shows we have and Apple's search
  when those run short. Rules (`lib/show-suggest.js`, test `node scripts/check-show-suggest.mjs`): a name that starts
  the way you type ("Straightio" → StraightioLab) or a later word of it; typo guesses (1 letter, 2 from 9 letters on,
  first letter right) only when nothing matches cleanly, only for chart shows, and only the closest. YY: no bad
  suggestions. **Refresh the list** now and then: GitHub → Actions → "Show directory" → Run workflow (it saves to the
  branch `refresh-show-directory`; open a PR from it). The Apple ids open through `/show/apple/<id>`.
- **Search ranking**: `lib/rank.js`. A result must contain the phrase, or all the words close
  together. Exact show names are boosted (the part before ":" or "|" counts as the name), and so are Apple popularity
  and recency; other languages rank lower. Show nothing rather than unrelated results. Shows only Apple knows:
  `lib/search.js`. People and Briefs: `lib/search-community.js`.
  Podcast Index answers are cached by the question in `call()` (`lib/podcastindex.js`): the signed request headers
  would otherwise make every request look new.

## Design rules

- Brand: cobalt `#2340FF`, bubblegum `#FF7AC6`, butter `#FFE14D`, ink `#15131D`, cream `#FFF7EE`.
  Fonts: **Geist** (body, and headings at weight 800 with tight letter spacing: `--display`), **Bagel Fat One** only for the wordmark (`--logo`), **Geist Mono** (labels). Use the CSS
  variables in `globals.css` (`--display`, `--mono`, `--muted`, `--line`, etc.).
- A calmer look (Erin, 2026-11-28; a fuller redesign is being mocked up, step by step): 3px ink outlines and rounded
  corners stay, but **no hard offset shadows and no tilted covers** (`--shadow` and `--shadow-sm` are `none`; `Art` has
  no tilt). Small actions are quiet text, like "+ Up next" next to a review. The wordmark is "hooked on" with a
  pink/yellow playhead bar.
- **One stylesheet for everything, so class names must be unique.** Before adding a class, check it isn't already used
  (`grep -rn "classname" app components`), and prefix new ones with their component (`.search-filters`, `.brief-card`).
  A reused name broke My log's filters and, live, the brief chips on profiles (fixed in #49).
- Mobile first: test at 390px wide. The bottom nav covers about 90px, so leave room.
- Copy is short, warm and plain: no jargon, no exclamation-heavy hype.
- **Reviews are asked for as "What did you think?"** (Erin, 2026-12-03; it used to be "What's the hook?"), written
  inside the box as "What did you think? (optional)", with no label above it (the log page, the player's prompt, My
  log's "Rate what you just heard"; give the box an `aria-label` with the same words). On screen a
  review is a "review", never a "hook": "hook" is only for shows ("Hook show", hooked shows). The database column is
  still `logs.hook`.

## Testing

Before pushing, run `npm run lint`, `npm run db:check` and `npm run build`. GitHub runs the same three on every
pull request (`.github/workflows/check.yml`); a red check means don't merge yet.

External services may not be reachable from a sandbox. Two approaches have worked: (1) small local mocks of Podcast
Index, Apple and Spotify, plus a fake Supabase REST/auth server, with the override env vars pointed at them; (2) a
local build against the **test** database (see "Testing notes" in `docs/PLAN.md`: build-time keys, throwaway accounts,
cleaning up). For a test database full of friends, logs, replies and sends, run `scripts/seed-test-people.mjs` (test
database only; `--remove` cleans up). Drive the site with Playwright at 390×844, check pages for console errors, and screenshot anything
visual. Images load lazily: wait before screenshots. After pushing, confirm the Vercel status:
`gh api repos/yylee83/hooked/commits/<sha>/status`; previews are behind Vercel's login, so fetch them with the Vercel
MCP. Never use the live database for tests, and reading it needs Erin's OK. For local runs against the test database, pass its URL and
publishable key as env overrides (`.env.local` points at live); see "Testing notes" in `docs/PLAN.md`.

## Working with YY

- She reviews on the live site from her phone, so say what to tap and where.
- Ask before big product changes, and keep explanations non-technical.
- She likes rough drafts early, to react to.
