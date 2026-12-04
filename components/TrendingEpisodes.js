"use client";
// Home's top row, "Trending episodes" (Erin, 2026-11-21): the episodes with the most going on lately (logs, replies,
// sends, thumbs and "+", Up next adds), from the trending_episodes database function. A swipe row of small cards like
// New episodes, each with play and + Up next. Only totals come back, never who did what. Hidden until there are 2.
// For 24 hours after it comes out, the first card is the newest episode of The Official Gilded Age Podcast with a small Fan Talk pill on its cover (YY,
// 2026-12-03; /api/featured-talk), unless you said you're not interested in it.
// Signed in, your taste profile (lib/taste.js) nudges the order (YY, 2026-12-04): episodes of shows your listening says
// you like move up (up to twice as likely to lead), and shows it says you don't are left out.
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import Art from "./Art";
import { PlayButton } from "./Player";
import { QueueButton } from "./Social";
import { supabase } from "@/lib/supabase/client";
import { episodeHref } from "@/lib/addresses";
import { plural } from "@/lib/format";
import { useRefreshTick } from "@/lib/home-refresh";
import { findLog, useStore } from "@/lib/store";
import { freshOrder, recentLeads, rememberLead, withLuck } from "@/lib/fresh-order";
import { isNotInterested, useNotInterested } from "@/lib/not-interested";
import { useMyTaste } from "@/lib/taste";
import { HiddenCard, NotInterestedButton } from "./NotInterested";
import TalkBadge from "./TalkBadge";

const MAX = 10;
const ASK = 20; // a few more than shown, so ones you've logged can make room (YY, 2026-11-26)

// How well a show fits your taste: 1 for shows it doesn't know, up to 2 for your favorite; 0 for shows it hides.
function tasteFit(taste) {
  if (!taste) return () => 1;
  const scores = new Map((taste.shows || []).map((s) => [String(s.id), Number(s.score) || 0]));
  const top = Math.max(1, ...scores.values());
  const hidden = new Set((taste.hidden || []).map(String));
  return (showId) => (hidden.has(String(showId)) ? 0 : 1 + Math.min(1, Math.max(0, scores.get(String(showId)) || 0) / top));
}

// "4 people · 2 replies": who's into it, then the liveliest kind of activity.
function activity(r) {
  const parts = [];
  if (r.people > 1) parts.push(`${r.people} people`);
  if (r.replies > 0) parts.push(r.replies === 1 ? "1 reply" : `${r.replies} replies`);
  else if (r.sends > 0) parts.push(plural(r.sends, "send"));
  else if (r.logs > 1) parts.push(plural(r.logs, "log"));
  return parts.join(" · ") || "New activity";
}

// /api/featured-talk's episode card, in the shape trending_episodes rows have.
const asRow = (c) => ({
  featured: true,
  episode_ref: c.ref || null,
  episode_id: c.id ?? null,
  title: c.title,
  show_title: c.feedTitle || "",
  image_url: c.image || "",
  show_image: c.feedImage || "",
  audio_url: c.audio,
  duration_seconds: c.duration || 0,
  show_id: c.showRef || null,
});
const sameRow = (a, b) => (a.episode_ref && a.episode_ref === b.episode_ref) || (a.audio_url && a.audio_url === b.audio_url);

