// Which of Podcast Index's episodes for a show have left the show's own free feed (Erin, 2026-12-02: Hysterical moved
// episodes 2-8 to Audible, but Podcast Index still listed them, and their audio said "not found"). Show pages label
// them "No longer free". Only when the whole feed was read, it has items, and at least one of them matches the list
// (so it's recognizably the same feed); never for episodes without a guid. Plain data in, for
// scripts/check-feed-gone.mjs. The feed is read by `readFeedIndex` (lib/feeds.js).

/** `list`: Podcast Index's raw episodes ({ id, guid, enclosureUrl }). `index`: { complete, guids, audio } from the
 *  feed. Returns a Set of the Podcast Index ids that are gone. */
export function goneFromFeed(list, index) {
  const gone = new Set();
  if (!index?.complete || !index.guids?.length || !list?.length) return gone;
  const guids = new Set(index.guids.map(String));
  const audio = new Set((index.audio || []).filter(Boolean));
  const inFeed = (e) => (e.guid && guids.has(String(e.guid))) || (e.enclosureUrl && audio.has(e.enclosureUrl));
  if (!list.some(inFeed)) return gone;
  for (const e of list) if (e.guid && !inFeed(e)) gone.add(e.id);
  return gone;
}
