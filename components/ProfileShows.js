"use client";
// A profile's "Hooked on": the newest 4 show tiles, then "See all N shows" opens the rest in place (Erin, 2026-12-04).
import { useState } from "react";
import Link from "next/link";
import Art from "@/components/Art";
import { showHref } from "@/lib/addresses";
import { plural } from "@/lib/format";

const FIRST = 4;

export default function ProfileShows({ shows }) {
  const [open, setOpen] = useState(false);
  const shown = open ? shows : shows.slice(0, FIRST);
  return (
    <>
      <div className="hooked-on">
        {shown.map((s) => (
          <Link key={s.show_ref || s.feed_id} href={showHref(s.show_ref, s.feed_id)} aria-label={s.title || "Show"}>
            <Art src={s.image} title={s.title || ""} size="100%" radius={18} className="art--fluid" />
          </Link>
        ))}
      </div>
      {!open && <p className="muted">{shown.map((s) => s.title).join(" · ")}</p>}
      {shows.length > FIRST && (
        <button className="btn profile-shows__more" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
          {open ? "Show fewer" : `See all ${plural(shows.length, "show")}`}
        </button>
      )}
    </>
  );
}
