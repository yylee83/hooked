// Checks when Hooked logs an episode for you (lib/autolog-rule.js, Erin 2026-12-02; 3 minutes / 10% since 2026-12-03):
// with 3 minutes left, or in the last 10% of a short episode (whichever comes later), once you've heard at least half
// of it in the player.
// Run: node scripts/check-autolog.mjs
import assert from "node:assert/strict";
import { autologAt, shouldAutolog, autologOn, needsRating } from "../lib/autolog-rule.js";

const min = 60;

// When it logs: 3 minutes before the end of long episodes, the last 10% of short ones.
assert.equal(autologAt(90 * min), 87 * min);
assert.equal(autologAt(60 * min), 57 * min);
assert.equal(autologAt(30 * min), 27 * min); // 10% of 30 minutes is 3 minutes
assert.equal(autologAt(20 * min), 18 * min); // 10% of 20 minutes is 2 minutes
assert.equal(autologAt(15 * min), 13.5 * min);
// Short episodes (under 10 minutes): never later than the last minute, when "finished" counts.
assert.equal(autologAt(10 * min), 9 * min);
assert.equal(autologAt(6 * min), 5 * min);
assert.equal(autologAt(2 * min), 1 * min);
assert.equal(autologAt(0), Infinity); // unknown length: never
assert.equal(autologAt(NaN), Infinity);

// Near the end and heard at least half: log it.
assert.equal(shouldAutolog({ duration: 60 * min, t: 57 * min, heard: 40 * min }), true);
// Not near the end yet (4 minutes left was the old rule).
assert.equal(shouldAutolog({ duration: 60 * min, t: 56 * min, heard: 50 * min }), false);
// Dragged to the end without listening: no.
assert.equal(shouldAutolog({ duration: 60 * min, t: 58 * min, heard: 10 * min }), false);
// Exactly half heard counts.
assert.equal(shouldAutolog({ duration: 60 * min, t: 58 * min, heard: 30 * min }), true);
// Unknown length: never.
assert.equal(shouldAutolog({ duration: 0, t: 100, heard: 100 }), false);

// The setting is on unless turned off (older profiles have no value yet).
assert.equal(autologOn(null), true);
assert.equal(autologOn({}), true);
assert.equal(autologOn({ autolog: true }), true);
assert.equal(autologOn({ autolog: false }), false);

// A log still waiting for stars or a review.
assert.equal(needsRating({ rating: 0, hook: "" }), true);
assert.equal(needsRating({ rating: null, hook: null }), true);
assert.equal(needsRating({ rating: 3.5, hook: "" }), false);
assert.equal(needsRating({ rating: 0, hook: "so good" }), false);
assert.equal(needsRating({ rating: 0, hook: "   " }), true);
assert.equal(needsRating(null), false);

console.log("autolog: all checks passed");
