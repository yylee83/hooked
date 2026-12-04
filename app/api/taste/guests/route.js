// The guests you keep listening to, for Wrapped (YY, 2026-12-04). The browser sends the titles of episodes you loved
// (my_taste's loved_episodes, your own); names are found and checked in lib/guests.js. Nothing is saved.
import { lovedGuests } from "@/lib/guests";
import { REF } from "@/lib/catalog";

export async function POST(req) {
  let body = {};
  try {
    body = await req.json();
  } catch {}
  const loved = (Array.isArray(body.loved) ? body.loved : [])
    .slice(0, 25)
    .filter((e) => e && REF.test(String(e.ref)) && typeof e.title === "string")
    .map((e) => ({ ref: String(e.ref), title: e.title.slice(0, 300), show: String(e.show || "").slice(0, 200), show_id: REF.test(String(e.show_id)) ? String(e.show_id) : null }));
  const guests = loved.length ? await lovedGuests(loved, { max: 3 }).catch(() => []) : [];
  return Response.json({ guests: guests.map((g) => ({ name: g.name, heard: g.heard })) });
}
