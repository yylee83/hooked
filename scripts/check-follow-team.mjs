// Test for following the team: every migration on an empty in-memory database, then checks that a new profile follows
// everyone in team_members (and notifies them), that a block stops it, and that the one-time catch-up follows people
// who never followed but leaves alone anyone who unfollowed.
// Usage: node scripts/check-follow-team.mjs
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
`);
const id = (n) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const [ERIN, YY, OLD, GONE, BLOCKER] = [1, 2, 3, 4, 5].map(id);
const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
const last = files.indexOf("20261129120000_follow_team.sql");
const profile = async (uid, handle) =>
  db.exec(`insert into auth.users values ('${uid}', '${handle}@x.com'); insert into public.profiles (id, handle) values ('${uid}', '${handle}');`);

// Everything before this change, with a few people who signed up then.
for (const f of files.slice(0, last)) await db.exec(readFileSync(join(dir, f), "utf8"));
await profile(ERIN, "erin");
await profile(YY, "kikilululee");
await db.exec(`insert into public.team_members (user_id) values ('${ERIN}'), ('${YY}')`);
await profile(OLD, "old");
await profile(GONE, "gone");
await profile(BLOCKER, "blocker");
// gone followed YY and then unfollowed; blocker blocked Erin.
await db.exec(`insert into public.follows (follower_id, followee_id) values ('${GONE}', '${YY}');
  delete from public.follows where follower_id = '${GONE}';
  insert into public.blocks (blocker_id, blocked_id) values ('${BLOCKER}', '${ERIN}');`);
for (const f of files.slice(last)) await db.exec(readFileSync(join(dir, f), "utf8"));

let failed = 0;
const ok = (cond, what) => (cond ? console.log("ok  ", what) : (failed++, console.log("FAIL", what)));
const follows = async (a, b) => (await db.query(`select 1 from public.follows where follower_id = $1 and followee_id = $2`, [a, b])).rows.length === 1;
const notes = async (to, from) => (await db.query(`select read_at from public.notifications where user_id = $1 and actor_id = $2 and type = 'follow'`, [to, from])).rows;

ok((await follows(OLD, ERIN)) && (await follows(OLD, YY)), "catch-up: an earlier sign-up now follows Erin and YY");
ok((await notes(YY, OLD)).every((r) => r.read_at), "catch-up: those follow notifications are already read");
ok(!(await follows(GONE, YY)), "catch-up: someone who unfollowed YY stays unfollowed");
ok(await follows(GONE, ERIN), "catch-up: …but does follow Erin, whom they never unfollowed");
ok(!(await follows(BLOCKER, ERIN)) && (await follows(BLOCKER, YY)), "catch-up: a block is respected");
ok(!(await follows(ERIN, ERIN)) && (await follows(ERIN, YY)) && (await follows(YY, ERIN)), "the team follow each other, never themselves");

const NEW = id(10);
await profile(NEW, "newbie");
ok((await follows(NEW, ERIN)) && (await follows(NEW, YY)), "a new profile follows Erin and YY straight away");
const fresh = await notes(ERIN, NEW);
ok(fresh.length === 1 && !fresh[0].read_at, "Erin gets a normal (unread) follow notification");

await db.exec(`delete from public.follows where follower_id = '${NEW}' and followee_id = '${ERIN}'`);
ok(!(await follows(NEW, ERIN)), "unfollowing later sticks");

// A profile made without a handle (older sign-up path) still works.
const BARE = id(11);
await db.exec(`insert into auth.users values ('${BARE}', 'bare@x.com'); insert into public.profiles (id) values ('${BARE}');`);
ok(await follows(BARE, YY), "a profile with no handle yet follows too");

const anon = await db.query(`select has_function_privilege('authenticated', 'public.follow_team()', 'execute') as x`);
ok(anon.rows[0].x === false, "the app can't call follow_team itself");

console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);
