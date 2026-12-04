"use client";
// "For you" on Search. Built from your taste profile (lib/taste.js: everything you play, log, rate, send and queue),
// friends and your topics. "Not for me" hides a show from your picks; what you do with each pick
// teaches For You which kinds work for you (YY, 2026-11-29).
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import Art from "./Art";
import { PlayButton } from "./Player";
import { QueueButton } from "./Social";
import { showKey, useStore } from "@/lib/store";
import { episodeHref } from "@/lib/addresses";
import { recordPicks, useMyTaste } from "@/lib/taste";
import { isNotInterested, setShowNotInterested, useNotInterested } from "@/lib/not-interested";

function inputsFrom(state) {
  // Ordered: shows you're hooked on first (newest first), then shows you rate highly.
  // Shows go by our id (or the Podcast Index number for older ones saved on this device).
  const loved = {};
  const hooked = Object.values(state.shows || {}).sort((a, b) => (b.at || 0) - (a.at || 0));
  for (const s of hooked) if (showKey(s)) loved[showKey(s)] = "You're hooked on it";
  // Shows you rated well (average 4★+) count too.
  const by = {};
  for (const l of state.logs) {
    if (!showKey(l) || !(l.rating > 0)) continue;
    (by[showKey(l)] ||= { r: [] }).r.push(l.rating);
  }
  const rated = Object.entries(by)
    .map(([id, v]) => [id, v.r.reduce((a, b) => a + b, 0) / v.r.length])
    .filter(([, avg]) => avg >= 4)
    .sort((a, b) => b[1] - a[1]);
  for (const [id, avg] of rated) if (!loved[id]) loved[id] = `You rate it ${avg.toFixed(1)}★`;
  // Both ids where we have them, so the server can match picks from either source.
  const both = (xs) => [...new Set(xs.flat().filter((x) => x != null && x !== "").map(String))];
  const shows = [...state.logs, ...Object.values(state.shows || {})];
  return {
    loved: Object.entries(loved), // [showId, reason], in priority order
    logged: both(state.logs.map((l) => [l.ref, l.id])),
    shows: both(shows.map((s) => [s.showRef, s.feedId])),
    genres: state.interests || [],
    friends: (state.following || []).map((f) => f.id),
  };
}

// Only what the server uses from the profile (the Wrapped parts stay here). Taste twins and "fans of … love it"
// are off for now: with ~13 people there isn't enough to go on (YY, 2026-11-29). The database still works them out.
const tasteInput = (t) =>
  t
    ? { shows: t.shows, hidden: t.hidden, typical_length: t.typical_length, learned: t.learned, loved_episodes: t.loved_episodes }
    : null;

export default function ForYou({ compact = false }) {
  const state = useStore();
  const [picks, setPicks] = useState(null);
  const [nope, setNope] = useState({}); // showRef -> true, for cards you just said "Not for me" to
  const taste = useMyTaste(state?.user?.id || null);
  const ni = useNotInterested(state?.user?.id || null); // episodes and shows hidden from Home's "…" (YY, 2026-11-30)
  const inputs = state ? inputsFrom(state) : null;
  // Signed in, wait for the profile (a moment) so the first picks are already ranked by it.
  const key = inputs && taste !== undefined ? JSON.stringify({ ...inputs, taste: tasteInput(taste) }) : "";
  const hasTaste = !!inputs && (inputs.loved.length || inputs.genres.length || inputs.friends.length || inputs.logged.length || taste?.shows?.length);
  const recorded = useRef("");

  // Remember which picks were shown (signed in), so For You can learn which kinds you actually play.
  useEffect(() => {
    if (!state?.user || !picks?.length) return;
    const list = picks.filter((p) => p.ref).map((p) => ({ ref: p.ref, source: p.kind }));
    const k = list.map((p) => p.ref).join(",");
    if (k && recorded.current !== k) {
      recorded.current = k;
      recordPicks(list);
    }
  }, [picks, state?.user]);

  useEffect(() => {
    if (!key || !hasTaste) return;
    let live = true;
    fetch("/api/for-you", { method: "POST", headers: { "Content-Type": "application/json" }, body: key })
      .then((r) => (r.ok ? r.json() : { picks: [] }))
      .then((d) => live && setPicks(d.picks || []))
      .catch(() => live && setPicks([]));
    return () => {
      live = false;
    };
  }, [key, hasTaste]);

  if (!state) return null;

  if (!hasTaste) {
    return (
      <section id="for-you" className={`card taste-cta ${compact ? "taste-cta--sm" : ""}`}>
        <p className="display h-md" style={{ margin: 0 }}>Get picks made for you.</p>
        <p style={{ margin: "8px 0 14px" }}>Tell us what you're into and the shows you already love. Takes 30 seconds.</p>
        <Link href="/welcome" className="btn btn--cobalt btn--shadow-sm">
          Pick my topics
        </Link>
      </section>
    );
  }

  return (
    <section id="for-you" style={compact ? { marginTop: 28 } : undefined}>
      <div className="row center" style={{ justifyContent: "space-between", alignItems: "baseline" }}>
        <h2 className={compact ? "label" : "section-title"}>For you</h2>
        <Link href="/welcome" className="more-link">Tune it →</Link>
      </div>
      {picks === null ? (
        <div className="foryou">
          {[0, 1, 2].map((i) => (
            <div key={i} className="foryou__card foryou__card--ghost" />
          ))}
        </div>
      ) : picks.length === 0 ? (
        <p className="muted">No picks yet. Log a few episodes or follow friends and they'll show up here.</p>
      ) : (
        <div className="foryou">
          {picks.filter((ep) => nope[ep.showRef] !== undefined || !isNotInterested(ni, ep)).map((ep) =>
            nope[ep.showRef] ? (
              <article key={ep.ref || ep.id} className="foryou__card foryou__card--nope">
                <p className="small">Got it. Fewer like this.</p>
                <button
                  type="button"
                  className="foryou__nope"
                  onClick={() => {
                    setNope((n) => ({ ...n, [ep.showRef]: false }));
                    setShowNotInterested(state.user?.id, ep.showRef, true);
                  }}
                >
                  Undo
                </button>
              </article>
            ) : (
            <article key={ep.ref || ep.id} className="foryou__card">
              <span className="foryou__why mono">{ep.reason}</span>
              <Art src={ep.image} title={ep.feedTitle} size="100%" radius={14} className="art--fluid" episodeRef={ep.ref} episodeId={ep.id} />
              <Link href={episodeHref(ep.ref, ep.id)} className="foryou__title">
                {ep.title}
              </Link>
              <p className="muted small foryou__show">{ep.feedTitle}</p>
              <div className="row gap-xs foryou__actions">
                <PlayButton episode={ep} />
                <QueueButton episode={ep} />
              </div>
              {state.user && ep.showRef && (
                <button
                  type="button"
                  className="foryou__nope"
                  onClick={() => {
                    setNope((n) => ({ ...n, [ep.showRef]: true }));
                    setShowNotInterested(state.user?.id, ep.showRef);
                  }}
                >
                  Not for me
                </button>
              )}
            </article>
            )
          )}
        </div>
      )}
    </section>
  );
}
