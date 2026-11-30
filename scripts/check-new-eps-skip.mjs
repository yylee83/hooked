// Checks which episodes Home's "New from your shows" leaves out: ones you've logged or started (lib/new-eps-skip.js).
// Run: node scripts/check-new-eps-skip.mjs
import assert from "node:assert/strict";
import { listenedKeys, isListened } from "../lib/new-eps-skip.js";

const keys = listenedKeys({
  logs: [{ ref: "abcd2345" }, { id: 111 }],
  spots: { efgh2345: { t: 120, d: 3000, at: 1 }, 222: { t: 50, d: 900, at: 2 } },
  finished: { jkmn2345: { ep: { ref: "jkmn2345", id: 333 }, stage: "later" }, 444: { ep: { id: 444 }, stage: "gone" } },
  current: { ref: "pqrs2345", id: 555 },
});

// Logged, partway through, finished (even skipped) and playing now are all left out, by either id.
for (const k of ["abcd2345", "111", "efgh2345", "222", "jkmn2345", "333", "444", "pqrs2345", "555"]) assert.ok(keys.includes(k), k);
assert.equal(new Set(keys).size, keys.length, "no repeats");

const set = new Set(keys);
assert.ok(isListened(set, { ref: "efgh2345", id: 9 }), "matched by our id");
assert.ok(isListened(set, { ref: "zzzz2345", id: 222 }), "matched by the Podcast Index number");
assert.ok(!isListened(set, { ref: "zzzz2345", id: 999 }), "a new episode stays");

// Nothing saved yet (signed out, fresh device): nothing left out, and no crash.
assert.deepEqual(listenedKeys({}), []);

console.log("new-eps-skip: all checks passed");
