// Checks how a show page spots episodes that left the show's own free feed (lib/feed-gone.js, Erin 2026-12-02:
// Hysterical moved episodes 2-8 to Audible, but Podcast Index still listed them and they wouldn't play).
// Run: node scripts/check-feed-gone.mjs
import assert from "node:assert/strict";
import { goneFromFeed } from "../lib/feed-gone.js";

const pi = (id, guid, audio) => ({ id, guid, enclosureUrl: audio });
const list = [pi(1, "g1", "https://a/1.mp3"), pi(2, "g2", "https://a/2.mp3"), pi(3, "g3", "https://a/3.mp3")];

// The whole feed was read and lacks episode 2: only it is gone.
let gone = goneFromFeed(list, { complete: true, guids: ["g1", "g3"], audio: [] });
assert.deepEqual([...gone], [2]);

// Still in the feed under a new guid but the same audio: not gone.
gone = goneFromFeed(list, { complete: true, guids: ["g1", "g3"], audio: ["https://a/2.mp3"] });
assert.deepEqual([...gone], []);

// Only the start of a big feed was read: never guess.
gone = goneFromFeed(list, { complete: false, guids: ["g1"], audio: [] });
assert.equal(gone.size, 0);

// An empty or unreadable feed: never guess (a broken feed would otherwise mark everything).
assert.equal(goneFromFeed(list, { complete: true, guids: [], audio: [] }).size, 0);
assert.equal(goneFromFeed(list, null).size, 0);

// Most of the list missing is fine (Hysterical kept 3 of its episodes, its feed has 5 items)...
gone = goneFromFeed([...list, pi(4, "g4", "x"), pi(5, "g5", "y")], { complete: true, guids: ["g1", "other"], audio: [] });
assert.deepEqual([...gone], [2, 3, 4, 5]);
// ...but if nothing in the feed matches the list at all, it isn't recognizably the same feed: don't label.
gone = goneFromFeed(list, { complete: true, guids: ["x1", "x2"], audio: ["https://b/9.mp3"] });
assert.equal(gone.size, 0);

// Episodes without a guid can't be compared: never labeled.
gone = goneFromFeed([pi(7, null, "https://a/7.mp3"), ...list], { complete: true, guids: ["g1", "g2"], audio: [] });
assert.deepEqual([...gone], [3]);

console.log("feed-gone: all checks passed");
