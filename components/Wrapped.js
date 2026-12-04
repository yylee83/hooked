"use client";
// "Your listening, wrapped", inspired by Spotify Wrapped. Led by what you actually play in Hooked's player (YY,
// 2026-11-20), with your logs underneath. Before you've played anything here, it's worked out from your logs instead.
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import Art from "./Art";
import { genreLabel } from "@/lib/genres";
import { showHref } from "@/lib/addresses";
import { findHookedShow, showKey } from "@/lib/store";
import { listenedHours, useMyListening, useMyTalk } from "@/lib/my-listening";
import { logHref } from "@/lib/addresses";
import { useMyTaste } from "@/lib/taste";

// Checked for colorblind separation; each slice also has an outline and a labeled legend row.
const COLORS = ["#2340FF", "#F0559F", "#D9A900", "#11957A", "#E8622E", "#7C4DFF"];
const OTHER = "#9C99AC";
const DAYS = ["Sundays", "Mondays", "Tuesdays", "Wednesdays", "Thursdays", "Fridays", "Saturdays"];
const MIN_LOGS = 3;
const MIN_LISTEN = 10 * 60; // 10 minutes played here and Wrapped switches to your listening
const TIMES = [
  [5, 12, "Mornings"],
  [12, 17, "Afternoons"],
  [17, 22, "Evenings"],
  [22, 29, "Late nights"], // 10pm to 5am
];
const hours = listenedHours;

// Split into named slices (up to 6, then "Everything else"), with percentages that add up to 100.
function toSlices(byGenre) {
  const ranked = Object.entries(byGenre)
    .filter(([k]) => k !== "other")
    .sort((a, b) => b[1] - a[1]);
  const named = ranked.length + (byGenre.other ? 1 : 0) <= COLORS.length ? ranked.length : COLORS.length - 1;
  const top = ranked.slice(0, named);
  const rest = ranked.slice(named).reduce((s, [, v]) => s + v, 0) + (byGenre.other || 0);
  const slices = top.map(([key, value], i) => ({ key, value, label: genreLabel(key), color: COLORS[i] }));
  if (rest > 0) slices.push({ key: "rest", value: rest, label: "Everything else", color: OTHER });
  const sum = slices.reduce((s, x) => s + x.value, 0) || 1;
  let left = 100;
  slices.forEach((s, i) => {
    s.pct = i === slices.length - 1 ? left : Math.round((s.value / sum) * 100);
    left -= s.pct;
  });
  return slices;
}

// When in the day you listen most: the busiest of mornings, afternoons, evenings and late nights.
function topTime(hrs) {
  const sums = TIMES.map(([from, to]) => {
    let t = 0;
    for (let h = from; h < to; h++) t += hrs[h % 24] || 0;
    return t;
  });
  return TIMES[sums.indexOf(Math.max(...sums))][2];
}

// Donut slice path from angle a0 to a1 (radians, 0 = 12 o'clock).
function arc(cx, cy, r0, r1, a0, a1) {
  const p = (r, a) => [cx + r * Math.sin(a), cy - r * Math.cos(a)];
  const large = a1 - a0 > Math.PI ? 1 : 0;
  const [x0, y0] = p(r1, a0), [x1, y1] = p(r1, a1), [x2, y2] = p(r0, a1), [x3, y3] = p(r0, a0);
  return `M${x0} ${y0} A${r1} ${r1} 0 ${large} 1 ${x1} ${y1} L${x2} ${y2} A${r0} ${r0} 0 ${large} 0 ${x3} ${y3}Z`;
}

