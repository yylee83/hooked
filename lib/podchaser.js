// Guest and host credits from Podchaser ("every episode with Tig Notaro"). Server only: the key never reaches the browser.
// Only adds to Podcast Index, never replaces it: if Podchaser isn't set up, is slow, or our monthly points run out,
// these functions answer "nothing" and the page carries on without the section (YY, 2026-11-30).
import "server-only";
import crypto from "crypto";
import { unstable_cache } from "next/cache";
import { norm } from "./rank";

const BASE = process.env.PODCHASER_BASE_URL || "https://api.podchaser.com";
const TIMEOUT = 6000;
// Keep a little in reserve so a busy day can't spend the last points of the month.
const RESERVE = 500;
const DAY = 86400;

export const podchaserReady = () => !!(process.env.PODCHASER_API_KEY && process.env.PODCHASER_API_SECRET);

// When Podchaser says no (out of points, too many requests), stop asking for a while instead of spending more time on
// every search. This is per server instance, so a few may still ask; each gets the same quiet "no".
let pausedUntil = 0;
const pause = (seconds) => {
  pausedUntil = Math.max(pausedUntil, Date.now() + seconds * 1000);
};

// The access token lasts a year (Podchaser's docs), so we ask for one and keep it. A failure isn't kept.
// Kept by a fingerprint of the key, so a new key gets a new token and the secret itself is never a cache key.
const token = unstable_cache(
  async (fingerprint) => {
    const key = process.env.PODCHASER_API_KEY;
    const secret = process.env.PODCHASER_API_SECRET;
    const res = await post(
      {
        query: `mutation ($id: String!, $secret: String!) {
          requestAccessToken(input: { grant_type: CLIENT_CREDENTIALS, client_id: $id, client_secret: $secret }) { access_token }
        }`,
        variables: { id: key, secret },
      },
      null
    );
    const t = res?.data?.requestAccessToken?.access_token;
    if (!t) throw new Error("Podchaser gave no token");
    return t;
  },
  ["podchaser-token", BASE],
  { revalidate: 300 * DAY }
);

async function post(body, bearer) {
  const res = await fetch(`${BASE}/graphql`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "User-Agent": "HookedOn/0.1 (hookedonpods.com)",
      ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
    },
    body: JSON.stringify(body),
    cache: "no-store", // kept below, by the question
    signal: AbortSignal.timeout(TIMEOUT),
  });
  const left = Number(res.headers.get("x-podchaser-points-remaining"));
  if (Number.isFinite(left) && res.headers.has("x-podchaser-points-remaining") && left < RESERVE) pause(6 * 3600);
  if (res.status === 429) pause(Number(res.headers.get("retry-after")) || 60);
  // Out of points comes back as a 400 without running the query.
  if (res.status === 400 || res.status === 402) pause(6 * 3600);
  if (!res.ok) throw new Error(`Podchaser returned ${res.status}`);
  const json = await res.json();
  if (json.errors?.length && !json.data) throw new Error(`Podchaser: ${json.errors[0]?.message || "error"}`);
  return json;
}

async function ask(query, variables) {
  if (!podchaserReady() || Date.now() < pausedUntil) throw new Error("Podchaser is off");
  const fingerprint = crypto.createHash("sha256").update(`${process.env.PODCHASER_API_KEY}:${process.env.PODCHASER_API_SECRET}`).digest("hex").slice(0, 16);
  const t = await token(fingerprint);
  return post({ query, variables }, t);
}

// Does this search look like someone's name? Only then do we spend points on it: 2 to 4 words, letters only
// ("tig notaro", "Conan O'Brien", "Ira Glass"), not a phrase like "true crime 2024".
export function looksLikeName(q = "") {
  const words = q.trim().split(/\s+/);
  return words.length >= 2 && words.length <= 4 && words.every((w) => /^[\p{L}][\p{L}'’.-]*$/u.test(w)) && q.length <= 50;
}

// The person Podchaser knows by exactly this name, or null. Answers (including "no one") are kept a week.
const creatorByName = unstable_cache(
  async (name) => {
    const res = await ask(
      `query ($q: String!) { creators(searchTerm: $q, first: 5) { data { pcid name imageUrl episodeAppearanceCount } } }`,
      { q: name }
    );
    const want = norm(name);
    const hits = (res?.data?.creators?.data || []).filter((c) => c?.pcid && norm(c.name) === want);
    // Two people with the same name: the one with more appearances is the likely one.
    hits.sort((a, b) => (b.episodeAppearanceCount || 0) - (a.episodeAppearanceCount || 0));
    const c = hits[0];
    return c ? { pcid: c.pcid, name: c.name, image: c.imageUrl || "", appearances: c.episodeAppearanceCount || 0 } : null;
  },
  ["podchaser-creator", "v1"],
  { revalidate: 7 * DAY }
);

export const PER_PAGE = 25;

// One page of a person's episode credits (newest first where Podchaser sorts that way), kept 3 days.
const creditPage = unstable_cache(
  async (pcid, page) => {
    const res = await ask(
      `query ($pcid: String!, $page: Int, $first: Int) {
        creator(identifier: { id: $pcid, type: PCID }) {
          episodeCredits(first: $first, page: $page) {
            paginatorInfo { hasMorePages total }
            data {
              role { code title }
              episode { guid title airDate audioUrl podcast { title rssUrl applePodcastsId imageUrl } }
            }
          }
        }
      }`,
      { pcid, page, first: PER_PAGE }
    );
    const list = res?.data?.creator?.episodeCredits;
    return {
      more: !!list?.paginatorInfo?.hasMorePages,
      total: list?.paginatorInfo?.total || 0,
      credits: (list?.data || [])
        .filter((c) => c?.episode)
        .map((c) => ({
          role: c.role?.title || "",
          guid: c.episode.guid || "",
          title: c.episode.title || "",
          date: c.episode.airDate ? Math.floor(new Date(c.episode.airDate).getTime() / 1000) || 0 : 0,
          audio: c.episode.audioUrl || "",
          showTitle: c.episode.podcast?.title || "",
          feedUrl: c.episode.podcast?.rssUrl || "",
          appleId: c.episode.podcast?.applePodcastsId || "",
        })),
    };
  },
  ["podchaser-credits", "v1"],
  { revalidate: 3 * DAY }
);

/** The person named `q` and up to `pages` pages of their credits; null when there's no such person or Podchaser is
 *  off, out of points or slow. Never throws. */
export async function creditsFor(q, pages = 1) {
  if (!podchaserReady() || !looksLikeName(q)) return null;
  try {
    const person = await creatorByName(q.trim().toLowerCase());
    if (!person) return null;
    const got = [];
    let more = true;
    for (let p = 0; p < pages && more; p++) {
      const page = await creditPage(person.pcid, p).catch(() => null);
      if (!page) break;
      got.push(...page.credits);
      more = page.more;
    }
    return { person, credits: got, more };
  } catch (e) {
    console.warn("[podchaser]", e?.message);
    return null;
  }
}
