// The pink "Fan Talk" pill on the shows that have a Talk tab (YY, 2026-12-03: "a badge to show they have a fan
// community"). Only those shows (`talkOn` in lib/show-talk.js). On the show page it opens the Talk tab; inside a search
// row (already a link) it's just a label.
import Link from "next/link";

const Bubble = () => (
  <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinejoin="round">
    <path d="M4 5h16v11H9l-5 4z" />
  </svg>
);

// Hovering (on a computer) explains it, YY 2026-12-03.
const TIP = "This show has its own Fan Talk page, where listeners talk about every episode.";

export default function TalkBadge({ href, small = false }) {
  const cls = `talk-badge ${small ? "talk-badge--sm" : ""}`;
  if (href)
    return (
      <Link href={href} replace scroll={false} className={cls} data-tip={TIP} aria-label={`Fan Talk. ${TIP} Open it.`}>
        <Bubble /> Fan Talk
      </Link>
    );
  return (
    <span className={cls} data-tip={TIP} aria-label={`Fan Talk. ${TIP}`}>
      <Bubble /> Fan Talk
    </span>
  );
}
