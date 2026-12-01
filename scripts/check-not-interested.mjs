// Test for "Not interested" on Home's episode cards (YY, 2026-11-30): every migration on an empty in-memory database,
// then checks that people can hide episodes and shows for themselves only, take it back, and can't read others'.
// Usage (from the repo folder): node scripts/check-not-interested.mjs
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

const U = (n) => `00000000-0000-0000-0000-00000000000${n}`;
await db.exec(`
  insert into auth.users (id) values ('${U(1)}'), ('${U(2)}');
  insert into public.profiles (id, handle) values ('${U(1)}', 'me'), ('${U(2)}', 'ana');
  insert into public.shows (id, title, source) values ('show0001', 'Loud Show', 'feed'), ('show0002', 'Other', 'feed');
  insert into public.episodes (id, show_id, title, source) values
    ('ep1a0001', 'show0001', 'One', 'feed'), ('ep2a0001', 'show0002', 'Two', 'feed');
`);

let failed = 0;
const check = (ok, label) => { console.log(`${ok ? "  ok  " : "  FAIL"} ${label}`); if (!ok) failed++; };
const as = async (user, sql) => {
  await db.exec(user ? `set role authenticated; select set_config('request.jwt.claim.sub', '${U(user)}', false);` : "set role anon;");
  try { return await db.query(sql); } finally { await db.exec("reset role; select set_config('request.jwt.claim.sub', '', false);"); }
};
const mine = async (u) => (await as(u, "select public.my_not_interested() as x")).rows[0].x;
const fails = async (u, sql) => { try { await as(u, sql); return false; } catch { return true; } };

await as(1, "select public.set_not_interested_episode('ep1a0001')");
await as(1, "select public.set_not_interested_episode('nope0000')"); // unknown episode: ignored
await as(1, "select public.set_not_for_me('show0002')");
let x = await mine(1);
check(JSON.stringify(x.episodes) === '["ep1a0001"]', "hiding an episode is saved (unknown ids ignored)");
check(JSON.stringify(x.shows) === '["show0002"]', "hiding a show is the same Not for me as For You");
const theirs = await mine(2);
check(theirs.episodes.length === 0 && theirs.shows.length === 0, "someone else sees none of mine");
check((await as(null, "select public.my_not_interested() as x").catch(() => ({ rows: [{ x: "refused" }] }))).rows[0].x === "refused", "signed out can't ask");
check(await fails(1, "select * from public.not_interested_episodes"), "the table can't be read directly");
check(await fails(2, "insert into public.not_interested_episodes (user_id, episode_ref) values ('" + U(1) + "', 'ep2a0001')"), "the table can't be written directly");

await db.exec("update public.not_for_me set created_at = now() - interval '91 days'");
check((await mine(1)).shows.length === 0, "a hidden show comes back after 90 days");

await as(1, "select public.set_not_interested_episode('ep1a0001', true)");
check((await mine(1)).episodes.length === 0, "Undo takes an episode back");

if (failed) {
  console.error(`\n${failed} check(s) failed`);
  process.exit(1);
}
console.log("\nAll checks passed.");
