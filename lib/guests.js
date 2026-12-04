// The guests you keep listening to (YY, 2026-12-04). Names come from the titles of episodes you loved (finished, heard
// most of, or gave 4+ stars; my_taste's loved_episodes), by plain rules (lib/guest-names.js). Each name is then checked
// with Podcast Index's free person search (lib/credits.js, the same cached answer Search's "With Tig Notaro" uses): a
// name counts as a person when a feed tags them as a guest or host, or episodes of 3+ different shows name them.
// No outside AI reads anyone's listening.
import "server-only";
import { creditEpisodes } from "./credits";
import { namesFromEpisodes } from "./guest-names.js";

const TRY = 5; // names checked at most per request (each is one cached Podcast Index question)

/** [{ name, heard: episodes of yours naming them, showIds: shows you heard them on, episodes: their other episodes }],
 *  most heard first. `loved` is my_taste's loved_episodes. Never throws. */
export async function lovedGuests(loved, { max = 3 } = {}) {
  const names = namesFromEpisodes(Array.isArray(loved) ? loved : [], TRY);
  const checked = await Promise.all(
    names.map(async (n) => {
      const got = await creditEpisodes(n.name).catch(() => null);
      if (!got?.episodes?.length) return null;
      const tagged = got.episodes.some((e) => e.role);
      const shows = new Set(got.episodes.map((e) => e.feedId || e.feedTitle).filter(Boolean));
      if (!tagged && shows.size < 3) return null;
      return { name: got.name || n.name, heard: n.episodes.length, heardRefs: n.episodes, showIds: n.shows, episodes: got.episodes };
    })
  );
  return checked.filter(Boolean).slice(0, max);
}
