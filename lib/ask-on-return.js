// Asking when you're back (Erin, 2026-12-03). Most listening happens with the phone locked or in another app, so an
// episode usually finishes (or is autologged) while Hooked isn't on screen. Its question then goes to My log marked
// `away`; the next time you open Hooked or come back to it on that device, the newest one, if it finished in the last
// 12 hours, is asked in the player ("✓ Logged · How was it?" or "✓ Finished · log it?"). Only one, and only once: the
// rest stay on My log, and ✕ sends it there for good. Plain functions over lib/finished.js's saved entries
// ({ [key]: { ep, at, stage, u, away } }), so scripts/check-ask-on-return.mjs can test them.

export const RETURN = 12 * 3600_000; // how long after finishing it's still asked about when you're back

/** You're back: the entries with the newest recent `away` one asked about in the player, and every `away` mark
 *  cleared. Leaves the others alone (and asks nothing new if a question is already open). Null when nothing changes. */
export function askOnReturnIn(all, now) {
  const away = Object.keys(all).filter((k) => all[k].away);
  if (!away.length) return null;
  const open = Object.values(all).some((v) => v.stage === "prompt");
  const newest = open
    ? null
    : away
        .filter((k) => all[k].stage === "later" && all[k].ep && now - all[k].at < RETURN)
        .sort((a, b) => all[b].at - all[a].at)[0];
  const next = { ...all };
  for (const k of away) {
    const { away: _away, ...entry } = next[k];
    next[k] = k === newest ? { ...entry, stage: "prompt" } : entry;
  }
  return next;
}

/** On opening Hooked: a question still open when the page closed (iPhone can close Hooked in the background) goes to
 *  My log, marked to be asked again when you're back. */
export const settleOpen = (all) =>
  Object.fromEntries(Object.entries(all).map(([k, v]) => [k, v.stage === "prompt" ? { ...v, stage: "later", away: true } : v]));
