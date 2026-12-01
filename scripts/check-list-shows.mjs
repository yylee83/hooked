// Test for whole shows in lists (supabase/migrations/20261130230000_list_shows.sql) and item captions
// (20261201170000_list_captions.sql): every migration on an empty
// in-memory database, then: a show item keeps only a show we have, with our own name and cover; made-up shows are
// dropped and never created; episode items still work as before.
// Usage (from the repo folder): node scripts/check-list-shows.mjs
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
  grant usage on schema public to anon, authenticated;
  alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
`);
for (const f of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) await db.exec(readFileSync(join(dir, f), "utf8"));

let failed = 0;
const check = (ok, label) => { console.log(`${ok ? "  ok  " : "  FAIL"} ${label}`); if (!ok) failed++; };
const U = "00000000-0000-0000-0000-000000000001";
await db.exec(`
  insert into auth.users (id) values ('${U}');
  insert into public.profiles (id, handle) values ('${U}', 'ann');
  insert into public.shows (id, title, author, image_url, podcastindex_id, source) values ('shwgreek', 'Greeking Out', 'Nat Geo Kids', 'https://img/greek.jpg', 77, 'feed');
  insert into public.shows (id, title, image_url, source) values ('shwpirat', 'Story Pirates', 'https://img/pirates.jpg', 'feed');
  insert into public.episodes (id, show_id, title, podcastindex_id, source) values ('epa22222', 'shwgreek', 'Medusa', 555, 'feed');
`);
const save = async (items) => {
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${U}', false);`);
  try {
    const r = await db.query(`insert into public.briefs (title, topic, mode, items) values ('Kid-friendly pods', '', 'full', $1::jsonb) returning items`, [JSON.stringify(items)]);
    return r.rows[0].items;
  } finally {
    await db.exec("reset role; select set_config('request.jwt.claim.sub', '', false);");
  }
};
const shows = async () => Number((await db.query("select count(*) n from public.shows")).rows[0].n);

const before = await shows();
const items = await save([
  { kind: "show", feedId: 77, show: "FAKE NAME", image: "https://evil.example/x.png" },
  { kind: "show", showRef: "shwpirat" },
  { kind: "show", feedId: 999999, show: "Made-up show" },
  { kind: "show", showRef: "zzzzzzzz", show: "Made-up show 2" },
  { episodeId: 555, episode: "Medusa" },
]);
check(items.length === 3, "the two made-up shows are dropped, the rest kept");
check(items[0].kind === "show" && items[0].showRef === "shwgreek" && items[0].feedId === 77, "a show found by its Podcast Index number gets our id");
check(items[0].show === "Greeking Out" && items[0].image === "https://img/greek.jpg" && items[0].author === "Nat Geo Kids", "its name, cover and author come from our table");
check(items[1].showRef === "shwpirat" && items[1].show === "Story Pirates" && !("feedId" in items[1]), "a show only we have works too");
check(items[2].episodeRef === "epa22222" && items[2].showRef === "shwgreek", "episodes still get our ids");
check((await shows()) === before, "saving a list creates no shows");

// ---- Captions ----
await db.exec(`insert into public.banned_words (word) values ('crud') on conflict do nothing`);
const long = "x".repeat(250);
const capped = await save([
  { kind: "show", showRef: "shwgreek", caption: "  Our car favorite.  " },
  { episodeId: 555, episode: "Medusa", caption: long },
  { episodeId: 555, episode: "Medusa", caption: "   " },
]);
check(capped[0].caption === "Our car favorite.", "a show keeps its caption, trimmed");
check(capped[1].caption.length === 200, "a long caption is cut to 200 characters");
check(!("caption" in capped[2]), "an empty caption is dropped");
const bad = await save([{ episodeId: 555, episode: "Medusa", caption: "what crud" }]).then(() => null, (e) => e);
check(bad?.code === "HKW01", "a caption with a banned word is refused");
const badShow = await save([{ kind: "show", showRef: "shwgreek", caption: "crud!" }]).then(() => null, (e) => e);
check(badShow?.code === "HKW01", "on a whole show too");

if (failed) { console.log(`\n${failed} failed`); process.exit(1); }
console.log("\nAll good.");
