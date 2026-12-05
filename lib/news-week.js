// The date pill of Search's "In … explained": "Nov 19–25", or "Nov 28 – Dec 4" across months. `since` is the start of a
// category's window (4 days for the news, 7 for the rest), counted in whole days. Shared by the page and /api/explained.
const day = (t, opts) => new Date(t * 1000).toLocaleDateString("en-US", { timeZone: "America/New_York", ...opts });

export function weekLabel(since, until) {
  if (!since || !until) return "";
  since += 86400;
  const a = day(since, { month: "short" });
  const b = day(until, { month: "short" });
  return a === b ? `${a} ${day(since, { day: "numeric" })}–${day(until, { day: "numeric" })}` : `${a} ${day(since, { day: "numeric" })} – ${b} ${day(until, { day: "numeric" })}`;
}

/** A category as the page's wheel uses it: the date pill instead of the raw times. */
export const forWheel = ({ since, builtAt, ...c }) => ({ ...c, week: weekLabel(since, builtAt) });
