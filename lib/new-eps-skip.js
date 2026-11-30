// Home's "New from your shows" leaves out episodes you've already got to (Erin, 2026-11-30): logged, started
// (a saved spot, lib/progress.js), finished in the player (lib/finished.js, even if you skipped logging it), or
// playing now. Plain data in, so scripts/check-new-eps-skip.mjs can test it.

const add = (out, ...ks) => {
  for (const k of ks) if (k != null && k !== "") out.add(String(k));
};

// Every id (our short id or Podcast Index number) of an episode you've got to.
export function listenedKeys({ logs = [], spots = {}, finished = {}, current = null } = {}) {
  const out = new Set();
  for (const l of logs) add(out, l.ref, l.id);
  add(out, ...Object.keys(spots || {}));
  for (const [k, v] of Object.entries(finished || {})) add(out, k, v?.ep?.ref, v?.ep?.id);
  if (current) add(out, current.ref, current.id);
  return [...out];
}

export const isListened = (set, ep) => (ep?.ref != null && set.has(String(ep.ref))) || (ep?.id != null && set.has(String(ep.id)));
