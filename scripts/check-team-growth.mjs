// Test for the growth numbers on /stats (team_growth(), Erin 2026-12-02): every migration on an empty in-memory
// database, then example people. Checks: only the team can read it; "ever logged" (any log, and logs people added
// themselves, not autologs); logs per week; who follows at least one real friend (not the team or whoever invited them,
// which are automatic); deleted accounts left out.
// Usage (from the repo folder): node scripts/check-team-growth.mjs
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
// erin: team, no logs. bob: 2 logs he added + 1 autolog, follows erin (team: doesn't count).
// cat: 1 autolog only, follows bob (a friend: counts). dan: no logs, follows cat, who invited him (doesn't count).
// eve: deleted account, left out of everything.
await db.exec(`
  insert into auth.users (id) values ('${U(1)}'), ('${U(2)}'), ('${U(3)}'), ('${U(4)}');
  insert into public.profiles (id, handle, created_at) values
    ('${U(1)}', 'erin', now() - interval '40 days'),
    ('${U(2)}', 'bob', now() - interval '20 days'),
    ('${U(3)}', 'cat', now() - interval '10 days'),
    ('${U(4)}', 'dan', now() - interval '2 days');
  insert into public.profiles (id, handle, created_at, deleted_at) values ('${U(5)}', 'deleted-0000abcd', now() - interval '5 days', now());
  insert into public.team_members (user_id) values ('${U(1)}');
  insert into public.shows (id, title, source) values ('show0001', 'Long Talk', 'feed');
  insert into public.episodes (id, show_id, title, source) values
    ('epA00001', 'show0001', 'A', 'feed'), ('epB00001', 'show0001', 'B', 'feed'), ('epC00001', 'show0001', 'C', 'feed');
  insert into public.logs (user_id, episode_ref, rating, logged_at, auto) values
    ('${U(2)}', 'epA00001', 5, now() - interval '1 minute', false),
    ('${U(2)}', 'epB00001', 4, now() - interval '2 minutes', false),
    ('${U(2)}', 'epC00001', null, now() - interval '3 minutes', true),
    ('${U(3)}', 'epA00001', null, now() - interval '1 minute', true),
    ('${U(5)}', 'epA00001', 3, now() - interval '1 minute', false);
  insert into public.invites (code, owner_id) values ('catcode1', '${U(3)}');
  insert into public.invite_uses (user_id, email, code, inviter_id) values ('${U(4)}', 'dan@example.com', 'catcode1', '${U(3)}');
  insert into public.follows (follower_id, followee_id) values
    ('${U(2)}', '${U(1)}'), ('${U(3)}', '${U(2)}'), ('${U(4)}', '${U(3)}');
`);

let failed = 0;
const check = (ok, label) => { console.log(`${ok ? "  ok  " : "  FAIL"} ${label}`); if (!ok) failed++; };
const as = async (user, sql) => {
  await db.exec(user ? `set role authenticated; select set_config('request.jwt.claim.sub', '${U(user)}', false);` : "set role anon;");
  try { return await db.query(sql); } finally { await db.exec("reset role; select set_config('request.jwt.claim.sub', '', false);"); }
};
const fails = async (user, sql) => as(user, sql).then(() => false, () => true);

check(await fails(null, "select public.team_growth('UTC')"), "signed-out visitors can't read it");
check(await fails(2, "select public.team_growth('UTC')"), "someone not on the team can't read it");

const g = (await as(1, "select public.team_growth('America/New_York') as g")).rows[0].g;
check(g.ever.people === 4, `people counts everyone but deleted accounts (got ${g.ever.people})`);
check(g.ever.logged_any === 2, `ever logged anything: bob and cat (got ${g.ever.logged_any})`);
check(g.ever.logged_self === 1, `ever logged one themselves (not an autolog): bob (got ${g.ever.logged_self})`);
check(g.ever.median_hours_to_first > 200, `typical time to first log is in hours (got ${g.ever.median_hours_to_first})`);
check(g.friends.people === 4 && g.friends.following_friend === 1, `follows a real friend: only cat (got ${g.friends.following_friend} of ${g.friends.people})`);

const wk = g.weeks[0];
check(Array.isArray(g.weeks) && g.weeks.length === 8, `8 weeks listed (got ${g.weeks?.length})`);
check(wk.logs === 4 && wk.self_logs === 2, `this week: 4 logs, 2 added by hand (got ${wk.logs}, ${wk.self_logs})`);
check(wk.loggers === 2 && wk.self_loggers === 1, `this week: 2 people logged, 1 by hand (got ${wk.loggers}, ${wk.self_loggers})`);
check(wk.active >= 2, `this week: active people counted (got ${wk.active})`);

// Logs keep "auto" when they're later rated (the app never sends auto: false over it).
await db.exec(`update public.logs set rating = 4 where user_id = '${U(3)}' and episode_ref = 'epA00001'`);
const still = (await db.query(`select auto from public.logs where user_id = '${U(3)}' and episode_ref = 'epA00001'`)).rows[0].auto;
check(still === true, "an autolog rated later is still marked as autolog");

console.log(failed ? `\n${failed} check(s) failed` : "\nteam growth: all checks passed");
process.exit(failed ? 1 : 0);
