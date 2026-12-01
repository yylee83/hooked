// Turns a topic into brief-ready episodes, with clips where a published transcript allows it.
import "server-only";
import { unstable_cache } from "next/cache";
import { briefSeconds } from "./clips";
import { briefs, getBrief } from "./briefs";
import { artOf, findEpisode, norm, findShow, getEpisode, getEpisodes, plainText, safe, searchEpisodes, searchShows } from "./podcastindex";
import { placeAppleShows } from "./search";
import { fetchCues, findClips, pickTranscript } from "./transcripts";
import { REF, loadEpisode, loadShow, ownShowEpisodes, withRefs, withShowRefs } from "./catalog";

export const SPOTIFY_ONLY = "This episode is only on Spotify, so it can't play in a brief.";

// One brief item. episodeRef/showRef are our ids; episodeId/feedId are Podcast Index numbers, when it has them.
function toItem(ep) {
  return {
    ...(ep.ref ? { episodeRef: ep.ref } : {}),
    ...(ep.showRef ? { showRef: ep.showRef } : {}),
    ...(ep.id != null ? { episodeId: ep.id } : {}),
    ...(ep.feedId != null ? { feedId: ep.feedId } : {}),
    show: ep.feedTitle || "",
    episode: ep.title,
    image: ep.image || ep.feedImage || "",
    audio: ep.enclosureUrl || "",
    duration: ep.duration || 0,
    date: ep.datePublished || 0,
    // For the builder's preview of an episode (YY, 2026-12-01); never saved with the list (savedItem picks its fields).
    ...(ep.description ? { about: plainText(ep.description).slice(0, 700) } : {}),
  };
}

// Add clips to one episode, if it publishes a transcript with timestamps.
async function withClips(item, full, topic) {
  const t = pickTranscript(full);
  if (!t) return { ...item, transcript: "none", clips: null };
  if (t.kind !== "timed") return { ...item, transcript: "text", clips: null };
  const cues = await fetchCues(t);
  if (!cues) return { ...item, transcript: "unreadable", clips: null };
  const clips = findClips(cues, topic, item.duration);
  return { ...item, transcript: "timed", clips };
}

// For the brief builder: episodes that mention the topic.
export async function draftCandidates(topic, mode) {
  const found = await withRefs((await searchEpisodes(topic, 40)).filter((e) => !e.appleOnly)); // adds our ids where we have the episode
  const recent = found.slice(0, 24);
  if (mode !== "clips") return recent.map((e) => ({ ...toItem(e), transcript: null, clips: null }));

  // Look up each episode's transcript details, then read up to 14 timed transcripts.
  const full = await Promise.all(recent.map(async (e) => (await safe(getEpisode(e.id))).data || e));
  let reads = 0;
  const out = await Promise.all(
    full.map((e) => {
      const item = toItem(e);
      const t = pickTranscript(e);
      if (t?.kind === "timed" && reads < 14) {
        reads++;
        return withClips(item, e, topic);
      }
      return { ...item, transcript: t ? (t.kind === "timed" ? "skipped" : "text") : "none", clips: null };
    })
  );
  // Episodes with matching clips first (most mentions first), then the rest.
  const score = (x) => (x.clips?.length ? 1000 + x.clips.reduce((s, c) => s + c.mentions, 0) : 0);
  return out.sort((a, b) => score(b) - score(a) || b.date - a.date);
}

// For the brief builder: shows whose name matches the search, so you can pick from a show you already know
// ("Greeking Out") instead of only episodes that mention a topic. Shows only Apple knows, not brought in yet, are left out.
export async function draftShows(q, max = 4) {
  const found = await safe(searchShows(q, 6)); // same question as searchEpisodes asks, so it is answered once
  const placed = await withShowRefs(await placeAppleShows(found.data || []), "id");
  return placed
    .filter((s) => s.showRef || (s.id && !s.appleOnly))
    .slice(0, max)
    .map((s) => ({ key: s.showRef || String(s.id), showRef: s.showRef, feedId: s.appleOnly ? undefined : s.id, title: s.title, author: s.author || "", image: artOf(s) }));
}

// For the brief builder: a show's newest episodes to pick from. `key` is our show id or a Podcast Index number.
export async function showCandidates(key, max = 30) {
  const { data: show } = await loadShow(key);
  if (!show) return { error: "We couldn't load that show." };
  const feedId = show.id;
  let eps = feedId ? (await safe(getEpisodes(feedId, max))).data || [] : [];
  if (!eps.length && (show.ref || REF.test(String(key)))) eps = await ownShowEpisodes(show.ref || key, max);
  const withIds = await withRefs(eps.map((e) => ({ ...e, feedTitle: e.feedTitle || show.title, feedImage: e.feedImage || show.image || show.artwork })));
  const items = withIds.filter((e) => e.enclosureUrl).map((e) => ({ ...toItem(e), transcript: null, clips: null }));
  if (!items.length) return { error: show.source === "spotify" ? "This show is only on Spotify, so its episodes can't play in a list." : "We couldn't find episodes for that show." };
  return { show: { key: show.ref || String(feedId), showRef: show.ref, feedId: feedId || undefined, title: show.title, author: show.author || "", image: show.image || show.artwork || "" }, items };
}

