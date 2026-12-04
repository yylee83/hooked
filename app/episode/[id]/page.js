import { Suspense } from "react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import Art from "@/components/Art";
import BackButton from "@/components/BackButton";
import KeysNotice from "@/components/KeysNotice";
import { PlayButton } from "@/components/Player";
import { EpisodeLogs } from "@/components/Account";
import { ShareButton } from "@/components/Share";
import { DownloadButton } from "@/components/Downloads";
import { AddToBriefButton } from "@/components/AddToBrief";
import { LogButton, QueueButton } from "@/components/Social";
import { JoinNudge } from "@/components/JoinNudge";
import LogThread from "@/components/LogThread";
import Stars from "@/components/Stars";
import { Avatar } from "@/components/Friends";
import { episodeCard, artOf } from "@/lib/podcastindex";
import { REF, episodeRefFor, loadEpisode, unavailableRefs } from "@/lib/catalog";
import { showHref, withQuery } from "@/lib/addresses";
import Notes from "@/components/Notes";
import FeaturedInBriefs from "@/components/FeaturedInBriefs";
import { episodeReviews, getSharedLog, showTalk } from "@/lib/supabase/public";
import { talkOn, talkSummary } from "@/lib/show-talk";
import JsonLd from "@/components/JsonLd";
import { episodeData } from "@/lib/structured-data";
import { plainText } from "@/lib/podcastindex";
import { minutes, shortDate } from "@/lib/format";
import { site } from "@/lib/site";
import { episodePreviewPath, sentByAuthor } from "@/lib/og-paths";
import { logVerb } from "@/lib/format";
import { atHandle, isDeletedHandle, personHref } from "@/lib/deleted-person";

const cleanFrom = (v) => (typeof v === "string" && /^([a-z0-9._]{2,24}|deleted-[0-9a-f]{8})$/i.test(v) ? v.toLowerCase() : null);

export async function generateMetadata({ params, searchParams }) {
  const { id } = await params;
  const query = await searchParams;
  const from = cleanFrom(query.from);
  // Only when they sent it themselves do we say they think you'd enjoy it (YY, 2026-12-02).
  const sent = sentByAuthor(query);
  const data = (await loadEpisode(id)).data?.episode;
  if (!data) return { title: "Episode" };
  const shared = from ? await getSharedLog(from, { ref: data.ref, id: data.id }) : null;
  const who = shared?.profile ? shared.profile.display_name || atHandle(shared.profile.handle) : null;
  const title = !who ? data.title : sent ? `${who} thinks you'd enjoy "${data.title}"` : `${who} on "${data.title}"`;
  const notes = plainText(data.description || "");
  // For search results: the show, then the start of the show notes.
  const about = `${data.feedTitle ? `${data.feedTitle}. ` : ""}${notes.length > 130 ? `${notes.slice(0, 129).trimEnd()}…` : notes}`.trim();
  const description = shared?.log?.hook
    ? `“${shared.log.hook}” Listen free on ${site.name}.`
    : `${about || "A podcast episode"} Reviews and ratings on ${site.name}.`;
  const image = episodePreviewPath(data.ref || data.id, shared?.profile?.handle, shared?.log, sent);
  return {
    title: data.feedTitle ? `${data.title} · ${data.feedTitle}` : data.title,
    description,
    // One official address, whatever ?from= or ?talk= a shared link carries.
    ...(data.ref ? { alternates: { canonical: `/episode/${data.ref}` } } : {}),
    openGraph: { title, description, images: [{ url: image, width: 1200, height: 630, type: "image/jpeg", alt: title }] },
    twitter: { card: "summary_large_image", title, description, images: [image] },
  };
}

