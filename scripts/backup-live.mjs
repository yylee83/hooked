// Back up Hooked's live database (read-only, in small pages). Run: node scripts/backup-live.mjs [folder]
// Reading live needs Erin's OK. Saves a private file in ~/claude/hooked-backups (or [folder], which must already exist
// and be outside any git project): it holds email addresses and private activity, and this repo is public.
// Prints row counts only. Doesn't include passwords or sign-in sessions.
// Tables are copied one after another, not at one instant: rows that point at others are copied first, so what they
// point at is copied later. Edits or deletions during the backup can still leave small mismatches.
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";

const LIVE = "ltdjzjbqhojhtahewgtd";
const cwd = mkdtempSync(join(tmpdir(), "hooked-backup-")); // the CLI leaves a small settings folder where it runs
process.on("exit", () => rmSync(cwd, { recursive: true, force: true }));
const fail = (m) => { console.error("\nBACKUP FAILED: " + m + "\nNo good backup was made. Don't push yet."); process.exit(1); };
const asked = process.argv[2] || join(homedir(), "claude", "hooked-backups");
if (!existsSync(asked)) fail(`the folder ${asked} doesn't exist. Make it first, outside the repo.`);
const folder = realpathSync(asked);
for (let d = folder; ; d = dirname(d)) {
  if (existsSync(join(d, ".git"))) fail(`${folder} is inside a git project (${d}). Backups must stay out of the repo.`);
  if (d === dirname(d)) break;
}
const wait = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

// Tables live had on 2026-11-30. One going missing stops the backup; newer tables are picked up by themselves.
const EXPECTED = `allowed_emails app_minutes banned_words blocks briefs comments episodes finished_episodes follows
  hooked_shows invite_uses invites list_items listening_progress listening_sessions log_sends_archive logs news_picks
  notifications notify_emails profiles reactions recommendations reports search_events share_events shows
  signup_answers team_members topic_follows trending_topics waitlist`.split(/\s+/);

/** Runs one read-only query. Returns { rows } or { error } (the database's message, never the data). */
function ask(sql) {
  for (let tries = 0; ; tries++) {
    const r = spawnSync("supabase", ["db", "query", `--remote=${LIVE}`, "--read-only", "--output-format", "json", sql],
      { cwd, encoding: "utf8", maxBuffer: 1024 ** 3, timeout: 180_000, stdio: ["inherit", "pipe", "pipe"] });
    if (r.error) return { error: r.error.message };
    let out = null;
    try { out = JSON.parse(r.stdout); } catch {}
    if (r.status === 0) {
      const rows = Array.isArray(out) ? out : out?.rows;
      return Array.isArray(rows) ? { rows } : { error: "couldn't read the answer (it may have been cut off)" };
    }
    const error = String(out?.error?.message || r.stderr || `supabase stopped with code ${r.status}`).trim().slice(0, 500);
    if (/status 429|rate limit|too many requests/i.test(error) && tries < 3) {
      console.log("  Supabase asked us to slow down; waiting a minute...");
      wait(60_000);
      continue;
    }
    return { error };
  }
}
const must = (sql, what) => { const r = ask(sql); if (r.error) fail(`${what}: ${r.error}`); return r.rows; };
const id = (s) => `"${s.replaceAll('"', '""')}"`;
const lit = (s) => `'${String(s).replaceAll("'", "''")}'`;

console.log("Reading the live database (read-only, in small pages)...");
const info = must(`select (select rolbypassrls or rolsuper from pg_roles where rolname = current_user) as sees_all,
  (select json_agg(x)::text from (
    select n.nspname s, c.relname t, has_table_privilege(c.oid, 'select') ok,
      (select json_agg(a.attname order by a.attnum) from pg_attribute a
        where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped and a.attgenerated = '') cols,
      (select json_agg(json_build_array(a.attname, format_type(a.atttypid, a.atttypmod)) order by array_position(i.indkey::int2[], a.attnum))
        from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any (i.indkey)
        where i.indrelid = c.oid and i.indisprimary) pk,
      (select json_agg(distinct fn.nspname || '.' || fc.relname) from pg_constraint k join pg_class fc on fc.oid = k.confrelid
        join pg_namespace fn on fn.oid = fc.relnamespace where k.conrelid = c.oid and k.contype = 'f' and k.confrelid <> c.oid) refs
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where (n.nspname = 'public' and c.relkind in ('r', 'p')) or (n.nspname = 'auth' and c.relname = 'users')) x) as tables`, "Couldn't list the tables")[0];
if (info?.sees_all !== true) fail("this login can't see every row, so the backup could be missing data.");
const tables = JSON.parse(info.tables).map((t) => ({ ...t, key: `${t.s}.${t.t}`, name: t.s === "auth" ? "users" : t.t }));
const users = tables.find((t) => t.key === "auth.users");
if (!users) fail("couldn't find the accounts table.");
users.cols = ["id", "email", "created_at", "email_confirmed_at", "raw_user_meta_data"]; // never passwords or tokens
const gone = EXPECTED.filter((n) => !tables.some((t) => t.key === `public.${n}`));
if (gone.length) fail("these tables aren't in the live database: " + gone.join(", "));
for (const t of tables) {
  if (!t.ok) fail(`this login can't read ${t.name}.`);
}

