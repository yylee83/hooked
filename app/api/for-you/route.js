// "For you" (on Search): episodes picked from your taste profile (lib/taste.js, my_taste in the database),
// what friends loved, and the top shows in the topics you chose. Every pick
// says why it's there. Picks are gathered from those sources, scored, then mixed (one per show, at most 3 per source,
// always one "something new"), and the mix leans toward the sources you actually play (YY, 2026-11-29).
// Shows and episodes are ours (short ids); Podcast Index is only asked for the newest episodes of
// shows it serves. Shows from their own feed use the episodes we saved. Spotify-only episodes can't
// play here, so they're left out.
import { episodeCard, getEpisodes, safe } from "@/lib/podcastindex";
import { popularOnHooked, topCharts } from "@/lib/charts";
import { publicDb } from "@/lib/supabase/public";
import { REF, newestOfShow, showRowsFor, withRefs } from "@/lib/catalog";
import { genreLabel } from "@/lib/genres";
import { lovedGuests } from "@/lib/guests";

const PI_ID = /^\d{1,15}$/;
// Our short ids or Podcast Index numbers, as strings.
const keys = (a, max) => [...new Set((Array.isArray(a) ? a : []).map(String).filter((x) => REF.test(x) || PI_ID.test(x)))].slice(0, max);
const uuids = (a, max) => (Array.isArray(a) ? a : []).filter((x) => /^[0-9a-f-]{36}$/i.test(x)).slice(0, max);
// One show, whichever id we know it by: the Podcast Index number when it has one, else ours.
const showKeyOf = (c) => (c.feedId ? `f${c.feedId}` : c.showRef ? `r${c.showRef}` : "");
const SOURCES = ["loved", "twins", "also", "friends", "topics", "popular", "guests"];
const DISCOVERY = new Set(["also", "topics", "twins", "guests"]); // sources that bring shows you don't know yet
const EP_COLS =
  "id, podcastindex_id, title, image_url, audio_url, duration_seconds, published_at, show:shows(id, podcastindex_id, title, image_url)";

// One of our episodes (with its show) as a card.
function cardOf(e) {
  return {
    id: e.podcastindex_id ?? undefined,
    ref: e.id,
    title: e.title,
    feedId: e.show?.podcastindex_id ?? undefined,
    showRef: e.show?.id,
    feedTitle: e.show?.title || "",
    image: e.image_url || e.show?.image_url || "",
    feedImage: e.show?.image_url || "",
    audio: e.audio_url || "",
    duration: e.duration_seconds || 0,
    date: e.published_at ? Math.floor(new Date(e.published_at).getTime() / 1000) : 0,
  };
}

// The taste profile the browser read for you (my_taste). Only shapes your own picks, so it's taken as sent, but tidied.
function tasteFrom(t) {
  if (!t || typeof t !== "object") return null;
  const arr = (a, max) => (Array.isArray(a) ? a.slice(0, max) : []);
  const learned = {};
  for (const k of SOURCES) {
    const v = t.learned?.[k];
    if (v && Number.isFinite(+v.shown) && Number.isFinite(+v.won)) learned[k] = { shown: +v.shown, won: +v.won };
  }
  return {
    shows: arr(t.shows, 40).filter((s) => s && REF.test(String(s.id))),
    hidden: new Set(arr(t.hidden, 500).map(String)),
    typical: Number(t.typical_length) > 0 ? Number(t.typical_length) : 0,
    twinPicks: arr(t.twin_picks, 15).filter((p) => p && REF.test(String(p.ref))),
    alsoPicks: arr(t.also_picks, 12).filter((p) => p && REF.test(String(p.ref))),
    // Episodes you loved, for the guests you keep hearing (titles only; lib/guests.js).
    lovedEpisodes: arr(t.loved_episodes, 25)
      .filter((e) => e && REF.test(String(e.ref)) && typeof e.title === "string")
      .map((e) => ({ ref: String(e.ref), title: e.title.slice(0, 300), show: String(e.show || "").slice(0, 200), show_id: REF.test(String(e.show_id)) ? String(e.show_id) : null })),
    learned,
  };
}

// How well a source has worked for you: picks you played, logged or queued, out of those shown. Starts at 1 and only
// moves once you've seen 5 of that kind; smoothed, so a couple of misses don't bury a source.
function learnedWeight(l) {
  if (!l || l.shown < 5) return 1;
  const rate = (l.won + 1) / (l.shown + 4);
  return Math.min(1.6, Math.max(0.6, rate / 0.25));
}

// Episodes far from the length you usually pick score a little lower (at most 25%).
function lengthFit(duration, typical) {
  if (!duration || !typical) return 1;
  return 1 - Math.min(0.25, Math.abs(Math.log(duration / typical)) * 0.15);
}

// Why a show you love is in your picks, in your own terms.
function lovedReason(s) {
  if (s.hooked) return "You're hooked on it";
  if (s.finished >= 2) return `You've finished ${s.finished} of these`;
  if (s.rating >= 4) return `You rate it ${Number(s.rating).toFixed(1)}★`;
  return "You keep coming back to it";
}