function Donut({ slices, active, onActive }) {
  const size = 220, c = size / 2, r1 = 104, r0 = 62;
  const total = slices.reduce((s, x) => s + x.value, 0);
  let a = 0;
  const shown = active != null ? slices[active] : slices[0];
  return (
    <svg viewBox={`0 0 ${size} ${size}`} className="donut" role="img" aria-label="Share of your listening by genre">
      {slices.length === 1 ? (
        <circle cx={c} cy={c} r={(r0 + r1) / 2} fill="none" stroke={slices[0].color} strokeWidth={r1 - r0} />
      ) : (
        slices.map((s, i) => {
          const a0 = a;
          const a1 = a + (s.value / total) * Math.PI * 2;
          a = a1;
          return (
            <path
              key={s.key}
              d={arc(c, c, r0, r1, a0, a1)}
              fill={s.color}
              stroke="#FFFFFF"
              strokeWidth="2.5"
              strokeLinejoin="round"
              opacity={active == null || active === i ? 1 : 0.35}
              onMouseEnter={() => onActive(i)}
              onMouseLeave={() => onActive(null)}
              onClick={() => onActive(active === i ? null : i)}
              style={{ cursor: "pointer", transition: "opacity .15s" }}
            >
              <title>{`${s.label}: ${s.pct}%`}</title>
            </path>
          );
        })
      )}
      <circle cx={c} cy={c} r={r1 + 1.5} fill="none" stroke="#15131D" strokeWidth="3" />
      <circle cx={c} cy={c} r={r0 - 1.5} fill="none" stroke="#15131D" strokeWidth="3" />
      <text x={c} y={c - 2} textAnchor="middle" className="donut__pct">
        {shown.pct}%
      </text>
      <text x={c} y={c + 22} textAnchor="middle" className="donut__label">
        {shown.label.length > 16 ? shown.label.split(" ")[0] : shown.label}
      </text>
    </svg>
  );
}

// Broad store categories. Topics lead with the more specific ones (Investing, Daily News, Comedy Interviews), and fall
// back to these only to fill up.
const BROAD = new Set(["arts", "business", "comedy", "education", "fiction", "government", "health", "fitness", "health & fitness", "kids", "family", "kids & family", "leisure", "music", "news", "religion", "spirituality", "religion & spirituality", "science", "society", "culture", "society & culture", "sports", "technology", "tv", "film", "tv & film"]);
const MAX_TOPICS = 6;

function topicsOf(categories = []) {
  const seen = new Set();
  const clean = categories.filter((c) => c?.name && !seen.has(c.name.toLowerCase()) && seen.add(c.name.toLowerCase()));
  const specific = clean.filter((c) => !BROAD.has(c.name.toLowerCase()));
  const broad = clean.filter((c) => BROAD.has(c.name.toLowerCase()));
  return [...specific, ...broad].slice(0, MAX_TOPICS).map((c) => c.name);
}

const shortDate = (d) => new Date(`${String(d).slice(0, 10)}T12:00:00`).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
const year = (d) => new Date(d).getFullYear();

// A few small highlights, only the ones worth saying.
function factsOf(L) {
  const out = [];
  if (L.streak >= 2) out.push(`Longest streak: ${L.streak} days in a row`);
  if (L.best_day?.seconds >= 1800) out.push(`Biggest day: ${hours(L.best_day.seconds)} hrs on ${shortDate(L.best_day.day)}`);
  if (L.binge) out.push(`Binge: ${L.binge.episodes} episodes of ${L.binge.show} in one day`);
  if (L.typical_length > 0) {
    const m = Math.round(L.typical_length / 60);
    out.push(m >= 60 ? `You like them long: about ${m} minutes` : m <= 25 ? `You like them short: about ${m} minutes` : `Your usual episode: about ${m} minutes`);
  }
  if (L.oldest?.published_at && year(L.oldest.published_at) < new Date().getFullYear() - 1)
    out.push(`Oldest thing you played: "${L.oldest.title}" (${L.oldest.show}, ${year(L.oldest.published_at)})`);
  return out;
}

// Your reviewer style, from your logs and replies: one light label, then a line saying why.
function reviewerStyle(logs, talk) {
  const n = logs.length;
  if (!n) return null;
  const rated = logs.filter((l) => l.rating > 0);
  const avg = rated.length ? rated.reduce((s, l) => s + l.rating, 0) / rated.length : null;
  const hookShare = logs.filter((l) => l.hook?.trim()).length / n;
  if (talk && talk.written >= Math.max(5, n)) return ["The conversation starter", "You reply more than you log."];
  if (talk && talk.got >= Math.max(5, n)) return ["The one people talk to", "Your reviews get people replying."];
  if (rated.length >= 3 && avg >= 4.3) return ["The cheerleader", "When you like something, you say so."];
  if (rated.length >= 3 && avg <= 3) return ["The tough critic", "A high rating from you means something."];
  if (hookShare >= 0.7) return ["The wordsmith", "You write a review almost every time."];
  if (hookShare < 0.2) return ["The quiet logger", "You rate and move on."];
  return ["The steady reviewer", "A rating here, a review there."];
}

