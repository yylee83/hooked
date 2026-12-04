"use client";
// Show pages' episode list controls (Erin, 2026-11-27): the Newest | Oldest switch's links, and "Hide logged".
import { useSyncExternalStore } from "react";
import Link from "next/link";
import { noteReplace } from "./BackButton";
import { findLog, useStore } from "@/lib/store";

/** The sort: one pill showing the current order; tapping flips it, in place, so Back doesn't step through toggles. */
export function SortLink({ href, label, children, className = "show-eps__flip", current }) {
  return (
    <Link href={href} replace scroll={false} onClick={noteReplace} className={className} aria-label={label} aria-current={current ? "page" : undefined}>
      {children}
    </Link>
  );
}

// ---------- Hide logged ----------
// Remembered on this device for every show, like Apple's "hide played". Only signed in: logs live in your account.
const KEY = "hooked:hide-logged";
const EVENT = "hooked:hide-logged";
const readHide = () => {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
};
const subscribe = (fn) => {
  window.addEventListener(EVENT, fn);
  window.addEventListener("storage", fn);
  return () => (window.removeEventListener(EVENT, fn), window.removeEventListener("storage", fn));
};
function setHide(on) {
  try {
    if (on) localStorage.setItem(KEY, "1");
    else localStorage.removeItem(KEY);
  } catch {}
  window.dispatchEvent(new Event(EVENT));
}

/** Is "Hide logged" on and does it apply (signed in)? */
function useHiding() {
  const state = useStore();
  const on = useSyncExternalStore(subscribe, readHide, () => false);
  return { state, on: on && !!state?.user };
}

/** How many of these episodes you've logged; 0 when signed out (logs live in your account). */
function useLogged(episodes) {
  const { state, on } = useHiding();
  const logged = state?.user ? episodes.filter((e) => findLog(state, e)).length : 0;
  return { on, logged };
}

/** The toggle, beside the sort (Erin, 2026-12-04: to the left of it, not under it, to save space). Nothing unless
 *  you're signed in and logged one of these episodes. */
export function HideLoggedToggle({ episodes }) {
  const { on, logged } = useLogged(episodes);
  if (!logged) return null;
  return (
    <button type="button" className={`show-eps__toggle ${on ? "is-on" : ""}`} aria-pressed={on} onClick={() => setHide(!on)}>
      <span className="show-eps__dot" aria-hidden="true" /> Hide logged
    </button>
  );
}

/** Under the row, while it's on: how many are hidden, and a way to show them. */
export function HideLoggedNote({ episodes }) {
  const { on, logged } = useLogged(episodes);
  if (!on || !logged) return null;
  return (
    <p className="muted small show-eps__hidden" role="status">
      {logged === episodes.length ? `All ${logged} here are logged` : `${logged} logged hidden`} ·{" "}
      <button type="button" className="link-btn small" onClick={() => setHide(false)}>
        Show
      </button>
    </p>
  );
}

/** One episode row; hides itself when "Hide logged" is on and you've logged it. */
export function ShowEpisodeRow({ episode, className, children }) {
  const { state, on } = useHiding();
  if (on && findLog(state, episode)) return null;
  return <li className={className}>{children}</li>;
}
