// Talks to Podcast Index from the server only. Your secret never reaches the browser.
import "server-only";
import crypto from "crypto";
import { cache } from "react";
import { unstable_cache } from "next/cache";
import { exactTitle, norm as normText, rankEpisodes, rankShows, substantial } from "./rank";
import { appleEpisodes, appleShows } from "./itunes";

const BASE = process.env.PODCASTINDEX_BASE_URL || "https://api.podcastindex.org/api/1.0";

export class MissingKeysError extends Error {}

// How long to reuse an answer, by question. Each request carries a fresh signature, which Next's fetch cache
// counts as a new request, so we cache by the question instead (unstable_cache). Failed requests aren't kept.
const LIFETIME = {
  "/search/byterm": 3600,
  "/search/bytitle": 3600,
  "/search/byperson": 3600,
  "/podcasts/byitunesid": 86400, // which Podcast Index show an Apple show is: rarely changes
  "/episodes/byguid": 86400, // which episode has this id: doesn't change
};
const DEFAULT_LIFETIME = 900; // show and episode details, newest episodes, trending (the daily refresh reads these)
const TIMEOUT = 8000; // a stuck Podcast Index mustn't hang the page

// `fresh`: ask Podcast Index now, skipping the cache. When a kept answer runs out, the next visitor still gets the
// old one while it refreshes in the background (Next's stale-while-revalidate), so on a quiet show page every visit
// could show an old episode list. Show pages ask fresh for that reason.
export async function call(path, params = {}, { fresh = false } = {}) {
  const key = process.env.PODCASTINDEX_API_KEY;
  const secret = process.env.PODCASTINDEX_API_SECRET;
  if (!key || !secret) throw new MissingKeysError("Podcast Index keys are missing.");
  const clean = Object.fromEntries(Object.entries(params).filter(([, v]) => v !== undefined && v !== null).map(([k, v]) => [k, String(v)]).sort());
  if (fresh) return ask(path, clean, key, secret);
  return unstable_cache(() => ask(path, clean, key, secret), ["podcastindex", BASE, path, JSON.stringify(clean)], {
    revalidate: LIFETIME[path] ?? DEFAULT_LIFETIME,
  })();
}

async function ask(path, params, key, secret, retried = false) {
  // The "stamp": a fingerprint of key + secret + the current time.
  const time = Math.floor(Date.now() / 1000);
  const hash = crypto.createHash("sha1").update(key + secret + time).digest("hex");

  const url = new URL(BASE + path);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v); // "" = a flag like fulltext

  const res = await fetch(url, {
    headers: {
      "User-Agent": "HookedOn/0.1 (hookedonpods.com)",
      "X-Auth-Key": key,
      "X-Auth-Date": String(time),
      Authorization: hash,
    },
    cache: "no-store", // cached above, by the question
    signal: AbortSignal.timeout(TIMEOUT),
  });
  // "Too many requests": wait a moment and ask once more (2026-12-05: Search's categories asked too much at once).
  if (res.status === 429 && !retried) {
    await new Promise((resolve) => setTimeout(resolve, 2000));
    return ask(path, params, key, secret, true);
  }
  if (!res.ok) throw new Error(`Podcast Index returned ${res.status}`);
  return res.json();
}

export const trendingShows = cache(async (max = 12) => {
  const data = await call("/podcasts/trending", { max, lang: "en" });
  return data.feeds || [];
});

