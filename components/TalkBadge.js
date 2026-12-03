"use client";
// The pink "Fan Talk" pill on the shows that have a Talk tab (YY, 2026-12-03: "a badge to show they have a fan
// community"). Only those shows (`talkOn` in lib/show-talk.js). On the show page: on a computer, hovering shows what it
// is and clicking opens the Talk tab; on a phone (no hover), tapping shows what it is instead (YY: the Talk tab is right
// below). Inside a search row (already a link) it's just a label, with the same note on hover.
import { useEffect, useRef, useState } from "react";
import Link from "next/link";

const TIP = "This show has its own Fan Talk page, where listeners can talk about every episode.";

const Bubble = () => (
  <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinejoin="round">
    <path d="M4 5h16v11H9l-5 4z" />
  </svg>
);

export default function TalkBadge({ href, small = false }) {
  const cls = `talk-badge ${small ? "talk-badge--sm" : ""}`;
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  // A tap anywhere else closes the note.
  useEffect(() => {
    if (!open) return;
    const close = (e) => ref.current && !ref.current.contains(e.target) && setOpen(false);
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [open]);

  if (href) {
    const onClick = (e) => {
      if (typeof window === "undefined" || !window.matchMedia("(hover: none)").matches) return; // computers: open Talk
      e.preventDefault();
      setOpen((o) => !o);
    };
    return (
      <span className="talk-badge__wrap" ref={ref}>
        <Link href={href} replace scroll={false} className={cls} data-tip={TIP} aria-label={`Fan Talk. ${TIP}`} aria-expanded={open} onClick={onClick}>
          <Bubble /> Fan Talk
        </Link>
        {open && (
          <span className="talk-badge__note" role="status">
            {TIP}
          </span>
        )}
      </span>
    );
  }
  return (
    <span className={cls} data-tip={TIP} aria-label={`Fan Talk. ${TIP}`}>
      <Bubble /> Fan Talk
    </span>
  );
}
