// Test for deleting an account (app/api/account/delete/route.js, migration 20261202120000_keep_deleted_reviews.sql):
// every migration on an empty in-memory database, then three people with something in every kind of table:
//   Ann deletes and keeps her reviews: her reviews, replies and published list stay under "[deleted]", nothing private
//     about her is left anywhere, and her email is gone.
//   Cat deletes and ticks "Also delete my reviews and replies": no row anywhere still holds her id.
//   Dan's sign-in account is deleted in Supabase's dashboard: his profile and everything with it go, as before.
// Bob's own things stay throughout.
// Usage (from the repo folder): node scripts/check-account-delete.mjs
import { PGlite } from "@electric-sql/pglite";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const dir = join(process.cwd(), "supabase", "migrations");
const db = new PGlite();
await db.exec(`
  create schema auth;
  create table auth.users (id uuid primary key, email text);
  create function auth.uid() returns uuid language sql stable
    as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create role anon; create role authenticated; create role service_role bypassrls; create role supabase_auth_admin;
  alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
`);
for (const f of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) await db.exec(readFileSync(join(dir, f), "utf8"));

let failed = 0;
const check = (ok, label) => { console.log(`${ok ? "  ok  " : "  FAIL"} ${label}`); if (!ok) failed++; };
const U = (n) => `00000000-0000-0000-0000-00000000000${n}`;
const [ANN, BOB, CAT, DAN] = [U(1), U(2), U(3), U(4)];
const PEOPLE = [[ANN, "ann"], [BOB, "bob"], [CAT, "cat"], [DAN, "dan"]];
await db.exec(`
  insert into auth.users (id, email) values ${PEOPLE.map(([id, h]) => `('${id}', '${h}@example.com')`).join(", ")};
  insert into public.profiles (id, handle, display_name) values ${PEOPLE.map(([id, h]) => `('${id}', '${h}', '${h.toUpperCase()}')`).join(", ")};
  insert into public.shows (id, title, source) values ('show0001', 'A Show', 'feed');
  insert into public.episodes (id, show_id, title, source) values ('epA00001', 'show0001', 'An Episode', 'feed');
  insert into public.allowed_emails (email) values ${PEOPLE.map(([, h]) => `('${h}@example.com')`).join(", ")};
  insert into public.waitlist (email) values ('ann@example.com'), ('cat@example.com');
`);
const as = async (user, sql) => {
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${user}', false);`);
  try { return await db.query(sql); } finally { await db.exec("reset role; select set_config('request.jwt.claim.sub', '', false);"); }
};
// Each step on its own, so one that doesn't fit the schema says so instead of stopping the test.
const step = async (label, fn) => { try { await fn(); } catch (e) { check(false, `setup: ${label} (${e.message})`); } };
const n = async (sql) => Number((await db.query(sql)).rows[0].n);