// "Your taste": what the taste profile (lib/taste.js) says about you, only the lines with enough behind them
// (YY, 2026-11-29). No taste twin for now: too few people on Hooked yet (YY).
function tasteLinesOf(taste, listening, guests) {
  if (!taste) return null;
  const w = taste.wrapped || {};
  const out = { lines: [] };
  // One line on your habits: how long you like them and when you listen (topics are already shown above).
  const bits = [];
  if (taste.typical_length > 0) {
    const m = taste.typical_length / 60;
    bits.push(m <= 25 ? "Short episodes" : m < 45 ? "Episodes under an hour" : m < 75 ? "Hour-long episodes" : "Long episodes");
  }
  if (listening?.seconds >= MIN_LISTEN) {
    const when = { Mornings: "in the morning", Afternoons: "in the afternoon", Evenings: "in the evening", "Late nights": "late at night" };
    bits.push(when[topTime(listening.hours || [])]);
  }
  if (bits.length) out.summary = bits.join(", ") + ".";
  // Explorer or regular, over the last 30 days (an hour or more of listening).
  if (w.recent_seconds >= 3600) {
    const pct = Math.round((100 * (w.new_show_seconds || 0)) / w.recent_seconds);
    out.kind =
      pct >= 35
        ? ["The explorer", `${pct}% of your listening this month went to shows new to you.`]
        : pct <= 15
        ? ["The regular", `You stick with what you love: ${pct}% of this month went to new shows.`]
        : ["A bit of both", `${pct}% of this month went to shows new to you, the rest to old favorites.`];
  }
  // The guests you keep hearing (YY, 2026-12-04), from the episodes you loved (/api/taste/guests).
  const g = guests || [];
  if (g[0]?.heard >= 2) out.lines.push(`The guest you keep coming back to: ${g[0].name}, in ${g[0].heard} episodes you loved`);
  else if (g.length) out.lines.push(`Guests in episodes you loved: ${g.map((x) => x.name).join(", ")}`);
  if (w.started >= 5) out.lines.push(`You finish ${Math.round((10 * w.finished) / w.started)} in 10 episodes you start`);
  if (w.vs?.n >= 3) {
    const d = Number(w.vs.mine) - Number(w.vs.theirs);
    out.lines.push(
      Math.abs(d) < 0.3
        ? "Your stars match everyone else's on the same episodes"
        : `You rate ${Math.abs(d).toFixed(1)}★ ${d > 0 ? "higher" : "lower"} than others who heard the same episodes`
    );
  }
  // Shows you tried and let go (2+ episodes stopped early, none finished), newest season only.
  const quit = (w.gave_up || [])[0];
  if (quit?.title) out.lines.push(`You gave ${quit.title} ${quit.n} tries, then moved on`);
  // Your binge of the month: the most episodes of one show you got into within a week.
  if (w.binge?.title && w.binge.n >= 3) out.binge = { ...w.binge, line: `${w.binge.n} episodes in one week` };
  out.regulars = (w.regulars || []).map((r) => ({
    ...r,
    line:
      r.lag_hours != null && r.lag_hours <= 36
        ? "usually within a day of a new one"
        : r.lag_hours != null && r.lag_hours <= 24 * 7
        ? `usually within ${Math.max(2, Math.round(r.lag_hours / 24))} days`
        : `${r.weeks} different weeks`,
  }));
  const any = out.summary || out.kind || out.lines.length || out.regulars.length || out.binge;
  return any ? out : null;
}

// The guests you keep hearing, from the episodes your taste profile says you loved (lib/guests.js on the server).
function useLovedGuests(taste) {
  const loved = taste?.loved_episodes;
  const key = Array.isArray(loved) && loved.length ? JSON.stringify(loved.slice(0, 25)) : "";
  const [got, setGot] = useState(null); // { key, guests }
  useEffect(() => {
    if (!key) return;
    let live = true;
    fetch("/api/taste/guests", { method: "POST", headers: { "Content-Type": "application/json" }, body: `{"loved":${key}}` })
      .then((r) => (r.ok ? r.json() : { guests: [] }))
      .then((d) => live && setGot({ key, guests: d.guests || [] }))
      .catch(() => live && setGot({ key, guests: [] }));
    return () => {
      live = false;
    };
  }, [key]);
  return got?.key === key ? got.guests : null;
}

// Your most common rating, e.g. 4★.
function goToRating(logs) {
  const c = {};
  for (const l of logs) if (l.rating > 0) c[l.rating] = (c[l.rating] || 0) + 1;
  const top = Object.entries(c).sort((a, b) => b[1] - a[1] || b[0] - a[0])[0];
  return top && top[1] >= 2 ? Number(top[0]) : null;
}

