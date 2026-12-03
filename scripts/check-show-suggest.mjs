// Checks Search's show-name suggestions (lib/show-suggest.js, YY 2026-12-03): clean prefix matches, small typos on
// well-known shows only, and no weak guesses.
// Run: node scripts/check-show-suggest.mjs
import assert from "node:assert/strict";
import { prepare, suggestShows } from "../lib/show-suggest.js";

const shows = [
  ["StraightioLab", 649],
  ["Straight Forward Farming", 700],
  ["Straight Outta Vegas AM", 529],
  ["The Joe Rogan Experience", 1000],
  ["Conan O’Brien Needs A Friend", 901],
  ["Dulce Compañía con Angel Gonzalez", 384],
  ["Serial", 751],
  ["Serialously with Annie Elise", 905],
  ["SmartLess", 978],
  ["Huberman Lab", 870],
  ["Hard Fork", 811],
  ["HardLore", 813],
  ["TED演讲精选", 472],
  ["TED Radio Hour", 829],
  ["Obscure Show", 120],
].map(([name, pop]) => prepare({ name, author: "", pop }));
const names = (q) => suggestShows(q, shows).map((s) => s.name);

// The friend's search: a name that starts the way you type, even inside one long word.
assert.deepEqual(names("Straightio"), ["StraightioLab"]);
// Typos on well-known shows, and only the closest ones.
assert.deepEqual(names("straigtio"), ["StraightioLab"]);
assert.deepEqual(names("hubreman"), ["Huberman Lab"]);
assert.deepEqual(names("smartles"), ["SmartLess"]);
assert.deepEqual(names("conan o brian"), ["Conan O’Brien Needs A Friend"]);
// A later word counts when typed as a word, not glued across words ("con angel").
assert.deepEqual(names("rogan"), ["The Joe Rogan Experience"]);
assert.deepEqual(names("conan"), ["Conan O’Brien Needs A Friend"]);
// A clean match means no typo guesses ("Hard Fork" doesn't bring "HardLore").
assert.deepEqual(names("hard fork"), ["Hard Fork"]);
// The whole name typed out comes first.
assert.equal(names("serial")[0], "Serial");
// Other alphabets rank lower.
assert.equal(names("ted")[0], "TED Radio Hour");
// Little-known shows never get typo guesses; nothing rather than something wrong.
assert.deepEqual(names("obscur shw"), []);
assert.deepEqual(names("xyzqw"), []);
// Two letters: only very well-known shows that start with them.
assert.deepEqual(names("st"), ["Straight Forward Farming", "StraightioLab"]);
assert.deepEqual(names("s"), []);

console.log("show suggestions: ok");
