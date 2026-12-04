// Checks a show's Talk feed and the comment counts on its episode list (lib/show-talk.js, YY 2026-12-03).
// Run: node scripts/check-show-talk.mjs
import assert from "node:assert/strict";
import { commentsLabel, sortTalk, talkCounts, talkFeed, talkSummary } from "../lib/show-talk.js";

const now = Date.now();
const ago = (days) => new Date(now - days * 86400000).toISOString();
const log = (user, ref, hook, days, title = `Ep ${ref}`) => ({
  user_id: user,
  episode_ref: ref,
  hook,
  logged_at: ago(days),
  who: { handle: user, display_name: null },
  episode: { title, published_at: ago(days + 1) },
});

// Counts: written reviews plus replies; a rating with no words isn't a comment.
const logs = [log("ana", "ep111111", "So good", 1), log("bo", "ep111111", "", 1), log("cy", "ep222222", "Meh", 3)];
const comments = [
  { log_user_id: "ana", episode_ref: "ep111111", author_id: "cy", body: "Agreed", created_at: ago(0.5), author: { handle: "cy" } },
  { log_user_id: "ana", episode_ref: "ep111111", author_id: "bo", body: "Same", created_at: ago(0.2), author: { handle: "bo" } },
  { log_user_id: "bo", episode_ref: "ep111111", author_id: "ana", body: "Why no words?", created_at: ago(0.1), author: { handle: "ana" } },
];
const counts = talkCounts(logs, comments);
assert.deepEqual(counts.byEpisode.ep111111, { reviews: 1, replies: 3, total: 4 });
assert.deepEqual(counts.byEpisode.ep222222, { reviews: 1, replies: 0, total: 1 });
assert.equal(counts.total, 5);
// The episode page's Fan Talk card: 5 comments on 2 episodes by 3 people (bo's wordless rating doesn't count, but bo replied).
assert.deepEqual(talkSummary(logs, comments), { total: 5, episodes: 2, fans: 3 });
assert.deepEqual(talkSummary([], []), { total: 0, episodes: 0, fans: 0 });

// Feed: only written reviews, each with its episode, its replies and the newest reply.
const reactions = [
  { log_user_id: "cy", episode_ref: "ep222222", kind: "agree" },
  { log_user_id: "cy", episode_ref: "ep222222", kind: "same" },
];
let feed = talkFeed({ logs, comments, reactions });
assert.equal(feed.length, 2);
const ana = feed.find((i) => i.who.handle === "ana");
assert.equal(ana.episode.ref, "ep111111");
assert.equal(ana.episode.title, "Ep ep111111");
assert.equal(ana.replies, 2);
assert.equal(ana.reply.handle, "bo"); // the newest
assert.equal(feed.find((i) => i.who.handle === "cy").thumbs, 2);

// Latest: newest activity first (a new reply brings an older review up).
feed = talkFeed({ logs: [log("old", "ep333333", "Old one", 20), log("new", "ep444444", "New one", 2)], comments: [
  { log_user_id: "old", episode_ref: "ep333333", author_id: "x", body: "hi", created_at: ago(0.01), author: { handle: "x" } },
] }, "latest");
assert.deepEqual(feed.map((i) => i.who.handle), ["old", "new"]);

// Top: usefulness counts, but last season's talk doesn't sit above this week's forever.
const items = [
  { id: "a", score: 6, active: now - 60 * 86400000 },
  { id: "b", score: 1, active: now - 1 * 86400000 },
  { id: "c", score: 8, active: now - 2 * 86400000 },
];
assert.deepEqual(sortTalk(items, "top", now).map((i) => i.id), ["c", "b", "a"]);

// Reviews from people without a handle, or with no episode, are left out.
assert.equal(talkFeed({ logs: [{ ...log("z", "ep555555", "x", 1), who: null }, { ...log("y", null, "x", 1) }] }).length, 0);

assert.equal(commentsLabel(1), "1 comment");
assert.equal(commentsLabel(12), "12 comments");
console.log("show talk: all checks passed");

// Only the two test shows get Talk (YY, 2026-12-03).
const { talkOn } = await import("../lib/show-talk.js");
assert.equal(talkOn({ itunesId: 1605253822, title: "The Official Gilded Age Podcast" }), true);
assert.equal(talkOn({ itunesId: 1864935801, title: "The Pitt Podcast" }), true);
assert.equal(talkOn({ title: "The Pitt Podcast" }), true); // Spotify-only: by name
assert.equal(talkOn({ itunesId: 999, title: "The Pitt Podcast" }), false); // another show with the same name
assert.equal(talkOn({ itunesId: 123, title: "Conan O'Brien Needs A Friend" }), false);
assert.equal(talkOn(null), false);
console.log("show talk: only the test shows");
