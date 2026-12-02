// How valuable a review is, from what people did with it. Used to order reviews, in the browser and on the server.
// Older reactions, from before the change (until the database update converts them).
const LEGACY = { same: "agree", ooh: "agree", great: "agree" };

export function reviewScore({ reactions = [], comments = [], hook = "" } = {}) {
  const n = (k) => reactions.filter((r) => (LEGACY[r.kind] || r.kind) === k).length;
  // "Adding it" (made someone want to listen) counts most, then thumbs up, then replies. Thumbs down counts against
  // it, so the reviews people liked rise and the ones they didn't sink, like Reddit (YY, 2026-12-02).
  return n("adding") * 3 + n("agree") * 2 - n("disagree") + comments.length * 1.5 + (hook ? Math.min(1, hook.length / 160) : 0); // a longer review only breaks ties;
}
