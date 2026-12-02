// People who deleted their account but kept their reviews and replies show as "[deleted]", Reddit style (YY,
// 2026-12-01). Their handle becomes deleted-<8 letters>, which no one can pick, so the handle alone tells
// (migration 20261202120000_keep_deleted_reviews.sql). Use these wherever someone's handle is shown or linked.
export const isDeletedHandle = (handle) => typeof handle === "string" && handle.startsWith("deleted-");

// "@ana", or "[deleted]".
export const atHandle = (handle) => (isDeletedHandle(handle) ? "[deleted]" : `@${handle}`);

// Their profile page, or null (a deleted person has none).
export const personHref = (handle) => (handle && !isDeletedHandle(handle) ? `/u/${handle}` : null);
