// Builds lib/show-directory.json, the list of well-known shows behind Search's name suggestions
// (lib/show-suggest.js, /api/suggest). YY, 2026-12-03: a friend typed "Straightio" and got no suggestion.
//
// Data: Apple Podcasts' public US Top Shows charts (free, no key): the overall chart and every category and
// subcategory, top 200 each. A show's popularity is its best chart position (the overall chart counts most, a main
// category more than a subcategory), plus a little for each extra chart it's on.
//
// Run: node scripts/make-show-directory.mjs   (needs the internet; GitHub runs it, see .github/workflows/show-directory.yml)
// Writes [name, author, Apple id, popularity 1-1000], most popular first.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "lib", "show-directory.json");
const UA = { "User-Agent": "Mozilla/5.0 (compatible; HookedOn/1.0; +https://hookedonpods.com)" };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getJson(url, tries = 3) {
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, { headers: UA, signal: AbortSignal.timeout(20000) });
      if (res.ok) return await res.json();
      if (res.status === 404) return null;
    } catch {
      // try again
    }
    await sleep(1500 * (i + 1));
  }
  return null;
}

// Apple's podcast categories (genre 26 is Podcasts), main ones and their subcategories.
async function genres() {
  const tree = await getJson("https://itunes.apple.com/WebObjects/MZStoreServices.woa/ws/genres?id=26");
  const root = tree?.["26"]?.subgenres || {};
  const out = [];
  for (const [id, g] of Object.entries(root)) {
    out.push({ id, name: g.name, weight: 0.85 });
    for (const [sid, s] of Object.entries(g.subgenres || {})) out.push({ id: sid, name: `${g.name} / ${s.name}`, weight: 0.6 });
  }
  if (out.length) return out;
  // The category list didn't load: the main categories (2019 list).
  return Array.from({ length: 24 }, (_, i) => ({ id: String(1301 + i), name: String(1301 + i), weight: 0.85 }));
}

async function chart(genreId) {
  const g = genreId ? `/genre=${genreId}` : "";
  const data = await getJson(`https://itunes.apple.com/us/rss/toppodcasts/limit=200${g}/json`);
  const entries = data?.feed?.entry;
  const list = Array.isArray(entries) ? entries : entries ? [entries] : [];
  return list
    .map((e) => ({ id: e.id?.attributes?.["im:id"], name: e["im:name"]?.label, author: e["im:artist"]?.label }))
    .filter((e) => e.id && e.name);
}

const clean = (s = "", max = 200) => String(s).replace(/\s+/g, " ").trim().slice(0, max).trim();

const shows = new Map();
function add(list, weight) {
  list.forEach((s, i) => {
    // 1.0 at the top of a chart, down to about 0.3 at 200th: being high on any chart matters most.
    const pos = weight * (1 - 0.7 * (i / 200));
    const cur = shows.get(s.id) || { name: clean(s.name), author: clean(s.author, 60), best: 0, charts: 0 };
    cur.best = Math.max(cur.best, pos);
    cur.charts++;
    shows.set(s.id, cur);
  });
}

const overall = await chart(null);
add(overall, 1);
console.log(`overall: ${overall.length}`);
for (const g of await genres()) {
  const list = await chart(g.id);
  add(list, g.weight);
  console.log(`${g.name}: ${list.length}`);
  await sleep(250);
}

const rows = [...shows.entries()]
  .map(([id, s]) => [s.name, s.author, id, Math.round(1000 * Math.min(1, s.best + 0.02 * Math.min(5, s.charts - 1)))])
  .sort((a, b) => b[3] - a[3] || a[0].localeCompare(b[0]));
if (rows.length < 1000) throw new Error(`Only ${rows.length} shows: Apple's charts didn't load; keeping the old list.`);
fs.writeFileSync(OUT, JSON.stringify(rows) + "\n");
console.log(`Wrote ${rows.length} shows to ${OUT}`);
