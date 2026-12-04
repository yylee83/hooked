// Checks search within a show (lib/show-search.js, Erin 2026-12-04): episodes with the words in the title first, then
// "Also mentioned" for ones whose description names it. Run: node scripts/check-show-search.mjs
import assert from "node:assert/strict";
import { searchShow, showQuery } from "../lib/show-search.js";

const ep = (title, description = "") => ({ title, description });
const pick = { title: (e) => e.title, description: (e) => e.description };
const names = (list) => list.map((e) => e.title);

const eps = [
  ep("Buffy S6E7: Once More, with Feeling", "The musical episode of Buffy."),
  ep("Angel S1E1: City Of", "The Buffy spin-off begins."),
  ep("Gilmore Girls S1E1", "<p class=\"buffy\">Pilot</p>"),
  ep("Buffy S2E22: Becoming"),
  ep("New from the feed", undefined),
];

let r = searchShow("buffy", eps, pick);
assert.deepEqual(names(r.titles), ["Buffy S6E7: Once More, with Feeling", "Buffy S2E22: Becoming"], "titles first, in the list's order");
assert.deepEqual(names(r.mentioned), ["Angel S1E1: City Of"], "description-only matches; HTML tag names don't count");

r = searchShow("BUFFY!", eps, pick);
assert.equal(r.titles.length, 2, "capitals and punctuation don't matter");

r = searchShow("once more with feeling", eps, pick);
assert.deepEqual(names(r.titles), ["Buffy S6E7: Once More, with Feeling"], "a phrase matches");

r = searchShow("spin off", eps, pick);
assert.deepEqual(names(r.mentioned), ["Angel S1E1: City Of"]);

r = searchShow("xena", eps, pick);
assert.deepEqual([r.titles.length, r.mentioned.length], [0, 0], "nothing unrelated");

r = searchShow("feed", eps, pick);
assert.deepEqual(names(r.titles), ["New from the feed"], "episodes without a description still match by title");

assert.equal(showQuery("   "), "");
assert.equal(showQuery(undefined), "");
assert.equal(showQuery(["buffy", "angel"]), "buffy");
assert.equal(showQuery("  buffy "), "buffy");
assert.equal(showQuery("x".repeat(300)).length, 100);

console.log("All show-search checks passed.");
