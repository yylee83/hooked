"use client";
// Replies and reactions on logs, and your notifications.
// Threads load in batches: every thread on a page is fetched with two queries total.
import { useEffect, useState } from "react";
import { supabase } from "./supabase/client";
import { pingNotifyEmails } from "./notify-ping";
import { cleanWordsMessage } from "./clean-words";

// Each reaction records a different signal:
//   agree / disagree → thumbs up / down on the review (you can pick one, not both)
//   adding   → this review made them want to listen (also adds it to their Up next).
//              If they later log the episode, the review "got them to listen".
export const REACTIONS = [
  { kind: "agree", label: "Agree", cls: "react--agree" },
  { kind: "disagree", label: "Disagree", cls: "react--disagree" },
  { kind: "adding", label: "Add to queue", cls: "react--list" },
];
export const REACTION_WORDS = { agree: "thumbs up", disagree: "thumbs down", adding: "adding it", great: "thumbs up", same: "thumbs up", ooh: "thumbs up" };
// Older reactions, from before the change (until the database update converts them).
const LEGACY = { same: "agree", ooh: "agree", great: "agree" };
const OPPOSITE = { agree: "disagree", disagree: "agree" };

// How valuable a review is (shared with the server, which orders reviews on episode pages too).
export { reviewScore } from "./review-score";

// A thread belongs to one person's log of one episode: (logUserId, our episode id).
// `ep` is { ref, id }: our short id (saved), plus the Podcast Index number when there is one (not saved).
const keyOf = (logUserId, ref) => `${logUserId}:${ref}`;
const cache = new Map(); // key -> { reactions: [], comments: [] }
const listeners = new Map(); // key -> Set(fn)
let pending = new Map(); // key -> [{ logUserId, ref, resolve }]
let timer = null;

function notify(key) {
  for (const fn of listeners.get(key) || []) fn(cache.get(key));
}

async function flush() {
  timer = null;
  const batch = pending;
  pending = new Map();
  const db = supabase();
  const items = [...batch.values()].map((v) => v[0]);
  const empty = () => ({ reactions: [], comments: [] });
  if (!db || !items.length) {
    for (const [k, waiters] of batch) {
      cache.set(k, empty());
      waiters.forEach((w) => w.resolve(cache.get(k)));
    }
    return;
  }
  const users = [...new Set(items.map((i) => i.logUserId))];
  const refs = [...new Set(items.map((i) => i.ref))];
  const [r, c] = await Promise.all([
    db.from("reactions").select("log_user_id, episode_ref, user_id, kind").in("log_user_id", users).in("episode_ref", refs),
    db
      .from("comments")
      .select("id, log_user_id, episode_ref, author_id, body, created_at, author:profiles!comments_author_id_fkey(id, handle, display_name)")
      .in("log_user_id", users)
      .in("episode_ref", refs)
      .order("created_at", { ascending: true })
      .limit(1000),
  ]);
  for (const k of batch.keys()) cache.set(k, empty());
  for (const x of r.data || []) cache.get(keyOf(x.log_user_id, x.episode_ref))?.reactions.push({ ...x, kind: LEGACY[x.kind] || x.kind });
  for (const x of c.data || []) cache.get(keyOf(x.log_user_id, x.episode_ref))?.comments.push(x);
  for (const [k, waiters] of batch) waiters.forEach((w) => w.resolve(cache.get(k)));
}

function loadThread(logUserId, ref) {
  const k = keyOf(logUserId, ref);
  if (cache.has(k)) return Promise.resolve(cache.get(k));
  return new Promise((resolve) => {
    if (!pending.has(k)) pending.set(k, []);
    pending.get(k).push({ logUserId, ref, resolve });
    if (!timer) timer = setTimeout(flush, 0);
  });
}

export function useThread(logUserId, ref) {
  const k = keyOf(logUserId, ref);
  const [data, setData] = useState(() => cache.get(k) || null);
  useEffect(() => {
    if (!logUserId || !ref) return;
    let live = true;
    loadThread(logUserId, ref).then((d) => live && setData({ ...d }));
    if (!listeners.has(k)) listeners.set(k, new Set());
    const fn = (d) => live && setData({ ...d });
    listeners.get(k).add(fn);
    return () => {
      live = false;
      listeners.get(k)?.delete(fn);
    };
  }, [k]); // eslint-disable-line react-hooks/exhaustive-deps
  return data;
}

function mutate(k, fn) {
  const cur = cache.get(k) || { reactions: [], comments: [] };
  cache.set(k, fn({ reactions: [...cur.reactions], comments: [...cur.comments] }));
  notify(k);
}

// Which episode a reply or reaction is about, as saved: our id, plus the number when we have it.
const epFields = (ep) => ({ episode_ref: ep.ref });

