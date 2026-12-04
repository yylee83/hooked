// Search within a show (Erin, 2026-12-04: on House of R, find every Buffy episode). The show page fetches the whole
// episode list (like "Oldest first") and splits it here: the words in the title first, then "Also mentioned" for
// episodes whose description names it. Search's rules (lib/rank.js): the phrase, or all the words close together.
// Plain data in, so scripts/check-show-search.mjs can test it.
import { relevance } from "./rank.js";

const MAX_QUERY = 100;
const MAX_DESCRIPTION = 4000; // as Search does

/** The ?q= value as typed: trimmed, at most 100 characters, "" when blank. */
export function showQuery(raw) {
  const q = Array.isArray(raw) ? raw[0] : raw;
  return typeof q === "string" ? q.trim().slice(0, MAX_QUERY).trim() : "";
}

const matches = (q, text) => !!text && relevance(q, [{ text, weight: 1 }]).close;

/** Splits `items` (kept in their order) into { titles, mentioned }. `title` / `description` read each item's text. */
export function searchShow(q, items, { title, description }) {
  const titles = [];
  const mentioned = [];
  if (!showQuery(q)) return { titles, mentioned };
  for (const item of items) {
    if (matches(q, title(item))) titles.push(item);
    else if (matches(q, String(description(item) || "").slice(0, MAX_DESCRIPTION))) mentioned.push(item);
  }
  return { titles, mentioned };
}
