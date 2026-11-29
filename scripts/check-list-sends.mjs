// Test for sending lists inside Hooked (supabase/migrations/20261129180000_list_sends.sql): every migration on an empty
// in-memory database, then: a send notifies the person with the list's real title, only the two people can see it,
// drafts and blocked people are refused, notes are kept clean, and blocking clears sends.
// Usage (from the repo folder): node scripts/check-list-sends.mjs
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
const U = (n) => `00000000-0000-0000-0000-0000000000${String(n).padStart(2, "0")}`;
const L1 = "10000000-0000-0000-0000-000000000001";
const L2 = "10000000-0000-0000-0000-000000000002";
const names = ["ann", "bob", "cat"];
await db.exec(`
  insert into auth.users (id) values ${names.map((_, i) => `('${U(i + 1)}')`).join(", ")};
  insert into public.profiles (id, handle) values ${names.map((h, i) => `('${U(i + 1)}', '${h}')`).join(", ")};
  insert into public.banned_words (word) values ('darn');
  insert into public.briefs (id, author_id, title, topic, mode) values ('${L1}', '${U(1)}', 'Cozy mysteries', 'mystery', 'full');
  insert into public.briefs (id, author_id, title, topic, mode, draft) values ('${L2}', '${U(1)}', 'Not done yet', 'x', 'full', true);
`);
const as = async (user, sql) => {
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${U(user)}', false);`);
  try { return await db.query(sql); } finally { await db.exec("reset role; select set_config('request.jwt.claim.sub', '', false);"); }
};
const refused = async (fn, code) => { try { await fn(); return false; } catch (e) { return !code || e.code === code; } };

// Ann sends her list to Bob with a note.
await as(1, `insert into public.brief_sends (to_id, brief_id, note) values ('${U(2)}', '${L1}', 'you will love these')`);
const n = (await db.query(`select * from public.notifications where user_id = '${U(2)}' and type = 'list'`)).rows;
check(n.length === 1, "Bob is told Ann sent him a list");
check(n[0]?.title === "Cozy mysteries" && n[0]?.brief_id === L1, "…with the list's own title and id");
check(n[0]?.body === "you will love these" && n[0]?.actor_id === U(1), "…and Ann's note");

// A built-in list, by its slug.
await as(1, `insert into public.brief_sends (to_id, brief_slug) values ('${U(2)}', 'stranger-than-fiction')`);
check(Number((await db.query(`select count(*) n from public.notifications where user_id = '${U(2)}' and brief_slug = 'stranger-than-fiction'`)).rows[0].n) === 1, "a built-in list can be sent by its slug");
check(await refused(() => as(1, `insert into public.brief_sends (to_id, brief_slug) values ('${U(2)}', '<b>hi</b>')`)), "a made-up slug with odd characters is refused");
check(await refused(() => as(1, `insert into public.brief_sends (to_id, brief_id, brief_slug) values ('${U(2)}', '${L1}', 'x')`)), "a send names one list, not two");

// Privacy: Cat can't see Ann's send to Bob; Bob can.
check((await as(3, `select * from public.brief_sends`)).rows.length === 0, "someone else can't see a send");
check((await as(2, `select * from public.brief_sends`)).rows.length === 2, "the person it went to can");
check(await refused(() => as(3, `insert into public.brief_sends (from_id, to_id, brief_id) values ('${U(1)}', '${U(2)}', '${L1}')`)), "you can't send as someone else");
check(await refused(() => as(3, `insert into public.notifications (user_id, type, title) values ('${U(2)}', 'list', 'Fake')`)), "the app can't write a list notification itself");

// Drafts, clean words, yourself.
check(await refused(() => as(1, `insert into public.brief_sends (to_id, brief_id) values ('${U(2)}', '${L2}')`), "HKL01"), "a draft can't be sent");
check(await refused(() => as(1, `insert into public.brief_sends (to_id, brief_id, note) values ('${U(2)}', '${L1}', 'darn good')`), "HKW01"), "a note with a banned word is refused");
check(await refused(() => as(1, `insert into public.brief_sends (to_id, brief_id) values ('${U(1)}', '${L1}')`)), "you can't send to yourself");

// Blocks: Bob blocks Ann. Her sends to him go, and she can't send again.
await as(2, `insert into public.blocks (blocked_id) values ('${U(1)}')`);
check(Number((await db.query(`select count(*) n from public.brief_sends`)).rows[0].n) === 0, "blocking clears the sends between them");
check(await refused(() => as(1, `insert into public.brief_sends (to_id, brief_id) values ('${U(2)}', '${L1}')`), "HKB01"), "…and she can't send him a list");

// Deleting the list removes its sends and notifications.
await as(1, `insert into public.brief_sends (to_id, brief_id) values ('${U(3)}', '${L1}')`);
await db.exec(`delete from public.briefs where id = '${L1}'`);
check(Number((await db.query(`select count(*) n from public.notifications where brief_id = '${L1}'`)).rows[0].n) === 0, "deleting a list clears its notifications");

let denied = false;
try { await as(2, `select public.notify_brief_send()`); } catch { denied = true; }
check(denied, "the app can't call the notification function directly");

if (failed) { console.log(`\n${failed} failed`); process.exit(1); }
console.log("\nall good");
