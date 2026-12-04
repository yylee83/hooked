// Checks how guest names are found in episode titles (lib/guest-names.js, YY 2026-12-04): real names in, everyday
// title words and the show's own name out.
// Run: node scripts/check-guest-names.mjs
import assert from "node:assert/strict";
import { namesFromEpisodes, namesIn } from "../lib/guest-names.js";

const cases = [
  ["Tig Notaro", "Conan O’Brien Needs A Friend", ["Tig Notaro"]],
  ["Conan O'Brien Needs A Friend: Tig Notaro Returns", "Some Show", ["Conan O'Brien", "Tig Notaro"]],
  ["#245: With Jake Gyllenhaal and Mary Louise Kelly", "x", ["Jake Gyllenhaal", "Mary Louise Kelly"]],
  ["Malcolm Gladwell Talks to Barack Obama", "x", ["Malcolm Gladwell", "Barack Obama"]],
  ["Taylor Swift's New Album", "x", ["Taylor Swift"]],
  ["Bill Simmons on the NBA Finals", "The Bill Simmons Podcast", []],
  ["The Supreme Court Decides", "x", []],
  ["Part Two: The Long Night", "x", []],
  ["Case #5: Source Code", "Mystery Show", []],
  ["The Upside of Quitting", "Freakonomics Radio", []],
  ["Gregor", "Heavyweight", []],
  ["Do. Not. Fake. It.", "Savage Lovecast", []],
];
for (const [title, show, want] of cases) assert.deepEqual(namesIn(title, show), want, title);

const got = namesFromEpisodes([
  { ref: "aaaaaaaa", title: "Tig Notaro", show: "Conan O’Brien Needs A Friend", show_id: "s1" },
  { ref: "bbbbbbbb", title: "Tig Notaro on grief", show: "WTF with Marc Maron", show_id: "s2" },
  { ref: "cccccccc", title: "With Jake Gyllenhaal", show: "x", show_id: "s3" },
]);
assert.equal(got[0].name, "Tig Notaro");
assert.deepEqual(got[0].episodes, ["aaaaaaaa", "bbbbbbbb"]);
assert.deepEqual(got[0].shows, ["s1", "s2"]);
assert.equal(got[1].name, "Jake Gyllenhaal");
console.log("All guest-name checks passed.");
