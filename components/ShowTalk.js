"use client";
// A show page's Talk tab (YY, 2026-12-03, first for The Official Gilded Age Podcast): every review of the show's
// episodes in one feed, each with the episode it's about (tap it to open that episode) and its newest reply ("N replies"
// opens the review with its replies on the episode page, where the conversation lives). Signed in, reviews of episodes
// you haven't logged stay blurred until you tap, in case they give the episode away. Data: `showTalk` in
// lib/supabase/public.js, shaped by lib/show-talk.js.
import { useMemo, useState } from "react";
import Link from "next/link";
import { Avatar } from "./Friends";
import { findLog, isBlocked, useStore } from "@/lib/store";
import { timeAgo } from "@/lib/social";
import { episodeHref } from "@/lib/addresses";
import { atHandle, personHref } from "@/lib/deleted-person";
import { talkFeed } from "@/lib/show-talk";

const PAGE = 20;
// The thumbs-up outline from LogThread, small and grey.
const THUMB = "M7 10.5V21H3.5V10.5z M7 10.5l4.2-7.3c1.6 0 2.8 1.3 2.6 2.9L13.3 9.5h5.4a2 2 0 0 1 2 2.4l-1.5 7.3A2.2 2.2 0 0 1 17 21H7";

export default function ShowTalk({ talk, showTitle }) {
  const state = useStore();
  const me = state?.user?.id;
  const [sort, setSort] = useState("top");
  const [shown, setShown] = useState(PAGE);
  const [opened, setOpened] = useState(() => new Set()); // reviews tapped open
  const [openAll, setOpenAll] = useState(false);

  const all = useMemo(() => talkFeed(talk || {}, sort), [talk, sort]);
  let items = all;
  if (state?.blocked?.length)
    items = items
      .filter((i) => !isBlocked(state, i.userId))
      .map((i) => (i.reply && isBlocked(state, i.reply.authorId) ? { ...i, reply: null } : i));

  // Signed in: talk about episodes you haven't logged is hidden until you ask (yours never is).
  const hides = (i) => !!me && !openAll && i.userId !== me && !opened.has(i.id) && !findLog(state, { ref: i.episode.ref });
  const hiddenCount = me ? items.filter(hides).length : 0;

  if (!items.length)
    return (
      <div className="show-talk__empty">
        <p className="title-sm">No talk yet</p>
        <p className="muted small">Log an episode of {showTitle || "this show"} and say what you thought. It shows up here for everyone.</p>
      </div>
    );

  return (
    <section aria-label={`Talk about ${showTitle || "this show"}`}>
      <div className="show-talk__bar">
        <div className="show-talk__sorts" role="group" aria-label="Order">
          {[
            ["top", "Top"],
            ["latest", "Latest"],
          ].map(([k, label]) => (
            <button key={k} type="button" className={`show-talk__sort ${sort === k ? "is-on" : ""}`} aria-pressed={sort === k} onClick={() => (setSort(k), setShown(PAGE))}>
              {label}
            </button>
          ))}
        </div>
        {hiddenCount > 0 && (
          <button type="button" className="show-talk__reveal-all" onClick={() => setOpenAll(true)}>
            Show all
          </button>
        )}
      </div>
      {hiddenCount > 0 && (
        <p className="muted small show-talk__note">
          {hiddenCount === 1 ? "1 review is" : `${hiddenCount} reviews are`} blurred: they&rsquo;re about episodes you haven&rsquo;t logged.
        </p>
      )}

      <ul className="show-talk__list">
        {items.slice(0, shown).map((i) => {
          const hidden = hides(i);
          const thread = `${episodeHref(i.episode.ref)}?from=${encodeURIComponent(i.who.handle)}`;
          const profile = personHref(i.who.handle);
          const name = i.userId === me ? "You" : i.who.display_name || atHandle(i.who.handle);
          return (
            <li key={i.id} className="show-talk__item">
              <p className="show-talk__who">
                <Avatar person={i.who} size={24} />
                {profile ? (
                  <Link href={profile} className="show-talk__name">
                    {name}
                  </Link>
                ) : (
                  <span className="show-talk__name">{name}</span>
                )}
                {i.at && (
                  <time className="show-talk__when" dateTime={i.at} title={new Date(i.at).toLocaleString()} suppressHydrationWarning>
                    · {timeAgo(i.at)}
                  </time>
                )}
              </p>
              <Link href={episodeHref(i.episode.ref)} className="show-talk__ep">
                on {i.episode.title || "this episode"}
              </Link>
              {hidden ? (
                <button type="button" className="show-talk__hidden" onClick={() => setOpened((s) => new Set(s).add(i.id))}>
                  <span className="show-talk__blur" aria-hidden="true">
                    {i.hook}
                  </span>
                  <span className="show-talk__tap">Tap to read. You haven&rsquo;t logged this episode.</span>
                </button>
              ) : (
                <>
                  <p className="show-talk__text">{i.hook}</p>
                  {i.reply && (
                    <p className="show-talk__reply">
                      ↳ <b>{atHandle(i.reply.handle)}</b> {i.reply.body}
                    </p>
                  )}
                </>
              )}
              <p className="show-talk__meta">
                {i.thumbs > 0 && (
                  <span className="show-talk__thumbs" aria-label={`${i.thumbs} thumbs up`}>
                    <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round">
                      <path d={THUMB} />
                    </svg>
                    {i.thumbs}
                  </span>
                )}
                <Link href={thread} className="show-talk__thread">
                  {i.replies === 0 ? "Reply" : i.replies === 1 ? "1 reply" : `${i.replies} replies`} →
                </Link>
              </p>
            </li>
          );
        })}
      </ul>
      {items.length > shown && (
        <button type="button" className="btn btn--sm load-more" onClick={() => setShown((n) => n + PAGE)}>
          Show more
        </button>
      )}
    </section>
  );
}