// List pages: each whole show in a list, with its newest episode (what Play all plays for it). Cached like any
// Podcast Index answer, so a busy list page asks once in a while.
export async function withNewest(items = []) {
  return Promise.all(
    items.map(async (it) => {
      if (it.kind !== "show") return it;
      let eps = it.feedId ? (await safe(getEpisodes(it.feedId, 3))).data || [] : [];
      if (!eps.length && it.showRef) eps = await ownShowEpisodes(it.showRef, 1);
      const e = (await withRefs(eps)).find((x) => x.enclosureUrl);
      return e ? { ...it, newest: { ...toItem({ ...e, feedTitle: e.feedTitle || it.show, feedImage: e.feedImage || it.image }), showRef: it.showRef } } : it;
    })
  );
}

// One episode for a brief (e.g. added by pasting a link), with clips if the topic comes up.
// `key` is our episode id or a Podcast Index number. Returns { item } or { error }.
export async function briefItem(key, topic, mode) {
  const { data } = await loadEpisode(key);
  const e = data?.episode;
  if (!e) return { error: "We couldn't load that episode." };
  if (!e.enclosureUrl) return { error: data.show?.source === "spotify" ? SPOTIFY_ONLY : "We don't have audio for that episode, so it can't play in a brief." };
  const item = toItem({ ...e, feedTitle: e.feedTitle || data.show?.title || "", feedImage: e.feedImage || data.show?.image || "" });
  if (mode !== "clips" || !topic) return { item: { ...item, transcript: null, clips: null } };
  return { item: await withClips(item, e, topic) };
}

// For the hand-made briefs in lib/briefs.js: find each episode, and cut clips if possible. They're mostly classics, so
// look through a show's whole list (up to 1000 episodes) and take the original over later reruns.
export async function resolveCuratedItems(brief) {
  return Promise.all(
    brief.items.map(async (it) => {
      const { data: show } = await safe(findShow(it.show));
      const { data: ep } = show ? await safe(findEpisode(show.id, it.episode, 1000, true)) : { data: null };
      if (!ep) return { ...it, feedId: show?.id, image: artOf(show), clips: null, found: false };
      const { data: full } = await safe(getEpisode(ep.id));
      const base = { ...toItem({ ...ep, feedTitle: ep.feedTitle || show.title, feedImage: ep.feedImage || artOf(show) }), show: it.show }; // the episode's own full title
      const withTopic = brief.topic ? await withClips(base, full || ep, brief.topic) : { ...base, clips: null };
      return { ...it, ...withTopic, found: true };
    })
  );
}

// A built-in brief's card details, worked out like its page does (only the episodes we found; "just the parts"
// counts only the clips). Reading transcripts is slow, so this is kept for 6 hours.
export const curatedSummary = unstable_cache(
  async (slug) => {
    const brief = getBrief(slug);
    if (!brief) return null;
    const items = await resolveCuratedItems(brief);
    const usable = items.filter((it) => it.found !== false);
    // Nothing found (e.g. Podcast Index didn't answer): don't keep that for 6 hours; the next visit tries again.
    if (!usable.length) throw new Error(`No episodes found for brief ${slug}`);
    return {
      shows: usable.length,
      seconds: Math.round(briefSeconds(usable, brief.mode || "clips")),
      covers: items.map((it) => it.image).filter(Boolean).slice(0, 6), // spares, in case a cover fails to load
    };
  },
  ["curated-brief-summary"],
  { revalidate: 21600 }
);

// Which built-in brief items found which episode (Podcast Index numbers). Finding them is slow, so kept 6 hours.
const featuredIndex = unstable_cache(
  async () => {
    const out = [];
    for (const b of briefs) {
      const found = await resolveCuratedItems(b); // same order as b.items; `episode` there becomes the full title
      found.forEach((it, i) => {
        if (it.found !== false && it.episodeId != null) out.push({ slug: b.slug, episode: b.items[i].episode, episodeId: String(it.episodeId) });
      });
    }
    if (!out.length) throw new Error("No featured brief episodes found"); // don't keep a failed lookup
    return out;
  },
  ["featured-brief-index"],
  { revalidate: 21600 }
);

// The built-in briefs an episode is in, with what each says about it. For the bottom of episode pages.
// A quick look at the title first, so most pages never wait on the lookup.
export async function featuredBriefsFor(card) {
  if (card?.id == null) return [];
  const title = norm(card.title || "");
  const maybe = briefs.flatMap((b) => b.items.filter((it) => title.includes(norm(it.episode))).map((it) => ({ b, it })));
  if (!maybe.length) return [];
  let index;
  try {
    index = await featuredIndex();
  } catch {
    return [];
  }
  const id = String(card.id);
  return maybe
    .filter(({ b, it }) => index.some((x) => x.slug === b.slug && x.episode === it.episode && x.episodeId === id))
    .map(({ b, it }) => ({ key: b.slug, href: `/lists/${b.slug}`, title: b.title, color: b.color, note: it.caption || it.angle || "" }));
}
