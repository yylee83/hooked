"use client";
// "Not interested" on Home's episode cards (YY, 2026-11-30): the episodes and shows you've said no to, shared by
// every row that hides them (Trending episodes, New from your shows, For You). Episodes are hidden for good; shows
// are the same "Not for me" as For You (90 days, and they count against the show in your taste profile).
// Saved privately in the database (supabase/migrations/20261130180000_not_interested.sql). Signed out, or before
// that migration runs: nothing is hidden.
import { useEffect, useSyncExternalStore } from "react";
import { supabase } from "./supabase/client";
import { setNotForMe } from "./taste";

const EMPTY = { uid: null, ready: false, episodes: new Set(), shows: new Set() };
let snap = EMPTY;
let asked = null; // the uid we've asked about
const listeners = new Set();
const emit = () => listeners.forEach((fn) => fn());
const subscribe = (fn) => (listeners.add(fn), () => listeners.delete(fn));

function load(uid) {
  if (!uid) {
    asked = null;
    if (snap !== EMPTY) (snap = EMPTY), emit();
    return;
  }
  if (asked === uid) return;
  asked = uid;
  const client = supabase();
  const done = (data) => {
    if (asked !== uid) return;
    // Keep anything tapped while this was loading.
    const keep = snap.uid === uid ? snap : EMPTY;
    snap = {
      uid,
      ready: true,
      episodes: new Set([...(data?.episodes || []).map(String), ...keep.episodes]),
      shows: new Set([...(data?.shows || []).map(String), ...keep.shows]),
    };
    emit();
  };
  if (!client) return done(null);
  client.rpc("my_not_interested").then(({ data, error }) => done(error ? null : data), () => done(null));
}

function change(uid, kind, id, on) {
  const base = snap.uid === uid ? snap : { ...EMPTY, uid };
  const next = new Set(base[kind]);
  if (on) next.add(id);
  else next.delete(id);
  snap = { ...base, [kind]: next };
  emit();
}

/** { ready, episodes: Set, shows: Set } of what you've said you're not interested in (empty when signed out;
 *  `ready` once it has been asked). */
export function useNotInterested(uid) {
  const s = useSyncExternalStore(subscribe, () => snap, () => EMPTY);
  useEffect(() => load(uid || null), [uid]);
  return s.uid === (uid || null) ? s : EMPTY;
}

/** Whether a card should be hidden: its episode, or its show. `ep` has ref (our id) and showRef. */
export const isNotInterested = (ni, ep) =>
  !!ep && ((ep.ref != null && ni.episodes.has(String(ep.ref))) || (ep.showRef != null && ni.shows.has(String(ep.showRef))));

/** "Not interested in this episode". `undo` takes it back. Returns false if it couldn't be saved. */
export async function setEpisodeNotInterested(uid, episodeRef, undo = false) {
  const client = supabase();
  if (!client || !uid || !episodeRef) return false;
  change(uid, "episodes", String(episodeRef), !undo);
  const { error } = await client
    .rpc("set_not_interested_episode", { p_episode_ref: episodeRef, p_undo: undo })
    .then((r) => r, () => ({ error: true }));
  if (error) change(uid, "episodes", String(episodeRef), undo);
  return !error;
}

/** "Not interested in this show": the same as For You's "Not for me". `undo` takes it back. */
export async function setShowNotInterested(uid, showRef, undo = false) {
  if (!uid || !showRef) return false;
  change(uid, "shows", String(showRef), !undo);
  const ok = await setNotForMe(showRef, undo);
  if (!ok) change(uid, "shows", String(showRef), undo);
  return ok;
}
