// Show-name suggestions for Search's box, as you type (components/SearchBox.js; YY, 2026-12-03).
// Mostly from lib/show-directory.json, well-known shows from Apple's charts (scripts/make-show-directory.mjs), which
// also catches small typos. When those run short, shows Hooked already has and Apple's own search fill in, but only
// with names that start the way you're typing (no typo guesses for shows we can't tell are well known).
import { NextResponse } from "next/server";
import directory from "@/lib/show-directory.json";
import { prepare, suggestShows } from "@/lib/show-suggest";
import { norm } from "@/lib/rank";
import { appleShows } from "@/lib/itunes";
import { publicDb } from "@/lib/supabase/public";
import { showHref } from "@/lib/addresses";

let prepared = null;
const known = () => (prepared ||= directory.map(([name, author, appleId, pop]) => prepare({ name, author, appleId, pop })));

// Shows less known than the chart ones: never matched on typos (see TYPO_MIN_POP).
const OTHER_POP = 300;

async function ourShows(q) {
  const db = publicDb();
  if (!db) return [];
  const { data } = await db
    .from("shows")
    .select("id, apple_id, title, author")
    .or(`title.ilike.${q}%,title.ilike.the ${q}%`)
    .limit(8);
  return (data || []).filter((r) => r.title).map((r) => prepare({ name: r.title, author: r.author || "", appleId: r.apple_id ? String(r.apple_id) : "", showRef: r.id, pop: OTHER_POP }));
}

async function fromApple(q) {
  const rows = await Promise.race([appleShows(q, 8), new Promise((r) => setTimeout(() => r([]), 1500))]);
  return rows.map((r) => prepare({ name: r.title, author: r.author, appleId: r.itunesId, pop: OTHER_POP - r.appleRank }));
}

export async function GET(request) {
  const text = (new URL(request.url).searchParams.get("q") || "").slice(0, 80);
  const q = norm(text);
  if (q.replace(/ /g, "").length < 2) return NextResponse.json({ shows: [] });

  let found = suggestShows(text, known());
  // Not enough well-known matches: look a little wider, still only names that start the way you're typing.
  if (found.length < 3 && q.length >= 4) {
    const [ours, apple] = await Promise.all([ourShows(q).catch(() => []), fromApple(text).catch(() => [])]);
    const have = new Set(found.map((s) => s.appleId).filter(Boolean));
    const extra = [...ours, ...apple].filter((s) => !s.appleId || !have.has(s.appleId));
    found = suggestShows(text, [...found, ...extra]);
  }

  // Open shows we already have straight away; the rest come in through their Apple id when tapped.
  const db = publicDb();
  const missing = found.filter((s) => !s.showRef && s.appleId).map((s) => Number(s.appleId));
  const refs = new Map();
  if (db && missing.length) {
    const { data } = await db.from("shows").select("id, apple_id").in("apple_id", missing);
    for (const r of data || []) refs.set(String(r.apple_id), r.id);
  }
  const shows = found
    .map((s) => {
      const ref = s.showRef || refs.get(s.appleId);
      const href = ref ? showHref(ref) : s.appleId ? `/show/apple/${s.appleId}` : null;
      return href ? { name: s.name, author: s.author, href } : null;
    })
    .filter(Boolean);
  return NextResponse.json({ shows }, { headers: { "Cache-Control": "public, max-age=600, s-maxage=86400" } });
}