export async function toggleReaction(me, logUserId, ep, kind) {
  const db = supabase();
  if (!db || !me) throw new Error("Sign in to react.");
  const k = keyOf(logUserId, ep.ref);
  const mine = cache.get(k)?.reactions.some((r) => r.user_id === me.id && r.kind === kind);
  // Agree and disagree cancel each other out.
  const opp = OPPOSITE[kind];
  if (!mine && opp && cache.get(k)?.reactions.some((r) => r.user_id === me.id && r.kind === opp)) {
    await toggleReaction(me, logUserId, ep, opp);
  }
  if (mine) {
    mutate(k, (d) => ({ ...d, reactions: d.reactions.filter((r) => !(r.user_id === me.id && r.kind === kind)) }));
    const legacy = Object.keys(LEGACY).filter((old) => LEGACY[old] === kind);
    const mineOn = () => db.from("reactions").delete().eq("log_user_id", logUserId).eq("episode_ref", ep.ref).eq("user_id", me.id);
    if (legacy.length) await mineOn().in("kind", legacy);
    await mineOn().eq("kind", kind);
  } else {
    mutate(k, (d) => ({ ...d, reactions: [...d.reactions, { log_user_id: logUserId, episode_ref: ep.ref, user_id: me.id, kind }] }));
    const { error } = await db.from("reactions").insert({ log_user_id: logUserId, ...epFields(ep), kind });
    if (error && error.code !== "23505") {
      mutate(k, (d) => ({ ...d, reactions: d.reactions.filter((r) => !(r.user_id === me.id && r.kind === kind)) }));
      throw new Error(error.code === "23514" ? "That reaction isn't available yet. Try again soon." : error.code === "HKB01" ? "You can't react to this review." : "Couldn't react. Try again.");
    }
    if (!error && kind !== "disagree") pingNotifyEmails();
  }
  return !mine;
}

export async function postComment(me, profile, logUserId, ep, body) {
  const db = supabase();
  if (!db || !me) throw new Error("Sign in to reply.");
  const text = body.trim().slice(0, 500);
  if (!text) return;
  const { data, error } = await db
    .from("comments")
    .insert({ log_user_id: logUserId, ...epFields(ep), body: text })
    .select("id, log_user_id, episode_ref, author_id, body, created_at")
    .single();
  if (error) throw new Error(cleanWordsMessage(error) || (error.code === "HKB01" ? "You can't reply to this review." : null) || (profile?.handle ? "Couldn't post. Try again." : "Pick a handle on My log first, then reply."));
  pingNotifyEmails();
  mutate(keyOf(logUserId, ep.ref), (d) => ({
    ...d,
    comments: [...d.comments, { ...data, author: { id: me.id, handle: profile?.handle, display_name: profile?.display_name } }],
  }));
}

export async function deleteComment(c) {
  const db = supabase();
  if (!db) return;
  mutate(keyOf(c.log_user_id, c.episode_ref), (d) => ({ ...d, comments: d.comments.filter((x) => x.id !== c.id) }));
  await db.from("comments").delete().eq("id", c.id);
}

// ---------- notifications ----------
const NOTE_FIELDS =
  "id, type, episode_id, episode_ref, title, body, read_at, created_at, actor:profiles!notifications_actor_id_fkey(id, handle, display_name), owner:profiles!notifications_log_user_id_fkey(handle)";
// Which list a 'list' notification is about (20261129180000_list_sends.sql). Asked for separately so notifications
// still load if that migration hasn't been run yet.
const LIST_FIELDS = ", brief_id, brief_slug";

async function notesQuery(build) {
  const res = await build(NOTE_FIELDS + LIST_FIELDS);
  return res.error ? build(NOTE_FIELDS) : res;
}

export async function fetchNotifications(userId, limit = 60) {
  const db = supabase();
  if (!db || !userId) return [];
  const { data } = await notesQuery((fields) => db.from("notifications").select(fields).eq("user_id", userId).order("created_at", { ascending: false }).limit(limit));
  return data || [];
}

// The unread count, and the newest unread one (for the "new notification" note), in one question.
export async function unreadSummary(userId) {
  const db = supabase();
  if (!db || !userId) return { count: 0, newest: null };
  const { data, count, error } = await notesQuery((fields) =>
    db.from("notifications").select(fields, { count: "exact" }).eq("user_id", userId).is("read_at", null).order("created_at", { ascending: false }).limit(1),
  );
  if (error) throw error;
  return { count: count || 0, newest: data?.[0] || null };
}

export async function markAllRead(userId) {
  const db = supabase();
  if (!db || !userId) return;
  await db.from("notifications").update({ read_at: new Date().toISOString() }).eq("user_id", userId).is("read_at", null);
  window.dispatchEvent(new Event("hooked-notes-read"));
}

export function timeAgo(iso) {
  const s = Math.max(1, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 60) return "now";
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  if (s < 604800) return `${Math.floor(s / 86400)}d`;
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}
