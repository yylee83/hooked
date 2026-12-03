// Our own shows and episodes (see docs/DATA_MODEL.md).
// Saving a log, Up next item, send, pin or brief creates a basic entry by itself (a database trigger).
// These functions upgrade an entry with full details from Podcast Index. They only touch entries we
// already have, and skip ones refreshed in the last 6 hours, so they can't be used to fill the
// tables with junk or to hammer Podcast Index. Server only: they need the service key.
import "server-only";
import { cache } from "react";
import { after } from "next/server";
import { unstable_cache } from "next/cache";
import { adminDb } from "@/lib/supabase/admin";
import { publicDb } from "@/lib/supabase/public";
import { episodeCard, getEpisode, getEpisodes, getShow, plainText, pubNotify, safe } from "@/lib/podcastindex";
import { notesToParagraphs } from "@/lib/notes";
import { readFeed, readFeedIndex } from "@/lib/feeds";
import { goneFromFeed } from "@/lib/feed-gone";
import { norm } from "@/lib/rank";
import { slugMatch } from "@/lib/slug";

export const FRESH_MS = 6 * 3600 * 1000;

const isFresh = (row) => row.source !== "legacy" && row.last_fetched_at && Date.now() - new Date(row.last_fetched_at).getTime() < FRESH_MS;
const text = (s, max) => (s ? String(s).slice(0, max) : null);
const int = (n) => (Number.isFinite(Number(n)) && Number(n) > 0 ? Math.round(Number(n)) : null);

// Save changes; if another show/episode already holds one of the "must be unique" outside ids
// (Podcast Index sometimes lists the same feed twice), save everything except those.
async function save(db, table, id, fields, uniqueKeys) {
  let { error } = await db.from(table).update(fields).eq("id", id);
  if (error?.code === "23505") {
    const rest = Object.fromEntries(Object.entries(fields).filter(([k]) => !uniqueKeys.includes(k)));
    ({ error } = await db.from(table).update(rest).eq("id", id));
  }
  return !error;
}

/** Upgrade one of our shows from Podcast Index. Returns the row, or null if we don't have it. */
export async function refreshShow(feedId, { db = adminDb(), force = false } = {}) {
  if (!db || !/^\d+$/.test(String(feedId))) return null;
  const { data: row } = await db.from("shows").select("*").eq("podcastindex_id", feedId).maybeSingle();
  if (!row || (!force && isFresh(row))) return row;

  const now = new Date().toISOString();
  const feed = await getShow(feedId).catch(() => undefined);
  if (!feed) {
    // undefined = Podcast Index didn't answer; null = it doesn't know this show.
    await db.from("shows").update({ last_fetched_at: now, failures: (row.failures || 0) + 1, fetch_error: feed === null ? "not in Podcast Index" : "Podcast Index didn't answer" }).eq("id", row.id);
    return row;
  }
  const fields = {
    title: text(feed.title, 300) || row.title,
    author: text(feed.author || feed.ownerName, 300),
    description: text(plainText(feed.description || ""), 4000),
    image_url: feed.artwork || feed.image || row.image_url,
    website_url: text(feed.link, 1000),
    language: text(feed.language, 20),
    categories: Object.values(feed.categories || {}).slice(0, 10),
    feed_url: text(feed.url, 2000),
    podcast_guid: text(feed.podcastGuid, 200),
    apple_id: int(feed.itunesId),
    source: "podcastindex",
    last_fetched_at: now,
    fetch_error: null,
    failures: 0,
    updated_at: now,
  };
  await save(db, "shows", row.id, fields, ["feed_url", "podcast_guid", "apple_id"]);
  return { ...row, ...fields };
}

// The show's own feed has the full notes (with links) and sometimes better details than Podcast Index.
// One download per show per run: `feeds` is shared across a batch, like the daily job.
async function fromFeed(db, showId, guid, feeds) {
  if (!guid) return null;
  const { data: show } = await db.from("shows").select("feed_url").eq("id", showId).maybeSingle();
  if (!show?.feed_url) return null;
  if (!feeds.has(show.feed_url)) feeds.set(show.feed_url, readFeed(show.feed_url));
  const feed = await feeds.get(show.feed_url);
  return feed?.episodes.find((e) => e.guid === guid) || null;
}

/** Upgrade one of our episodes (and its show) from Podcast Index, then from the show's own feed.
 *  Returns the row, or null if we don't have it. */
