// Test for asking when you're back (lib/ask-on-return.js, Erin 2026-12-03): an episode that finished or was
// autologged while Hooked wasn't on screen is asked about in the player the next time you open Hooked, if it finished
// in the last 12 hours; only the newest, only once.
// Run: node scripts/check-ask-on-return.mjs
import assert from "node:assert/strict";
import { RETURN, askOnReturnIn, settleOpen } from "../lib/ask-on-return.js";

const now = Date.parse("2026-12-03T17:00:00Z");
const hr = 3600_000;
const ep = (ref) => ({ ref, title: ref });

// Nothing finished while away: nothing changes.
assert.equal(askOnReturnIn({}, now), null);
assert.equal(askOnReturnIn({ a: { ep: ep("a"), at: now - hr, stage: "later" } }, now), null);

// The Daily, autologged with the phone locked an hour ago: asked now, and the mark is gone (asked once).
let out = askOnReturnIn({ daily: { ep: ep("daily"), at: now - hr, stage: "later", away: true } }, now);
assert.equal(out.daily.stage, "prompt");
assert.equal("away" in out.daily, false);

// Several finished while away: only the newest is asked; the others stay on My log, unmarked.
out = askOnReturnIn({
  old: { ep: ep("old"), at: now - 3 * hr, stage: "later", away: true },
  newer: { ep: ep("newer"), at: now - 2 * hr, stage: "later", away: true },
  closed: { ep: ep("closed"), at: now - 1 * hr, stage: "later" }, // ✕'d earlier: never asked again
}, now);
assert.equal(out.newer.stage, "prompt");
assert.equal(out.old.stage, "later");
assert.equal("away" in out.old, false);
assert.equal(out.closed.stage, "later");

// Older than 12 hours: stays on My log, unmarked.
out = askOnReturnIn({ stale: { ep: ep("stale"), at: now - RETURN - 1, stage: "later", away: true } }, now);
assert.equal(out.stale.stage, "later");
assert.equal("away" in out.stale, false);

// A question already open in the player: nothing new is asked over it.
out = askOnReturnIn({
  open: { ep: ep("open"), at: now - hr, stage: "prompt" },
  away: { ep: ep("away"), at: now - 2 * hr, stage: "later", away: true },
}, now);
assert.equal(out.open.stage, "prompt");
assert.equal(out.away.stage, "later");

// Skipped ones are never asked, even if marked.
out = askOnReturnIn({ gone: { ep: ep("gone"), at: now - hr, stage: "gone", away: true } }, now);
assert.equal(out.gone.stage, "gone");

// A question still open when the page closed (iPhone closed Hooked in the background) is asked again on return.
const settled = settleOpen({ p: { ep: ep("p"), at: now - hr, stage: "prompt" }, l: { ep: ep("l"), at: now - hr, stage: "later" } });
assert.deepEqual(settled.p, { ep: ep("p"), at: now - hr, stage: "later", away: true });
assert.deepEqual(settled.l, { ep: ep("l"), at: now - hr, stage: "later" });
assert.equal(askOnReturnIn(settled, now).p.stage, "prompt");

console.log("ask on return: all checks passed");
