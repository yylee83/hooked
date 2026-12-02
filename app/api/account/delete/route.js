// Delete my account (the "Delete account" button at the bottom of My log's settings; Apple requires one in any app
// with accounts). The database function delete_account (migration 20261202120000_keep_deleted_reviews.sql) removes
// everything private and, unless "Also delete my reviews and replies" was ticked, keeps the person's reviews, replies
// and published lists under "[deleted]". Then the sign-in account itself is deleted. Test: node scripts/check-account-delete.mjs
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
  const body = await request.json().catch(() => ({}));
  const keepPosts = body?.deletePosts !== true;

  const { error: dataError } = await db.rpc("delete_account", { p_user: user.id, p_keep_posts: keepPosts });
  if (dataError) {
    console.error("[account/delete] data:", dataError.message);
    return NextResponse.json({ error: TRY_LATER }, { status: 500 });
  }
  const { error } = await db.auth.admin.deleteUser(user.id);
  if (error) {
    console.error("[account/delete] auth:", error.message);
    return NextResponse.json({ error: TRY_LATER }, { status: 500 });
  }
  return NextResponse.json({ deleted: true });
}