export default function Wrapped({ logs, hooked = {}, userId = null }) {
  const [got, setGot] = useState(null); // { ids, genres }
  const [active, setActive] = useState(null);
  const listening = useMyListening(userId);
  const talk = useMyTalk(userId);
  const taste = useMyTaste(userId);
  const guests = useLovedGuests(taste);
  const fromListening = Boolean(listening && listening.seconds >= MIN_LISTEN);
  // Our show id, or the Podcast Index number for older logs saved on this device.
  const ids = useMemo(
    () => (fromListening ? listening.shows.map((s) => s.id) : [...new Set(logs.map(showKey).filter(Boolean))]).sort().join(","),
    [fromListening, listening, logs]
  );
  const enough = fromListening || logs.length >= MIN_LOGS;

  useEffect(() => {
    if (!enough || !ids) return;
    let live = true;
    fetch(`/api/genres?ids=${ids}`)
      .then((r) => (r.ok ? r.json() : {}))
      .then((g) => live && setGot({ ids, genres: g }))
      .catch(() => live && setGot({ ids, genres: {} }));
    return () => {
      live = false;
    };
  }, [ids, enough]);

  const genres = got?.ids === ids ? got.genres : null;

  if (!enough) {
    if (listening === undefined) return <div className="loading" aria-label="Loading" />;
    return (
      <section className="wrapped wrapped--locked">
        <p className="mono small">Your listening, wrapped</p>
        <p className="display wrapped__headline">Press play to unlock.</p>
        <p className="muted">
          {userId
            ? "Listen to a few episodes here, or log " + MIN_LOGS + ", and this shows what you're really into."
            : "Once you've logged " + MIN_LOGS + " episodes, this shows what you're really into. Sign in and what you play here counts too."}
        </p>
      </section>
    );
  }

  // ---------- from your logs ----------
  const rated = logs.filter((l) => l.rating > 0);
  const avg = rated.length ? (rated.reduce((s, l) => s + l.rating, 0) / rated.length).toFixed(1) : null;
  // Counted by show: our show id, or the Podcast Index number for older logs saved on this device.
  const showOf = (l) => String(l.showRef || l.feedId || "");
  // % hooked (Decision 6): of the shows you've logged, the share you're hooked on.
  const loggedShows = [...new Map(logs.filter(showOf).map((l) => [showOf(l), { showRef: l.showRef, feedId: l.feedId }])).values()];
  const hookedRate = loggedShows.length ? Math.round((loggedShows.filter((s) => findHookedShow({ shows: hooked }, s)).length / loggedShows.length) * 100) : 0;

  // ---------- the chart, the stats and the top show ----------
  let slices = [];
  let stats;
  let top = null;
  if (fromListening) {
    if (genres) {
      const byGenre = {};
      for (const s of listening.shows) {
        const g = genres[s.id] || "other";
        byGenre[g] = (byGenre[g] || 0) + s.seconds;
      }
      slices = toSlices(byGenre);
    }
    const days = listening.days || [];
    const best = listening.shows[0];
    stats = [
      [hours(listening.seconds), "hours listened on Hooked"],
      [listening.finished, `episodes finished, of ${listening.episodes} played`],
      [DAYS[days.indexOf(Math.max(...days))], "your big listening day", true],
      [topTime(listening.hours || []), "when you listen most", true],
    ];
    // A single show gets the big card; two or more get the Top shows list instead.
    if (best && listening.shows.length === 1) top = { label: "Most listened show", showRef: best.id, feedId: best.podcastindex_id, title: best.title, image: best.image, line: `${hours(best.seconds)} hrs · ${best.episodes} ${best.episodes === 1 ? "episode" : "episodes"}` };
  } else {
    // Weigh each log by its length, so a 2-hour episode counts more than a 10-minute one.
    const known = logs.map((l) => l.duration).filter(Boolean).sort((a, b) => a - b);
    const typical = known.length ? known[Math.floor(known.length / 2)] : 1800;
    const secs = (l) => l.duration || typical;
    const totalSecs = logs.reduce((s, l) => s + secs(l), 0);
    if (genres) {
      const byGenre = {};
      for (const l of logs) {
        const g = genres[showKey(l)] || "other";
        byGenre[g] = (byGenre[g] || 0) + secs(l);
      }
      slices = toSlices(byGenre);
    }
    const showCount = {};
    for (const l of logs) if (showOf(l)) showCount[showOf(l)] = (showCount[showOf(l)] || 0) + 1;
    const topShowId = Object.entries(showCount).sort((a, b) => b[1] - a[1])[0]?.[0];
    const topShow = topShowId ? logs.find((l) => showOf(l) === topShowId) : null;
    const dayCount = Array(7).fill(0);
    for (const l of logs) dayCount[new Date(l.loggedAt).getDay()]++;
    stats = [
      [logs.length, `episodes logged · ${hours(totalSecs)} hrs`],
      [`${hookedRate}%`, "of your shows got you hooked"],
      [avg ? `${avg}★` : "–", "average rating"],
      [DAYS[dayCount.indexOf(Math.max(...dayCount))], "your big logging day", true],
    ];
    if (topShow) top = { label: "Most logged show", showRef: topShow.showRef, feedId: topShow.feedId, title: topShow.feedTitle, image: topShow.feedImage || topShow.image, line: `${showCount[topShowId]} ${showCount[topShowId] === 1 ? "episode" : "episodes"}` };
  }

  const lead = slices.find((s) => s.key !== "rest");
  const topShows = fromListening && listening.shows.length > 1 ? listening.shows.slice(0, 5) : [];
  const topics = fromListening ? topicsOf(listening.categories) : [];
  const style = reviewerStyle(logs, talk);
  const goTo = goToRating(logs);
  const hooksWritten = logs.filter((l) => l.hook?.trim()).length;
  const talkiestLog = talk?.talkiest ? logs.find((l) => l.ref === talk.talkiest.ref) : null;
  const talkLines = [];
  if (fromListening && avg) talkLines.push(`★ ${avg} average${goTo ? `, and your go-to is ${goTo}★` : ""}`);
  else if (goTo) talkLines.push(`Your go-to rating is ${goTo}★`);
  if (fromListening && loggedShows.length) talkLines.push(`${hookedRate}% of the shows you've logged got you hooked`);
  if (talk?.thumbs) talkLines.push(`${talk.thumbs} thumbs up on your reviews`);
  // People, not taps: one friend adding three of your reviews counts once (Erin, 2026-11-24).
  if (talk?.adds) talkLines.push(`${talk.adds} ${talk.adds === 1 ? "person wants" : "people want"} to listen because of your reviews`);
  const facts = fromListening ? factsOf(listening) : [];
  const yours = tasteLinesOf(taste, listening, guests);

  return (
    <section className="wrapped" aria-labelledby="wrapped-title">
      <p className="mono small wrapped__kicker" id="wrapped-title">
        Your listening, wrapped · only you can see this
      </p>
      <p className="display wrapped__headline">
        {lead ? (
          <>
            You're a <span className="wrapped__hl">{lead.label.toLowerCase()}</span> person.
          </>
        ) : genres ? (
          "You listen to a bit of everything."
        ) : (
          "Crunching your listening…"
        )}
      </p>
      {!fromListening && userId && listening !== undefined && (
        <p className="muted small wrapped__nudge">For now this comes from your log. Press play here and your listening shows up in Wrapped.</p>
      )}

      {slices.length > 0 && (
        <div className="wrapped__chart">
          <Donut slices={slices} active={active} onActive={setActive} />
          <ul className="wrapped__legend">
            {slices.map((s, i) => (
              <li
                key={s.key}
                className={active === i ? "is-on" : ""}
                onMouseEnter={() => setActive(i)}
                onMouseLeave={() => setActive(null)}
              >
                <span className="wrapped__swatch" style={{ background: s.color }} aria-hidden="true" />
                <span className="grow">{s.label}</span>
                <span className="mono">{s.pct}%</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="wrapped__stats">
        {stats.map(([num, label, small]) => (
          <div className="stat" key={label}>
            {/* Words like "Wednesdays" or "Late nights" get a smaller size so two cards fit side by side on a phone. */}
            <span className={`stat__num ${small ? "stat__num--sm" : ""} ${/[a-z]{5}/i.test(String(num)) ? "stat__num--word" : ""}`}>{num}</span>
            <span className="stat__label">{label}</span>
          </div>
        ))}
      </div>

      {top && (
        <div className="wrapped__top">
          <Art src={top.image} title={top.title} size={64} radius={14} showRef={top.showRef} feedId={top.feedId} />
          <div className="min0">
            <p className="mono small">{top.label}</p>
            <Link href={showHref(top.showRef, top.feedId)} className="title-md" style={{ display: "block" }}>
              {top.title}
            </Link>
            <p className="muted small">{top.line}</p>
          </div>
        </div>
      )}

      {topShows.length > 0 && (
        <div className="wrapped__section">
          <p className="mono small">Your top shows</p>
          <ol className="wrapped__shows">
            {topShows.map((s, i) => (
              <li key={s.id}>
                <span className="mono wrapped__rank">{i + 1}</span>
                <Art src={s.image} title={s.title} size={40} radius={10} showRef={s.id} feedId={s.podcastindex_id} />
                <Link href={showHref(s.id, s.podcastindex_id)} className="grow min0 wrapped__show-name">
                  {s.title}
                </Link>
                <span className="muted small wrapped__show-hrs">{hours(s.seconds)} {hours(s.seconds) === 1 ? "hr" : "hrs"}</span>
              </li>
            ))}
          </ol>
        </div>
      )}

      {topics.length > 0 && (
        <div className="wrapped__section">
          <p className="mono small">What you're into</p>
          <ul className="wrapped__topics">
            {topics.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        </div>
      )}

      {yours && (
        <div className="wrapped__section">
          <p className="mono small">Your taste</p>
          {yours.summary && <p className="wrapped__style">{yours.summary}</p>}
          {yours.kind && (
            <p className="small">
              <b>{yours.kind[0]}.</b> <span className="muted">{yours.kind[1]}</span>
            </p>
          )}
          {yours.binge && (
            <>
              <p className="small wrapped__taste-sub">Your binge of the month</p>
              <ol className="wrapped__shows">
                <li>
                  <Art src={yours.binge.image} title={yours.binge.title} size={40} radius={10} showRef={yours.binge.id} feedId={yours.binge.podcastindex_id} />
                  <span className="grow min0">
                    <Link href={showHref(yours.binge.id, yours.binge.podcastindex_id)} className="wrapped__show-name" style={{ display: "block" }}>
                      {yours.binge.title}
                    </Link>
                    <span className="muted small">{yours.binge.line}</span>
                  </span>
                </li>
              </ol>
            </>
          )}
          {yours.regulars.length > 0 && (
            <>
              <p className="small wrapped__taste-sub">Shows you never miss</p>
              <ol className="wrapped__shows">
                {yours.regulars.map((s) => (
                  <li key={s.id}>
                    <Art src={s.image} title={s.title} size={40} radius={10} showRef={s.id} feedId={s.podcastindex_id} />
                    <span className="grow min0">
                      <Link href={showHref(s.id, s.podcastindex_id)} className="wrapped__show-name" style={{ display: "block" }}>
                        {s.title}
                      </Link>
                      <span className="muted small">{s.line}</span>
                    </span>
                  </li>
                ))}
              </ol>
            </>
          )}
          {yours.lines.length > 0 && (
            <ul className="wrapped__facts">
              {yours.lines.map((f) => (
                <li key={f} className="small">{f}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      {facts.length > 0 && (
        <div className="wrapped__section">
          <p className="mono small">Little things</p>
          <ul className="wrapped__facts">
            {facts.map((f) => (
              <li key={f} className="small">{f}</li>
            ))}
          </ul>
        </div>
      )}

      {style && (
        <div className="wrapped__section">
          <p className="mono small">Your reviews and replies</p>
          <p className="wrapped__style">{style[0]}</p>
          <p className="small muted">{style[1]}</p>
          <div className="wrapped__talk">
            <div>
              <b>{fromListening ? logs.length : hooksWritten}</b>
              <span>{fromListening ? "logged" : "hooks written"}</span>
            </div>
            <div>
              <b>{talk ? talk.written : "–"}</b>
              <span>replies you wrote</span>
            </div>
            <div>
              <b>{talk ? talk.got : "–"}</b>
              <span>replies to your reviews</span>
            </div>
          </div>
          {talkiestLog && (
            <p className="small wrapped__talkiest">
              Most talked-about review:{" "}
              <Link href={logHref(talkiestLog.ref, talkiestLog.id)}>{talkiestLog.title}</Link> ({talk.talkiest.replies}{" "}
              {talk.talkiest.replies === 1 ? "reply" : "replies"})
            </p>
          )}
          {talkLines.length > 0 && (
            <ul className="wrapped__facts">
              {talkLines.map((f) => (
                <li key={f} className="small">{f}</li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