// Shows matching a search, best first. Combines Apple's search (which knows what's popular)
// with Podcast Index's, then ranks: exact name, then relevance, popularity and whether it's still active.
// Shows Apple knows but Podcast Index doesn't come back as { appleOnly: true, itunesId, … }: lib/search.js
// links them to our own entry, or to one made when tapped.
export const searchShows = cache(async (q, max = 40) => {
  const pool = Math.max(60, max);
  const [byTerm, byTitle, apple] = await Promise.all([
    call("/search/byterm", { q, max: pool, fulltext: "" }),
    call("/search/bytitle", { q, max: 30, fulltext: "", similar: "" }).catch(() => ({ feeds: [] })),
    appleShows(q, 25),
  ]);
  // Match Apple's results to Podcast Index so they open in Hooked. Podcast Index sometimes matches an Apple id to an
  // entry it can't serve: The Michelle Collins Show is #223945 by its Apple id (under an old name), but empty by its
  // own number, so its page wouldn't open. Then it links like a show only Apple knows (it's brought in from its own
  // feed when tapped) and shows Apple's name and cover, but is ranked on Podcast Index's details exactly as before,
  // so no other result moves (with Apple's name, a copy called "The Daily" jumped to second). Its duplicates in
  // Podcast Index's own results are left out. If Podcast Index doesn't answer, assume the show is fine.
  const broken = new Set();
  const mapped = await Promise.all(
    apple.slice(0, 15).map(async (a) => {
      const feed = await getShowByItunesId(a.itunesId).catch(() => null);
      if (feed?.id && (await getShow(feed.id).then(Boolean, () => true))) return { ...feed, appleRank: a.appleRank };
      const asApple = { appleOnly: true, itunesId: a.itunesId, title: a.title, author: a.author, artwork: a.image, episodeCount: a.episodeCount };
      if (feed?.id) {
        broken.add(feed.id);
        return { ...feed, id: undefined, appleOnly: true, itunesId: a.itunesId, appleRank: a.appleRank, asApple };
      }
      // Podcast Index doesn't have it: keep Apple's answer anyway.
      return { ...asApple, appleRank: a.appleRank };
    })
  );
  const rankOf = new Map(apple.map((a) => [a.itunesId, a.appleRank]));
  const seen = new Set();
  const key = (f) => (f.appleOnly ? `apple:${f.itunesId}` : f.id);
  const feeds = [...mapped, ...(byTitle.feeds || []), ...(byTerm.feeds || [])]
    .filter((f) => f && (f.id || f.appleOnly) && !broken.has(f.id) && !seen.has(key(f)) && seen.add(key(f)))
    .map((f) => ({ ...f, appleRank: f.appleRank || rankOf.get(String(f.itunesId)) || 0 }));
  return rankShows(q, feeds, max).map((f) => (f.asApple ? { ...f, ...f.asApple, asApple: undefined } : f));
});

// A light episode search: one Podcast Index request (person/topic search), nothing else. For Search's newer "In …
// explained" categories, whose Go deeper only keeps trusted shows (2026-12-05: the full search below makes 50+ requests
// per story, and six categories of stories ran into Podcast Index's limit).
export const searchEpisodesLight = cache(async (q, max = 40) => {
  const data = await call("/search/byperson", { q, max, fulltext: "" });
  return (data.items || []).filter((e) => e && e.id);
});

// Episodes about a person or topic. Combines Apple's episode search, Podcast Index's
// person/topic search, and the latest episodes of shows named for the query
// (so "kara swisher" includes her own shows). Recent episodes get a nudge.
export const searchEpisodes = cache(async (q, max = 40) => {
  const [pi, apple, shows] = await Promise.all([
    call("/search/byperson", { q, max: Math.max(150, max), fulltext: "" }).catch(() => ({ items: [] })),
    appleEpisodes(q, 50),
    searchShows(q, 6).catch(() => []),
  ]);

  // Apple episodes → Podcast Index episodes (by show, then by the episode's guid).
  const showIds = [...new Set(apple.map((a) => a.itunesShowId))].slice(0, 15);
  const feedByItunes = new Map(
    await Promise.all(showIds.map(async (id) => [id, await getShowByItunesId(id).catch(() => null)]))
  );
  const fromApple = (
    await Promise.all(
      apple.slice(0, 30).map(async (a) => {
        const feed = feedByItunes.get(a.itunesShowId);
        if (!a.guid) return null;
        // Podcast Index doesn't have the show: lib/search.js finds the episode in our own tables, if
        // we've brought the show in from its feed.
        if (!feed) return { appleOnly: true, guid: a.guid, itunesShowId: a.itunesShowId, title: a.title, feedTitle: a.feedTitle, description: a.description, datePublished: a.date, appleRank: a.appleRank };
        const data = await call("/episodes/byguid", { guid: a.guid, feedid: feed.id }).catch(() => null);
        const e = data?.episode;
        return e && e.id ? { ...e, feedTitle: e.feedTitle || feed.title, feedImage: e.feedImage || feed.artwork || feed.image, appleRank: a.appleRank } : null;
      })
    )
  ).filter(Boolean);

  // Shows named for the query (exact name, or the phrase in the title/author): their latest episodes.
  const named = shows.filter((f) => f.id && !f.appleOnly && substantial(f)).filter((f) => exactTitle(q, f.title) || normText(`${f.title} ${f.author || ""}`).includes(normText(q))).slice(0, 2);
  const fromShows = (
    await Promise.all(named.map((f) => getEpisodes(f.id, 10).then((items) => items.map((e) => ({ ...e, feedTitle: e.feedTitle || f.title, feedImage: e.feedImage || f.artwork || f.image }))).catch(() => [])))
  ).flat();

  const seen = new Set();
  const key = (e) => (e.appleOnly ? `apple:${e.guid}` : e.id);
  const items = [...fromApple, ...(pi.items || []), ...fromShows].filter((e) => e && (e.id || e.appleOnly) && !seen.has(key(e)) && seen.add(key(e)));
  return rankEpisodes(q, items, max);
});