export default async function EpisodePage({ params, searchParams }) {
  const { id } = await params;
  const query = await searchParams;
  const from = cleanFrom(query.from);
  // Old addresses use Podcast Index's number: send them to our short one (/episode/k3x9q2ab).
  if (/^\d{1,15}$/.test(id)) {
    const ref = (await episodeRefFor(id)) || (await loadEpisode(id)).data?.episode?.ref;
    if (ref) redirect(withQuery(`/episode/${ref}`, query));
  } else if (!REF.test(id)) notFound();

  // Our own copy first, Podcast Index as backup (lib/catalog.js).
  const ep = await loadEpisode(id);
  if (ep.error) return <KeysNotice error={ep.error} />;
  if (!ep.data) notFound();
  const { episode: e, show } = ep.data;
  const card = episodeCard(e, show); // includes our short ids (ref, showRef)
  const shared = from ? await getSharedLog(from, card) : null;
  // From Home's Featured discussions (?talk=1): their review is the start of a conversation, not a share.
  const talk = query.talk === "1";
  // Did they send this link themselves (their own share, or a send)? Only then "thinks you'd enjoy this".
  const sent = sentByAuthor(query);
  // The reviews, read here so they're in the page itself (search engines and AI tools read them there).
  // "No longer free" (Erin, 2026-12-02): its audio was found missing or locked (/api/episode/check-audio).
  // Shows with Fan Talk (lib/show-talk.js) get a card under the reviews with the show's counts (YY, 2026-12-04).
  const hasTalk = talkOn(show) && !!card.showRef;
  const [reviews, locked, talkData] = await Promise.all([
    episodeReviews(card.ref),
    unavailableRefs([card.ref]),
    hasTalk ? showTalk(card.showRef) : null,
  ]);
  const fanTalk = hasTalk ? talkSummary(talkData?.logs, talkData?.comments) : null;
  const unavailable = locked.has(card.ref);
  // Any other link to someone's review (someone else sharing it, their profile, a notification) opens the page on that
  // review in "What listeners think", highlighted (YY, 2026-12-02). If it isn't among the reviews shown there, it gets
  // its own card at the top instead.
  const focus =
    shared?.log && !sent && !talk && (reviews || []).some((r) => r.who?.handle === shared.profile.handle) ? shared.profile.handle : null;
  const sharedCard = shared?.profile && !focus && (sent || talk || shared.log) ? shared : null;

  return (
    <>
      {/* Back to where you were; opened from a shared link, to the show (its name is also under the title). */}
      <BackButton fallback={card.showRef || card.feedId ? showHref(card.showRef, card.feedId) : "/search"} />

      {sharedCard && (
        <section className="shared-by">
          <div className="row gap center">
            <Avatar person={shared.profile} size={44} />
            <p className="min0">
              {personHref(shared.profile.handle) ? (
                <Link href={personHref(shared.profile.handle)}>
                  <b>{shared.profile.display_name || `@${shared.profile.handle}`}</b>
                </Link>
              ) : (
                <b>{atHandle(shared.profile.handle)}</b>
              )}{" "}
              {talk ? "started this conversation." : sent ? "thinks you'd enjoy this." : shared.log?.hook ? "reviewed this." : `${logVerb(shared.log)} this.`}
            </p>
          </div>
          {shared.log && (shared.log.rating > 0 || shared.log.hook) && (
            <div className="shared-by__take">
              {shared.log.rating > 0 && <Stars value={Number(shared.log.rating)} size={18} />}
              {shared.log.hook && <p className="shared-by__hook">“{shared.log.hook}”</p>}
            </div>
          )}
          {shared.log && (
            <LogThread
              logUserId={shared.profile.id}
              episodeRef={card.ref}
              episodeId={card.id}
              defaultOpen
              id="thread"
              handle={shared.profile.handle}
              share={card}
              review={{ rating: shared.log.rating, hook: shared.log.hook }}
            />
          )}
        </section>
      )}

      <div className="ep-hero">
        <Art src={card.image} title={card.feedTitle} size={150} radius={24} className="art--shadow" />
      </div>

      <p className="eps__meta">
        {[shortDate(card.date), minutes(card.duration)].filter(Boolean).join(" · ")}
        {unavailable && <span className="eps__locked">No longer free</span>}
      </p>
      <h1 className="display ep-title" data-from={ep.from}>{card.title}</h1>
      {(card.showRef || card.feedId) && (
        <Link href={showHref(card.showRef, card.feedId)} className="ep-show">
          <Art src={artOf(show) || card.feedImage} title={card.feedTitle} size={36} radius={9} />
          <span>{card.feedTitle}</span>
        </Link>
      )}

      <div className="row gap wrap" style={{ margin: "20px 0 8px" }}>
        <PlayButton episode={unavailable ? { ...card, unavailable: true } : card} />
        {/* Spotify-only episodes can't play here: send people to Spotify instead. */}
        {!card.audio && /^https:\/\/open\.spotify\.com\//.test(e.link || "") && (
          <a href={e.link} className="btn btn--sm btn--shadow-sm" target="_blank" rel="noopener noreferrer">
            Listen on Spotify
          </a>
        )}
        <LogButton episode={card} shadow />
        <QueueButton episode={card} />
        {card.audio && <AddToBriefButton episode={card} />}
        <ShareButton episode={card} />
        <DownloadButton episode={card} />
      </div>

      {shared?.profile && !isDeletedHandle(shared.profile.handle) && <JoinNudge from={shared.profile.handle} />}

      <EpisodeLogs episodeId={card.id} episodeRef={card.ref} initial={reviews} focus={focus} episode={card} fanTalk={fanTalk} />
      <JsonLd data={episodeData({ card, description: e.description, path: `/episode/${card.ref || card.id}`, reviews: reviews || [] })} />

      {e.description && (
        <section>
          <h2 className="label">Show notes</h2>
          <Notes text={e.description} />
        </section>
      )}

      {/* Shown once the briefs are looked up, so the rest of the page never waits on it. */}
      <Suspense fallback={null}>
        <FeaturedInBriefs episode={card} />
      </Suspense>
    </>
  );
}
