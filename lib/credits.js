// "With Tig Notaro": episodes a person is on, from Podcast Index's free person search (YY, 2026-11-30, instead of
// paying for Podchaser). It reads the same cached answer the Episodes results already ask for, so it costs nothing
// extra. An episode counts when the feed names the person as a guest or host (podcast:person tags), or the title, or
// the start of its notes, names them. Only for searches that look like a name.
import "server-only";
import { call, episodeCard } from "./podcastindex";
import { withRefs } from "./catalog";
import { norm } from "./rank";

// 2 to 4 words, letters only ("tig notaro", "Conan O'Brien"), not a phrase like "true crime 2024".
export function looksLikeName(q = "") {
  const words = q.trim().split(/\s+/);
  return q.length <= 50 && words.length >= 2 && words.length <= 4 && words.every((w) => /^[\p{L}][\p{L}'’.-]*$/u.test(w));
}

const has = (text, name) => ` ${norm(text)} `.includes(` ${name} `);
const ROLE = { guest: "Guest", host: "Host", cohost: "Co-host", "co-host": "Co-host" };

/** { name, episodes: [card + role], total } for a name search, or null when nothing names them. Never throws. */
export async function creditEpisodes(q) {
  if (!looksLikeName(q)) return null;
  const name = norm(q);
  // Same question as searchEpisodes in lib/podcastindex.js, so it's one cached request.
  const data = await call("/search/byperson", { q, max: 150, fulltext: "" }).catch(() => null);
  let display = "";
  const picked = [];
  const seen = new Set();
  for (const e of data?.items || []) {
    if (!e?.id || seen.has(e.id)) continue;
    const person = (Array.isArray(e.persons) ? e.persons : []).find((p) => norm(p?.name) === name);
    const notes = String(e.description || "").replace(/<[^>]+>/g, " ").slice(0, 300);
    if (!person && !has(e.title, name) && !has(notes, name)) continue;
    seen.add(e.id);
    if (person?.name && !display) display = person.name;
    picked.push({ ...episodeCard(e), role: ROLE[String(person?.role || "").toLowerCase()] || "" });
  }
  if (!picked.length) return null;
  picked.sort((a, b) => (b.date || 0) - (a.date || 0));
  // The name as people write it: from a feed's tag, else the search with capitals ("tig notaro" → "Tig Notaro").
  if (!display) display = q.trim().replace(/(^|[\s-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());
  return { name: display, episodes: await withRefs(picked), total: picked.length };
}