export const getShow = cache(async (id) => {
  const data = await call("/podcasts/byfeedid", { id });
  return data.feed && data.feed.id ? data.feed : null;
});

// Find a show by its Apple Podcasts id (used to match the Apple charts).
export const getShowByItunesId = cache(async (id) => {
  const data = await call("/podcasts/byitunesid", { id });
  return data.feed && data.feed.id ? data.feed : null;
});

// A show's newest episodes. `fresh` for show pages, which should list a new episode as soon as Podcast Index has it.
export const getEpisodes = cache(async (feedId, max = 30, fresh = false) => {
  const data = await call("/episodes/byfeedid", { id: feedId, max }, { fresh });
  return data.items || [];
});

/** Ask Podcast Index to re-read a show's feed now: we saw a newer episode in the feed than it lists (New episodes,
 *  lib/catalog.js). It answers straight away and picks the episode up within minutes. */
export async function pubNotify(feedId) {
  return call("/hub/pubnotify", { id: feedId }, { fresh: true });
}

export const getEpisode = cache(async (id) => {
  const data = await call("/episodes/byid", { id });
  return data.episode && data.episode.id ? data.episode : null;
});

export const norm = (s = "") =>
  s.toLowerCase().replace(/[’']/g, "'").replace(/[^a-z0-9' ]+/g, " ").replace(/\s+/g, " ").trim();

// Find a show by its name (used for Briefs and the sample friend feed).
export const findShow = cache(async (title) => {
  const feeds = (await searchShows(title)).filter((f) => f.id && !f.appleOnly);
  const target = norm(title);
  return (
    feeds.find((f) => norm(f.title) === target) ||
    feeds.find((f) => norm(f.title).includes(target)) ||
    feeds[0] ||
    null
  );
});

// Find a specific episode of a show by (part of) its title. `max`: how many of the newest episodes to look through
// (Podcast Index lists up to 1000). `oldest`: of several matches, take the earliest, so a classic finds the original
// rather than a later rerun ("Rewind", "Replay", "2025 update").
export const findEpisode = cache(async (feedId, title, max = 100, oldest = false) => {
  const items = await getEpisodes(feedId, max);
  const target = norm(title);
  const hits = items.filter((e) => norm(e.title).includes(target));
  if (!oldest) return hits[0] || null;
  return hits.reduce((a, b) => ((b.datePublished || 0) < (a.datePublished || 0) ? b : a), hits[0]) || null;
});

// Run a request and turn failures into something a page can show.
export async function safe(promise) {
  try {
    return { data: await promise, error: null };
  } catch (e) {
    return { data: null, error: e instanceof MissingKeysError ? "keys" : "down" };
  }
}

// The slim version of an episode that gets passed to the browser.
export function episodeCard(e, show) {
  return {
    id: e.id,
    title: e.title,
    feedId: e.feedId || show?.id,
    feedTitle: e.feedTitle || show?.title || "",
    image: e.image || e.feedImage || artOf(show),
    feedImage: e.feedImage || artOf(show),
    audio: e.enclosureUrl || "",
    duration: e.duration || 0,
    date: e.datePublished || 0,
    // Our short ids, when the episode or show came from our own tables (see lib/addresses.js).
    ...(e.ref ? { ref: e.ref } : {}),
    ...(e.showRef || show?.ref ? { showRef: e.showRef || show.ref } : {}),
  };
}

export function artOf(item) {
  return item?.artwork || item?.image || item?.feedImage || "";
}

export function plainText(html = "") {
  return html
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&rsquo;|&lsquo;/g, "'")
    .replace(/&[a-z]+;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}
