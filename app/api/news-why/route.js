// Why Search's "In … explained" shows what it shows (team check, 2026-11-25): the shows found, the possible stories, and
// why a story has no Go deeper. Public podcast information only; from the same saved copy as Search.
// ?cat=sports explains one category (Erin, 2026-12-04; lib/news-categories.js); the news by default.
import { NextResponse } from "next/server";
import { newsExplained } from "@/lib/news-explained";
import { categoryOf } from "@/lib/news-categories";

export const dynamic = "force-dynamic";

export async function GET(request) {
  const cat = new URL(request.url).searchParams.get("cat") || "news";
  if (!categoryOf(cat)) return NextResponse.json({ error: "Unknown category" }, { status: 404 });
  const n = await newsExplained(cat);
  return NextResponse.json({
    category: cat,
    builtAt: n.builtAt ? new Date(n.builtAt * 1000).toISOString() : null,
    shown: n.topics.map((t) => `${t.topic}${t.deeper.length ? "" : " (catch up only)"}`),
    ...n.why,
  });
}
