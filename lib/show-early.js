// A show page's episode list, with episodes found in the show's own feed before Podcast Index lists them
// (Erin, 2026-12-01: Flightless Bird was on Apple but not on its Hooked page). Plain data in, so
// scripts/check-show-early.mjs can test it. The early ones come from lib/catalog.js `earlyShowEpisodes`.

/** `list`: Podcast Index's episodes as [{ raw, card }], already in the page's order (one extra past `max` means "more").
 *  `early`: [{ raw, card }] from the feed, newest first. Returns { list, more } for one page of `max`. */
export function withEarly(list, early, { max, oldest = false, most = 1000 } = {}) {
  const listed = new Set(list.map((e) => e.card?.ref).filter(Boolean));
  const extra = (early || []).filter((e) => !listed.has(e.card?.ref));
  // Newest first: on top. Oldest first: at the end, where the newest belongs (also when the list is only the latest
  // 1,000, which always ends with the newest).
  const all = oldest ? [...list, ...[...extra].reverse()] : [...extra, ...list];
  return { list: all.slice(0, max), more: all.length > max && max < most };
}
