// A show's "Talk" (YY, 2026-12-03, first for The Official Gilded Age Podcast): every review of the show's episodes, with
// the replies under it, gathered in one feed on the show page. Each review keeps its episode, which links back to that
// episode's page, so the conversation still lives there. The episode list only shows how many comments each episode has
// (no text: it could give the episode away). Pure functions here; the reads are `showTalk` in lib/supabase/public.js.
// Test: node scripts/check-show-talk.mjs
import { reviewScore } from "./review-score.js";

const key = (userId, ref) => `${userId}|${ref}`;
const time = (iso) => (iso ? new Date(iso).getTime() : 0);

/**
 * How many comments each episode has: its written reviews plus every reply on them.
 * `logs`: [{ user_id, episode_ref, hook }] (only ones with words count); `comments`: [{ episode_ref }].
 * Returns { [episodeRef]: { reviews, replies, total } } and the show's total.
 */
export function talkCounts(logs = [], comments = []) {
  const by = {};
  const at = (ref) => (by[ref] ||= { reviews: 0, replies: 0, total: 0 });
  for (const l of logs) if (l?.episode_ref && l.hook?.trim()) at(l.episode_ref).reviews++;
  for (const c of comments) if (c?.episode_ref) at(c.episode_ref).replies++;
  let total = 0;
  for (const n of Object.values(by)) total += n.total = n.reviews + n.replies;
  return { byEpisode: by, total };
}

/**
 * The feed: one item per written review, with its episode, reply count, thumbs up and the newest reply.
 * `comments` and `reactions` carry log_user_id + episode_ref (which review they're under).
 * Sorted "top" (most useful, like episode pages, newer ones a little higher) or "latest" (newest activity: the review
 * or its latest reply).
 */
export function talkFeed({ logs = [], comments = [], reactions = [] } = {}, sort = "top") {
  const replies = new Map();
  for (const c of comments) {
    const k = key(c.log_user_id, c.episode_ref);
    if (!replies.has(k)) replies.set(k, []);
    replies.get(k).push(c);
  }
  const reacts = new Map();
  for (const r of reactions) {
    const k = key(r.log_user_id, r.episode_ref);
    if (!reacts.has(k)) reacts.set(k, []);
    reacts.get(k).push(r);
  }
  const items = logs
    .filter((l) => l?.hook?.trim() && l.episode_ref && l.who?.handle)
    .map((l) => {
      const k = key(l.user_id, l.episode_ref);
      const rs = (replies.get(k) || []).slice().sort((a, b) => time(b.created_at) - time(a.created_at));
      const re = reacts.get(k) || [];
      const thumbs = re.filter((r) => ["agree", "same", "ooh", "great"].includes(r.kind)).length;
      const newest = rs.find((c) => c.author?.handle) || null;
      return {
        id: k,
        userId: l.user_id,
        who: { id: l.user_id, handle: l.who.handle, display_name: l.who.display_name || null },
        at: l.logged_at || null,
        hook: l.hook.trim(),
        episode: { ref: l.episode_ref, title: l.episode?.title || "", date: l.episode?.published_at || null },
        replies: rs.length,
        thumbs,
        reply: newest ? { authorId: newest.author_id, handle: newest.author.handle, body: newest.body || "" } : null,
        active: Math.max(time(l.logged_at), time(rs[0]?.created_at)),
        score: reviewScore({ reactions: re, comments: rs, hook: l.hook }),
      };
    });
  return sortTalk(items, sort);
}

const DAY = 86400000;
/** "top": usefulness, halving every 2 weeks of age so last week's talk beats last season's; "latest": newest activity. */
export function sortTalk(items, sort = "top", now = Date.now()) {
  const fresh = (t) => Math.pow(0.5, Math.max(0, now - t) / (14 * DAY));
  const list = items.slice();
  if (sort === "latest") list.sort((a, b) => b.active - a.active);
  else list.sort((a, b) => (1 + b.score) * fresh(b.active) - (1 + a.score) * fresh(a.active) || b.active - a.active);
  return list;
}

/**
 * The Fan Talk card on episode pages (YY, 2026-12-04): counts only, never the words (they could give an episode away).
 * Same reads as the Talk tab (`showTalk`): `total` matches the tab's pink number; `episodes` is how many episodes have
 * a comment; `fans` is how many different people wrote a review or a reply.
 */
export function talkSummary(logs = [], comments = []) {
  const { byEpisode, total } = talkCounts(logs, comments);
  const fans = new Set();
  for (const l of logs) if (l?.episode_ref && l.hook?.trim() && l.user_id) fans.add(l.user_id);
  for (const c of comments) if (c?.episode_ref && c.author_id) fans.add(c.author_id);
  return { total, episodes: Object.values(byEpisode).filter((n) => n.total > 0).length, fans: fans.size };
}

/** "1 comment", "12 comments". */
export const commentsLabel = (n) => (n === 1 ? "1 comment" : `${n} comments`);

// A test for now (YY, 2026-12-03: "ONLY on the Gilded Age Podcast and the official Pitt podcast, don't want to
// overwhelm"): Talk and the comment counts show only on these shows. Matched by Apple Podcasts id (the same on the live
// and test databases), or the exact show name when we don't know its Apple id (a Spotify-only entry).
const TALK_SHOWS = [
  { apple: 1605253822, title: "the official gilded age podcast" },
  { apple: 1864935801, title: "the pitt podcast" },
];
const plainTitle = (t) => String(t || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
/** Does this show (Podcast Index shape: `itunesId`, `title`) get the Talk tab? */
export function talkOn(show) {
  if (!show) return false;
  const apple = Number(show.itunesId || show.apple_id || 0);
  const title = plainTitle(show.title);
  return TALK_SHOWS.some((t) => (apple ? apple === t.apple : title === t.title));
}

// Home's "Trending on Hooked" row always starts with this show's newest episode, carrying the Fan Talk pill (YY,
// 2026-12-03): The Official Gilded Age Podcast. /api/featured-talk finds the episode.
export const FEATURED_TALK_APPLE = 1605253822;
