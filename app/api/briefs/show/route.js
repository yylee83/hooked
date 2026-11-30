// A show's newest episodes for the list builder: tapped from its show results, or a pasted show link (?id= is our
// show id or a Podcast Index number).
import { NextResponse } from "next/server";
import { showCandidates } from "@/lib/briefs-server";

export const maxDuration = 30;

const SHOW = /^([a-z2-9]{8}|\d{1,15})$/;

export async function GET(request) {
  const id = new URL(request.url).searchParams.get("id") || "";
  if (!SHOW.test(id)) return NextResponse.json({ error: "We couldn't find that show." }, { status: 400 });
  try {
    const { show, items, error } = await showCandidates(id);
    if (!show) return NextResponse.json({ error }, { status: 404 });
    return NextResponse.json({ show, items });
  } catch (e) {
    console.error("brief show failed:", e);
    return NextResponse.json({ error: "Podcast Index isn't answering. Try again." }, { status: 502 });
  }
}
