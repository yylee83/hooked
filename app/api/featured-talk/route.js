// The episode pinned first in Home's "Trending on Hooked" row (YY, 2026-12-03): the newest episode of The Official
// Gilded Age Podcast (FEATURED_TALK_APPLE in lib/show-talk.js), shown with the Fan Talk pill. Its own feed is read
// too, so a brand-new episode shows up before Podcast Index lists it. Kept 10 minutes. Only for the first 24 hours after
// the episode comes out (YY, 2026-12-03), by its release time in the feed; after that nothing is pinned until the next
// one. GET → { episode } or { episode: null }.
import { getShowByItunesId, safe } from "@/lib/podcastindex";
import { feedNewest, newestOfShow, showRowsFor } from "@/lib/catalog";
import { FEATURED_TALK_APPLE } from "@/lib/show-talk";

const KEEP = 10 * 60 * 1000;
const PIN_FOR = 24 * 60 * 60; // seconds after release
const fresh = (c) => !!c?.date && Date.now() / 1000 - c.date < PIN_FOR;
let kept = { at: 0, episode: null };

async function find() {
  const { data: feed } = await safe(getShowByItunesId(FEATURED_TALK_APPLE));
  if (!feed?.id) return null;
  const row = (await showRowsFor([String(feed.id)])).get(String(feed.id));
  const known = { title: feed.title, image: feed.artwork || feed.image };
  const eps = await newestOfShow(row, feed.id, 3, { known });
  const early = await feedNewest(row, feed.id, eps, 1).catch(() => []);
  return [...early, ...eps].filter((c) => c.audio).sort((a, b) => (b.date || 0) - (a.date || 0))[0] || null;
}

export async function GET() {
  if (Date.now() - kept.at > KEEP) {
    const episode = await find().catch(() => null);
    // A failed look keeps the last answer and tries again in a minute.
    kept = episode ? { at: Date.now(), episode } : { at: Date.now() - KEEP + 60000, episode: kept.episode };
  }
  return Response.json({ episode: fresh(kept.episode) ? kept.episode : null }, { headers: { "Cache-Control": "public, s-maxage=600, stale-while-revalidate=600" } });
}
