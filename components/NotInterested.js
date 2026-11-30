"use client";
// "Not interested" on Home's episode cards (YY, 2026-11-30; a listener asked for Spotify's thumbs down).
// A quiet "…" beside the play and + icons opens a small sheet: not interested in this episode, or in the whole show.
// The card then turns into "Got it" with Undo, like For You's "Not for me". Signed in only. lib/not-interested.js.
import { useEffect, useState } from "react";
import { setEpisodeNotInterested, setShowNotInterested } from "@/lib/not-interested";
import { haptic } from "@/lib/haptics";
import { ensureRefs } from "@/lib/catalog-client";

// Our ids for the card (a brand-new episode may only have Podcast Index numbers so far).
async function withRefs(ep) {
  if (ep.ref && (ep.showRef || !ep.feedId)) return ep;
  const m = await ensureRefs({ episodeIds: ep.ref ? [] : [ep.id], feedIds: ep.showRef ? [] : [ep.feedId] });
  return { ...ep, ref: ep.ref || m.episodes[String(ep.id)], showRef: ep.showRef || m.shows[String(ep.feedId)] };
}

// episode: { ref, id, title, feedTitle, showRef, feedId }. onHide(kind, refs) runs once it's saved ("episode" or
// "show"; refs is { ref, showRef }).
export function NotInterestedButton({ uid, episode, onHide }) {
  const [open, setOpen] = useState(false);
  if (!uid || !(episode?.ref || episode?.id)) return null;
  return (
    <>
      <button
        type="button"
        className="more-menu more-menu--sm not-int__btn"
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          haptic();
          setOpen(true);
        }}
        aria-label={`More options for ${episode.title || "this episode"}`}
        aria-haspopup="dialog"
        title="More"
      >
        <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="currentColor">
          <circle cx="5" cy="12" r="1.9" />
          <circle cx="12" cy="12" r="1.9" />
          <circle cx="19" cy="12" r="1.9" />
        </svg>
      </button>
      {open && <Sheet uid={uid} episode={episode} onHide={onHide} onClose={() => setOpen(false)} />}
    </>
  );
}

function Sheet({ uid, episode, onHide, onClose }) {
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  async function pick(kind) {
    setBusy(kind);
    setError("");
    const ep = await withRefs(episode).catch(() => episode);
    const ok =
      kind === "show" ? await setShowNotInterested(uid, ep.showRef) : await setEpisodeNotInterested(uid, ep.ref);
    setBusy("");
    if (!ok) return setError("Couldn't save that. Try again.");
    onHide?.(kind, { ref: ep.ref, showRef: ep.showRef });
    onClose();
  }

  return (
    <div className="plus-sheet more-sheet" role="dialog" aria-modal="true" aria-label="More options" onClick={onClose}>
      <div className="plus-sheet__panel" onClick={(e) => e.stopPropagation()}>
        <div className="more-sheet__head">
          <div>
            <p className="more-sheet__title not-int__title">{episode.title}</p>
            {episode.feedTitle && <p className="small muted not-int__show">{episode.feedTitle}</p>}
          </div>
          <button className="mini__close" onClick={onClose} aria-label="Close">
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
            </svg>
          </button>
        </div>
        <ul className="more-sheet__list">
          <li>
            <button className="more-sheet__row" disabled={!!busy} onClick={() => pick("episode")}>
              {busy === "episode" ? "Saving…" : "Not interested in this episode"}
            </button>
          </li>
          {(episode.showRef || episode.feedId) && (
            <li>
              <button className="more-sheet__row" disabled={!!busy} onClick={() => pick("show")}>
                {busy === "show" ? "Saving…" : "Not interested in this show"}
              </button>
            </li>
          )}
        </ul>
        <p className="small muted not-int__fine">We&apos;ll keep it off your Home and your picks. Only you see this.</p>
        {error && <p className="nudge small">{error}</p>}
      </div>
    </div>
  );
}

// Stands in for a card you just hid, until you leave Home: "Got it." with Undo. `episode` carries the refs onHide gave.
export function HiddenCard({ uid, episode, kind, onUndo, className }) {
  const [busy, setBusy] = useState(false);
  return (
    <article className={`${className} not-int__card`}>
      <p className="small">{kind === "show" ? "Got it. No more from this show." : "Got it. We'll hide this one."}</p>
      <button
        type="button"
        className="foryou__nope"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          const ok =
            kind === "show"
              ? await setShowNotInterested(uid, episode.showRef, true)
              : await setEpisodeNotInterested(uid, episode.ref, true);
          setBusy(false);
          if (ok) onUndo?.();
        }}
      >
        Undo
      </button>
    </article>
  );
}