// Rows that point at others first, what they point at later.
const order = [];
for (let left = [...tables]; left.length; ) {
  const free = left.filter((t) => !left.some((o) => o !== t && o.refs?.includes(t.key)));
  const next = free.length ? free : [left[0]]; // two tables that point at each other
  order.push(...next);
  left = left.filter((t) => !next.includes(t));
}

const countSql = tables.map((t) => `select ${lit(t.key)} as k, count(*)::int as n from ${id(t.s)}.${id(t.t)}`).join(" union all ");
const counts = (what) => Object.fromEntries(must(countSql, what).map((r) => [r.k, Number(r.n)]));
const before = counts("Couldn't count the rows");
const started = new Date().toISOString();

const got = {};
for (const t of order) {
  if (!t.pk?.length) { // nothing to page by (log_sends_archive, a small one-off archive): copied in one go
    const [all] = must(`select count(*)::int as n, coalesce(json_agg(to_json(p))::text, '[]') as data
      from (select ${t.cols.map(id).join(", ")} from ${id(t.s)}.${id(t.t)}) p`, t.name);
    const n = Number(all.n);
    if (JSON.parse(all.data).length !== n) fail(`${t.name} came back incomplete.`);
    got[t.key] = { n, text: all.data.trim() };
    console.log(`  ${t.name}: ${n}`);
    continue;
  }
  const pk = t.pk.map(([c]) => id(c)).join(", ");
  const pages = [];
  let last = null, n = 0, size = 250;
  for (;;) {
    const after = last ? `where (${pk}) > (${t.pk.map(([, type], i) => `${lit(last[i])}::${type}`).join(", ")})` : "";
    const r = ask(`with p as materialized (select ${t.cols.map(id).join(", ")} from ${id(t.s)}.${id(t.t)} ${after} order by ${pk} limit ${size})
      select count(*)::int as n, coalesce(json_agg(to_json(p) order by ${pk})::text, '[]') as data,
      (select json_build_array(${t.pk.map(([c]) => `${id(c)}::text`).join(", ")})::text from p order by ${t.pk.map(([c]) => `${id(c)} desc`).join(", ")} limit 1) as last from p`);
    if (r.error) {
      if (/57014|statement timeout|ETIMEDOUT/i.test(r.error) && size > 10) {
        size = Math.max(10, Math.floor(size / 5));
        console.log(`  ${t.name}: too slow, trying ${size} rows at a time...`);
        continue;
      }
      fail(`${t.name} (after ${n} rows): ${r.error}`);
    }
    const page = r.rows[0], rows = Number(page.n);
    const text = page.data.trim();
    if (JSON.parse(text).length !== rows) fail(`${t.name}: a page came back incomplete.`);
    if (rows) pages.push(text.slice(1, -1)); // kept as the database wrote it, so no number is rounded
    n += rows;
    if (rows < size) break;
    last = JSON.parse(page.last);
  }
  got[t.key] = { n, text: `[${pages.join(",")}]` };
  console.log(`  ${t.name}: ${n}`);
}

const after = counts("Couldn't count the rows again");
for (const t of tables) {
  const [lo, hi] = [Math.min(before[t.key], after[t.key]), Math.max(before[t.key], after[t.key])];
  if (!(got[t.key].n >= lo && got[t.key].n <= hi)) fail(`${t.name}: copied ${got[t.key].n} rows, but live had ${lo} to ${hi}. Try again in a few minutes.`);
}
for (const k of ["auth.users", "public.profiles", "public.logs", "public.shows", "public.episodes"]) if (!got[k].n) fail(`${k} is empty, which can't be right.`);

const names = tables.filter((t) => t.s === "public").map((t) => t.name).sort();
const text = `{"taken_at":${JSON.stringify(started)},"finished_at":${JSON.stringify(new Date().toISOString())},"all_tables":${JSON.stringify(names)},\n` +
  order.map((t) => `${JSON.stringify(t.name)}:${got[t.key].text}`).join(",\n") + "}\n";
const check = JSON.parse(text);
for (const t of tables) if (check[t.name]?.length !== got[t.key].n) fail(`${t.name} didn't come through whole.`);
const file = join(folder, `live-${started.slice(0, 19).replace(/:/g, "")}Z.json`);
writeFileSync(file, text, { mode: 0o600, flag: "wx" }); // private, and never replaces an older backup
if (readFileSync(file, "utf8") !== text) fail("the saved file doesn't match. Don't use " + file);
console.log(`\nBackup saved: ${file} (${(Buffer.byteLength(text) / 1e6).toFixed(1)} MB)`);
console.log(`All ${names.length} tables plus accounts (users) included, and the row counts match live.`);
