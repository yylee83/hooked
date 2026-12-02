"use client";
// How much of each episode you've actually heard in Hooked's player on this device, across visits, so autolog
// (lib/autolog-rule.js) only logs episodes you mostly listened to, not ones dragged to the end. Kept in localStorage
// as hooked:heard { [episode key]: { s: seconds heard, u: last change } }, forgotten after 30 days.

const KEY = "hooked:heard";
const FORGET = 30 * 86400_000;
const SAVE_EVERY = 5_000;
const keyOf = (ep) => (ep?.ref || ep?.id != null ? String(ep.ref || ep.id) : "");

let all = null;
let lastSave = 0;

function load() {
  if (all) return all;
  try {
    all = JSON.parse(window.localStorage.getItem(KEY) || "{}") || {};
  } catch {
    all = {};
  }
  const now = Date.now();
  for (const [k, v] of Object.entries(all)) if (!v || now - v.u > FORGET) delete all[k];
  return all;
}

function save(force = false) {
  if (!all || (!force && Date.now() - lastSave < SAVE_EVERY)) return;
  lastSave = Date.now();
  try {
    window.localStorage.setItem(KEY, JSON.stringify(all));
  } catch {}
}

/** Seconds heard of this episode, under either of its ids (our short one or Podcast Index's number). */
export function heardOf(ep) {
  const a = load();
  const ids = [ep?.ref, ep?.id != null ? String(ep.id) : null].filter(Boolean);
  return ids.reduce((sum, k) => Math.max(sum, a[k]?.s || 0), 0);
}

/** The player played `seconds` more of this episode. */
export function addHeard(ep, seconds) {
  const k = keyOf(ep);
  if (!k || !(seconds > 0)) return;
  const a = load();
  // Known by Podcast Index's number until now: carry it over to our id.
  const old = ep.ref && ep.id != null ? a[String(ep.id)] : null;
  const had = Math.max(a[k]?.s || 0, old?.s || 0);
  if (old && k !== String(ep.id)) delete a[String(ep.id)];
  a[k] = { s: had + seconds, u: Date.now() };
  save();
}

/** Write it out now (the player calls this when it pauses). */
export const flushHeard = () => save(true);
