"use client";
// Top of My log's Episodes tab: episodes you finished in Hooked's player that still need something from you, each
// for 3 days (lib/finished.js; the same list on every device, lib/finished-sync.js). Two kinds:
// - "Rate what you just heard" (Erin, 2026-12-02): autologged episodes (lib/autolog-rule.js) with no stars or review
//   yet, whose "How was it?" you closed or missed. Tap stars, then Save; or Write a review; ✕ leaves it logged.
// - "Finished, not logged": with autolog off (or if it couldn't save), as before: Log it or Skip.
import { useEffect, useState } from "react";
import Link from "next/link";
import Art from "./Art";
import { RatingInput } from "./LogSheet";
import { addLog, findLog, useStore } from "@/lib/store";
import { logHref } from "@/lib/addresses";
import { haptic } from "@/lib/haptics";
import { doneFinished, skipFinished, useFinished } from "@/lib/finished";
import { needsRating } from "@/lib/autolog-rule";

function when(at) {
  const days = Math.floor((new Date().setHours(0, 0, 0, 0) - new Date(at).setHours(0, 0, 0, 0)) / 86400_000);
  if (days <= 0) return "finished today";
  if (days === 1) return "finished yesterday";
  return `finished ${new Date(at).toLocaleDateString("en-US", { weekday: "long" })}`;
}

function RateRow({ ep, at, log }) {
  const [rating, setRating] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  async function save() {
    if (saving || !rating) return;
    haptic("success");
    setSaving(true);
    setError("");
    try {
      await addLog({ ...ep, ...log, rating }); // keeps the log, adds the stars; the list then lets it go
    } catch (e) {
      setError(`Couldn't save (${e?.message || "unknown error"}). Try again.`);
      setSaving(false);
    }
  }
  return (
    <li className="finished-list__row">
      <Art src={ep.image} title={ep.feedTitle} size={52} radius={12} episodeRef={ep.ref} episodeId={ep.id} />
      <div className="min0 grow">
        <div className="finished-list__top">
          <p className="title-sm finished-list__title">{ep.title}</p>
          <button type="button" className="mini__close finished-list__skip" onClick={() => skipFinished(ep)} aria-label={`Skip rating ${ep.title}`}>
            <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
            </svg>
          </button>
        </div>
        <p className="small finished-list__when">
          {ep.feedTitle} · {when(at)}
        </p>
        <div className="finished-list__rate">
          <RatingInput value={rating} onChange={setRating} size={28} />
          {rating > 0 ? (
            <button type="button" className="btn btn--sm btn--cobalt" onClick={save} disabled={saving}>
              {saving ? "Saving…" : "Save"}
            </button>
          ) : (
            <Link href={logHref(ep.ref, ep.id)} className="finished-list__review">
              Write a review
            </Link>
          )}
        </div>
        {error && <p className="small nudge">{error}</p>}
      </div>
    </li>
  );
}

export default function FinishedNotLogged() {
  const state = useStore();
  const all = useFinished().filter((f) => f.stage === "later");
  const rows = all.map((f) => ({ ...f, log: findLog(state, f.ep) }));
  const toRate = rows.filter((f) => needsRating(f.log));
  const toLog = rows.filter((f) => !f.log);
  // Rated or reviewed since (here, the log sheet, another device): nothing left to ask, here and in your account.
  const settled = rows.filter((f) => f.log && !needsRating(f.log));
  useEffect(() => {
    settled.forEach((f) => doneFinished(f.ep));
  }, [settled.length]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!toRate.length && !toLog.length) return null;
  return (
    <>
      {toRate.length > 0 && (
        <section className="finished-list finished-list--rate" aria-label="Rate what you just heard">
          <h2 className="mono small finished-list__head">Rate what you just heard</h2>
          <p className="small finished-list__intro">Logged for you when you finished. Add stars or a review.</p>
          <ul>
            {toRate.map((f) => (
              <RateRow key={f.ep.ref || f.ep.id} ep={f.ep} at={f.at} log={f.log} />
            ))}
          </ul>
        </section>
      )}
      {toLog.length > 0 && (
        <section className="finished-list" aria-label="Finished, not logged">
          <h2 className="mono small finished-list__head">Finished, not logged</h2>
          <ul>
            {toLog.map(({ ep, at }) => (
              <li key={ep.ref || ep.id} className="finished-list__row">
                <Art src={ep.image} title={ep.feedTitle} size={52} radius={12} episodeRef={ep.ref} episodeId={ep.id} />
                <div className="min0 grow">
                  <p className="title-sm finished-list__title">{ep.title}</p>
                  <p className="muted small">
                    {ep.feedTitle} · {when(at)}
                  </p>
                  <div className="finished-list__btns">
                    <Link href={logHref(ep.ref, ep.id)} className="btn btn--sm btn--butter">
                      Log it
                    </Link>
                    <button className="btn btn--sm" onClick={() => skipFinished(ep)}>
                      Skip
                    </button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