export async function POST(req) {
  let body = {};
  try {
    body = await req.json();
  } catch {}
  // [[showId, reason], ...] in priority order: hooked-on shows first, then your top-rated.
  const lovedPairs = (Array.isArray(body.loved) ? body.loved : []).filter((p) => Array.isArray(p) && keys([p[0]], 1).length);
  const loved = Object.fromEntries(lovedPairs.map(([id, r]) => [String(id), String(r || "").slice(0, 60)]));
  const lovedIds = [...new Set(lovedPairs.map(([id]) => String(id)))].slice(0, 6);
  // Episodes you've logged and shows you know, by both our ids and Podcast Index numbers.
  const logged = new Set(keys(body.logged, 2000));
  const knownShows = new Set(keys(body.shows, 2000));
  const genres = (Array.isArray(body.genres) ? body.genres : []).map(String).slice(0, 12);
  const friends = uuids(body.friends, 200);
  const taste = tasteFrom(body.taste);
  const db = publicDb();
  // Started now, so the guest lookups run while the other sources are gathered.
  const guestsP = taste?.lovedEpisodes.length ? lovedGuests(taste.lovedEpisodes).catch(() => []) : Promise.resolve([]);
  // With a taste profile, the shows you love come from it (all your activity), then anything only this device knows.
  if (taste?.shows.length) {
    const fromTaste = taste.shows.slice(0, 6).map((s) => [String(s.id), lovedReason(s)]);
    for (const [id, r] of fromTaste) loved[id] = r;
    lovedIds.splice(0, lovedIds.length, ...[...new Set([...fromTaste.map(([id]) => id), ...lovedIds])].slice(0, 6));
  }
  const lovedScore = Object.fromEntries((taste?.shows || []).map((s) => [String(s.id), Number(s.score) || 0]));
  const topScore = Math.max(1, ...Object.values(lovedScore));
  const isHidden = (c) => !!taste && !!c.showRef && taste.hidden.has(c.showRef);

  const isLogged = (c) => (c.id != null && logged.has(String(c.id))) || (c.ref && logged.has(c.ref));
  const isKnownShow = (s) => (s.feedId && knownShows.has(String(s.feedId))) || (s.showRef && knownShows.has(s.showRef));
  const seenEp = new Set();
  const seenShow = new Set();
  const take = (card, reason, kind) => {
    if (!card || !card.audio || isLogged(card) || isHidden(card)) return null;
    const ek = card.ref || `p${card.id}`;
    const sk = showKeyOf(card);
    if (seenEp.has(ek) || (sk && seenShow.has(sk))) return null;
    seenEp.add(ek);
    if (sk) seenShow.add(sk);
    return { ...card, reason, kind };
  };

  const newestOf = (row, piId, max, known = {}) => newestOfShow(row, piId, max, { known });

  // 1) New from shows you love.
  const rows = lovedIds.length ? await showRowsFor(lovedIds) : new Map();
  const fromLoved = (
    await Promise.all(
      lovedIds.map(async (id) => {
        const row = rows.get(id);
        const piId = row?.podcastindex_id || (PI_ID.test(id) ? id : null);
        const eps = await newestOf(row, piId, 4);
        const e = eps.find((c) => c.audio && !isLogged(c));
        return e ? [e, loved[id], 0.55 + 0.45 * Math.min(1, (lovedScore[row?.id || id] || topScore / 2) / topScore)] : null;
      })
    )
  ).filter(Boolean);

  // 2) What friends loved lately. Episode details come from our tables, not from the log.
  let fromFriends = [];
  if (db && friends.length) {
    const since = new Date(Date.now() - 45 * 864e5).toISOString();
    const { data } = await db
      .from("logs")
      .select(
        "rating, who:profiles!logs_user_id_fkey(handle), " +
          "episode:episodes!logs_episode_ref_fkey(id, podcastindex_id, title, image_url, audio_url, duration_seconds, published_at, show:shows(id, podcastindex_id, title, image_url))"
      )
      .in("user_id", friends)
      .gte("logged_at", since)
      .order("rating", { ascending: false, nullsFirst: false })
      .order("logged_at", { ascending: false })
      .limit(40);
    fromFriends = (data || [])
      .filter((l) => l.episode && l.rating >= 4) // stars rate episodes (Decision 6): what friends gave 4+
      .map((l, i) => [cardOf(l.episode), `@${l.who?.handle} gave it ${l.rating}★`, 0.5 + 0.08 * (l.rating - 4) - 0.02 * i]);
  }

  // 3) Top shows in your topics you haven't tried. (Apple's chart; we look them up in Podcast Index.)
  const chart = (await topCharts(50)).filter((s) => s.feedId && !isKnownShow(s));
  const inTopics = genres.length ? chart.filter((s) => genres.includes(s.genreKey)) : [];
  const fromTopics = (
    await Promise.all(
      inTopics.slice(0, 5).map(async (s) => {
        const { data } = await safe(getEpisodes(s.feedId, 1));
        return data?.[0] ? [episodeCard(data[0], { id: s.feedId, title: s.title, image: s.image }), `#${s.rank} in ${genreLabel(s.genreKey)}`] : null;
      })
    )
  )
    .filter(Boolean)
    .map(([e, r], i) => [e, r, 0.45 - 0.02 * i]);

  // 4) Taste twins' favorites and what fans of your shows also loved (public logs). Both are off for now: too few
  // people on Hooked yet (YY, 2026-11-29), so the browser doesn't send them. Sending them again turns them back on.
  let fromTwins = [];
  let fromAlso = [];
  if (db && taste && (taste.twinPicks.length || taste.alsoPicks.length)) {
    const refs = [...new Set([...taste.twinPicks, ...taste.alsoPicks].map((p) => String(p.ref)))];
    const { data } = await db.from("episodes").select(EP_COLS).in("id", refs);
    const byRef = new Map((data || []).map((e) => [e.id, cardOf(e)]));
    fromTwins = taste.twinPicks
      .map((p, i) => byRef.get(p.ref) && [byRef.get(p.ref), `Taste twin @${String(p.who || "").slice(0, 30)} gave it ${p.rating}★`, 0.75 - 0.03 * i])
      .filter(Boolean);
    fromAlso = taste.alsoPicks
      .map((p, i) => byRef.get(p.ref) && [byRef.get(p.ref), `Fans of ${String(p.because || "your shows").slice(0, 40)} love it`, 0.55 + 0.05 * Math.min(5, p.fans || 1) - 0.02 * i])
      .filter(Boolean);
  }

  // 5) More with the guests you keep listening to (YY, 2026-12-04): another episode with someone from the episodes you
  // loved, on a show other than the one you heard them on. Their guest spots first, then the newest.
  const fromGuests = (await guestsP)
    .map((g, i) => {
      const heardOn = new Set(g.showIds);
      const elsewhere = g.episodes.filter((e) => e.audio && !(e.showRef && heardOn.has(e.showRef)) && !isLogged(e));
      const e = elsewhere.find((x) => x.role === "Guest") || elsewhere[0];
      return e && [e, `More with ${g.name.slice(0, 40)}`, 0.6 + 0.05 * Math.min(3, g.heard) - 0.03 * i];
    })
    .filter(Boolean);

  // Score every candidate: how strong its source's signal is, how well that kind of pick has worked for you, how
  // close it is to the length you like, and a nudge for new episodes.
  const now = Date.now() / 1000;
  const piles = { loved: fromLoved, twins: fromTwins, also: fromAlso, friends: fromFriends, topics: fromTopics, guests: fromGuests };
  const candidates = [];
  for (const [kind, pile] of Object.entries(piles)) {
    const w = learnedWeight(taste?.learned[kind]);
    for (const [card, reason, base] of pile) {
      const fresh = card.date && now - card.date < 7 * 86400 ? 1.1 : 1;
      candidates.push({ card, reason, kind, score: base * w * fresh * lengthFit(card.duration, taste?.typical) });
    }
  }
  candidates.sort((a, b) => b.score - a.score);

  // Mix: best first, one episode per show, at most 3 from one source, and always one from a source that brings shows
  // you don't know yet, so your taste can grow instead of narrowing.
  const picks = [];
  const perKind = {};
  const pickOne = (c) => {
    if ((perKind[c.kind] || 0) >= 3) return false;
    const x = take(c.card, c.reason, c.kind);
    if (!x) return false;
    perKind[c.kind] = (perKind[c.kind] || 0) + 1;
    picks.push(x);
    return true;
  };
  const isNew = (c) => DISCOVERY.has(c.kind) && !lovedScore[c.showRef];
  for (const c of candidates) {
    if (picks.length >= 10) break;
    pickOne(c);
  }
  if (!picks.some(isNew)) {
    const fresh = candidates.find((c) => isNew({ kind: c.kind, showRef: c.card.showRef }) && !seenShow.has(showKeyOf(c.card)));
    if (fresh) {
      if (picks.length >= 10) picks.pop();
      perKind[fresh.kind] = 0;
      // Third in the row, not buried at the end.
      if (pickOne(fresh)) picks.splice(Math.min(2, picks.length - 1), 0, picks.pop());
    }
  }

  // 6) Not much to go on yet? Fill with what's popular here (any show, including ones from their own feed).
  if (picks.length < 4) {
    const pop = (await popularOnHooked(30, 8)).filter((s) => (s.feedId || s.showRef) && !isKnownShow(s));
    const popRows = await showRowsFor(pop.map((s) => s.showRef).filter(Boolean));
    for (const s of pop.slice(0, 4)) {
      const eps = await newestOf(popRows.get(s.showRef), s.feedId, 1, s);
      const x = take(eps[0], "Popular on Hooked", "popular");
      if (x) picks.push(x);
    }
  }

  return Response.json({ picks: await withRefs(picks.slice(0, 10)) }); // our short ids, for links
}
