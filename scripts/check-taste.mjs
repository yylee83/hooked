// Test for the taste profile (For You and Wrapped): every migration on an empty in-memory database, then example
// activity. Checks that my_taste() scores shows from your own activity, finds taste twins and "fans also loved" from
// public logs only (never someone else's private listening), leaves out blocked people and "Not for me" shows, learns
// which picks worked, and that the new tables can't be read by the app.
// Usage (from the repo folder): node scripts/check-taste.mjs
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
const listen = (u, ep, ago, heard, finished = false) =>
  `('${S()}', '${U(u)}', '${ep}', now() - interval '${ago}', now() - interval '${ago}', ${heard}, ${finished})`;

// 1 = me, 2 = ana (my taste twin), 3 = cal (disagrees), 4 = dee (I blocked her), 5 = eve (listens privately, never logs)
await db.exec(`
  insert into auth.users (id) values ('${U(1)}'), ('${U(2)}'), ('${U(3)}'), ('${U(4)}'), ('${U(5)}');
  insert into public.profiles (id, handle) values ('${U(1)}', 'me'), ('${U(2)}', 'ana'), ('${U(3)}', 'cal'), ('${U(4)}', 'dee'), ('${U(5)}', 'eve');
  insert into public.shows (id, title, source, categories) values
    ('show0001', 'Heavyweight', 'feed', '["Society & Culture", "Documentary"]'),
    ('show0002', 'Quick Take', 'feed', '["News"]'),
    ('show0003', 'Fan Favorite', 'feed', '["Comedy"]'),
    ('show0004', 'Dee Picks', 'feed', '["Comedy"]'),
    ('show0005', 'Eve Secret', 'feed', '["History"]'),
    ('show0006', 'Not Mine', 'feed', '["Sports"]');
  insert into public.episodes (id, show_id, title, source, duration_seconds, published_at) values
    ('ep1a0001', 'show0001', 'Gregor', 'feed', 3000, now() - interval '30 days'),
    ('ep1b0001', 'show0001', 'Rachel', 'feed', 3200, now() - interval '16 days'),
    ('ep1c0001', 'show0001', 'Jessica', 'feed', 2800, now() - interval '9 days'),
    ('ep2a0001', 'show0002', 'Today', 'feed', 900, now() - interval '2 days'),
    ('ep3a0001', 'show0003', 'Funny one', 'feed', 2400, now() - interval '5 days'),
    ('ep4a0001', 'show0004', 'Dee one', 'feed', 2400, now() - interval '5 days'),
    ('ep5a0001', 'show0005', 'Secret one', 'feed', 2400, now() - interval '5 days'),
    ('ep6a0001', 'show0006', 'Sports one', 'feed', 2400, now() - interval '5 days');
  insert into public.hooked_shows (user_id, show_ref) values ('${U(1)}', 'show0001');
  insert into public.logs (user_id, episode_ref, hooked, rating, hook, logged_at) values
    ('${U(1)}', 'ep1a0001', false, 5, 'Best one', now() - interval '20 days'),
    ('${U(1)}', 'ep1b0001', false, 4, null, now() - interval '10 days'),
    ('${U(1)}', 'ep1c0001', false, 4, null, now() - interval '3 days'),
    ('${U(2)}', 'ep1a0001', false, 5, null, now() - interval '19 days'),
    ('${U(2)}', 'ep1b0001', false, 4, null, now() - interval '9 days'),
    ('${U(2)}', 'ep1c0001', false, 3, null, now() - interval '2 days'),
    ('${U(2)}', 'ep3a0001', false, 5, 'So funny', now() - interval '2 days'),
    ('${U(2)}', 'ep6a0001', false, 5, null, now() - interval '2 days'),
    ('${U(3)}', 'ep1a0001', false, 1, null, now() - interval '5 days'),
    ('${U(3)}', 'ep1b0001', false, 2, null, now() - interval '5 days'),
    ('${U(4)}', 'ep1a0001', false, 5, null, now() - interval '5 days'),
    ('${U(4)}', 'ep1b0001', false, 5, null, now() - interval '5 days'),
    ('${U(4)}', 'ep4a0001', false, 5, null, now() - interval '1 days');
  insert into public.blocks (blocker_id, blocked_id) values ('${U(1)}', '${U(4)}');
  insert into public.listening_sessions (id, user_id, episode_ref, started_at, ended_at, heard_seconds, finished) values
    ${listen(1, "ep1a0001", "45 days", 600)},
    ${listen(1, "ep1a0001", "21 days", 3000, true)},
    ${listen(1, "ep1b0001", "11 days", 3100, true)},
    ${listen(1, "ep1c0001", "4 days", 2700, true)},
    ${listen(1, "ep2a0001", "1 day", 60)},
    ${listen(5, "ep5a0001", "1 day", 2400, true)},
    ${listen(5, "ep1a0001", "1 day", 2400, true)};
`);

let failed = 0;
const check = (ok, label) => { console.log(`${ok ? "  ok  " : "  FAIL"} ${label}`); if (!ok) failed++; };
const as = async (user, sql, params) => {
  await db.exec(user ? `set role authenticated; select set_config('request.jwt.claim.sub', '${U(user)}', false);` : "set role anon;");
  try { return await db.query(sql, params); } finally { await db.exec("reset role; select set_config('request.jwt.claim.sub', '', false);"); }
};
const fails = async (user, sql) => as(user, sql).then(() => false, () => true);
const taste = async (u = 1) => (await as(u, "select public.my_taste('America/New_York') as t")).rows[0].t;

