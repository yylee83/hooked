// "Episodes with Tig Notaro": Podchaser's guest and host credits, turned into Podcast Index episodes so they play, log
// and queue like any other result. Credits we can't find in Podcast Index are left out.
import "server-only";
import { call, episodeCard, getShowByItunesId } from "./podcastindex";
import { withRefs } from "./catalog";
import { creditsFor } from "./podchaser";

async function piEpisode(c) {
  if (!c.guid) return null;
  const byFeed = c.feedUrl ? await call("/episodes/byguid", { guid: c.guid, feedurl: c.feedUrl }).catch(() => null) : null;
  if (byFeed?.episode?.id) return byFeed.episode;
  if (!c.appleId) return null;
  const feed = await getShowByItunesId(c.appleId).catch(() => null);
  if (!feed) return null;
  const byId = await call("/episodes/byguid", { guid: c.guid, feedid: feed.id }).catch(() => null);
  return byId?.episode?.id ? { ...byId.episode, feedTitle: byId.episode.feedTitle || feed.title, feedImage: byId.episode.feedImage || feed.artwork || feed.image } : null;
}

/** { person, episodes: [card + role], more } for a search that names someone Podchaser knows, else null. */
export async function creditEpisodes(q, pages = 1) {
  const found = await creditsFor(q, pages);
  if (!found || !found.credits.length) return null;
  const matched = await Promise.all(found.credits.map(async (c) => ({ c, e: await piEpisode(c).catch(() => null) })));
  const seen = new Set();
  const cards = matched
    .filter(({ e }) => e && !seen.has(e.id) && seen.add(e.id))
    .map(({ c, e }) => ({ ...episodeCard(e), role: c.role }));
  if (!cards.length) return null;
  cards.sort((a, b) => (b.date || 0) - (a.date || 0));
  return { person: found.person, episodes: await withRefs(cards), more: found.more };
}
