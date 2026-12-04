# Search within a show Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A "Search this show" box on show pages that lists the show's episodes matching the words, title matches first, then "Also mentioned".

**Architecture:** `?q=` on `/show/[id]` makes the server fetch the whole list (as `?sort=oldest` does) and split it with a pure helper in `lib/show-search.js`, built on `relevance` from `lib/rank.js`. The page renders the two groups with the existing episode row markup.

**Tech Stack:** Next.js 16 App Router, plain JS, `next/form`, `app/globals.css`.

**Spec:** `docs/superpowers/specs/2026-12-04-show-search-design.md`

## Global Constraints
- No migration, no TestFlight change.
- Classes prefixed `show-search`; the input stays at 16px+ (iPhone zoom).
- Copy: "Search this show", "N episodes match “q” · Clear", "Also mentioned", "No episodes of this show mention “q”.", "Searched the 1,000 most recent episodes."

## Review Focus
- A blank or whitespace `?q=`: the page behaves exactly as without a search.
- Punctuation and capitals ("Buffy!", "BUFFY") match "buffy"; HTML in descriptions doesn't match tag names.
- Early feed episodes (no `raw.description`) are still matched by title.
- A very long `q` is cut to 100 characters before matching and display.
- The Talk tab ignores `q`.

---

### Task 1: The matching helper

**Files:** Create `lib/show-search.js`; Test `scripts/check-show-search.mjs`

**Interfaces:** Produces `searchShow(q: string, items: T[], { title: (T)=>string, description: (T)=>string }) => { titles: T[], mentioned: T[] }`, keeping the input order; `showQuery(raw): string` (trimmed, at most 100 chars, "" when blank).

- [ ] Test: titles "Buffy S6E7: Once More", "Angel S1E1" (description "the Buffy spin-off"), "Gilmore Girls" (description "<p>buffy</p>"... no: "a <buffy> tag" is stripped) → `titles` = [Buffy…], `mentioned` = [Angel…]; "BUFFY!" same; an item matching both appears only in `titles`; "once more with feeling" matches the phrase; `showQuery("   ")` = ""; `showQuery("x".repeat(300)).length` = 100; order preserved.
- [ ] Run `node scripts/check-show-search.mjs`: fails (no module).
- [ ] Implement with `relevance(q, [{ text, weight: 1 }]).close` on the title, then on the description (first 4,000 chars).
- [ ] Run: passes. Commit.

### Task 2: The show page

**Files:** Modify `app/show/[id]/page.js`, `app/globals.css`; docs: `CLAUDE.md` (show page line), `docs/PLAN.md`.

**Interfaces:** Consumes `searchShow`, `showQuery`.

- [ ] `q = showQuery(query.q)`; `searching = !!q && !onTalk`; `want = oldest || searching ? MOST : max + 1`; the early feed episodes are searched too.
- [ ] Searching: `found = searchShow(q, all, { title: e => e.card?.title || e.raw.title, description: e => e.raw.description })`; show `max` (default 100, Show more +100 via `?max=`) across titles then mentioned; cards made only for shown rows.
- [ ] Box: `<Form action={`/show/${id}`} className="show-search" role="search">` with `input name="q" type="search"` (aria-label "Search this show"), above the list, on the Episodes tab only. The sort pill hides while searching.
- [ ] Result line, "Also mentioned" heading, empty message, capped note, Clear link (`withQuery` without `q`/`max`).
- [ ] `npm run lint && npm run build`, Playwright at 390×844 against mocks (a show page, search "buffy", clear), screenshot. Commit, push, open PR (no database change, no TestFlight build).
