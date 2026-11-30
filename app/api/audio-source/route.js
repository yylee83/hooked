// Where an episode's audio file really lives (YY, 2026-11-30: "Can't save this one" on Conan).
//
// Downloads are saved by the phone straight from the show's host (lib/downloads.js). Many feeds send the file through
// a chain of counting services first (Podtrac, Chartable and the like), and if any step in that chain doesn't let
// other websites save files, the whole download fails, even when the final host would allow it. This route follows the
// chain for the phone and answers with the last address, so the phone can save it from there.
//
// It never downloads or passes on the audio: it asks each step for the first byte only (a two-byte request is not a
// listen under the podcast industry's counting rules), and the phone then fetches the file itself, so the show's host
// still sees a real listener. Only episodes we know (our id or a Podcast Index number) are looked up, never any
// address someone sends us.
import { REF, loadEpisode } from "@/lib/catalog";
import { safeFetch } from "@/lib/safe-fetch";

const PI_ID = /^\d{1,15}$/;

export const dynamic = "force-dynamic";

export async function GET(req) {
  const params = new URL(req.url).searchParams;
  const key = params.get("ref") || params.get("id") || "";
  if (!REF.test(key) && !PI_ID.test(key)) return Response.json({ error: "bad id" }, { status: 400 });
  const { data } = await loadEpisode(key);
  const audio = data?.episode?.enclosureUrl;
  if (!audio) return Response.json({ error: "not found" }, { status: 404 });
  try {
    const res = await safeFetch(audio, { timeoutMs: 8000, maxRedirects: 8, readBody: false, headers: { Range: "bytes=0-0" } });
    if (!res.ok) return Response.json({ error: "unavailable" }, { status: 502 });
    // Never kept or shared: ad services can hand out a different, short-lived address on every request, and one
    // person's address may not work for someone else.
    return Response.json({ url: res.url }, { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return Response.json({ error: "unavailable" }, { status: 502 });
  }
}
