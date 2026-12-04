# Show pages: search within a show (design)

Agreed with Erin, 2026-12-04 (pending her approval of this doc).

## Why
Someone on a show with hundreds of episodes wants every episode about one thing, like all the Buffy episodes of House
of R. Today the only way is to scroll through the show 30 episodes at a time.

## Goals
- A "Search this show" box on every show page, above the episode list.
- Episodes with the words in the **title** come first; then an **"Also mentioned"** group for episodes whose
  description names it but whose title doesn't (Erin: titles, then descriptions).
- The search goes in the address (`?q=buffy`), so it can be shared, reloaded and undone with Back.

## Non-goals
- Searching inside transcripts (what's said in the episode).
- Searching across shows: that's Search.
- No database change, and no new TestFlight build.

## Approaches
- **A. The server searches the show's full list. Chosen.** With `?q=`, the show page fetches the whole episode list,
  the same fetch "Oldest first" already makes (Podcast Index's newest 1,000, or our own episodes for shows read from
  their feed), and matches it with Search's rules (`lib/rank.js`: the phrase, or all the words close together; case and
  accents ignored).
- B. Ask Podcast Index to search within the show. Rejected: it has no "episodes of this show matching X" search; its
  episode search is by person and would miss most topics.
- C. Filter only the episodes already on the page in the browser. Rejected: only the newest 30, so most Buffy
  episodes wouldn't be found.

## Design
- Box: a small form (`next/form`, so the player keeps playing) with a search icon, placeholder "Search this show",
  above the episode list, under the sort and Hide logged pills. Submitting sets `?q=` and keeps `tab`; it drops `max`
  and `sort` (results have their own order).
- Results replace the list: a line "12 episodes match “buffy” · Clear" (Clear goes back to the plain list), then title
  matches, then a small "Also mentioned" heading and description matches. Each group newest first. Same episode rows
  as today (play, + Up next, logged state, Hide logged, "No longer free", comment counts on Talk shows).
- Title group: the words are in the title (phrase or all words close together). Also mentioned: not in the title, but
  in the description (first 4,000 characters, as Search does).
- Up to 100 results per group with a "Show more" link (Claude's call; a 1,000-episode show rarely has more).
- No matches: "No episodes of this show mention “buffy”." with Clear.
- Show with more than 1,000 episodes: one line, "Searched the 1,000 most recent episodes."
- Brand-new episodes from the show's own feed (`earlyShowEpisodes`) are searched too.
- Classes prefixed `show-search`. Mobile first (390px).

## Left to the builder
Exact markup, the matching helper's name and where it lives, and a small test of the title / Also mentioned split.
