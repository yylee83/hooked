// Delete my account (the "Delete account" button at the bottom of My log's settings; Apple requires one in any app
// with accounts). Deleting the sign-in account removes the profile, and the database removes everything tied to the
// profile with it (every table points at profiles with "on delete cascade"; reports keep their copied words with the
// person's name taken off). The few team-only rows that hold the person's id or email without that link are removed
// here first. Test: node scripts/check-account-delete.mjs
import { NextResponse } from "next/server";
import { adminDb } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const TRY_LATER = "Couldn't delete your account just now. Try again, or email hello@hookedonpods.com and we'll do it.";

export async function POST(request) {
  const db = adminDb();
  if (!db) return NextResponse.json({ error: TRY_LATER }, { status: 503 });
  const token = (request.headers.get("authorization") || "").replace(/^Bearer /, "");
  const { data } = token ? await db.auth.getUser(token) : { data: null };
  const user = data?.user;
  if (!user?.id) return NextResponse.json({ error: "Sign in first." }, { status: 401 });

  // Rows that hold the person's id or email with no link to the profile, so nothing removes them by itself.
  const email = (user.email || "").toLowerCase();
  const leftovers = [
    db.from("invite_uses").delete().eq("user_id", user.id),
    db.from("log_sends_archive").delete().eq("user_id", user.id),
  ];
  if (email) {
    leftovers.push(db.from("allowed_emails").delete().eq("email", email));
    leftovers.push(db.from("waitlist").delete().eq("email", email));
  }
  const results = await Promise.all(leftovers);
  const failed = results.find((r) => r.error);
  if (failed) {
    console.error("[account/delete] leftovers:", failed.error.message);
    return NextResponse.json({ error: TRY_LATER }, { status: 500 });
  }

  const { error } = await db.auth.admin.deleteUser(user.id);
  if (error) {
    console.error("[account/delete] auth:", error.message);
    return NextResponse.json({ error: TRY_LATER }, { status: 500 });
  }
  return NextResponse.json({ deleted: true });
}