check(await fails(null, "select public.my_taste('UTC')"), "signed-out visitors can't read a taste profile");
check(await fails(1, "select * from public.pick_events"), "the app can't read picks shown");
check(await fails(1, "select * from public.not_for_me"), "the app can't read Not for me directly");

let t = await taste();
const ids = t.shows.map((s) => s.id);
check(ids[0] === "show0001", `top show is the one you finish and hooked (got ${ids[0]})`);
check(t.shows[0].finished === 3 && t.shows[0].hooked === true, "it knows you finished 3 and hooked it");
check(!ids.includes("show0002"), "a show you quit after a minute doesn't score");
check(t.categories[0]?.name && ["Society & Culture", "Documentary"].includes(t.categories[0].name), `top category from that show (got ${t.categories[0]?.name})`);
check(t.typical_length > 2000, `usual episode length (got ${t.typical_length})`);

const twins = t.twins.map((x) => x.handle);
check(twins[0] === "ana", `taste twin is ana (got ${twins.join(", ")})`);
check(!twins.includes("dee"), "a blocked person is never a twin");
check(!twins.includes("eve"), "someone who only listens privately is never a twin");
check(twins.indexOf("cal") === -1 || twins.indexOf("cal") > twins.indexOf("ana"), "someone who disagrees ranks below");

const tp = t.twin_picks.map((p) => p.ref);
check(tp.includes("ep3a0001") && t.twin_picks.find((p) => p.ref === "ep3a0001").who === "ana", "ana's 5-star episode is a twin pick");
check(!tp.includes("ep4a0001"), "nothing from the person you blocked");
check(!tp.includes("ep1a0001"), "nothing you've already logged");
check(!tp.includes("ep5a0001") && !t.also_picks.some((p) => p.ref === "ep5a0001"), "eve's private listening never reaches your picks");
check(t.also_picks.some((p) => p.ref === "ep3a0001" && p.because === "Heavyweight"), "fans of Heavyweight also loved Fan Favorite");

// Not for me hides a show from picks, and can be undone.
await as(1, "select public.set_not_for_me('show0006')");
t = await taste();
check(!t.twin_picks.some((p) => p.ref === "ep6a0001") && t.hidden.includes("show0006"), "Not for me hides that show");
await as(1, "select public.set_not_for_me('show0006', true)");
t = await taste();
check(t.twin_picks.some((p) => p.ref === "ep6a0001"), "…and undo brings it back");

// Learning: a twin pick you played after seeing it counts as working; a loved one you ignored doesn't.
await as(1, `select public.record_picks('[{"ref":"ep3a0001","source":"twins"},{"ref":"ep2a0001","source":"loved"},{"ref":"nope0000","source":"loved"},{"ref":"ep4a0001","source":"bogus"}]'::jsonb)`);
check((await db.query("select count(*)::int as n from public.pick_events")).rows[0].n === 2, "picks saved once each, unknown episodes and sources skipped");
await as(1, `select public.record_picks('[{"ref":"ep3a0001","source":"twins"}]'::jsonb)`);
check((await db.query("select count(*)::int as n from public.pick_events")).rows[0].n === 2, "the same pick on the same day is saved once");
await db.exec(`insert into public.listening_sessions (id, user_id, episode_ref, started_at, ended_at, heard_seconds) values
  ('${S()}', '${U(1)}', 'ep3a0001', now() + interval '1 minute', now() + interval '20 minutes', 900)`);
t = await taste();
check(t.learned.twins?.shown === 1 && t.learned.twins?.won === 1, `twin pick worked (got ${JSON.stringify(t.learned.twins)})`);
check(t.learned.loved?.shown === 1 && t.learned.loved?.won === 0, `loved pick didn't (got ${JSON.stringify(t.learned.loved)})`);
check(await fails(null, `select public.record_picks('[]'::jsonb)`), "signed-out visitors can't save picks");

// Wrapped bits.
const w = t.wrapped;
check(w.started === 4 && w.finished === 3, `started 4 (2+ min), finished 3 (got ${w.started}, ${w.finished})`);
check(w.regulars[0]?.title === "Heavyweight" && w.regulars[0].weeks >= 3, `Heavyweight is a regular (got ${JSON.stringify(w.regulars[0])})`);
check(w.vs && w.vs.n === 3 && Number(w.vs.mine) > Number(w.vs.theirs), `you rate higher than others (got ${JSON.stringify(w.vs)})`);
check(w.recent_seconds > 0 && w.new_show_seconds === 960, `explorer time from the two shows new this month (got ${w.new_show_seconds} of ${w.recent_seconds})`);

// Someone with nothing yet gets an empty profile, not an error.
const fresh = await taste(3);
check(Array.isArray(fresh.shows) && fresh.wrapped.started === 0, "a new person gets an empty profile");

await db.exec("select public.prune_history()");
console.log(failed ? `\n${failed} check(s) failed.` : "\nAll taste checks passed.");
process.exit(failed ? 1 : 0);
