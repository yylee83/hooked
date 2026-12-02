import Link from "next/link";
import BackButton from "./BackButton";
import Art from "./Art";
import { ClipChip, PlayButton, PlayCut } from "./Player";
import { HookShowPill, LogButton, QueueAll, QueueButton } from "./Social";
import BriefOwner from "./BriefOwner";
import MoreMenu from "./MoreMenu";
import { BriefShareButton } from "./Share";
import { briefQueue, briefSeconds, clipSeconds, clock } from "@/lib/clips";
import { minutes, shortDate } from "@/lib/format";
import { episodeHref, showHref } from "@/lib/addresses";
import { atHandle } from "@/lib/deleted-person";

// *word* in a dek becomes italic.
function Dek({ text = "" }) {
  return text.split("*").map((part, i) => (i % 2 ? <em key={i}>{part}</em> : <span key={i}>{part}</span>));
}

// One page for every brief, hand-made or made with the + button.
export default function BriefView({ brief, items, backHref = "/lists" }) {
  const mode = brief.mode || "clips";
  const usable = items.filter((it) => it.found !== false && (it.kind !== "show" || it.showRef || it.feedId));
  // What plays: each episode, and each whole show's newest episode (YY, 2026-11-30).
  const playable = usable.map((it) => (it.kind === "show" ? it.newest : it)).filter(Boolean);
  const segs = briefQueue(playable, mode);
  const total = briefSeconds(playable, mode);
  const anyClips = mode === "clips" && usable.some((it) => it.clips?.length && !it.clips[0].whole);
  const onCobalt = brief.color === "cobalt";

  const meta =
    brief.meta ||
    [`${usable.length} shows`, total ? `About ${minutes(total)}` : null, mode === "clips" ? `Just the parts on ${brief.topic}` : "Full episodes"]
      .filter(Boolean)
      .join(" · ");

  const queue = playable.map((it) => ({
    ...(it.episodeRef ? { episodeRef: it.episodeRef } : {}),
    ...(it.showRef ? { showRef: it.showRef } : {}),
    episodeId: it.episodeId,
    title: it.episode,
    feedId: it.feedId,
    feedTitle: it.show,
    image: it.image,
    from: `${brief.title} list`,
  }));

  return (
    <div className={`brief tone-${brief.color || "cobalt"}`}>
      <div className="brief__top">
        <BackButton fallback={backHref} />
        <div className="brief__top-end">
          {brief.sharePath && <BriefShareButton title={brief.title} path={brief.sharePath} count={usable.length} briefId={brief.id || brief.slug} />}
          <span className={`sticker ${onCobalt ? "" : "sticker--cobalt"}`}>List</span>
          {brief.authorId && brief.id && (
            <MoreMenu person={{ id: brief.authorId, handle: brief.author }} what={{ kind: "list", briefId: brief.id }} className="brief__more" />
          )}
        </div>
      </div>

      <h1 className="display h-xl">{brief.title}</h1>
      {brief.dek && (
        <p className="brief__dek">
          <Dek text={brief.dek} />
        </p>
      )}
      <p className="mono brief__meta">{meta}</p>
      {brief.author && <p className="brief__by">Made by {atHandle(brief.author)}</p>}
      {brief.authorId && <BriefOwner authorId={brief.authorId} briefId={brief.id} />}

      {segs.length > 0 && (
        <div className="cut">
          <PlayCut
            segs={segs}
            title={brief.title}
            tone={brief.color}
            label={anyClips ? `Play the cut · ${clock(total)}` : `Play all · ${minutes(total) || `${segs.length} episodes`}`}
          />
          {anyClips && (
            <p className="cut__note">
              {segs.length} clips, back to back, straight from each show's feed.
            </p>
          )}
        </div>
      )}

      {items.map((it, i) => {
        if (it.kind === "show") return <ShowItem key={`show-${it.showRef || it.feedId}-${i}`} it={it} />;
        const clips = mode === "clips" ? it.clips || [] : [];
        const partial = clips.length > 0 && !clips[0].whole;
        const label = partial
          ? `${clips.length} ${clips.length === 1 ? "CLIP" : "CLIPS"} · ${clock(clipSeconds(clips))}`
          : it.label || "FULL EPISODE";
        const ep = {
          id: it.episodeId,
          ref: it.episodeRef, // our short ids, added when the brief is saved
          showRef: it.showRef,
          title: it.episode,
          feedId: it.feedId,
          feedTitle: it.show,
          image: it.image,
          audio: it.audio,
          duration: it.duration,
        };
        return (
          <article key={`${it.episodeId || it.episode}-${i}`} className="brief__item">
            <div className="brief__show">
              <div className="row gap center min0">
                <Art src={it.image} title={it.show} size={52} radius={12} episodeRef={it.found !== false ? it.episodeRef : undefined} episodeId={it.found !== false ? it.episodeId : undefined} showRef={it.showRef} feedId={it.feedId} />
                {it.showRef || it.feedId ? (
                  <Link href={showHref(it.showRef, it.feedId)} className="muted" style={{ fontSize: 19 }}>
                    {it.show}
                  </Link>
                ) : (
                  <span className="muted" style={{ fontSize: 19 }}>
                    {it.show}
                  </span>
                )}
              </div>
              <span className="brief__label">{label}</span>
            </div>
            {(it.episodeRef || it.episodeId) && it.found !== false ? (
              <Link href={episodeHref(it.episodeRef, it.episodeId)} className="brief__ep" style={{ display: "block" }}>
                {it.episode}
              </Link>
            ) : (
              <p className="brief__ep">{it.episode}</p>
            )}
            {it.date > 0 && <p className="brief__date">{shortDate(it.date)}</p>}
            {it.caption ? (
              <p className="brief__caption">{it.caption}</p>
            ) : (
              it.angle && <span className={`pill ${i % 2 ? "pill--butter" : "pill--bubblegum"}`}>{it.angle}</span>
            )}

            {partial && (
              <>
                {clips[0].quote && <p className="clip-quote">“…{clips[0].quote}…”</p>}
                <div className="row gap-xs wrap" style={{ marginTop: 10 }}>
                  {clips.map((c) => (
                    <ClipChip key={c.start} seg={{ ep, start: c.start, end: c.end }} title={brief.title} label={`${clock(c.start)}–${clock(c.end)}`} />
                  ))}
                </div>
              </>
            )}
            {mode === "clips" && !partial && it.found !== false && it.transcript && it.transcript !== "timed" && (
              <p className="muted small" style={{ marginTop: 10 }}>
                No timed transcript published for this one, so it plays in full.
              </p>
            )}
            {it.found === false && (
              <p className="muted small" style={{ marginTop: 10 }}>
                Couldn't find this episode in Podcast Index yet.
              </p>
            )}

            {(it.episodeRef || it.episodeId) && it.found !== false && (
              <div className="brief__actions">
                <PlayButton episode={ep} />
                <LogButton episode={ep} />
                <QueueButton episode={ep} from={`${brief.title} list`} />
              </div>
            )}
          </article>
        );
      })}

      <QueueAll items={queue} tone={brief.color} />
    </div>
  );
}

