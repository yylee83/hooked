"use client";
// Your taste profile, for For You and Wrapped (YY, 2026-11-29). Worked out inside the database from your own activity,
// with taste twins and "fans also loved" from public logs only (supabase/migrations/20261129220000_taste_profile.sql).
// Signed out, or before that migration runs: null.

import { useEffect, useState } from "react";
import { supabase } from "./supabase/client";

const FRESH = 5 * 60_000; // ask again at most every 5 minutes, unless something changed it
let cache = null; // { user, at, promise }

function timeZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

function load(userId) {
  if (cache && cache.user === userId && Date.now() - cache.at < FRESH) return cache.promise;
  const client = supabase();
  const promise = !client
    ? Promise.resolve(null)
    : client.rpc("my_taste", { p_tz: timeZone() }).then(({ data, error }) => (error || !data ? null : data), () => null);
  cache = { user: userId, at: Date.now(), promise };
  return promise;
}

/** `undefined` while loading, `null` when there's nothing (signed out, or not available yet), else the profile:
 *  { shows: [{ id, score, finished, hooked, rating }], hidden: [showId], categories: [{ name, score }], typical_length,
 *    twins: [{ handle, shared, both_loved, shows }], twin_picks, also_picks, learned: { source: { shown, won } },
 *    wrapped: { recent_seconds, new_show_seconds, started, finished, regulars, vs } } */
export function useMyTaste(userId) {
  const [got, setGot] = useState(null); // { user, data }
  useEffect(() => {
    if (!userId) return;
    let live = true;
    load(userId).then((data) => live && setGot({ user: userId, data }));
    return () => {
      live = false;
    };
  }, [userId]);
  if (!userId) return null;
  return got?.user === userId ? got.data : undefined;
}

/** For You just showed these: [{ ref, source }]. Saved privately so For You can learn which kinds of picks work for
 *  you. Never read back by the app. */
export function recordPicks(picks) {
  const client = supabase();
  const list = (picks || []).filter((p) => p?.ref && p?.source).map((p) => ({ ref: p.ref, source: p.source }));
  if (!client || !list.length) return;
  client.rpc("record_picks", { p_picks: list }).then(() => {}, () => {});
}

/** "Not for me" on a For You pick: hides that show from your picks for 90 days. `undo` takes it back. */
export async function setNotForMe(showRef, undo = false) {
  const client = supabase();
  if (!client || !showRef) return false;
  const { error } = await client.rpc("set_not_for_me", { p_show_ref: showRef, p_undo: undo }).then((r) => r, () => ({ error: true }));
  cache = null;
  return !error;
}
