// Every category of Search's "In … explained" with stories (Erin, 2026-12-04), for when Search was saved before some
// were built (components/NewsExplainedClient.js asks for them right after the page opens). Builds what's missing, one
// at a time; each is then kept 3 hours (lib/news-explained.js). Public podcast information only.
import { NextResponse } from "next/server";
import { allExplained } from "@/lib/news-explained";
import { forWheel } from "@/lib/news-week";

export const dynamic = "force-dynamic";
export const maxDuration = 60; // the first builds of all six can take a while

export async function GET() {
  const categories = (await allExplained()).map(forWheel);
  // Shared by everyone: kept 10 minutes at Vercel's edge, then refreshed in the background.
  return NextResponse.json({ categories }, { headers: { "Cache-Control": "public, s-maxage=600, stale-while-revalidate=3000" } });
}
