// The link preview images' addresses, built the same way by the pages' link details and by the share buttons, so an
// early fetch from a share button warms the very address Messages will ask for. (Safe to use in the browser.)
// `review` is the sharer's rating and "What's the hook?" line. Each version of it gets its own address (`v`), so after
// a new or changed review, Messages and Vercel ask for a fresh picture instead of reusing the old one.
// `sent`: the review's author shared it themselves ("@x thinks you'd enjoy this"); otherwise the picture is just the
// review (someone sharing another person's review, YY 2026-12-02).
export const episodePreviewPath = (id, from, review, sent = true) => {
  const v = from ? reviewVersion(review) : "";
  const kind = from ? (sent ? { s: "1" } : { r: "1" }) : {};
  return `/api/og/episode?${new URLSearchParams({ id: String(id), ...(from ? { from } : {}), ...kind, ...(v ? { v } : {}) })}`;
};

// The address for sharing an episode with someone's review on it (`?from=<author>`).
// - Your own review, or a send: `s=1`, and the page says "@you thinks you'd enjoy this".
// - Someone else's review: `r=1`. The page opens on that review in "What listeners think", highlighted, and the preview
//   picture is the review. (The author never recommended it, so we don't say they did.)
// `v` changes whenever the review does, so Messages fetches a fresh preview instead of reusing a saved one.
export function reviewSharePath(ep, author, review, sharer) {
  const own = !!author && author === sharer;
  const v = author ? reviewVersion(review) : "";
  const q = new URLSearchParams({ ...(author ? { from: author, ...(own ? { s: "1" } : { r: "1" }) } : {}), ...(v ? { v } : {}) });
  const s = q.toString();
  return `/episode/${ep.ref || ep.id}${s ? `?${s}` : ""}`;
}

// Did the person in `?from=` send this link themselves? Yes with `s=1` (own shares and sends since 2026-12-02), and
// for older own shares, which carried `v` (a review fingerprint) and no `r`. Any other `?from=` (a profile, a
// notification, someone else sharing their review) just points at their review.
export const sentByAuthor = (q = {}) => q.s === "1" || (!!q.v && q.r !== "1");

// A short fingerprint of a review: the same review always gives the same one. Empty when there's nothing to show.
export function reviewVersion(review) {
  const rating = Number(review?.rating) || 0;
  const hook = String(review?.hook || "").trim();
  if (!rating && !hook) return "";
  let h = 2166136261;
  for (const ch of `${rating}|${hook}`) h = Math.imul(h ^ ch.codePointAt(0), 16777619) >>> 0;
  return h.toString(36);
}
export const briefPreviewPath = (key) => `/api/og/brief?${new URLSearchParams({ b: String(key) })}`;

// Ask for a preview image in the background so it's drawn and stored before someone shares the link.
export function warmPreview(path) {
  if (typeof window === "undefined" || !path) return;
  try {
    fetch(path, { priority: "low" }).catch(() => {});
  } catch {}
}
