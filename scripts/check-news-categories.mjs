// Checks the categories of Search's "In … explained" (lib/news-categories.js, Erin 2026-12-04) and the Go deeper shelf.
// Run: node scripts/check-news-categories.mjs
import assert from "node:assert/strict";
import { CATEGORIES, NEWS_SHOWS, categoryOf } from "../lib/news-categories.js";
import { onShelf } from "../lib/news-shelf.js";

assert.deepEqual(CATEGORIES.map((c) => c.key), ["news", "entertainment", "sports", "tech", "business", "science"]);
assert.deepEqual(CATEGORIES.map((c) => c.word), ["the news", "entertainment", "sports", "tech", "business", "science"]);
assert.equal(categoryOf("news").pace, "daily");
for (const c of CATEGORIES.slice(1)) assert.equal(c.pace, "weekly", c.key);

// The news keeps its 10 shows (unchanged since 2026-11-25).
assert.equal(NEWS_SHOWS, categoryOf("news").shows);
assert.deepEqual(NEWS_SHOWS.map((s) => s.name), [
  "Today, Explained", "The Daily", "Post Reports", "The Journal.", "Consider This from NPR", "What Next",
  "The Intelligence from The Economist", "Front Burner", "Up First", "Apple News Today",
]);

for (const c of CATEGORIES) {
  assert.ok(c.shows.length >= 8, `${c.key}: 8+ shows`);
  assert.ok(c.kind, `${c.key}: kind`);
  const ids = c.shows.map((s) => s.apple);
  assert.ok(ids.every((id) => /^\d+$/.test(id)), `${c.key}: Apple ids are numbers`);
  assert.equal(new Set(ids).size, ids.length, `${c.key}: no show twice`);
}
assert.ok(categoryOf("sports").shows.some((s) => s.name === "Pablo Torre Finds Out" && s.apple === "1685093486"));
assert.ok(categoryOf("entertainment").shows.some((s) => s.name === "The Book Review" && s.apple === "120315179"));
assert.equal(categoryOf("nope"), undefined);

for (const name of ["The Rewatchables", "30 for 30 Podcasts", "Quirks and Quarks", "Money Stuff: The Podcast", "Sharp Tech with Ben Thompson"]) {
  assert.ok(onShelf(name), `on the shelf: ${name}`);
}

console.log("news categories: all checks passed");
