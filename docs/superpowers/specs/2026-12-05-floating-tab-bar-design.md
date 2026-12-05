# Bottom bar: floating frosted tabs (design)

Agreed with Erin, 2026-12-05 (option "B2" from the mockups).

## Why
Hooked should feel like a real iPhone app before we do a native rebuild, and testers have said the design should look
more modern. The bottom bar is on every screen and still has the old chunky look: four text-only tabs, a thick ink line
and a big + circle that sticks out of it. Apple's own apps on iOS 26 (Podcasts, Music) float their tabs in a frosted pill.

## Goals
- Tabs float in a frosted pill above the bottom edge: **Home · Lists · Search · My log**, each an icon over a small
  label. The current tab is cobalt with a soft cobalt highlight behind it. The pink unread count stays on My log.
- A round cobalt **+** sits to the right of the pill and opens the same "What are we making?" sheet.
- About 115px tall with the player open or tucked, versus about 150px today.
- The player keeps **both of YY's states** and all its controls: open (sleep timer, X, scrubber, speed, back 15 /
  forward 30, Log it) and tucked (the small tab with the cover, sound bars, play/pause and caret; the X tucks it, a tap
  opens it, it stays tucked across pages). It's restyled to match the pill (frosted, thinner lines) and sits above it.
- Everything the bar does today stays: tapping Home on Home scrolls up and refreshes, a tab turns blue the moment it's
  tapped, the bar hides while the keyboard is up and on the Log it page, and it stays pinned after the iPhone keyboard
  closes.

## Non-goals
- Shrinking the bar while scrolling (option B3).
- A native tab bar, or new tabs.
- No database change, and no new TestFlight build (the app opens the live site).

## Approaches
- A. Classic iPhone bar (full width, frosted, icons and labels). Safest, least modern.
- **B2. Floating frosted pill, trimmed. Chosen** by Erin: closest to what iPhone users see in Apple's apps now, and
  shorter than the first floating version.
- B3. B2 that also folds to one row while scrolling. Set aside for now.
- C. Dark ink bar like Spotify's. The most distinctive, and the biggest visual change.

## Design notes
- One height for everything pinned above the bar: the bar sets `--nav-h` in `globals.css`, and the player, the tucked
  tab, the "Log it?" prompt and the list builder's bar sit above it with it, instead of separate 76px / 88px / 92px
  numbers.
- A soft cream fade rises behind the bar so page text doesn't run hard into the glass.
- Frosted glass: white at about 75% with a blur; browsers without blur get plain white at 95%.
- Icons are drawn inline (SVG), outline when not selected and filled when selected. No icon library.

## Left to the builder
Exact spacing and sizes within the mockup's proportions; the icons' exact shapes.
