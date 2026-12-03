// The player couldn't play an episode: is its audio gone or locked behind a subscription? (Erin, 2026-12-02: a listener
// couldn't play Hysterical; its episodes had moved to Audible and the old audio said "not found".) The server checks
// the episode's own audio address (from our tables or Podcast Index, never one the app sends), asking for just its
// first bytes. Missing (404/410) or locked (401/403): it marks the episode (episodes.unavailable_at), so show and
// episode pages say "No longer free". Playing fine: the mark is cleared. Other answers (timeouts, 5xx) change nothing.
import { NextResponse } from "next/server";
import { publicDb } from "@/lib/supabase/public";
import { episodeRefFor } from "@/lib/catalog";
import { adminDb } from "@/lib/supabase/admin";
import { getEpisode } from "@/lib/podcastindex";
import { safeFetch } from "@/lib/safe-fetch";

export const dynamic = "force-dynamic";

const REF = /^[a-z2-9]{8}$/;
const GONE = new Set([401, 403, 404, 410]);

async function audioOf(ref, id) {
  if (ref) {
    const { data } = (await publicDb()?.from("episodes").select("audio_url, podcastindex_id").eq("id", ref).maybeSingle()) || {};
    if (data?.audio_url) return { url: data.audio_url, ref };
    if (data?.podcastindex_id) id = String(data.podcastindex_id);
  }
  if (id) {
    const ep = await getEpisode(id).catch(() => null);
    // Known only by Podcast Index's number: get (or make) our entry, so the mark can be saved on it.
    if (ep?.enclosureUrl) return { url: ep.enclosureUrl, ref: ref || (await episodeRefFor(id).catch(() => null)) };
  }
  return null;
}

export async function POST(request) {
  const body = await request.json().catch(() => ({}));
  const ref = REF.test(String(body.ref || "")) ? String(body.ref) : null;
  const id = /^\d{1,15}$/.test(String(body.id || "")) ? String(body.id) : null;
  if (!ref && !id) return NextResponse.json({ error: "ref or id needed" }, { status: 400 });
  const found = await audioOf(ref, id);
  if (!found) return NextResponse.json({ unavailable: false, checked: false });

  let status = 0;
  try {
    const res = await safeFetch(found.url, {
      timeoutMs: 6000,
      maxRedirects: 8, // podcast audio usually passes through a few tracking redirects
      readBody: false,
      headers: { Range: "bytes=0-1", "User-Agent": "Hooked/1.0 (+https://hookedonpods.com)" },
    });
    status = res.status;
  } catch {
    return NextResponse.json({ unavailable: false, checked: false });
  }
  const unavailable = GONE.has(status);
  const playable = status >= 200 && status < 300;
  const db = adminDb();
  if (db && found.ref && (unavailable || playable)) {
    const q = db.from("episodes").update({ unavailable_at: unavailable ? new Date().toISOString() : null }).eq("id", found.ref);
    await (unavailable ? q : q.not("unavailable_at", "is", null)).then(() => {}, () => {});
  }
  return NextResponse.json({ unavailable, checked: true, status });
}