for (const [me] of PEOPLE) {
  for (const [other] of PEOPLE) {
    if (other === me) continue;
    await step("follow", () => as(me, `insert into public.follows (followee_id) values ('${other}')`));
    await step("send", () => as(me, `insert into public.recommendations (to_id, episode_ref, note) values ('${other}', 'epA00001', 'try it')`));
  }
  await step("log", () => as(me, `insert into public.logs (episode_ref, rating, hook) values ('epA00001', 4, 'Good one')`));
  await step("hooked show", () => as(me, `insert into public.hooked_shows (show_ref) values ('show0001')`));
  await step("up next", () => as(me, `insert into public.list_items (item_key, episode_ref) values ('epA00001', 'epA00001')`));
  await step("list", () => as(me, `insert into public.briefs (title, topic, mode) values ('My list', 'stuff', 'full')`));
  await step("draft list", () => as(me, `insert into public.briefs (title, topic, mode, draft) values ('Draft', 'stuff', 'full', true)`));
  await step("progress", () => as(me, `insert into public.listening_progress (episode_ref, position) values ('epA00001', 30)`));
  await step("topic follow", () => as(me, `insert into public.topic_follows (topic_key, topic) values ('marc maron', 'Marc Maron')`));
  await step("signup answers", () => as(me, `insert into public.signup_answers (heard_from) values ('friend')`));
}
// Everyone replies on and thumbs up everyone else's review.
for (const [me] of PEOPLE) {
  for (const [other] of PEOPLE) {
    if (other === me) continue;
    await step("reply", () => as(me, `insert into public.comments (log_user_id, episode_ref, body) values ('${other}', 'epA00001', 'Agree')`));
    await step("thumbs", () => as(me, `insert into public.reactions (log_user_id, episode_ref, kind) values ('${other}', 'epA00001', 'agree')`));
  }
}
await step("invites and team-only rows", () => db.exec(`
  insert into public.invites (code, owner_id) values ('bobcode1', '${BOB}'), ('anncode1', '${ANN}'), ('catcode1', '${CAT}');
  insert into public.invite_uses (user_id, email, code, inviter_id) values
    ('${ANN}', 'ann@example.com', 'bobcode1', '${BOB}'), ('${CAT}', 'cat@example.com', 'bobcode1', '${BOB}');
  insert into public.log_sends_archive (user_id, episode_ref, sent_to) values ('${ANN}', 'epA00001', '[]'), ('${CAT}', 'epA00001', '[]');
`));
await step("a report by Ann, and one about Ann", () => db.exec(`
  insert into public.reports (reporter_id, reported_user_id, kind, reason, episode_ref) values
    ('${ANN}', '${BOB}', 'review', 'spam', 'epA00001'), ('${BOB}', '${ANN}', 'review', 'spam', 'epA00001');
`));

// Every public table, as text, and how many rows mention someone's id.
const tables = (await db.query(`select table_name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE'`)).rows.map((r) => r.table_name);
async function mentions(id) {
  const found = {};
  for (const t of tables) {
    const c = await n(`select count(*)::int as n from public.${t} x where x::text like '%${id}%'`);
    if (c) found[t] = c;
  }
  return found;
}
const bobBefore = await mentions(BOB);
const annBefore = await mentions(ANN);
check(Object.keys(annBefore).length >= 12, `everyone has rows in many tables to start (${Object.keys(annBefore).length} for Ann)`);
const deleteAs = async (id, keep) => {
  await db.exec(`set role service_role`);
  try {
    await db.query(`select public.delete_account('${id}', ${keep})`);
  } finally {
    await db.exec(`reset role`);
  }
  await db.query(`delete from auth.users where id = '${id}'`); // what the route does next (auth.admin.deleteUser)
};

// The app's own roles can't call it.
const blocked = await as(BOB, `select public.delete_account('${ANN}', false)`).then(() => false, () => true);
check(blocked, "a signed-in person can't call delete_account");

