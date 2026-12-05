// Builds the categories of Search's "In … explained" that aren't saved yet (Erin, 2026-12-05: Search must never wait for
// them). Search's page calls this quietly when it was saved without some; the builds run after the answer is sent, one
// at a time, and Search's next regular refresh (every 15 minutes) shows them. Saved categories answer at once, so
// extra calls cost almost nothing. Public podcast information only.
import { NextResponse, after } from "next/server";
import { warmCategories } from "@/lib/news-explained";

export const dynamic = "force-dynamic";
export const maxDuration = 60; // five first builds, about 5 seconds each, with short pauses between them

export async function POST() {
  // No forced refresh of Search: that also throws away results saved while Search was made (the news), so they'd be
  // rebuilt again and again. Search's own 15-minute refresh picks the new categories up.
  after(() => warmCategories());
  return NextResponse.json({ ok: true }, { status: 202 });
}
