# Floating tab bar Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the bottom bar with a floating frosted pill of icon tabs plus a round +, and restyle the player
(open and tucked) to match.

**Architecture:** Markup changes in `components/BottomNav.js` (icons, + outside the pill); everything else is CSS in
`app/globals.css`, with one `--nav-h` variable that all bottom-pinned pieces sit above.

**Tech Stack:** Next.js 16, React 19, plain CSS.

**Spec:** `docs/superpowers/specs/2026-12-05-floating-tab-bar-design.md`

## Global Constraints
- Class names prefixed by component (`.nav__…`, `.mini__…`, `.player-tab__…`); check with grep before adding one.
- Brand colors only through the CSS variables (`--cobalt`, `--bubblegum`, `--cream`, `--ink`, `--white`, `--muted`).
- Mobile first at 390px wide; no exclamation-heavy copy; labels stay "Home", "Lists", "Search", "My log".
- No new dependencies; no change to `ios/` or Capacitor.

## Review Focus
- Keyboard open on iPhone: the bar must still hide (`html.keyboard-open .nav`) and `--vv-shift` still moves bar and player.
- The "Log it?" prompt (`.mini.finish-prompt`) must sit above the bar, not behind it.
- Lists builder (`.briefbar`) with the player open, tucked, and absent: never covered by the bar.
- The last item on a long page must scroll clear of the bar (`.app` bottom padding).
- Wide screens (computer): pill and player stay centered within 540px.

---

### Task 1: Floating bar
**Files:** Modify `components/BottomNav.js`, `app/globals.css` (nav block ~277-291, `.app` padding, 400px media query).
- [ ] Tabs array gets an `icon` per tab; render a pill (`.nav__pill`) holding the four links (icon + `NavLabel`) and the
      + button (`.nav__plus`) beside it, keeping `HOME_TAP`, `useLinkStatus`, the badge, `aria-*` and `useBottomPinned`.
- [ ] CSS: `:root { --nav-gap: max(12px, calc(env(safe-area-inset-bottom) - 8px)); --nav-h: calc(52px + var(--nav-gap)); }`;
      `.nav` transparent with a cream fade, `pointer-events: none` except the pill and +.
- [ ] Check at 390×844: tabs, active highlight, badge, + sheet opens.

### Task 2: Player and tucked tab
**Files:** Modify `app/globals.css` (`.mini`, `.mini__*`, `.sleep-timer__btn`, `.player-tab*`, `.briefbar` offsets).
- [ ] `.mini` and `.player-tab` bottom = `calc(var(--nav-h) + 8px)`; frosted surface, hairline edges, smaller close and
      sleep buttons, slightly tighter padding; finish prompt inherits it.
- [ ] `.briefbar` offsets use `--nav-h`.
- [ ] Check open, tucked, finish prompt and Lists builder at 390×844.

### Task 3: Verify and ship
- [ ] `npm run lint`, `npm run db:check`, `npm run build` all pass.
- [ ] Screenshots at 390×844 with no console errors; commit; push; PR marked "No database change · No new TestFlight build needed".
