// Test for deleting an account (app/api/account/delete/route.js): every migration on an empty in-memory database, then
// one person with something in every kind of table is deleted the way Supabase does it (their sign-in account goes,
// which takes the profile). Checks that no row anywhere still holds their id, that the deleting doesn't fail on the
// way, and that everyone else's things are untouched. The route itself also clears invite_uses, log_sends_archive,
// allowed_emails and waitlist (they hold the id or email without a link); here that's done by hand the same way.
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
const ANN = U(1); // the one who deletes
const BOB = U(2);
await db.exec(`
  insert into auth.users (id, email) values ('${ANN}', 'ann@example.com'), ('${BOB}', 'bob@example.com');
  insert into public.profiles (id, handle) values ('${ANN}', 'ann'), ('${BOB}', 'bob');
  insert into public.shows (id, title, source) values ('show0001', 'A Show', 'feed');
  insert into public.episodes (id, show_id, title, source) values ('epA00001', 'show0001', 'An Episode', 'feed');
  insert into public.allowed_emails (email) values ('ann@example.com'), ('bob@example.com');
`);
const as = async (user, sql) => {
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${user}', false);`);
  try { return await db.query(sql); } finally { await db.exec("reset role; select set_config('request.jwt.claim.sub', '', false);"); }
};
// Each step on its own, so one that doesn't fit the schema says so instead of stopping the test.
const step = async (label, fn) => { try { await fn(); } catch (e) { check(false, `setup: ${label} (${e.message})`); } };

for (const [me, other] of [[ANN, BOB], [BOB, ANN]]) {
  await step("follow", () => as(me, `insert into public.follows (followee_id) values ('${other}')`));
  await step("log", () => as(me, `insert into public.logs (episode_ref, rating, hook) values ('epA00001', 4, 'Good one')`));
  await step("hooked show", () => as(me, `insert into public.hooked_shows (show_ref) values ('show0001')`));
  await step("up next", () => as(me, `insert into public.list_items (item_key, episode_ref) values ('epA00001', 'epA00001')`));
  await step("send", () => as(me, `insert into public.recommendations (to_id, episode_ref, note) values ('${other}', 'epA00001', 'try it')`));
  await step("list", () => as(me, `insert into public.briefs (title, topic, mode) values ('My list', 'stuff', 'full')`));
  await step("progress", () => as(me, `insert into public.listening_progress (episode_ref, position) values ('epA00001', 30)`));
  await step("topic follow", () => as(me, `insert into public.topic_follows (topic_key, topic) values ('marc maron', 'Marc Maron')`));
  await step("signup answers", () => as(me, `insert into public.signup_answers (heard_from) values ('friend')`));
}
// Replies and thumbs on each other's reviews.
await step("reply on Bob's review", () => as(ANN, `insert into public.comments (log_user_id, episode_ref, body) values ('${BOB}', 'epA00001', 'Agree')`));
await step("reply on Ann's review", () => as(BOB, `insert into public.comments (log_user_id, episode_ref, body) values ('${ANN}', 'epA00001', 'Same')`));
await step("thumbs on Bob's review", () => as(ANN, `insert into public.reactions (log_user_id, episode_ref, kind) values ('${BOB}', 'epA00001', 'agree')`));
await step("team-only rows", () => db.exec(`
  insert into public.invites (code, owner_id) values ('bobcode1', '${BOB}'), ('anncode1', '${ANN}');
  insert into public.invite_uses (user_id, email, code, inviter_id) values ('${ANN}', 'ann@example.com', 'bobcode1', '${BOB}');
  insert into public.waitlist (email) values ('ann@example.com');
  insert into public.log_sends_archive (user_id, episode_ref, sent_to) values ('${ANN}', 'epA00001', '[]');
`));

// Every public table, as text, and how many rows mention someone's id.
const tables = (await db.query(`select table_name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE'`)).rows.map((r) => r.table_name);
async function mentions(id) {
  const found = {};
  for (const t of tables) {
    const n = Number((await db.query(`select count(*)::int as n from public.${t} x where x::text like '%${id}%'`)).rows[0].n);
    if (n) found[t] = n;
  }
  return found;
}
const annBefore = await mentions(ANN);
const bobBefore = await mentions(BOB);
console.log("  Ann's rows before:", JSON.stringify(annBefore));
check(Object.keys(annBefore).length >= 8, "Ann has rows in many tables before deleting");

// What the route does: the unlinked rows, then the sign-in account.
let error = null;
try {
  await db.exec(`
    delete from public.invite_uses where user_id = '${ANN}';
    delete from public.log_sends_archive where user_id = '${ANN}';
    delete from public.allowed_emails where email = 'ann@example.com';
    delete from public.waitlist where email = 'ann@example.com';
    delete from auth.users where id = '${ANN}';
  `);
} catch (e) { error = e; }
check(!error, `deleting goes through${error ? ` (${error.message})` : ""}`);

const annAfter = await mentions(ANN);
check(Object.keys(annAfter).length === 0, `no row still holds Ann's id${Object.keys(annAfter).length ? ` (${JSON.stringify(annAfter)})` : ""}`);
check(Number((await db.query(`select count(*)::int as n from public.allowed_emails where email = 'ann@example.com'`)).rows[0].n) === 0, "Ann's email is off the invite list");
check(Number((await db.query(`select count(*)::int as n from public.waitlist where email = 'ann@example.com'`)).rows[0].n) === 0, "Ann's email is off the waitlist");
check(Number((await db.query(`select count(*)::int as n from public.profiles where id = '${BOB}'`)).rows[0].n) === 1, "Bob's profile is still there");
check(Number((await db.query(`select count(*)::int as n from public.logs where user_id = '${BOB}'`)).rows[0].n) === 1, "Bob's review is still there");
check(Number((await db.query(`select count(*)::int as n from public.briefs where author_id = '${BOB}'`)).rows[0].n) === 1, "Bob's list is still there");
check(Number((await db.query(`select count(*)::int as n from public.allowed_emails where email = 'bob@example.com'`)).rows[0].n) === 1, "Bob's email stays on the invite list");
// Bob's rows that were about Ann (a follow, a send, Ann's reply on his review) go with her; the rest stay.
const bobAfter = await mentions(BOB);
check((bobAfter.profiles || 0) === 1 && (bobAfter.logs || 0) >= 1, "Bob keeps his own things");
console.log("  Bob's rows before:", JSON.stringify(bobBefore), "after:", JSON.stringify(bobAfter));

console.log(failed ? `\n${failed} check(s) failed` : "\nAll checks passed");
process.exit(failed ? 1 : 0);