// Ann: keeps her reviews.
let err = null;
try { await deleteAs(ANN, true); } catch (e) { err = e; }
check(!err, `Ann's delete (keep reviews) goes through${err ? ` (${err.message})` : ""}`);
const ann = (await db.query(`select handle, display_name, deleted_at from public.profiles where id = '${ANN}'`)).rows[0];
check(ann && /^deleted-[0-9a-f]{8}$/.test(ann.handle) && !ann.display_name && ann.deleted_at, `Ann's profile is now "[deleted]" (${ann?.handle})`);
check(await n(`select count(*)::int as n from public.logs where user_id = '${ANN}' and hook = 'Good one'`) === 1, "Ann's review stays");
check(await n(`select count(*)::int as n from public.comments where author_id = '${ANN}'`) === 3, "Ann's replies stay");
check(await n(`select count(*)::int as n from public.comments where log_user_id = '${ANN}'`) === 3, "others' replies under Ann's review stay");
check(await n(`select count(*)::int as n from public.reactions where log_user_id = '${ANN}'`) === 3, "others' thumbs on Ann's review stay");
check(await n(`select count(*)::int as n from public.reactions where user_id = '${ANN}'`) === 0, "Ann's own thumbs go");
check(await n(`select count(*)::int as n from public.briefs where author_id = '${ANN}' and not draft`) === 1, "Ann's published list stays");
check(await n(`select count(*)::int as n from public.briefs where author_id = '${ANN}' and draft`) === 0, "Ann's draft list goes");
check(await n(`select count(*)::int as n from public.reports where reporter_id is null and reported_user_id = '${BOB}'`) === 1, "Ann's report stays without her name");
check(await n(`select count(*)::int as n from public.reports where content = 'Good one' and reported_handle is null and link is null and reporter_id = '${BOB}'`) === 1, "a report about Ann keeps the words, not her handle");
const annLeft = await mentions(ANN);
const allowed = new Set(["profiles", "logs", "comments", "reactions", "briefs", "notifications", "reports"]);
const stray = Object.keys(annLeft).filter((t) => !allowed.has(t));
check(stray.length === 0, `nothing private about Ann is left${stray.length ? ` (${stray.join(", ")})` : ""}`);
check(await n(`select count(*)::int as n from public.notifications where user_id = '${ANN}' or actor_id = '${ANN}'`) === 0, "Ann's notifications, and ones she caused, go");
check(await n(`select count(*)::int as n from public.follows where follower_id = '${ANN}' or followee_id = '${ANN}'`) === 0, "Ann's follows go both ways");
check(await n(`select count(*)::int as n from public.allowed_emails where email = 'ann@example.com'`) === 0, "Ann's email is off the invite list");
check(await n(`select count(*)::int as n from public.waitlist where email = 'ann@example.com'`) === 0, "Ann's email is off the waitlist");

// Cat: deletes everything.
err = null;
try { await deleteAs(CAT, false); } catch (e) { err = e; }
check(!err, `Cat's delete (everything) goes through${err ? ` (${err.message})` : ""}`);
const catLeft = await mentions(CAT);
check(Object.keys(catLeft).length === 0, `no row still holds Cat's id${Object.keys(catLeft).length ? ` (${JSON.stringify(catLeft)})` : ""}`);
check(await n(`select count(*)::int as n from public.allowed_emails where email = 'cat@example.com'`) === 0, "Cat's email is off the invite list");

// Dan: deleted in the dashboard.
await db.query(`delete from auth.users where id = '${DAN}'`);
const danLeft = await mentions(DAN);
check(Object.keys(danLeft).length === 0, `deleting Dan's sign-in account still removes everything of his${Object.keys(danLeft).length ? ` (${JSON.stringify(danLeft)})` : ""}`);

// Bob keeps his own things, and can't take a deleted-style handle.
check(await n(`select count(*)::int as n from public.profiles where id = '${BOB}' and handle = 'bob'`) === 1, "Bob's profile is untouched");
check(await n(`select count(*)::int as n from public.logs where user_id = '${BOB}'`) === 1, "Bob's review stays");
check(await n(`select count(*)::int as n from public.briefs where author_id = '${BOB}'`) === 2, "Bob's lists stay");
check(await n(`select count(*)::int as n from public.allowed_emails where email = 'bob@example.com'`) === 1, "Bob's email stays on the invite list");
check(await n(`select count(*)::int as n from public.comments where log_user_id = '${BOB}' and author_id = '${ANN}'`) === 1, "Ann's reply on Bob's review stays");
const taken = await as(BOB, `update public.profiles set handle = 'deleted-12345678' where id = '${BOB}'`).then(() => false, () => true);
check(taken, "no one can pick a deleted-… handle");
console.log("  Bob's rows before:", JSON.stringify(bobBefore), "\n  after:", JSON.stringify(await mentions(BOB)));

console.log(failed ? `\n${failed} check(s) failed` : "\nAll checks passed");
process.exit(failed ? 1 : 0);
