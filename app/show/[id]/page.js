import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import Art from "@/components/Art";
import KeysNotice from "@/components/KeysNotice";
import { PlayButton } from "@/components/Player";
import BackButton from "@/components/BackButton";
import { HideLoggedControl, ShowEpisodeRow, SortLink } from "@/components/ShowEpisodes";
import { HookShowButton, LogButton, QueueButton } from "@/components/Social";
import { artOf, episodeCard, getEpisodes, plainText, safe } from "@/lib/podcastindex";
import { REF, earlyShowEpisodes, loadShow, ownShowEpisodes, showFeedGone, showRefFor, unavailableRefs, withRefs } from "@/lib/catalog";
import { withEarly } from "@/lib/show-early";
import { episodeHref, withQuery } from "@/lib/addresses";
import { minutes, plural, shortDate } from "@/lib/format";
import ShowRatings from "@/components/ShowRatings";
import ShowDescription from "@/components/ShowDescription";
import { showStats, showTalk } from "@/lib/supabase/public";
import ShowTalk from "@/components/ShowTalk";
import TalkBadge from "@/components/TalkBadge";
import { ShowShareButton } from "@/components/Share";
import { commentsLabel, talkCounts, talkOn } from "@/lib/show-talk";
import JsonLd from "@/components/JsonLd";
import { showData } from "@/lib/structured-data";
import { webLink } from "@/lib/safe-path";

const PAGE = 30; // episodes per "Load more"
const MOST = 1000; // Podcast Index returns at most 1,000 episodes per show

export async function generateMetadata({ params }) {
  const { id } = await params;
  const { data } = await loadShow(id);
  if (!data) return { title: "Show" };
  const notes = plainText(data.description || "");
  const about = notes.length > 150 ? `${notes.slice(0, 149).trimEnd()}…` : notes;
  const description = `${about ? `${about} ` : ""}Episode ratings and reviews on Hooked.`.trim();
  const image = artOf(data);
  return {
    title: `${data.title}: episodes, ratings and reviews`,
    description,
    ...(data.ref ? { alternates: { canonical: `/show/${data.ref}` } } : {}),
    openGraph: { title: data.title, description, ...(image ? { images: [{ url: image, alt: data.title }] } : {}) },
    twitter: { card: "summary", title: data.title, description, ...(image ? { images: [image] } : {}) },
  };
}

