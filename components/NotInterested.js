"use client";
// "Not interested" on Home's episode cards (YY, 2026-11-30; a listener asked for Spotify's thumbs down).
// A small grey X after the play and + buttons hides the episode in one tap (YY: no "…" menu first; an X, not a thumbs down). The card
// then turns into "Got it" with Undo and "Hide the whole show" (the same "Not for me" as For You). Signed in only.
// lib/not-interested.js.
import { useState } from "react";
import { setEpisodeNotInterested, setShowNotInterested } from "@/lib/not-interested";
import { haptic } from "@/lib/haptics";
import { ensureRefs } from "@/lib/catalog-client";

// Our ids for the card (a brand-new episode may only have Podcast Index numbers so far).
async function withRefs(ep) {
  if (ep.ref && (ep.showRef || !ep.feedId)) return ep;
  const m = await ensureRefs({ episodeIds: ep.ref ? [] : [ep.id], feedIds: ep.showRef ? [] : [ep.feedId] });
  return { ...ep, ref: ep.ref || m.episodes[String(ep.id)], showRef: ep.showRef || m.shows[String(ep.feedId)] };
}

// episode: { ref, id, title, feedTitle, showRef, feedId }. onHide(refs) runs once it's saved; refs is { ref, showRef }.
export function NotInterestedButton({ uid, episode, onHide }) {
  const [busy, setBusy] = useState(false);
  if (!uid || !(episode?.ref || episode?.id)) return null;
  return (
    <button
      type="button"
      className="not-int__btn"
      disabled={busy}
      onClick={async (e) => {
        e.preventDefault();
        e.stopPropagation();
        haptic();
        setBusy(true);
        const ep = await withRefs(episode).catch(() => episode);
        const ok = await setEpisodeNotInterested(uid, ep.ref);
        setBusy(false);
        if (ok) onHide?.({ ref: ep.ref, showRef: ep.showRef });
      }}
      aria-label={`Not interested in ${episode.title || "this episode"}`}
      title="Remove"
    >
      <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
        <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
      </svg>
    </button>
  );
}

// Stands in for a card you just hid, until you leave Home: "Got it." with Undo, and "Hide the whole show".
// `episode` carries the refs onHide gave; kind is "episode" or "show"; onKind(kind) switches it, onUndo() brings it back.
export function HiddenCard({ uid, episode, kind, onUndo, onKind, className }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const run = async (fn, then) => {
    setBusy(true);
    setError(false);
    const ok = await fn();
    setBusy(false);
    if (ok) then();
    else setError(true);
  };
  return (
    <article className={`${className} not-int__card`}>
      <p className="small">{kind === "show" ? "Got it. No more from this show." : "Got it. We'll hide this one."}</p>
      {kind === "episode" && episode.showRef && (
        <button
          type="button"
          className="foryou__nope"
          disabled={busy}
          onClick={() => run(() => setShowNotInterested(uid, episode.showRef), () => onKind?.("show"))}
        >
          Hide the whole show
        </button>
      )}
      <button
        type="button"
        className="foryou__nope"
        disabled={busy}
        onClick={() =>
          run(async () => {
            const a = kind === "show" ? await setShowNotInterested(uid, episode.showRef, true) : true;
            return a && (await setEpisodeNotInterested(uid, episode.ref, true));
          }, () => onUndo?.())
        }
      >
        Undo
      </button>
      {error && <p className="small muted">Couldn&apos;t save that. Try again.</p>}
    </article>
  );
}
