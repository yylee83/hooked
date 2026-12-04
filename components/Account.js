"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import Art from "./Art";
import Stars from "./Stars";
import { logVerb, plural, starStats } from "@/lib/format";
import { isBlocked, useStore } from "@/lib/store";
import { supabase } from "@/lib/supabase/client";
import LogThread, { ReviewAdd } from "./LogThread";
import { reviewScore, timeAgo } from "@/lib/social";
import { episodeHref, logHref } from "@/lib/addresses";
import { LOG_EPISODE, withEpisode } from "@/lib/log-episode";
import { atHandle } from "@/lib/deleted-person";

// "Sign in" for page headers. Shows only when signed out, and brings you back here afterwards.
export function SignInButton() {
  const state = useStore();
  const path = usePathname();
  if (!state?.accounts || state.user) return null;
  const next = path && path !== "/login" ? `?next=${encodeURIComponent(path)}` : "";
  return (
    <Link href={`/login${next}`} className="btn btn--sm btn--shadow-sm">
      Sign in
    </Link>
  );
}

// The newest logs from everyone on Hooked.
export function FreshLogs() {
  const [logs, setLogs] = useState(null);
  useEffect(() => {
    const db = supabase();
    if (!db) return setLogs([]);
    let live = true;
    db.from("logs")
      .select(`user_id, episode_ref, rating, hook, logged_at, who:profiles!logs_user_id_fkey!inner(handle), ${LOG_EPISODE}`)
      .not("who.handle", "is", null)
      .order("logged_at", { ascending: false })
      .limit(8)
      .then(({ data }) => live && setLogs((data || []).map(withEpisode)));
    return () => {
      live = false;
    };
  }, []);
  if (!logs?.length) return null;
  return (
    <>
      <h2 className="section-title">Just logged</h2>
      <ul>
        {logs.map((l) => (
          <li key={`${l.who.handle}-${l.episode_ref || l.episode_id}`} className="fresh">
            <Art src={l.image || l.feed_image} title={l.feed_title || ""} size={60} radius={12} episodeRef={l.episode_ref} episodeId={l.episode_id} feedId={l.feed_id} />
            <div className="min0 grow">
              <p className="small">
                <b>{atHandle(l.who.handle)}</b> {logVerb(l)}
              </p>
              <Link href={episodeHref(l.episode_ref, l.episode_id)} className="title-sm" style={{ display: "block" }}>
                {l.title}
              </Link>
              <p className="muted small row gap-xs center wrap">
                {l.feed_title}
                {l.rating > 0 && (
                  <>
                    <span>·</span>
                    <Stars value={Number(l.rating)} size={14} />
                  </>
                )}
              </p>
              {l.hook && <p className="log__hook">“{l.hook}”</p>}
              <LogThread logUserId={l.user_id} episodeRef={l.episode_ref} episodeId={l.episode_id} handle={l.who.handle} />
            </div>
            <div className="fresh__side">
              <ReviewAdd logUserId={l.user_id} episodeRef={l.episode_ref} episodeId={l.episode_id} />
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}

// What people on Hooked said about one episode.
// `initial`: the same reviews, read on the server, so they're in the page itself (search engines and AI tools read
// them there). The browser then reads them again, so your own review and fresh ones show up.
// `focus`: the handle whose review a shared link points at (`?from=`). The page opens on it, highlighted, with its
// replies open, like a shared Reddit comment. `episode` (title and ids) lets each review be shared.
// From an episode's reviews to the show's Talk tab, where every episode's reviews are gathered (YY picked this card,
// 2026-12-04; it replaced a blue "All the talk about …" link). Only on the shows with Talk (`talkOn` in
// lib/show-talk.js). Counts only, never what people wrote: it could give an episode away. `talk`: `talkSummary`.
const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
function FanTalkCard({ episode, talk }) {
  if (!episode?.showRef || !talk) return null;
  const line = talk.total
    ? `${count(talk.total, "comment")} on ${count(talk.episodes, "episode")} · ${count(talk.fans, "fan")}`
    : "Talk about every episode in one place.";
  return (
    <Link href={`/show/${episode.showRef}?tab=talk`} className="fantalk-card" aria-label={`Fan Talk for ${episode.feedTitle || "this show"}: ${line}`}>
      <span className="fantalk-card__icon" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinejoin="round">
          <path d="M4 5h16v11H9l-5 4z" />
        </svg>
      </span>
      <span className="min0 grow">
        <span className="fantalk-card__title">Fan Talk: the whole show</span>
        <span className="fantalk-card__line">{line}</span>
      </span>
      <span className="fantalk-card__go" aria-hidden="true">→</span>
    </Link>
  );
}

export function EpisodeLogs({ episodeId, episodeRef, initial = null, focus = null, episode = null, fanTalk = null }) {
  const state = useStore();
  const me = state?.user?.id;
  let [logs, setLogs] = useState(initial);
  // Scroll to the shared review, and again if the list re-sorts once it's read in the browser, until you scroll yourself.
  const moved = useRef(false);
  useEffect(() => {
    if (!focus) return;
    const stop = () => (moved.current = true);
    const events = ["wheel", "touchstart", "keydown"];
    events.forEach((e) => window.addEventListener(e, stop, { passive: true }));
    return () => events.forEach((e) => window.removeEventListener(e, stop));
  }, [focus]);
  useEffect(() => {
    if (!focus || moved.current) return;
    document.getElementById(`review-${focus}`)?.scrollIntoView({ block: "start" });
  }, [focus, logs, me, state?.blocked]);
  useEffect(() => {
    const db = supabase();
    if (!db) return setLogs([]);
    let live = true;
    // Matched by our episode id. Every log has one, so an episode we don't have yet has no reviews.
    if (!episodeRef) return setLogs([]);
    const col = "episode_ref";
    const key = episodeRef;
    // Reviews, plus every reaction and reply on them, so the most useful reviews can go first.
    Promise.all([
      db
        .from("logs")
        .select("user_id, rating, hook, logged_at, who:profiles!logs_user_id_fkey!inner(handle)")
        .eq(col, key)
        .not("who.handle", "is", null)
        .order("logged_at", { ascending: false })
        .limit(50),
      db.from("reactions").select("log_user_id, kind").eq(col, key).limit(2000),
      db.from("comments").select("log_user_id").eq(col, key).limit(2000),
    ]).then(([l, r, c]) => {
      if (!live) return;
      const by = (rows, id) => (rows || []).filter((x) => x.log_user_id === id);
      const scored = (l.data || []).map((x) => ({
        ...x,
        score: reviewScore({ reactions: by(r.data, x.user_id), comments: by(c.data, x.user_id), hook: x.hook }),
      }));
      scored.sort((a, b) => b.score - a.score || new Date(b.logged_at) - new Date(a.logged_at));
      setLogs(scored.slice(0, 20));
    });
    return () => {
      live = false;
    };
  }, [episodeId, episodeRef, me]);
  if (!logs) return null;
  // Reviews by people you blocked are hidden.
  if (state?.blocked?.length) logs = logs.filter((l) => !isBlocked(state, l.user_id));
  // A brand-new episode has no reviews yet: say so, so the page doesn't just stop under the buttons.
  if (!logs.length)
    return (
      <section id="reviews">
        <h2 className="label">What listeners think</h2>
        <p className="muted small">No reviews yet. Log it to be the first.</p>
        <FanTalkCard episode={episode} talk={fanTalk} />
      </section>
    );
  const stars = starStats(logs);
  // Your own review first (YY, 2026-12-02), then the rest most liked first, like Reddit.
  if (me) logs = [...logs.filter((l) => l.user_id === me), ...logs.filter((l) => l.user_id !== me)];
  return (
    <section id="reviews">
      <h2 className="label">What listeners think</h2>
      {logs.length > 2 && <p className="muted small" style={{ marginTop: -4 }}>Most useful reviews first.</p>}
      <p className="mono small row gap-xs center" style={{ marginBottom: 6 }}>
        {stars.count > 0 ? (
          <>
            <Stars value={stars.avg} size={14} /> {stars.avg} from {plural(stars.count, "rating")}
          </>
        ) : (
          plural(logs.length, "review")
        )}
      </p>
      <ReviewScroll count={logs.length}>
        {logs.map((l) => (
          <li key={l.who.handle} id={`review-${l.who.handle}`} className={`fresh ${focus === l.who.handle ? "review-focus" : ""}`}>
            <div className="min0 grow">
              <p className="small row gap-xs center wrap">
                <b>{l.user_id === me ? "You" : atHandle(l.who.handle)}</b>
                {l.rating > 0 && <Stars value={Number(l.rating)} size={14} />}
                {l.logged_at && (
                  <time className="review-when" dateTime={l.logged_at} title={new Date(l.logged_at).toLocaleString()} suppressHydrationWarning>
                    · {timeAgo(l.logged_at)}
                  </time>
                )}
              </p>
              {l.hook && <p className="log__hook">“{l.hook}”</p>}
              {l.user_id === me && (
                <Link href={logHref(episodeRef, episodeId)} className="link-btn small">
                  Edit your review
                </Link>
              )}
              <LogThread
                logUserId={l.user_id}
                episodeRef={episodeRef}
                episodeId={episodeId}
                handle={l.who.handle}
                share={episode}
                review={{ rating: l.rating, hook: l.hook }}
                {...(focus === l.who.handle ? { defaultOpen: true, id: "thread" } : {})}
              />
            </div>
          </li>
        ))}
      </ReviewScroll>
      <FanTalkCard episode={episode} talk={fanTalk} />
    </section>
  );
}

// Reviews on an episode page (YY, 2026-12-02, like Top conversations on Home): the first 3 show in full, with the top
// of the 4th peeking out, and the rest scroll inside the box, with a fade at the bottom until you reach the end.
// 3 or fewer: a plain list. The box's height follows the first 3 (opening their replies makes it taller).
function ReviewScroll({ count, children }) {
  const ref = useRef(null);
  const [height, setHeight] = useState(null);
  const [atEnd, setAtEnd] = useState(false);
  const scrolls = count > 3;
  useEffect(() => {
    const ul = ref.current;
    if (!scrolls || !ul) return;
    const measure = () => {
      const fourth = ul.children[3];
      if (fourth) setHeight(fourth.offsetTop + 64); // the box is the 4th's offset parent
    };
    measure();
    const ro = new ResizeObserver(measure);
    [...ul.children].slice(0, 4).forEach((li) => ro.observe(li));
    return () => ro.disconnect();
  }, [scrolls, count]);
  const onScroll = (e) => {
    const el = e.currentTarget;
    setAtEnd(el.scrollTop + el.clientHeight >= el.scrollHeight - 8);
  };
  if (!scrolls) return <ul>{children}</ul>;
  return (
    <ul ref={ref} className={`review-scroll ${atEnd ? "is-end" : ""}`} style={height ? { maxHeight: `min(${height}px, 70svh)` } : undefined} onScroll={onScroll}>
      {children}
    </ul>
  );
}