export async function refreshEpisode(episodeId, { db = adminDb(), force = false, feeds = new Map() } = {}) {
  if (!db || !/^\d+$/.test(String(episodeId))) return null;
  const { data: row } = await db.from("episodes").select("*").eq("podcastindex_id", episodeId).maybeSingle();
  if (!row || (!force && isFresh(row))) return row;

  const now = new Date().toISOString();
  const ep = await getEpisode(episodeId).catch(() => undefined);
  if (!ep) {
    await db.from("episodes").update({ last_fetched_at: now }).eq("id", row.id);
    return row;
  }
  if (ep.feedId) await refreshShow(ep.feedId, { db });

  const transcripts = Array.isArray(ep.transcripts) && ep.transcripts.length
    ? ep.transcripts.filter((t) => t?.url).map((t) => ({ url: t.url, type: t.type || "" }))
    : ep.transcriptUrl ? [{ url: ep.transcriptUrl, type: "" }] : [];
  const fields = {
    title: text(ep.title, 500) || row.title,
    guid: text(ep.guid, 500),
    published_at: ep.datePublished ? new Date(ep.datePublished * 1000).toISOString() : null,
    duration_seconds: int(ep.duration),
    image_url: ep.image || ep.feedImage || row.image_url,
    season: int(ep.season),
    episode_number: int(ep.episode),
    // Plain text with paragraph breaks. The feed's own HTML is never stored or shown.
    description_text: text(notesToParagraphs(ep.description || "").join("\n\n"), 20000),
    audio_url: text(ep.enclosureUrl, 2000) || row.audio_url,
    episode_url: text(ep.link, 2000),
    transcripts: transcripts.slice(0, 5),
    source: "podcastindex",
    last_fetched_at: now,
    updated_at: now,
  };
  // Full notes and anything Podcast Index left out, from the show's own feed.
  const item = await fromFeed(db, row.show_id, fields.guid, feeds).catch(() => null);
  if (item) {
    const notes = notesToParagraphs(item.notesHtml).join("\n\n");
    if (notes.length >= (fields.description_text || "").length * 0.8) fields.description_text = text(notes, 20000);
    fields.audio_url ||= text(item.audio, 2000);
    fields.duration_seconds ||= item.duration;
    fields.episode_url ||= text(item.link, 2000);
    if (!fields.transcripts.length && item.transcripts.length) fields.transcripts = item.transcripts.slice(0, 5);
    fields.source = "podcastindex"; // still matched through Podcast Index; "feed" is for shows it doesn't have
  }
  await save(db, "episodes", row.id, fields, ["guid"]);
  return { ...row, ...fields };
}

/** For the daily job: upgrade basic entries and refresh stale ones, oldest first. */
export async function refreshStale({ limit = 40 } = {}) {
  const db = adminDb();
  if (!db) return { skipped: "no service key" };
  const cutoff = new Date(Date.now() - FRESH_MS).toISOString();
  const stale = (table) =>
    db.from(table).select("podcastindex_id").not("podcastindex_id", "is", null).lt("failures", 5)
      .or(`source.eq.legacy,last_fetched_at.is.null,last_fetched_at.lt.${cutoff}`)
      .order("last_fetched_at", { ascending: true, nullsFirst: true }).limit(limit);
  const { data: eps } = await db.from("episodes").select("podcastindex_id").not("podcastindex_id", "is", null)
    .or(`source.eq.legacy,last_fetched_at.is.null,last_fetched_at.lt.${cutoff}`)
    .order("last_fetched_at", { ascending: true, nullsFirst: true }).limit(limit);
  const { data: shows } = await stale("shows");
  let episodes = 0, showsDone = 0;
  const feeds = new Map(); // each show's feed is downloaded once per run
  for (const e of eps || []) if (await refreshEpisode(e.podcastindex_id, { db, feeds })) episodes++;
  for (const s of shows || []) if (await refreshShow(s.podcastindex_id, { db })) showsDone++;
  // Shows that come from their own feed: re-read a few, to pick up new episodes.
  const { data: feedShows } = await db.from("shows").select("feed_url, apple_id").eq("source", "feed").lt("failures", 5)
    .or(`last_fetched_at.is.null,last_fetched_at.lt.${cutoff}`).order("last_fetched_at", { ascending: true, nullsFirst: true }).limit(5);
  let feedsDone = 0;
  for (const f of feedShows || []) if (await importFeedShow({ feedUrl: f.feed_url, appleId: f.apple_id }).catch(() => null)) feedsDone++;
  return { episodes, shows: showsDone, feeds: feedsDone };
}

// ---------- shows Podcast Index lacks (or has broken) ----------
// We read the show's own feed. The feed address always comes from Apple's listing, never from what
// someone typed, so nobody can point the server at an arbitrary address or fill the tables with junk.

const FEED_EPISODES = 300; // newest episodes saved per feed read

const sameTitle = (a, b) => {
  const x = norm(a), y = norm(b);
  return !!x && !!y && (x === y || (Math.min(x.length, y.length) > 12 && (x.includes(y) || y.includes(x))));
};

/** Our show for a feed Apple lists. Reads the feed (unless we read it in the last 6 hours), saves the
 *  show and its newest episodes, and returns our show id. Null if the feed can't be read. */