// A whole show in a list: its cover and name (to the show page), a Hook show pill, and its newest episode to play.
function ShowItem({ it }) {
  const n = it.newest;
  const ep = n && {
    id: n.episodeId,
    ref: n.episodeRef,
    showRef: n.showRef,
    title: n.episode,
    feedId: n.feedId,
    feedTitle: n.show,
    image: n.image,
    audio: n.audio,
    duration: n.duration,
  };
  return (
    <article className="brief__item">
      <div className="brief__show">
        <div className="row gap center min0">
          <Art src={it.image} title={it.show} size={64} radius={14} showRef={it.showRef} feedId={it.feedId} />
          <span className="min0">
            <Link href={showHref(it.showRef, it.feedId)} className="brief__showname">
              {it.show}
            </Link>
            {it.author && <span className="muted brief__showby">{it.author}</span>}
          </span>
        </div>
        <span className="brief__label">WHOLE SHOW</span>
      </div>
      {it.caption && <p className="brief__caption">{it.caption}</p>}
      {ep && (
        <p className="brief__newest">
          Newest:{" "}
          <Link href={episodeHref(n.episodeRef, n.episodeId)} className="u-link">
            {n.episode}
          </Link>
          {n.date > 0 && <span className="muted"> · {shortDate(n.date)}</span>}
        </p>
      )}
      <div className="brief__actions">
        {ep && <PlayButton episode={ep} />}
        <HookShowPill episode={{ showRef: it.showRef, feedId: it.feedId, feedTitle: it.show, feedImage: it.image }} short />
      </div>
    </article>
  );
}
