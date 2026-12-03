"use client";
// Takes the player's place near the end of an episode (lib/finished.js). Two kinds:
// - Autologged (Erin, 2026-12-02; lib/autolog-rule.js): "✓ Logged · How was it?". The episode is already logged with
//   no stars; pick stars and/or write "What did you think?", then Save (nothing is saved until then). "+ Hook show" and
//   Save are the same size. Undo log takes the log back, and that episode isn't autologged again.
// - Autolog off, or it couldn't save: "✓ Finished · log it?" in the last minute, as before: stars, then Log it.
// Either way ✕ sends it to My log for later, and "Hook show" hooks the show (its own choice, Decision 6). It stays
// ("Saving…") until saved, so a failed save says so, then shows "✓ Saved" / "✓ Logged" for a moment.
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import Art from "./Art";
import Stars from "./Stars";
import { RatingInput } from "./LogSheet";
import { addLog, deleteLog, findLog, getState, sameEpisode, useStore } from "@/lib/store";
import { haptic } from "@/lib/haptics";
import { HookShowPill } from "./Social";
import { logHref } from "@/lib/addresses";
import { askLater, doneFinished, skipFinished } from "@/lib/finished";
import { needsRating } from "@/lib/autolog-rule";

const STEP_ASIDE = 60_000; // once the next episode is playing, give the player back after a minute
const SHOW_DONE = 2_200; // how long "✓ Logged" stays before the player comes back

export default function FinishPrompt({ entry, current }) {
  const { ep } = entry;
  const router = useRouter();
  // Autologged: the episode was already logged, without stars or a review, when this opened.
  const [auto] = useState(() => needsRating(findLog(getState(), ep)));
  const [rating, setRating] = useState(0);
  const [hook, setHook] = useState("");
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(null); // { rating } once saved
  const [error, setError] = useState("");
  const movedOn = !!current && !sameEpisode(current, ep);
  const store = useStore();
  const log = findLog(store, ep);
  // Settled somewhere else (the log sheet, another device) while we were asking: nothing left to ask.
  const settled = !saving && !done && (auto ? !log || !needsRating(log) : !!log);

  useEffect(() => {
    if (settled) doneFinished(ep);
  }, [settled, ep]);

  useEffect(() => {
    if (!movedOn || saving || done) return;
    const t = setTimeout(() => askLater(ep), STEP_ASIDE);
    return () => clearTimeout(t);
  }, [movedOn, saving, done, ep]);

  // After "✓ Logged" has been seen, give the player back.
  useEffect(() => {
    if (!done) return;
    const t = setTimeout(() => doneFinished(ep), SHOW_DONE);
    return () => clearTimeout(t);
  }, [done, ep]);

  async function save() {
    if (saving) return;
    haptic("success");
    setSaving(true);
    setError("");
    try {
      // Autologged: keep the log (and anything else on it), adding the stars and review.
      await addLog(auto && log ? { ...ep, ...log, rating, hook: hook.trim() } : { ...ep, rating, hook: "" });
      setDone({ rating });
    } catch (e) {
      // A banned word comes back as "Please edit out …" (lib/clean-words.js): show it as it is.
      setError(e?.code === "HKW01" ? e.message : `Couldn't save (${e?.message || "unknown error"}). Try again.`);
    }
    setSaving(false);
  }

  async function undo() {
    if (saving) return;
    setSaving(true);
    try {
      if (log) await deleteLog(log);
      skipFinished(ep); // don't log it again, or ask about it
    } catch (e) {
      setError(e?.message ? `Couldn't undo: ${e.message}` : "Couldn't undo. Try again.");
    }
    setSaving(false);
  }

  if (settled) return null;

  if (done) {
    return (
      <div className="mini finish-prompt">
        <div className="mini__inner finish-prompt__done" role="status">
          <p className="finish-prompt__done-line">
            <span>{auto ? "✓ Saved" : "✓ Logged"}</span>
            {done.rating > 0 && <Stars value={done.rating} size={16} />}
          </p>
          <button className="finish-prompt__more" onClick={() => (doneFinished(ep), router.push("/me"))}>
            See it in My log ›
          </button>
        </div>
      </div>
    );
  }

  const close = (
    <button className="mini__close" onClick={() => askLater(ep)} aria-label="Not now">
      <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
        <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
      </svg>
    </button>
  );
  const top = (
    <div className="mini__top">
      <Art src={ep.image} title={ep.feedTitle} size={46} radius={10} episodeRef={ep.ref} episodeId={ep.id} />
      <div className="mini__text">
        <p className="mini__title">{ep.title}</p>
        <p className="mini__show">{ep.feedTitle}</p>
      </div>
    </div>
  );

  if (auto) {
    const empty = !rating && !hook.trim();
    return (
      <div className="mini finish-prompt">
        <div className="mini__inner">
          <div className="finish-prompt__head">
            <p className="finish-prompt__label mono">✓ Logged · How was it?</p>
            {close}
          </div>
          {top}
          <div className="finish-prompt__stars">
            <RatingInput value={rating} onChange={setRating} size={36} />
          </div>
          <label className="finish-prompt__hook-label" htmlFor="finish-hook">
            What did you think? <span className="muted">(optional)</span>
          </label>
          <input
            id="finish-hook"
            className="input finish-prompt__hook"
            maxLength={280}
            placeholder="One line on what got you"
            spellCheck
            autoCorrect="on"
            autoCapitalize="sentences"
            value={hook}
            onChange={(e) => (setHook(e.target.value), setError(""))}
          />
          <div className="finish-prompt__row finish-prompt__row--even">
            <HookShowPill episode={ep} short />
            <button className="btn btn--cobalt finish-prompt__save" disabled={saving || empty} onClick={save}>
              {saving ? "Saving…" : "Save"}
            </button>
          </div>
          {error && <p className="small finish-prompt__error">{error}</p>}
          <p className="finish-prompt__note">
            Tap Save to keep your stars and review. ·{" "}
            <button type="button" className="link-btn finish-prompt__undo" onClick={undo} disabled={saving}>
              Undo log
            </button>
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="mini finish-prompt">
      <div className="mini__inner">
        <div className="finish-prompt__head">
          <p className="finish-prompt__label mono">✓ Finished · log it?</p>
          {close}
        </div>
        {top}
        <div className="finish-prompt__stars">
          <RatingInput value={rating} onChange={setRating} size={36} />
        </div>
        <div className="finish-prompt__row">
          <HookShowPill episode={ep} short />
          <button className="btn btn--cobalt finish-prompt__save" disabled={saving} onClick={save}>
            {saving ? "Saving…" : "Log it"}
          </button>
        </div>
        {error && <p className="small finish-prompt__error">{error}</p>}
        <Link href={`${logHref(ep.ref, ep.id)}${rating ? `?stars=${rating}` : ""}`} className="finish-prompt__more" onClick={() => askLater(ep)}>
          Add what you thought ›
        </Link>
      </div>
    </div>
  );
}