export async function importFeedShow({ feedUrl, appleId, force = false } = {}) {
  const db = adminDb();
  if (!db || !/^https?:\/\//i.test(feedUrl || "")) return null;
  const find = async (col, v) => (v ? (await db.from("shows").select("*").eq(col, v).maybeSingle()).data : null);
  let row = (await find("apple_id", int(appleId))) || (await find("feed_url", feedUrl));
  if (row && !force && row.source === "feed" && isFresh(row)) return row.id;

  const now = new Date().toISOString();
  const feed = await readFeed(feedUrl);
  if (!feed?.show) {
    if (row) await db.from("shows").update({ last_fetched_at: now, failures: (row.failures || 0) + 1, fetch_error: "feed unreadable" }).eq("id", row.id);
    return row?.id || null;
  }
  if (!row && feed.show.podcastGuid) row = await find("podcast_guid", feed.show.podcastGuid);

  const fields = {
    title: text(feed.show.title, 300) || row?.title || "Untitled show",
    author: text(feed.show.author, 300),
    description: text(notesToParagraphs(feed.show.description || "").join("\n\n"), 4000),
    image_url: feed.show.image || row?.image_url || null,
    website_url: text(feed.show.link, 1000),
    language: text(feed.show.language, 20),
    // Keep what we had (e.g. from Podcast Index) if the feed doesn't list any.
    categories: feed.show.categories.length ? feed.show.categories : row?.categories || [],
    feed_url: text(feedUrl, 2000),
    podcast_guid: text(feed.show.podcastGuid, 200),
    apple_id: int(appleId),
    last_fetched_at: now,
    fetch_error: null,
    failures: 0,
    updated_at: now,
  };
  let showId = row?.id;
  if (row) {
    // A show Podcast Index still serves keeps that as its source; otherwise it now comes from its feed.
    await save(db, "shows", row.id, { ...fields, source: row.source === "podcastindex" ? "podcastindex" : "feed" }, ["feed_url", "podcast_guid", "apple_id"]);
  } else {
    const { data, error } = await db.from("shows").insert({ ...fields, source: "feed" }).select("id").single();
    if (error) return (await find("feed_url", feedUrl))?.id || null; // someone saved it at the same moment
    showId = data.id;
  }

  // The newest episodes. Ones we already have (same id inside the feed) are left as they are.
  const rows = feed.episodes
    .filter((e) => e.guid && e.title)
    .slice(0, FEED_EPISODES)
    .map((e) => ({
      show_id: showId,
      guid: text(e.guid, 500),
      title: text(e.title, 500),
      published_at: e.published && !isNaN(e.published) ? e.published.toISOString() : null,
      duration_seconds: e.duration,
      image_url: e.image || fields.image_url,
      audio_url: text(e.audio, 2000),
      episode_url: text(e.link, 2000),
      season: e.season,
      episode_number: e.number,
      description_text: text(notesToParagraphs(e.notesHtml).join("\n\n"), 20000),
      transcripts: e.transcripts.slice(0, 5),
      source: "feed",
      last_fetched_at: now,
    }));
  for (let i = 0; i < rows.length; i += 100) {
    await db.from("episodes").upsert(rows.slice(i, i + 100), { onConflict: "show_id,guid", ignoreDuplicates: true });
  }
  return showId;
}

/** Our episode within one of our shows, matched by its id inside the feed, or else its title. */
export async function findShowEpisode(showId, { guid, title, slug } = {}) {
  const db = publicDb();
  if (!db || !REF.test(String(showId))) return null;
  if (guid) {
    const { data } = await db.from("episodes").select("id").eq("show_id", showId).eq("guid", guid).maybeSingle();
    if (data) return data.id;
  }
  if (!title && !slug) return null;
  const { data } = await db.from("episodes").select("id, title").eq("show_id", showId).order("published_at", { ascending: false, nullsFirst: false }).limit(2000);
  const rows = data || [];
  return (title && rows.find((e) => sameTitle(e.title, title))?.id) || rows.find((e) => slugMatch(e.title, slug))?.id || null;
}

const SPOTIFY_ID = /^[A-Za-z0-9]{10,40}$/;

/** A basic entry for a Spotify episode that has no public feed anywhere: title, show, cover and a
 *  Spotify link. It can be logged and reviewed, but not played here. Returns our episode id. */
export async function spotifyEpisode({ episodeId, showId, title, showTitle, image } = {}) {
  const db = adminDb();
  if (!db || !SPOTIFY_ID.test(episodeId || "") || !title) return null;
  const have = async (table, col, v) => (v ? (await db.from(table).select("id").eq(col, v).maybeSingle()).data?.id : null);
  const existing = await have("episodes", "spotify_id", episodeId);
  if (existing) return existing;

  const name = text(showTitle, 300) || "Unknown show";
  let show = SPOTIFY_ID.test(showId || "") ? await have("shows", "spotify_id", showId) : null;
  if (!show) {
    const { data } = await db.from("shows").select("id").eq("source", "spotify").eq("title", name).limit(1).maybeSingle();
    show = data?.id || null;
  }
  if (!show) {
    const { data } = await db.from("shows").insert({
      title: name, image_url: image || null, source: "spotify",
      spotify_id: SPOTIFY_ID.test(showId || "") ? showId : null,
      website_url: SPOTIFY_ID.test(showId || "") ? `https://open.spotify.com/show/${showId}` : null,
      last_fetched_at: new Date().toISOString(),
    }).select("id").single();
    show = data?.id || (await have("shows", "spotify_id", showId));
  }
  if (!show) return null;
  const { data, error } = await db.from("episodes").insert({
    show_id: show, title: text(title, 500), image_url: image || null, spotify_id: episodeId,
    episode_url: `https://open.spotify.com/episode/${episodeId}`, source: "spotify",
    last_fetched_at: new Date().toISOString(),
  }).select("id").single();
  return error ? await have("episodes", "spotify_id", episodeId) : data.id;
}

/** A Spotify show with no public feed: a basic entry so its page works. Returns our show id. */
export async function spotifyShow({ showId, title, image } = {}) {
  const db = adminDb();
  if (!db || !SPOTIFY_ID.test(showId || "") || !title) return null;
  const { data: have } = await db.from("shows").select("id").eq("spotify_id", showId).maybeSingle();
  if (have) return have.id;
  const { data } = await db.from("shows").insert({
    title: text(title, 300), image_url: image || null, source: "spotify", spotify_id: showId,
    website_url: `https://open.spotify.com/show/${showId}`, last_fetched_at: new Date().toISOString(),
  }).select("id").single();
  return data?.id || null;
}

/** A show's newest episodes from our own tables (for shows Podcast Index doesn't serve). */
export async function ownShowEpisodes(showId, limit = 30) {
  const db = publicDb();
  if (!db || !REF.test(String(showId))) return [];
  const { data } = await db.from("episodes").select("*, show:shows(*)").eq("show_id", showId)
    .order("published_at", { ascending: false, nullsFirst: false }).limit(limit);
  return (data || []).map(asPiEpisode);
}

/** Shows we saved from their own feeds or Spotify whose title matches, for search. */
export async function searchOwnShows(query, limit = 5) {
  const db = publicDb();
  const q = String(query || "").trim().replace(/[%_,()]/g, " ").slice(0, 80);
  if (!db || q.length < 2) return [];
  const { data } = await db.from("shows").select("*").in("source", ["feed", "spotify"]).ilike("title", `%${q}%`).limit(limit);
  return (data || []).map(asPiShow);
}

// ---------- reading for pages ----------
// Pages read our tables first. They fall back to Podcast Index when we don't have an entry yet (and
// then save it in the background), or when ours is only a basic one. If Podcast Index is down or has
// lost the entry, a basic entry is still better than a dead page.

const stale = (row) => !row.last_fetched_at || Date.now() - new Date(row.last_fetched_at).getTime() > FRESH_MS;
const unix = (iso) => (iso ? Math.floor(new Date(iso).getTime() / 1000) : 0);

// Our rows, in the same shape Podcast Index uses, so pages and components don't need to change.
function asPiShow(s) {
  if (!s) return null;
  return {
    id: s.podcastindex_id, title: s.title, author: s.author, description: s.description || "",
    image: s.image_url, artwork: s.image_url, link: s.website_url, categories: s.categories || [],
    url: s.feed_url, itunesId: s.apple_id, ref: s.id, source: s.source,
  };
}
function asPiEpisode(e) {
  return {
    id: e.podcastindex_id, title: e.title, feedId: e.show?.podcastindex_id, feedTitle: e.show?.title || "",
    image: e.image_url || e.show?.image_url || "", feedImage: e.show?.image_url || "",
    enclosureUrl: e.audio_url || "", duration: e.duration_seconds || 0, datePublished: unix(e.published_at),
    description: e.description_text || "", link: e.episode_url, transcripts: e.transcripts || [], ref: e.id,
    showRef: e.show?.id,
  };
}

// Our short ids: 8 characters from an alphabet without look-alikes (see new_ref() in the migrations).
export const REF = /^[a-z2-9]{8}$/;
const PI_ID = /^\d{1,15}$/;

// Create a basic entry for a Podcast Index episode (and its show) and return our id.
// Full details are filled in after the page is sent.
// A failed write says why in the logs (each step's own error), instead of only "no row" at the end.
const logFail = (what, id, error) => error && console.error(`[catalog] ${what} failed`, id, error.code || "", error.message);

async function createEpisodeRow(db, id, ep) {
  if (!db) return void console.warn("[catalog] can't save episodes: SUPABASE_SERVICE_ROLE_KEY isn't set");
  if (!ep?.feedId) return null;
  const { data: have } = await db.from("episodes").select("id").eq("podcastindex_id", id).maybeSingle();
  if (have) return have.id;
  const s1 = await db.from("shows").upsert(
    { podcastindex_id: ep.feedId, title: text(ep.feedTitle, 300) || "Untitled show", image_url: ep.feedImage || null, source: "legacy" },
    { onConflict: "podcastindex_id", ignoreDuplicates: true });
  logFail("show save", ep.feedId, s1.error);
  const { data: show, error: s2 } = await db.from("shows").select("id").eq("podcastindex_id", ep.feedId).maybeSingle();
  logFail("show read", ep.feedId, s2);
  if (!show) return null;
  // Saved from the show's own feed before Podcast Index listed it (New episodes, `feedNewest`): that entry becomes this
  // one, so the episode keeps one id and its logs stay together.
  if (ep.guid) {
    const { data: early } = await db.from("episodes").select("id").eq("show_id", show.id).eq("guid", ep.guid).is("podcastindex_id", null).maybeSingle();
    if (early) {
      const { error } = await db.from("episodes").update({ podcastindex_id: Number(id) }).eq("id", early.id);
      if (!error) return early.id;
    }
  }
  const e1 = await db.from("episodes").upsert(
    { podcastindex_id: Number(id), show_id: show.id, title: text(ep.title, 500) || "Untitled episode",
      image_url: ep.image || ep.feedImage || null, audio_url: ep.enclosureUrl || null, duration_seconds: int(ep.duration), source: "legacy" },
    { onConflict: "podcastindex_id", ignoreDuplicates: true });
  logFail("episode save", id, e1.error);
  // Not the same query as the check at the top: Next.js remembers identical requests within one page request, so
  // repeating it would return that first "not there yet" answer (this logged "episode not created" for saves that worked).
  const { data: row, error } = await db.from("episodes").select("id, source").eq("podcastindex_id", id).maybeSingle();
  if (!row) console.error("[catalog] episode not created", id, error?.message || "no row");
  return row?.id || null;
}

async function createShowRow(db, feedId, feed) {
  if (!db) return void console.warn("[catalog] can't save shows: SUPABASE_SERVICE_ROLE_KEY isn't set");
  if (!feed) return null;
  const s1 = await db.from("shows").upsert(
    { podcastindex_id: Number(feedId), title: text(feed.title, 300) || "Untitled show", image_url: feed.artwork || feed.image || null, source: "legacy" },
    { onConflict: "podcastindex_id", ignoreDuplicates: true });
  logFail("show save", feedId, s1.error);
  const { data: row, error } = await db.from("shows").select("id").eq("podcastindex_id", feedId).maybeSingle();
  logFail("show read", feedId, error);
  return row?.id || null;
}

/** Our short id for a Podcast Index episode number, creating a basic entry if we don't have one. */
export const episodeRefFor = cache(async (id) => {
  if (!PI_ID.test(String(id))) return null;
  const { data: row } = (await publicDb()?.from("episodes").select("id").eq("podcastindex_id", id).maybeSingle()) || {};
  if (row) return row.id;
  const ep = await getEpisode(id).catch(() => null);
  const ref = await createEpisodeRow(adminDb(), id, ep).catch((e) => (console.error("[catalog] creating episode", id, e?.message), null));
  if (ref) after(() => refreshEpisode(id, { force: true }).catch(() => {}));
  return ref;
});

/** Our short id for a Podcast Index show number, creating a basic entry if we don't have one. */
export const showRefFor = cache(async (feedId) => {
  if (!PI_ID.test(String(feedId))) return null;
  const { data: row } = (await publicDb()?.from("shows").select("id").eq("podcastindex_id", feedId).maybeSingle()) || {};
  if (row) return row.id;
  const feed = await getShow(feedId).catch(() => null);
  const ref = await createShowRow(adminDb(), feedId, feed).catch((e) => (console.error("[catalog] creating show", feedId, e?.message), null));
  if (ref) after(() => refreshShow(feedId, { force: true }).catch(() => {}));
  return ref;
});

// Our short ids for Podcast Index numbers we already have, one lookup per table (at most 200 of each).
// Only reads: anything we don't have yet keeps its number, which redirects (and creates the entry) when opened.
async function refMaps(episodeIds = [], feedIds = []) {
  const uniq = (xs) => [...new Set(xs.filter((x) => PI_ID.test(String(x))).map(Number))].slice(0, 200);
  const eps = uniq(episodeIds);
  const feeds = uniq(feedIds);
  const db = publicDb();
  const none = { data: [] };
  if (!db || (!eps.length && !feeds.length)) return { episodes: new Map(), shows: new Map() };
  const [e, s] = await Promise.all([
    eps.length ? db.from("episodes").select("id, podcastindex_id").in("podcastindex_id", eps) : none,
    feeds.length ? db.from("shows").select("id, podcastindex_id").in("podcastindex_id", feeds) : none,
  ]).catch(() => [none, none]);
  const toMap = (rows) => new Map((rows || []).map((r) => [String(r.podcastindex_id), r.id]));
  return { episodes: toMap(e.data), shows: toMap(s.data) };
}

/** Episode cards from Podcast Index, with our short ids added as `ref` and `showRef` where we have them. */
export async function withRefs(cards) {
  const list = (cards || []).filter(Boolean);
  const m = await refMaps(list.filter((c) => !c.ref).map((c) => c.id), list.filter((c) => !c.showRef).map((c) => c.feedId));
  return list.map((c) => ({
    ...c,
    ...(!c.ref && m.episodes.has(String(c.id)) ? { ref: m.episodes.get(String(c.id)) } : {}),
    ...(!c.showRef && m.shows.has(String(c.feedId)) ? { showRef: m.shows.get(String(c.feedId)) } : {}),
  }));
}

/** Shows (anything with a Podcast Index number under `key`), with our short id added as `showRef`. */
export async function withShowRefs(items, key = "feedId") {
  const list = (items || []).filter(Boolean);
  const m = await refMaps([], list.filter((x) => !x.showRef).map((x) => x[key]));
  return list.map((x) => (!x.showRef && m.shows.has(String(x[key])) ? { ...x, showRef: m.shows.get(String(x[key])) } : x));
}

/** An episode for its page, by our short id or a Podcast Index number: { data: { episode, show }, error, from }.
 *  Same shapes as Podcast Index (with `ref` added). */
export const loadEpisode = cache(async (key) => {
  const byRef = REF.test(String(key));
  if (!byRef && !PI_ID.test(String(key))) return { data: null, error: null };
  const db = publicDb();
  const { data: row } = db
    ? await db.from("episodes").select("*, show:shows(*)").eq(byRef ? "id" : "podcastindex_id", key).maybeSingle()
    : { data: null };
  if (byRef && !row) return { data: null, error: null };
  const id = byRef ? row.podcastindex_id : key;
  if (row && (row.source !== "legacy" || !id)) {
    // An episode saved from the show's own feed has only the basics until Podcast Index fills it in: as soon as
    // Podcast Index lists it, fetch the show notes rather than waiting the usual 6 hours.
    const bare = row.source === "feed" && !row.description_text;
    if (id && (stale(row) || bare)) after(() => refreshEpisode(id, { force: bare }).catch(() => {}));
    return { data: { episode: asPiEpisode(row), show: asPiShow(row.show) }, error: null, from: "hooked" };
  }
  const ep = await safe(getEpisode(id));
  if (ep.data) {
    if (row) after(() => refreshEpisode(id, { force: true }).catch(() => {}));
    else after(() => createEpisodeRow(adminDb(), id, ep.data).then((r) => r && refreshEpisode(id, { force: true })).catch(() => {}));
    const { data: show } = await safe(getShow(ep.data.feedId));
    return { data: { episode: { ...ep.data, ref: row?.id, showRef: row?.show?.id }, show: show && { ...show, ref: row?.show?.id } }, error: null, from: "podcastindex" };
  }
  if (row) return { data: { episode: asPiEpisode(row), show: asPiShow(row.show) }, error: null, from: "basic" };
  return { data: null, error: ep.error };
});

/** A show for its page, by our short id or a Podcast Index number: { data, error, from }. */
export const loadShow = cache(async (key) => {
  const byRef = REF.test(String(key));
  if (!byRef && !PI_ID.test(String(key))) return { data: null, error: null };
  const db = publicDb();
  const { data: row } = db ? await db.from("shows").select("*").eq(byRef ? "id" : "podcastindex_id", key).maybeSingle() : { data: null };
  if (byRef && !row) return { data: null, error: null };
  const feedId = byRef ? row.podcastindex_id : key;
  if (row && (row.source !== "legacy" || !feedId)) {
    if (stale(row)) {
      if (row.source === "feed") after(() => importFeedShow({ feedUrl: row.feed_url, appleId: row.apple_id }).catch(() => {}));
      else if (feedId) after(() => refreshShow(feedId).catch(() => {}));
    }
    return { data: asPiShow(row), error: null, from: "hooked" };
  }
  const show = await safe(getShow(feedId));
  if (show.data) {
    if (row) after(() => refreshShow(feedId, { force: true }).catch(() => {}));
    else after(() => createShowRow(adminDb(), feedId, show.data).then((r) => r && refreshShow(feedId, { force: true })).catch(() => {}));
    return { data: { ...show.data, ref: row?.id }, error: null, from: "podcastindex" };
  }
  if (row) return { data: asPiShow(row), error: null, from: "basic" };
  return { data: null, error: show.error };
});

// ---------- newest episodes of shows (For you, "New episodes from your hooked shows") ----------
const PI_NUM = /^\d{1,15}$/;

/** Our show rows for a list of ids (ours or Podcast Index numbers), as a Map keyed by both. */
export async function showRowsFor(list) {
  const db = publicDb();
  const refs = list.filter((x) => REF.test(x));
  const nums = list.filter((x) => PI_NUM.test(x));
  const cols = "id, podcastindex_id, source, title, image_url, feed_url";
  const [a, b] = db
    ? await Promise.all([
        refs.length ? db.from("shows").select(cols).in("id", refs) : { data: [] },
        nums.length ? db.from("shows").select(cols).in("podcastindex_id", nums) : { data: [] },
      ])
    : [{ data: [] }, { data: [] }];
  const map = new Map();
  for (const r of [...(a.data || []), ...(b.data || [])]) {
    map.set(r.id, r);
    if (r.podcastindex_id) map.set(String(r.podcastindex_id), r);
  }
  return map;
}

/** The newest episodes of one show, as cards: from Podcast Index when it serves the show, otherwise (or if it doesn't
 *  answer) the episodes we saved from the show's own feed. `row` is our show (or undefined), `piId` its Podcast Index
 *  number. Podcast Index's episode list leaves out the show's name, so we pass in the one we know (`known`).
 *  `fresh` skips the 15-minute cache, for lists that must show a new episode right away. */
export async function newestOfShow(row, piId, max, { known = {}, fresh = false } = {}) {
  if (piId) {
    const { data } = await safe(getEpisodes(piId, max, fresh));
    const show = { id: piId, title: row?.title || known.title, image: row?.image_url || known.image, ...(row ? { ref: row.id } : {}) };
    if (data?.length) return earlyRefs(row, data, await withRefs(data.map((e) => episodeCard(e, show))));
  }
  if (!row || row.source === "spotify") return [];
  return (await ownShowEpisodes(row.id, max)).map((e) => episodeCard(e));
}

const EARLY_WAIT = 2500; // ms a show page waits for the show's feed before showing Podcast Index's list alone

/** Show pages (Erin, 2026-12-01): episodes in the show's own feed that Podcast Index doesn't list yet, newest first,
 *  as cards, using the same feed read as New episodes (below). `show` is the page's show (`ref` ours, `id` Podcast
 *  Index's), `cards` Podcast Index's newest. A slow or unreadable feed gives [] rather than holding up the page. */
export async function earlyShowEpisodes(show, cards, max = 3) {
  if (!show?.ref || !show.id || !cards.length) return [];
  const row = (await showRowsFor([show.ref])).get(show.ref);
  if (!row) return [];
  let timer;
  const late = new Promise((done) => {
    timer = setTimeout(() => done([]), EARLY_WAIT);
  });
  try {
    return await Promise.race([feedNewest(row, show.id, cards, max).catch(() => []), late]);
  } finally {
    clearTimeout(timer);
  }
}

// ---------- new episodes before Podcast Index lists them ----------
// Podcast Index reads each feed on its own schedule, sometimes hours after an episode comes out (Erin, 2026-11-19:
// The Economist and Critics at Large were on Apple but not on Home). New episodes also reads the top of each hooked
// show's own feed (kept 10 minutes), saves anything newer than Podcast Index lists as one of our episodes (so it can be
// played, logged and queued), and asks Podcast Index to re-read that feed. When Podcast Index lists it, its number is
// joined to the same entry by the episode's id inside the feed (`createEpisodeRow`, `earlyRefs`), so it stays one episode.

const FEED_TOP_FOR = 600; // seconds a feed's top is kept
const NOTIFY_EVERY = 30 * 60_000; // ask Podcast Index about one feed at most this often (per server)
const notified = new Map();

// A feed episode's show notes as plain text with paragraph breaks (the feed's HTML is never stored or shown).
const notesOf = (e) => text(notesToParagraphs(e.notesHtml || "").join("\n\n"), 20000);

// One read of a feed serves both: its newest episodes (New episodes, show pages) and the list of everything in it
// (show pages, for "No longer free").
const feedIndex = (url) => unstable_cache(() => readFeedIndex(url), ["feed-index", url], { revalidate: FEED_TOP_FOR })();
const feedTop = (url) => feedIndex(url).then((x) => x?.top ?? null);

/** Show pages (Erin, 2026-12-02): which of Podcast Index's episodes (`raws`) have left the show's own free feed, like
 *  Hysterical's episodes that moved to Audible. A Set of Podcast Index ids; empty when the feed can't be read in time,
 *  is only partly read, or doesn't match (lib/feed-gone.js). Uses the same cached read as `earlyShowEpisodes`. */
export async function showFeedGone(show, raws) {
  if (!show?.id || show.source === "spotify" || !raws?.length) return new Set();
  const url = show.url || (await showRowsFor([show.ref]).catch(() => new Map())).get(show.ref)?.feed_url;
  if (!url) return new Set();
  let timer;
  const late = new Promise((done) => { timer = setTimeout(() => done(null), EARLY_WAIT); });
  try {
    const index = await Promise.race([feedIndex(url).catch(() => null), late]);
    return goneFromFeed(raws, index);
  } finally {
    clearTimeout(timer);
  }
}

/** Our episodes whose audio was found missing or locked (episodes.unavailable_at, set by /api/episode/check-audio). */
export async function unavailableRefs(refs) {
  const db = publicDb();
  const ids = [...new Set((refs || []).filter(Boolean))];
  if (!db || !ids.length) return new Set();
  const { data, error } = await db.from("episodes").select("id").in("id", ids).not("unavailable_at", "is", null);
  return error ? new Set() : new Set((data || []).map((r) => r.id));
}

/** Podcast Index cards still without our id that match an episode we saved from the feed first: give them its id, and
 *  join Podcast Index's number to it in the background. `data` is Podcast Index's raw list (it has each `guid`). */
async function earlyRefs(row, data, cards) {
  const db = publicDb();
  const missing = cards.map((c, i) => (!c.ref && data[i]?.guid ? [c, String(data[i].guid)] : null)).filter(Boolean);
  if (!db || !row?.id || !missing.length) return cards;
  const { data: early } = await db.from("episodes").select("id, guid").eq("show_id", row.id).is("podcastindex_id", null)
    .in("guid", missing.map(([, g]) => g.slice(0, 500)));
  if (!early?.length) return cards;
  const byGuid = new Map(early.map((e) => [e.guid, e.id]));
  const join = [];
  for (const [c, g] of missing) {
    const ref = byGuid.get(g.slice(0, 500));
    if (ref) {
      c.ref = ref;
      join.push([ref, c.id]);
    }
  }
  const admin = adminDb();
  if (admin && join.length) {
    after(() => Promise.all(join.map(([ref, id]) => admin.from("episodes").update({ podcastindex_id: Number(id) }).eq("id", ref).is("podcastindex_id", null)
      .then(() => refreshEpisode(id, { force: true })))).catch(() => {}));
  }
  return cards;
}

/** Episodes at the top of a show's own feed that are newer than Podcast Index's list (`cards`, from newestOfShow), as
 *  cards with our ids. `row` is our show (with feed_url), `piId` its Podcast Index number. [] when there's nothing newer,
 *  or the feed can't be read in time. */
export async function feedNewest(row, piId, cards, max) {
  if (!row?.id || row.source === "spotify") return [];
  const url = row.feed_url || (piId ? (await getShow(piId).catch(() => null))?.url : null);
  if (!url) return [];
  const items = await feedTop(url).catch(() => null);
  if (!items?.length) return [];
  const newest = Math.max(0, ...cards.map((c) => c.date || 0));
  const audio = new Set(cards.map((c) => c.audio).filter(Boolean));
  const titles = new Set(cards.map((c) => norm(c.title)).filter(Boolean));
  const fresh = items.filter((e) => e.date > newest && !audio.has(e.audio) && !titles.has(norm(e.title))).slice(0, max);
  if (!fresh.length) return [];

  if (piId && Date.now() - (notified.get(piId) || 0) > NOTIFY_EVERY) {
    notified.set(piId, Date.now());
    after(() => pubNotify(piId).catch(() => {}));
  }

  const db = adminDb();
  if (!db) return [];
  const now = new Date().toISOString();
  await db.from("episodes").upsert(
    fresh.map((e) => ({
      show_id: row.id,
      guid: text(e.guid, 500),
      title: text(e.title, 500),
      published_at: new Date(e.date * 1000).toISOString(),
      duration_seconds: int(e.duration),
      image_url: e.image || row.image_url || null,
      audio_url: text(e.audio, 2000),
      description_text: notesOf(e),
      episode_url: text(e.link, 2000),
      source: "feed",
      last_fetched_at: now,
    })),
    { onConflict: "show_id,guid", ignoreDuplicates: true }
  );
  // Saved before we kept show notes (before 2026-11-22): fill them in now.
  const notes = fresh.filter((e) => notesOf(e));
  if (notes.length) {
    await Promise.all(notes.map((e) =>
      db.from("episodes").update({ description_text: notesOf(e) }).eq("show_id", row.id).eq("guid", text(e.guid, 500)).is("description_text", null)
    )).catch(() => {});
  }
  const { data: saved } = await db.from("episodes").select("id, guid").eq("show_id", row.id).in("guid", fresh.map((e) => text(e.guid, 500)));
  const ids = new Map((saved || []).map((r) => [r.guid, r.id]));
  return fresh
    .map((e) => {
      const ref = ids.get(text(e.guid, 500));
      if (!ref) return null;
      const art = row.image_url || "";
      return { title: e.title, feedTitle: row.title || "", image: e.image || art, feedImage: art, audio: e.audio, duration: e.duration || 0, date: e.date, ref, showRef: row.id, ...(piId ? { feedId: Number(piId) } : {}) };
    })
    .filter(Boolean);
}
