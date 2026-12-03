// Show-name suggestions while typing in Search (YY, 2026-12-03: a friend typed "Straightio" and waited for
// "StraightioLab" to come up). Quality over quantity: a suggestion has to start the way you're typing, or be one small
// typo away from a well-known show. Weak matches are never shown.
//
// Shapes: a show is { name, author, pop (0-1000), ...anything the caller wants back }.
// Kept free of server-only imports so scripts/check-show-suggest.mjs can run it.

import { norm } from "./rank.js";

export const MAX_SUGGESTIONS = 5;
// Typo matches only for shows at least this well known (a top-200 spot in a category, roughly).
export const TYPO_MIN_POP = 350;

const squash = (s) => s.replace(/ /g, "");
const dropThe = (s) => s.replace(/^(the|a) /, "");

/** Precomputed forms of a show's name, made once per show. */
export function prepare(show) {
  const n = norm(show.name);
  const words = n.split(" ").filter(Boolean);
  // Where each word starts in the name with spaces removed, so "rogan" can match inside "joerogan…".
  const starts = [];
  let at = 0;
  for (const w of words) {
    starts.push(at);
    at += w.length;
  }
  // Names in other alphabets lose those letters in `norm`, so "TED演讲精选" would look like "ted": rank them lower.
  const foreign = /[^\p{Script=Latin}\p{N}\p{P}\p{S}\s]/u.test(show.name || "");
  return { ...show, n, sq: squash(n), words, starts, foreign };
}

// Fewest single-letter edits (add, drop, change, swap two neighbours) turning `q` into the start of `t`, for starts
// within one letter of q's length. Stops early (returns max + 1) once it can't come in under `max`.
function prefixEdits(q, t, max) {
  const m = q.length;
  const n = Math.min(t.length, m + 1);
  if (n < m - 1) return max + 1;
  let prev2 = null;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= n; j++) {
      const cost = q[i - 1] === t[j - 1] ? 0 : 1;
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      if (prev2 && i > 1 && j > 1 && q[i - 1] === t[j - 2] && q[i - 2] === t[j - 1]) v = Math.min(v, prev2[j - 2] + 1);
      cur.push(v);
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > max) return max + 1;
    prev2 = prev;
    prev = cur;
  }
  let best = max + 1;
  for (let j = Math.max(0, m - 1); j <= n; j++) best = Math.min(best, prev[j]);
  return best;
}

// How many typos a query of this length may have and still count.
const typosAllowed = (len) => (len >= 9 ? 2 : len >= 4 ? 1 : 0);

/**
 * How well a prepared show matches the typed text: { tier, edits } or null.
 * tier 3: the name starts with it ("straightio" → StraightioLab, "joe rogan" → The Joe Rogan Experience).
 * tier 2: a later word of the name starts with it ("rogan" → The Joe Rogan Experience).
 * tier 1: one or two small typos ("stright" → Straight…, "conan o brian" → Conan O'Brien Needs A Friend).
 */
export function matchShow(q, show) {
  if (!q) return null;
  const qs = squash(q);
  if (show.n.startsWith(q) || dropThe(show.n).startsWith(q) || show.sq.startsWith(qs) || squash(dropThe(show.n)).startsWith(qs))
    return { tier: 3, edits: 0 };
  // A later word, typed as words ("joe rog", not "conan" matching "Con Angel").
  if (qs.length >= 3 && ` ${show.n}`.includes(` ${q}`)) return { tier: 2, edits: 0 };
  const allowed = typosAllowed(qs.length);
  if (!allowed) return null;
  let best = allowed + 1;
  for (let w = 0; w < show.words.length && best > 0; w++) {
    // A typo match starts at a word and keeps its first letter: far fewer wrong guesses.
    const start = show.starts[w];
    if (show.sq[start] !== qs[0]) continue;
    // A later word needs a longer query: "rogn" → Joe Rogan is fine, but three letters could match too much.
    if (w > 0 && qs.length < 5) continue;
    best = Math.min(best, prefixEdits(qs, show.sq.slice(start, start + qs.length + 1), allowed));
  }
  return best <= allowed ? { tier: 1, edits: best } : null;
}

/**
 * The best suggestions for what's typed, from prepared shows. Shorter queries ask more of a show before it's
 * suggested; typo matches only come in when there aren't enough clean ones, and only for well-known shows.
 */
export function suggestShows(text, shows, max = MAX_SUGGESTIONS) {
  const q = norm(text);
  const qs = squash(q);
  if (qs.length < 2) return [];
  const clean = [];
  const typos = [];
  for (const s of shows) {
    const m = matchShow(q, s);
    if (!m) continue;
    if (qs.length === 2 && (m.tier < 3 || s.pop < 600)) continue;
    if (qs.length === 3 && m.tier === 2 && s.pop < 400) continue;
    if (m.tier === 1) {
      if (s.pop < TYPO_MIN_POP) continue;
      typos.push({ s, edits: m.edits, score: 1 + s.pop / 1000 - (s.foreign ? 0.5 : 0) });
    } else {
      // The whole name typed out ("serial" → Serial) beats longer names that start the same way.
      const whole = !s.foreign && (s.n === q || dropThe(s.n) === q) ? 0.5 : 0;
      clean.push({ s, score: (m.tier === 3 ? 2 : 1.6) + whole + (s.pop / 1000) * 0.8 - (s.foreign ? 0.5 : 0) });
    }
  }
  const byScore = (a, b) => b.score - a.score || a.s.name.length - b.s.name.length;
  clean.sort(byScore);
  typos.sort(byScore);
  // Typo guesses only when nothing starts the way you're typing, and at most 3 of them: "straightio" shows
  // StraightioLab alone, not "Straight Forward…" one letter off.
  // And only the closest ones: "straigtio" is one letter from StraightioLab, two from "Straight Fo…".
  const fewest = Math.min(...typos.map((t) => t.edits));
  const picked = clean.length ? clean : typos.filter((t) => t.edits === fewest).slice(0, 3);
  const seen = new Set();
  const out = [];
  for (const { s } of picked) {
    const key = s.n;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(s);
    if (out.length >= max) break;
  }
  return out;
}
