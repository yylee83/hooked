"use client";
// Home: "New from your shows", leaving out episodes you've logged or started (Erin, 2026-11-30) (was "...from shows you listen to" until 2026-11-28), a swipe row of small cards with play and + Up next icons. "Shows you
// listen to" (YY, 2026-11-22): shows you've hooked, shows with an episode you rated 4+ stars, and shows you've played at
// least 10 minutes of in Hooked's player (lib/my-listening.js, signed in only), in that order. Since 2026-12-04 (YY) the
// taste profile adds the shows your listening says you like (finished, binged, heard most of; lib/taste.js), and leaves
// out shows it says you don't ("Not for me", or ones you keep giving up on).
// Signed out, or with none of those, the row is left out (YY, 2026-11-22: "popular on Hooked" repeated Trending
// episodes). Data: /api/new-episodes.
// The last row shown is remembered on this device (`hooked:new-eps`, with whose it was), so Home shows it at once and
// swaps in the fresh list when it arrives, instead of blank tiles while the account and the episodes load.
import Link from "next/link";
import { useEffect, useState } from "react";
import Art from "./Art";
import { PlayButton, usePlayer } from "./Player";
import { QueueButton } from "./Social";
import { hookedShows, useStore } from "@/lib/store";
import { episodeHref } from "@/lib/addresses";
import { shortDate } from "@/lib/format";
import { useMyListening } from "@/lib/my-listening";
import { useMyTaste } from "@/lib/taste";
import { useRefreshTick } from "@/lib/home-refresh";
import { allSpots } from "@/lib/progress";
import { allFinished } from "@/lib/finished";
import { isListened, listenedKeys } from "@/lib/new-eps-skip";

const SAVED = "hooked:new-eps";
const LOVED = 4; // stars: a rating this high counts the show as one you listen to
const PLAYED = 10 * 60; // seconds played in Hooked's player, across the show's episodes (Erin, 2026-12-01: was 5,
// which opening ads alone could reach)
const MAX_SHOWS = 20;
const TASTE_MIN = 3; // taste points: about one episode finished, or most of two

// Your shows, most important first: hooked, then loved (newest rating first), then what your listening says you like
// (highest first), then most played. Shows the taste profile hides are left out.
function yourShows(state, listening, taste) {
  const hooked = hookedShows(state).map((s) => s.showRef || s.feedId);
  const loved = [...state.logs]
    .filter((l) => Number(l.rating) >= LOVED)
    .sort((a, b) => (b.loggedAt || 0) - (a.loggedAt || 0))
    .map((l) => l.showRef || l.feedId);
  const liked = (taste?.shows || []).filter((s) => Number(s.score) >= TASTE_MIN).map((s) => s.id);
  const played = (listening?.shows || []).filter((s) => s.seconds >= PLAYED).map((s) => s.id);
  const hidden = new Set((taste?.hidden || []).map(String));
  const ids = [...hooked, ...loved, ...liked, ...played].filter((x) => x != null && x !== "").map(String);
  return [...new Set(ids)].filter((id) => !hidden.has(id) || hooked.includes(id)).slice(0, MAX_SHOWS);
}
const SAVED_FOR = 3 * 86400 * 1000; // older than 3 days: not worth showing, even for a second

// How long ago, like Apple Podcasts (Erin, 2026-11-28): "12m ago", "7h ago", "3d ago", then the date (short: it
// sits beside two buttons on a small card).
function released(unixSeconds) {
  if (!unixSeconds) return "";
  const mins = Math.floor((Date.now() / 1000 - unixSeconds) / 60);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return shortDate(unixSeconds);
}

function readSaved() {
  try {
    const s = JSON.parse(window.localStorage.getItem(SAVED) || "null");
    if (s && Array.isArray(s.episodes) && Date.now() - (s.at || 0) < SAVED_FOR) return s;
  } catch {}
  return null;
}

function save(who, data) {
  try {
    window.localStorage.setItem(SAVED, JSON.stringify({ who, mode: data.mode, episodes: data.episodes.slice(0, 12), at: Date.now() }));
  } catch {}
}

export default function NewEpisodes() {
  const state = useStore();
  const [data, setData] = useState(null); // { mode, episodes }: the fresh answer
  const [saved, setSaved] = useState(null); // the last answer on this device, until the fresh one arrives
  const tick = useRefreshTick();
  const who = state ? state.user?.id || "out" : null;
  const listening = useMyListening(state?.user?.id);
  const taste = useMyTaste(state?.user?.id || null);
  // Signed in, wait for your listening totals and taste so the row is asked for once, with all your shows.
  const ready = state && !(state.user && (listening === undefined || taste === undefined));
  const shows = ready && state.user ? yourShows(state, listening, taste) : [];
  // Episodes you've logged or started are left out (lib/new-eps-skip.js); the server skips them too, so the row fills
  // up with others. The one playing now is hidden here only, so pressing Play doesn't ask for a new row.
  const logged = state ? listenedKeys({ logs: state.logs, spots: allSpots(), finished: allFinished() }) : [];
  const key = shows.length ? JSON.stringify({ shows, logged }) : "";
  const playingNow = usePlayer()?.current;

  // Read after the first render (the server has no saved row), so the page the server sent and this one match.
  useEffect(() => setSaved(readSaved()), []);

  useEffect(() => {
    if (!key) return;
    let live = true;
    fetch("/api/new-episodes", { method: "POST", headers: { "Content-Type": "application/json" }, body: key })
      .then((r) => (r.ok ? r.json() : { episodes: [] }))
      .then((d) => {
        if (!live) return;
        setData(d);
        if (Array.isArray(d.episodes)) save(who, d);
      })
      .catch(() => live && setData({ episodes: [] }));
    return () => {
      live = false;
    };
  }, [key, who, tick]);

  // Someone else's saved row (another account, or from before signing in/out) is never shown.
  const usable = saved && (who === null || saved.who === who) ? saved : null;
  const shown = data || usable;
  // Only for signed-in people with shows of their own. Before the account loads, only a saved row of theirs shows.
  if (ready ? !shows.length : usable?.mode !== "hooked") return null;

  const skip = new Set([...logged, ...listenedKeys({ current: playingNow })]);
  const episodes = (shown?.episodes || []).filter((ep) => !isListened(skip, ep));

  return (
    <section className="new-eps">
      <h2 className="section-title">New from your shows</h2>
      {!shown ? (
        <div className="new-eps__row" aria-label="Loading">
          {[0, 1, 2].map((i) => (
            <div key={i} className="new-eps__card new-eps__card--ghost" aria-hidden="true">
              <span className="new-eps__ghost-art" />
              <span className="new-eps__ghost-line" />
              <span className="new-eps__ghost-line new-eps__ghost-line--short" />
            </div>
          ))}
        </div>
      ) : !episodes.length ? (
        <p className="muted">Nothing new from your shows yet. You’ve caught up.</p>
      ) : (
        <div className="new-eps__row">
          {episodes.map((ep) => (
            <article key={ep.ref || ep.id} className="new-eps__card">
              <Art src={ep.image} title={ep.feedTitle} size="100%" radius={12} className="art--fluid" episodeRef={ep.ref} episodeId={ep.id} />
              <Link href={episodeHref(ep.ref, ep.id)} className="new-eps__title">
                {ep.title}
              </Link>
              <p className="new-eps__show">{ep.feedTitle}</p>
              <div className="new-eps__foot">
                {ep.date > 0 && <span className="new-eps__when mono">{released(ep.date)}</span>}
                <span className="new-eps__acts">
                  <PlayButton episode={ep} icon />
                  <QueueButton episode={ep} icon />
                </span>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
