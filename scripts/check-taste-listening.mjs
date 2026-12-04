// Test for the taste profile learning from listening (YY, 2026-12-04, migration 20261204180000_taste_from_listening.sql):
// how much of an episode you heard, skipping, binges, old episodes, giving up, Home's "Not interested", autologs,
// loved episodes (for guests), Wrapped's binge and shows you gave up on, and the new 'guests' pick.
// Usage (from the repo folder): node scripts/check-taste-listening.mjs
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
let sid = 0;
const S = () => `10000000-0000-0000-0000-${String(++sid).padStart(12, "0")}`;
// (user, episode, how long ago, seconds heard, finished, seconds skipped, length the player saw)
const listen = (u, ep, ago, heard, finished = false, skipped = 0, len = null) =>
  `('${S()}', '${U(u)}', '${ep}', now() - interval '${ago}', now() - interval '${ago}', ${heard}, ${finished}, ${skipped}, ${len ?? "null"})`;

// Shows: A = binged, B = heard most of one (not finished), C = finished but skipped through, D = quit halfway twice,
// E = an old episode dug up, F = Home's X, G = autologged only
await db.exec(`
  insert into auth.users (id) values ('${U(1)}');
  insert into public.profiles (id, handle) values ('${U(1)}', 'me');
  insert into public.shows (id, title, source, categories) values
    ('showAAAA', 'Binge Show', 'feed', '["Comedy"]'), ('showBBBB', 'Most Of It', 'feed', '["History"]'),
    ('showCCCC', 'Skimmed', 'feed', '["News"]'), ('showDDDD', 'Gave Up', 'feed', '["Sports"]'),
    ('showEEEE', 'Old Gold', 'feed', '["Science"]'), ('showFFFF', 'Not For Home', 'feed', '["Sports"]'),
    ('showGGGG', 'Auto Only', 'feed', '["Comedy"]');
  insert into public.episodes (id, show_id, title, source, duration_seconds, published_at) values
    ('epA10001', 'showAAAA', 'One with Tig Notaro', 'feed', 1800, now() - interval '20 days'),
    ('epA20001', 'showAAAA', 'Two', 'feed', 1800, now() - interval '19 days'),
    ('epA30001', 'showAAAA', 'Three', 'feed', 1800, now() - interval '18 days'),
    ('epB10001', 'showBBBB', 'Long one', 'feed', 4000, now() - interval '10 days'),
    ('epC10001', 'showCCCC', 'Skim', 'feed', 3000, now() - interval '10 days'),
    ('epD10001', 'showDDDD', 'Meh 1', 'feed', 3600, now() - interval '30 days'),
    ('epD20001', 'showDDDD', 'Meh 2', 'feed', 3600, now() - interval '20 days'),
    ('epE10001', 'showEEEE', 'From 2019', 'feed', 1500, now() - interval '900 days'),
    ('epF10001', 'showFFFF', 'Nope', 'feed', 1500, now() - interval '3 days'),
    ('epG10001', 'showGGGG', 'Auto', 'feed', 1500, now() - interval '3 days');
  insert into public.listening_sessions (id, user_id, episode_ref, started_at, ended_at, heard_seconds, finished, skipped_seconds, duration) values
    ${listen(1, "epA10001", "10 days", 1800, true)},
    ${listen(1, "epA20001", "9 days", 1800, true)},
    ${listen(1, "epA30001", "8 days", 1000)},
    ${listen(1, "epB10001", "5 days", 3200, false, 0, 4000)},
    ${listen(1, "epC10001", "5 days", 900, true, 2000, 3000)},
    ${listen(1, "epD10001", "25 days", 400)},
    ${listen(1, "epD20001", "15 days", 500)},
    ${listen(1, "epE10001", "4 days", 1500, true)},
    ${listen(1, "epG10001", "2 days", 1500, true)};
  insert into public.logs (user_id, episode_ref, hooked, rating, logged_at, auto) values
    ('${U(1)}', 'epG10001', false, null, now() - interval '2 days', true);
  insert into public.not_interested_episodes (user_id, episode_ref) values ('${U(1)}', 'epF10001');
`);

let failed = 0;
const check = (ok, label) => { console.log(`${ok ? "  ok  " : "  FAIL"} ${label}`); if (!ok) failed++; };
const as = async (user, sql) => {
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${U(user)}', false);`);
  try { return await db.query(sql); } finally { await db.exec("reset role; select set_config('request.jwt.claim.sub', '', false);"); }
};
const t = (await as(1, "select public.my_taste('UTC') as t")).rows[0].t;
const score = (id) => Number(t.shows.find((s) => s.id === id)?.score ?? 0);
const near = (a, b) => Math.abs(a - b) < 0.3;

// Points fade over 60 days, so compare roughly.
check(score("showAAAA") > 8, `a binge (2 finished + 1 more in a week) scores high (got ${score("showAAAA")})`);
check(t.shows[0]?.id === "showAAAA", `…and leads (got ${t.shows[0]?.id})`);
check(near(score("showBBBB"), 2.5), `80% of a long episode counts nearly like finishing (got ${score("showBBBB")})`);
check(near(score("showCCCC"), 1.5), `finishing while jumping over most of it counts half (got ${score("showCCCC")})`);
check(!t.shows.some((s) => s.id === "showDDDD"), "stopping early twice never scores");
check(near(score("showEEEE"), 4), `an old episode you dug up adds a point (got ${score("showEEEE")})`);
check(!t.shows.some((s) => s.id === "showFFFF"), "Home's X on an episode counts against its show");
check(near(score("showGGGG"), 3), `an autolog with no stars adds nothing on top of finishing (got ${score("showGGGG")})`);

const loved = t.loved_episodes.map((e) => e.ref);
check(loved.includes("epA10001") && loved.includes("epB10001"), "loved episodes: finished, or most of it");
check(!loved.includes("epC10001") && !loved.includes("epD10001"), "…not skimmed or given up on");
check(t.loved_episodes.find((e) => e.ref === "epA10001")?.show === "Binge Show", "loved episodes carry their show's name");

check(t.wrapped.binge?.title === "Binge Show" && t.wrapped.binge.n === 3, `Wrapped: binge of the month (got ${JSON.stringify(t.wrapped.binge)})`);
check(t.wrapped.gave_up?.[0]?.title === "Gave Up" && t.wrapped.gave_up[0].n === 2, `Wrapped: a show you gave up on (got ${JSON.stringify(t.wrapped.gave_up)})`);

await as(1, `select public.record_picks('[{"ref":"epE10001","source":"guests"}]'::jsonb)`);
check((await db.query("select count(*)::int as n from public.pick_events where source = 'guests'")).rows[0].n === 1, "'guests' picks are saved");

if (failed) {
  console.log(`\n${failed} check(s) failed.`);
  process.exit(1);
}
console.log("\nAll taste-from-listening checks passed.");
