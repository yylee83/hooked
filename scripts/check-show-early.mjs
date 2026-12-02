// Checks how a show page adds episodes found in the show's own feed before Podcast Index lists them
// (lib/show-early.js, Erin 2026-12-01: Flightless Bird was on Apple but not on its Hooked page).
// Run: node scripts/check-show-early.mjs
import assert from "node:assert/strict";
import { withEarly } from "../lib/show-early.js";

const pi = (n) => ({ raw: { id: n, description: `notes ${n}` }, card: { id: n, title: `Ep ${n}`, date: 1000 - n } });
const early = (ref) => ({ raw: {}, card: { ref, title: `New ${ref}`, date: 2000 } });
const titles = (r) => r.list.map((e) => e.card.title);

// Newest first: what the feed has early goes on top, before Podcast Index's newest.
let r = withEarly([pi(1), pi(2), pi(3)], [early("aaaa2345")], { max: 30 });
assert.deepEqual(titles(r), ["New aaaa2345", "Ep 1", "Ep 2", "Ep 3"]);
assert.equal(r.more, false);

// It counts toward the page: 30 per page, and Load more still appears when there are more.
const many = Array.from({ length: 31 }, (_, i) => pi(i + 1)); // 30 + the one extra that says "there's more"
r = withEarly(many, [early("aaaa2345")], { max: 30 });
assert.equal(r.list.length, 30);
assert.equal(r.list[0].card.title, "New aaaa2345");
assert.equal(r.more, true);

// Oldest first: it goes last, where the newest belongs.
r = withEarly([pi(3), pi(2), pi(1)], [early("aaaa2345")], { max: 1000, oldest: true });
assert.deepEqual(titles(r), ["Ep 3", "Ep 2", "Ep 1", "New aaaa2345"]);

// Oldest first with more than 1,000: the list is only the latest 1,000, so it still ends with the newest.
r = withEarly([pi(3), pi(2)], [early("aaaa2345")], { max: 1000, oldest: true, capped: true });
assert.equal(r.list.at(-1).card.title, "New aaaa2345");

// Nothing early (the usual case), or the feed couldn't be read: the list is unchanged.
r = withEarly([pi(1), pi(2)], [], { max: 30 });
assert.deepEqual(titles(r), ["Ep 1", "Ep 2"]);
r = withEarly([pi(1)], null, { max: 30 });
assert.deepEqual(titles(r), ["Ep 1"]);

// An early episode Podcast Index has meanwhile listed under the same id of ours isn't shown twice.
r = withEarly([{ raw: {}, card: { id: 9, ref: "aaaa2345", title: "Listed", date: 2000 } }], [early("aaaa2345")], { max: 30 });
assert.deepEqual(titles(r), ["Listed"]);

console.log("show-early: all checks passed");
