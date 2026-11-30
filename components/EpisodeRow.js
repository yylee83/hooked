import Link from "next/link";
import Art from "./Art";
import { PlayButton } from "./Player";
import { LogButton, QueueButton } from "./Social";
import { minutes, shortDate } from "@/lib/format";
import { episodeHref, showHref } from "@/lib/addresses";

// One episode in a list: art, show, title, date and length, Play and Log it. `children` go under the
// buttons (e.g. what friends said about it, in Search's Friends' episodes). `tag` leads the date line ("Guest").
export default function EpisodeRow({ ep, showArt = true, desc, tag, children }) {
  return (
    <li className="eps__row">
      <div className="row gap">
        {showArt && <Art src={ep.image} title={ep.feedTitle} size={64} radius={12} episodeRef={ep.ref} episodeId={ep.id} />}
        <div className="min0 grow">
          <p className="eps__meta">{[tag, shortDate(ep.date), minutes(ep.duration)].filter(Boolean).join(" · ")}</p>
          <Link href={episodeHref(ep.ref, ep.id)} className="eps__title" style={{ display: "block" }}>
            {ep.title}
          </Link>
          {showArt && (ep.feedId || ep.showRef) && (
            <Link href={showHref(ep.showRef, ep.feedId)} className="muted small" style={{ display: "block", marginBottom: 10 }}>
              {ep.feedTitle}
            </Link>
          )}
          {desc && <p className="eps__desc">{desc}</p>}
          <div className="row gap">
            <PlayButton episode={ep} />
            <LogButton episode={ep} />
            <QueueButton episode={ep} />
          </div>
          {children}
        </div>
      </div>
    </li>
  );
}
