// When Hooked logs an episode for you (Erin, 2026-12-02; 3 minutes / 10% since 2026-12-03, was 4 / 15%): with 3
// minutes left, or in the last 10% of a short episode, whichever comes later (and by the last minute for very short
// ones), once you've heard at least half of it in Hooked's player (so dragging to the end doesn't count). Many
// episodes end with ads, so it doesn't wait for the very end. Then it asks how it was (components/FinishPrompt.js).
// Plain functions, so scripts/check-autolog.mjs can test them.

export const LEFT = 3 * 60; // seconds before the end
export const SHARE = 0.1; // or the last 10%, for short episodes
export const HEARD = 0.5; // at least half heard
export const LAST_MINUTE = 60; // never later than this before the end, when the player counts it as finished

/** Seconds into the episode when it gets logged (Infinity when the length isn't known). */
export function autologAt(duration) {
  if (!(duration > 0)) return Infinity;
  return duration - Math.max(LAST_MINUTE, Math.min(LEFT, duration * SHARE));
}

/** `t`: where the player is; `heard`: seconds actually played of this episode. */
export const shouldAutolog = ({ duration, t, heard }) => duration > 0 && t >= autologAt(duration) && heard >= duration * HEARD;

/** On unless you turned it off in Settings (profiles.autolog). */
export const autologOn = (profile) => profile?.autolog !== false;

/** A log that has neither stars nor a review yet: what "How was it?" asks about. */
export const needsRating = (log) => !!log && !(Number(log.rating) > 0) && !String(log.hook || "").trim();
