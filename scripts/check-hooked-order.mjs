// Test for hooked shows in your own order (Erin, 2026-12-04): every migration on an empty in-memory database, then checks
// that you can reorder your own hooked shows only, that a newly hooked show still goes first, and that the migration's
// own grant is enough (Supabase's automatic update grant on hooked_shows is taken away before it runs).
// Usage (from the repo folder): node scripts/check-hooked-order.mjs
import { PGlite } from "@electric-sql/pglite";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const MINE = "20261204190000_hooked_shows_order.sql";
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
  grant usage on schema auth to anon, authenticated; -- as on Supabase: policies and functions call auth.uid()
`);
const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
const U = (n) => `00000000-0000-0000-0000-00000000000${n}`;
// People and hooked shows from before this migration (its copy of created_at into sort_at is checked below).
const seedBefore = () => db.exec(`
  insert into auth.users (id) values ('${U(1)}'), ('${U(2)}');
  insert into public.profiles (id, handle) values ('${U(1)}', 'me'), ('${U(2)}', 'ana');
  insert into public.shows (id, title, source) values
    ('showaaaa', 'A', 'feed'), ('showbbbb', 'B', 'feed'), ('showcccc', 'C', 'feed'), ('showdddd', 'D', 'feed');
  insert into public.hooked_shows (user_id, show_ref, created_at) values
    ('${U(1)}', 'showaaaa', now() - interval '3 days'),
    ('${U(1)}', 'showbbbb', now() - interval '2 days'),
    ('${U(1)}', 'showcccc', now() - interval '1 day'),
    ('${U(2)}', 'showaaaa', now() - interval '3 days'),
    ('${U(2)}', 'showbbbb', now() - interval '2 days');
`);
for (const f of files) {
  if (f === MINE) {
    await seedBefore();
    await db.exec("revoke update on public.hooked_shows from anon, authenticated;");
  }
  await db.exec(readFileSync(join(dir, f), "utf8"));
}


let failed = 0;
const check = (ok, label) => { console.log(`${ok ? "  ok  " : "  FAIL"} ${label}`); if (!ok) failed++; };
const as = async (user, sql) => {
  await db.exec(user ? `set role authenticated; select set_config('request.jwt.claim.sub', '${U(user)}', false);` : "set role anon;");
  try { return await db.query(sql); } finally { await db.exec("reset role; select set_config('request.jwt.claim.sub', '', false);"); }
};
const order = async (u) =>
  (await db.query(`select show_ref from public.hooked_shows where user_id = '${U(u)}' order by sort_at desc`)).rows.map((r) => r.show_ref).join(",");
const fails = async (u, sql) => { try { await as(u, sql); return false; } catch { return true; } };

check((await order(1)) === "showcccc,showbbbb,showaaaa", "before any reordering: newest hooked first, as before");

await as(1, "select public.reorder_hooked_shows(array['showaaaa', 'showcccc', 'showbbbb'])");
check((await order(1)) === "showaaaa,showcccc,showbbbb", "saving an order sticks (with only the migration's own grant)");
check((await order(2)) === "showbbbb,showaaaa", "someone else's order doesn't change");

await as(2, "select public.reorder_hooked_shows(array['showcccc', 'showaaaa', 'showbbbb'])");
check((await order(1)) === "showaaaa,showcccc,showbbbb", "you can't reorder someone else's shows");
check((await order(2)) === "showaaaa,showbbbb", "your own reorder skips shows you don't have");

await as(1, `insert into public.hooked_shows (user_id, show_ref) values ('${U(1)}', 'showdddd')`);
check((await order(1)) === "showdddd,showaaaa,showcccc,showbbbb", "a newly hooked show goes first");

const hooked = (await db.query(`select created_at < now() - interval '2 days' as old from public.hooked_shows where user_id = '${U(1)}' and show_ref = 'showaaaa'`)).rows[0];
check(hooked.old === true, "when you hooked it (created_at) is kept");

check(await fails(null, "select public.reorder_hooked_shows(array['showaaaa'])"), "signed out can't reorder");

if (failed) {
  console.error(`\n${failed} check(s) failed`);
  process.exit(1);
}
console.log("\nAll hooked-order checks passed.");