export default async function ShowPage({ params, searchParams }) {
  const { id } = await params;
  const query = (await searchParams) || {};
  const { note } = query;
  // Old addresses use Podcast Index's number: send them to our short one (/show/k3x9q2ab).
  if (/^\d{1,15}$/.test(id)) {
    const ref = (await showRefFor(id)) || (await loadShow(id)).data?.ref;
    if (ref) redirect(withQuery(`/show/${ref}`, query));
  } else if (!REF.test(id)) notFound();

  // Our own copy first, Podcast Index as backup (lib/catalog.js).
  const show = await loadShow(id);
  if (show.error) return <KeysNotice error={show.error} />;
  if (!show.data) notFound();
  const s = show.data;

  // Shows read from their own feed (or Spotify-only ones) list the episodes we saved; others ask
  // Podcast Index, falling back to ours if it has nothing. ?max= grows by 30 with each "Load more";
  // asking for one extra tells us whether there are more to show.
  // ?sort=oldest (Erin, 2026-11-27, like Apple): the lists only come newest first, so fetch the whole list (up to the
  // 1,000 Podcast Index gives) and flip it.
  const max = Math.min(MOST, Math.max(PAGE, parseInt(query.max) || PAGE));
  const oldest = query.sort === "oldest";
  // Episodes | Talk (YY, 2026-12-03): Talk gathers every review of the show's episodes in one feed (?tab=talk).
  // Only on the shows being tried (talkOn: The Gilded Age and The Pitt podcasts, YY 2026-12-03).
  const hasTalk = talkOn(s);
  const onTalk = hasTalk && query.tab === "talk";
  const want = oldest ? MOST : max + 1;
  const fromPi = s.id && s.source !== "feed" && s.source !== "spotify";
  const [eps, community, talk] = await Promise.all([
    fromPi && !onTalk ? safe(getEpisodes(s.id, want, true)) : { data: [] },
    showStats({ ref: s.ref, feedId: s.id }),
    hasTalk ? showTalk(s.ref) : null,
  ]);
  // How many comments (reviews + replies) each episode has: shown as a count only, never the words (they could give
  // the episode away, YY 2026-12-03). Read them on the episode page or in Talk.
  const counts = talkCounts(talk?.logs, talk?.comments);
  let raws = eps.data || [];
  // Episodes already in the show's own feed that Podcast Index hasn't listed yet go first (Erin, 2026-12-01: Apple had
  // a new Flightless Bird episode hours before Podcast Index did). Podcast Index's list comes newest first.
  const early = raws.length && !onTalk ? await earlyShowEpisodes(s, raws.slice(0, 4).map((e) => episodeCard(e, s))) : [];
  if (!raws.length && s.ref && !onTalk) raws = await ownShowEpisodes(s.ref, want);
  const capped = oldest && raws.length >= MOST; // more than 1,000: "oldest" is the oldest of the latest 1,000
  if (oldest) raws = [...raws].reverse();
  const page = withEarly(raws.map((raw) => ({ raw, card: null })), early.map((card) => ({ raw: {}, card })), { max, oldest, most: MOST });
  const more = page.more;
  const sortHref = (to) => withQuery(`/show/${id}`, { ...query, note: undefined, max: undefined, sort: to === "oldest" ? "oldest" : undefined });
  const tabHref = (to) => withQuery(`/show/${id}`, { ...query, note: undefined, tab: to === "talk" ? "talk" : undefined });
  const listed = page.list.filter((e) => !e.card);
  const cards = await withRefs(listed.map((e) => episodeCard(e.raw, s)));
  listed.forEach((e, i) => (e.card = cards[i]));
  // "No longer free" (Erin, 2026-12-02): episodes that left the show's own free feed (Hysterical's moved to Audible),
  // or whose audio was found missing or locked when someone pressed Play (/api/episode/check-audio).
  const [gone, locked] = await Promise.all([
    fromPi && !onTalk ? showFeedGone(s, eps.data || []) : new Set(),
    unavailableRefs(page.list.map((e) => e.card?.ref)),
  ]);
  const episodes = page.list.map((e) => ({ ...e, unavailable: (e.raw.id != null && gone.has(e.raw.id)) || locked.has(e.card?.ref) }));
  const categories = Object.values(s.categories || {}).slice(0, 2);

  return (
    <>
      <BackButton fallback="/search" />
      {note && (
        <div className="notice" style={{ marginTop: 12 }}>
          <p>{String(note).slice(0, 160)}</p>
        </div>
      )}

      <div className="show__hero">
        <Art src={artOf(s)} title={s.title} size={150} radius={24} className="art--shadow" />
      </div>
      <h1 className="display show__title" data-from={show.from}>{s.title}</h1>
      <p className="muted" style={{ fontSize: 19, marginTop: 6 }}>
        {s.author || s.ownerName}
      </p>
      {/* Fan Talk (only on the Talk shows) and Share sit together under the author (YY, 2026-12-03: Share looked odd
          next to the big "Hooked on this?" button). */}
      <div className="show-pills">
        {hasTalk && <TalkBadge href={tabHref("talk")} />}
        <ShowShareButton title={s.title} path={`/show/${s.ref || id}`} />
      </div>
      <p className="mono small" style={{ marginTop: 10 }}>
        {[s.episodeCount ? plural(s.episodeCount, "episode") : null, ...categories].filter(Boolean).join(" · ")}
      </p>
      {s.description && <ShowDescription text={plainText(s.description)} />}
      <JsonLd data={showData({ show: s, path: `/show/${s.ref || s.id}`, image: artOf(s), stats: community })} />

      <ShowRatings show={{ showRef: s.ref, feedId: s.id }} community={community} />
      <div className="show-actions">
        <HookShowButton show={{ feedId: s.id ?? undefined, showRef: s.ref, title: s.title, image: artOf(s) }} />
      </div>
      {s.source === "spotify" && webLink(s.link) && (
        <a href={webLink(s.link)} className="btn btn--sm btn--shadow-sm" target="_blank" rel="noopener noreferrer" style={{ marginTop: 12 }}>
          Open in Spotify
        </a>
      )}

      {hasTalk && (
        <nav className="show-tabs" aria-label="Show sections">
          <SortLink href={tabHref("episodes")} label="Episodes" current={!onTalk} className={`show-tabs__tab ${onTalk ? "" : "is-on"}`}>
            Episodes
          </SortLink>
          <SortLink href={tabHref("talk")} label={`Talk, ${commentsLabel(counts.total)}`} current={onTalk} className={`show-tabs__tab ${onTalk ? "is-on" : ""}`}>
            Talk{counts.total > 0 && <span className="show-tabs__count">{counts.total}</span>}
          </SortLink>
        </nav>
      )}

      {onTalk ? (
        <ShowTalk talk={talk} showTitle={s.title} />
      ) : (
        <>
          {/* The Episodes tab names the list, so no "Episodes" heading under it. */}
          <div className={hasTalk ? "show-eps__head show-eps__head--tabbed" : "show-eps__head"}>
            {!hasTalk && <h2 className="section-title">Episodes</h2>}
            {episodes.length > 1 && (
              <SortLink
                href={sortHref(oldest ? "newest" : "oldest")}
                label={oldest ? "Sorted oldest first. Show newest first" : "Sorted newest first. Show oldest first"}
                className={hasTalk ? "show-eps__sort-text" : undefined}
              >
                {hasTalk ? (oldest ? "Oldest first ↑" : "Newest first ↓") : oldest ? "Oldest ↑" : "Newest ↓"}
              </SortLink>
            )}
          </div>
          <HideLoggedControl episodes={episodes.map(({ card }) => ({ ref: card.ref, id: card.id }))} />
          {capped && <p className="muted small show-eps__note">Starts at the oldest of the 1,000 most recent episodes.</p>}
          {fromPi && <KeysNotice error={eps.error} />}
          {episodes.length === 0 && !eps.error && <p className="muted">No episodes found for this show yet.</p>}
          <ul>
            {episodes.map(({ raw, card, unavailable }) => (
              <ShowEpisodeRow key={card.ref || card.id} episode={{ ref: card.ref, id: card.id }} className="eps__row">
                <p className="eps__meta">
                  {[shortDate(card.date), minutes(card.duration)].filter(Boolean).join(" · ")}
                  {unavailable && <span className="eps__locked">No longer free</span>}
                </p>
                <Link href={episodeHref(card.ref, card.id)} className="eps__title" style={{ display: "block" }}>
                  {card.title}
                </Link>
                {raw.description && <p className="eps__desc">{plainText(raw.description)}</p>}
                {counts.byEpisode[card.ref]?.total > 0 && (
                  <Link href={`${episodeHref(card.ref, card.id)}#reviews`} className="eps__talk">
                    <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round">
                      <path d="M4 5h16v11H9l-5 4z" />
                    </svg>
                    {commentsLabel(counts.byEpisode[card.ref].total)}
                  </Link>
                )}
                <div className="row gap">
                  <PlayButton episode={unavailable ? { ...card, unavailable: true } : card} />
                  <LogButton episode={card} />
                  <QueueButton episode={card} />
                </div>
              </ShowEpisodeRow>
            ))}
          </ul>
          {more && (
            <Link href={withQuery(`/show/${id}`, { ...query, note: undefined, max: String(max + PAGE) })} className="btn btn--shadow-sm load-more" scroll={false}>
              Load more episodes
            </Link>
          )}
        </>
      )}
    </>
  );
}