export default function TrendingEpisodes() {
  const state = useStore();
  const [got, setGot] = useState(null); // { rows, recent, visit }
  const tick = useRefreshTick();
  const uid = state?.user?.id || null;
  const ni = useNotInterested(uid);
  const taste = useMyTaste(uid);
  const [hid, setHid] = useState({}); // episode_ref -> { kind: "episode" | "show", ref, showRef }, cards just hidden here

  useEffect(() => {
    const db = supabase();
    if (!db) return setGot({ rows: [] });
    let live = true;
    const pinned = fetch("/api/featured-talk")
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => j?.episode || null)
      .catch(() => null);
    Promise.all([db.rpc("trending_episodes", { max_rows: ASK }), pinned])
      .then(([{ data, error }, featured]) => {
        if (!live) return;
        // Each load (a visit or a pull to refresh) is a new turn: new draws, and what led before is read again.
        const rows = error ? [] : withLuck((data || []).filter((r) => r.audio_url));
        setGot({ rows, featured: featured && asRow(featured), recent: recentLeads("trending-eps"), visit: Date.now() });
      })
      .catch(() => live && setGot({ rows: [] }));
    return () => {
      live = false;
    };
  }, [tick]);

  const fit = useMemo(() => tasteFit(taste), [taste]);
  // Not the same episode first every visit (YY, 2026-11-26): a light shuffle of the top few, what led lately pushed
  // down, and episodes you've logged at the end (lib/fresh-order.js).
  const logs = state?.logs;
  // Episodes and shows you said you're not interested in are left out (YY, 2026-11-30), except a card you just hid,
  // which stays as "Got it" with Undo until you leave Home.
  // Signed in, the order waits for your taste profile (a moment), so cards don't jump once it arrives.
  const waiting = !!uid && taste === undefined;
  const rows = useMemo(() => {
    if (!got || waiting) return null;
    const weighed = got.rows
      .filter((r) => hid[r.episode_ref] || (!isNotInterested(ni, { ref: r.episode_ref, showRef: r.show_id }) && fit(r.show_id) > 0))
      .map((r) => ({ ...r, w: (r.score || 0.1) * (r.people >= 2 ? 1.5 : 1) * (fit(r.show_id) || 1) }))
      .sort((a, b) => b.w - a.w); // so a show you like can make the top few that trade places
    return freshOrder(weighed, {
      key: (r) => r.episode_ref,
      weight: (r) => r.w,
      done: (r) => !!findLog({ logs }, { ref: r.episode_ref }),
      recent: got.recent,
    })
      .filter((r) => !got.featured || !sameRow(r, got.featured))
      .slice(0, MAX);
  }, [got, logs, ni, hid, fit, waiting]);
  // The pinned Fan Talk episode leads, outside the shuffle.
  const featured = got?.featured && (hid[got.featured.episode_ref] || !isNotInterested(ni, { ref: got.featured.episode_ref, showRef: got.featured.show_id })) ? got.featured : null;
  const shown = rows && (featured ? [featured, ...rows].slice(0, MAX) : rows);
  const lead = rows?.[0]?.episode_ref; // what led the shuffle, not the pinned card
  const visit = got?.visit;
  useEffect(() => {
    if (lead && visit) rememberLead("trending-eps", lead, visit);
  }, [lead, visit]);

  if (shown && shown.length < 2) return null;
  return (
    <section className="trending-eps">
      <h2 className="section-title">Trending on Hooked</h2>
      <div className="trending-eps__row">
        {!rows
          ? [0, 1, 2].map((i) => (
              <div key={i} className="trending-eps__card trending-eps__card--ghost" aria-hidden="true">
                <span className="trending-eps__ghost-art" />
                <span className="trending-eps__ghost-line" />
              </div>
            ))
          : shown.map((r) => {
              const art = r.image_url || r.show_image || "";
              const ep = {
                ref: r.episode_ref,
                ...(r.episode_id != null ? { id: r.episode_id } : {}),
                title: r.title,
                feedTitle: r.show_title || "",
                image: art,
                feedImage: r.show_image || "",
                audio: r.audio_url,
                duration: r.duration_seconds || 0,
                showRef: r.show_id,
              };
              if (hid[ep.ref])
                return (
                  <HiddenCard
                    key={ep.ref}
                    uid={uid}
                    episode={hid[ep.ref]}
                    kind={hid[ep.ref].kind}
                    className="trending-eps__card"
                    onKind={(kind) => setHid((h) => ({ ...h, [ep.ref]: { ...h[ep.ref], kind } }))}
                    onUndo={() => setHid(({ [ep.ref]: _, ...rest }) => rest)}
                  />
                );
              return (
                <article key={r.episode_ref || r.audio_url} className={`trending-eps__card ${r.featured ? "trending-eps__card--talk" : ""}`}>
                  {r.featured ? (
                    <div className="trending-eps__cover">
                      <Art src={art} title={ep.feedTitle} size="100%" radius={12} className="art--fluid" episodeRef={ep.ref} />
                      <TalkBadge small />
                    </div>
                  ) : (
                    <Art src={art} title={ep.feedTitle} size="100%" radius={12} className="art--fluid" episodeRef={ep.ref} />
                  )}
                  <Link href={episodeHref(ep.ref, r.episode_id)} className="trending-eps__title">
                    {ep.title}
                  </Link>
                  <p className="trending-eps__show">{ep.feedTitle}</p>
                  <p className="trending-eps__activity mono">{r.featured ? "Newest episode" : activity(r)}</p>
                  <div className="trending-eps__acts">
                    <PlayButton episode={ep} icon />
                    <QueueButton episode={ep} icon />
                    <NotInterestedButton uid={uid} episode={ep} onHide={(refs) => setHid((h) => ({ ...h, [ep.ref]: { kind: "episode", ...refs } }))} />
                  </div>
                </article>
              );
            })}
      </div>
    </section>
  );
}
