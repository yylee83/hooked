"use client";
import BackButton from "./BackButton";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import Art from "./Art";
import BriefOrder from "./BriefOrder";
import { useStore } from "@/lib/store";
import { supabase } from "@/lib/supabase/client";
import { refreshCatalog } from "@/lib/catalog-client";
import { briefSeconds, clipSeconds, clock } from "@/lib/clips";
import { minutes, shortDate } from "@/lib/format";
import { MAX_ITEMS, UNTITLED, savedItem, showItem, withOurIds } from "@/lib/briefs-client";
import { cleanWordsMessage } from "@/lib/clean-words";
import { episodeHref } from "@/lib/addresses";

const DRAFT = "hooked:brief-draft";
const COLORS = ["cobalt", "bubblegum", "butter"];

const titleCase = (s) => s.replace(/\b\w/g, (c) => c.toUpperCase());
// A pasted link in the topic box is an episode to add, never a topic or a title (2026-11-29: a list went live titled
// "Https://Podcasts.Apple.Com/…" after its Apple link was pasted into the topic box).
const isLink = (s = "") => /^\s*(https?:\/\/|www\.)|podcasts\.apple\.com|open\.spotify\.com/i.test(s);
// One key per episode: the Podcast Index number when it has one (so the same episode found by search
// and by a pasted link match), otherwise our own id (shows read from their own feed).
// Whole shows (YY, 2026-11-30) by our show id or the Podcast Index number.
const itemKey = (x) =>
  x.kind === "show"
    ? `s${x.feedId != null ? x.feedId : x.showRef}`
    : x.episodeId != null ? `p${x.episodeId}` : x.episodeRef ? `r${x.episodeRef}` : `t${x.episode}`;
// "2 shows · 3 episodes"
const plural = (n, w) => `${n} ${n === 1 ? w : `${w}s`}`;
function countText(list) {
  const shows = list.filter((x) => x.kind === "show").length;
  const eps = list.length - shows;
  return [shows ? plural(shows, "show") : null, eps || !shows ? plural(eps, "episode") : null].filter(Boolean).join(" · ");
}
// Drafts saved before this change kept bare Podcast Index numbers.
const asKey = (k) => (/^\d+$/.test(String(k)) ? `p${k}` : String(k));

// A saved brief, as the builder edits it.
export const editingFrom = (b) => ({
  id: b.id,
  authorId: b.author_id,
  draft: !!b.draft,
  title: b.title,
  dek: b.dek,
  color: b.color,
  mode: b.mode,
  topic: b.topic,
  items: b.items || [],
});

export default function BriefBuilder({ initialTopic = "", editing = null }) {
  const router = useRouter();
  const state = useStore();
  const [topic, setTopic] = useState("");
  // New briefs use whole episodes for now (Erin, 2026-11-18); "Just the parts" comes back as a choice later.
  // Briefs already made with clips keep their mode when edited.
  const [mode, setMode] = useState("full");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  // The latest search, shown as the list to pick from: { topic, mode, items }.
  const [result, setResult] = useState(null);
  // What's in the brief: the order (keys) and each episode's details. Kept separately from the
  // search, so your picks stay when you search again. Nothing is picked for you.
  const [picked, setPicked] = useState([]);
  const [pool, setPool] = useState({});
  const [showAll, setShowAll] = useState(false);
  // Tapping a show (or pasting a show's link) lists its episodes; "Back to …" returns to the search it came from.
  const [opening, setOpening] = useState("");
  const [preview, setPreview] = useState(null); // the episode whose preview is open
  const lastSearch = useRef(null);
  const [title, setTitle] = useState("");
  // The title follows the topic until you type your own.
  const [titleTouched, setTitleTouched] = useState(false);
  const [dek, setDek] = useState("");
  const [color, setColor] = useState("cobalt");
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  // Signed in, a new brief (or a draft) is saved to your account as you go, as a draft only you can see.
  // A published brief you're editing changes only when you tap "Save changes".
  const [draftId, setDraftId] = useState(editing?.draft ? editing.id : null);
  const [draftSaved, setDraftSaved] = useState(""); // "saving" / "saved" / "failed"
  const [wordNote, setWordNote] = useState(""); // "Please edit out …" when the title or description has a banned word
  const autosaving = useRef(null);

  // Bring back a draft (e.g. after signing in to publish), or start from a trending topic.
  useEffect(() => {
    if (editing) {
      const items = editing.items || [];
      setTopic(editing.topic || "");
      setMode(editing.mode || "clips");
      setResult({ topic: editing.topic, mode: editing.mode || "clips", items });
      setPicked(items.map(itemKey));
      setPool(Object.fromEntries(items.map((x) => [itemKey(x), x])));
      // A draft started from an episode page has no title yet: let it follow the topic.
      const untitled = editing.draft && editing.title === UNTITLED;
      setTitle(untitled ? "" : editing.title || "");
      setTitleTouched(!untitled);
      setDek(editing.dek || "");
      setColor(editing.color || "cobalt");
      return;
    }
    try {
      const d = JSON.parse(sessionStorage.getItem(DRAFT) || "null");
      if (initialTopic && (!d || d.topic !== initialTopic)) {
        setTopic(initialTopic);
        find(null, null, initialTopic);
        return;
      }
      if (d) {
        setTopic(d.topic);
        setMode(d.mode);
        setResult(d.result);
        setPicked((d.picked || []).map(asKey));
        // Drafts saved before picks were kept separately: their details are in the search results.
        setPool(d.pool || Object.fromEntries((d.result?.items || []).map((x) => [itemKey(x), x])));
        setTitle(d.title);
        setTitleTouched(d.titleTouched ?? !!d.title);
        setDek(d.dek);
        setColor(d.color);
      }
    } catch {}
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function find(e, forceMode, forceTopic) {
    e?.preventDefault();
    const m = forceMode || mode;
    const t = (forceTopic || topic).trim().slice(0, 80);
    if (forceMode) setMode(forceMode);
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`/api/briefs/draft?${new URLSearchParams({ topic: t, mode: m })}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Something went wrong.");
      // The list shows only this search. Your picks stay in the brief.
      setResult(data);
      lastSearch.current = data;
      setShowAll(false);
      // The name box is at the top now and stays as you typed it; an unnamed list is saved under its search (briefRow).
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  // The brief plays in the order you picked (and can reorder).
  const chosen = useMemo(() => picked.map((k) => pool[k]).filter(Boolean), [picked, pool]);
  const briefMode = result?.mode || mode;
  const briefTopic = result?.topic || (isLink(topic) ? "" : topic.trim()) || chosen[0]?.show || "";

  // Move the episode at position `from` to position `to` (by drag, or one step with the arrows).
  function move(from, to) {
    const key = chosen[from] && itemKey(chosen[from]);
    const target = chosen[to] && itemKey(chosen[to]);
    if (!key || !target || key === target) return;
    setPicked((p) => {
      const i = p.indexOf(key);
      const j = p.indexOf(target);
      if (i < 0 || j < 0) return p;
      const next = [...p];
      next.splice(i, 1);
      next.splice(j, 0, key);
      return next;
    });
  }

  async function remove() {
    if (!confirmDelete) return setConfirmDelete(true);
    setSaving(true);
    const { data, error: err } = await supabase()
      .from("briefs")
      .delete()
      .eq("id", autosaving.current?.id || draftId || editing.id)
      .select("id");
    if (err || !data?.length) {
      setSaving(false);
      setConfirmDelete(false);
      setError("Couldn't delete. Try again.");
      return;
    }
    router.push(isDraft ? "/me" : "/lists");
    router.refresh();
  }
  const isDraft = !!draftId || !!editing?.draft;
  const isPublished = !!editing && !editing.draft;
  const total = briefSeconds(chosen, briefMode);
  const clipCount = result?.mode === "clips" ? result.items.filter((x) => x.clips?.length).length : 0;

  // A show's newest episodes, to pick from. Keeps the topic you searched (it's the list's topic, not the show).
  async function openShow(key, note = "") {
    setOpening(key);
    setError("");
    try {
      const res = await fetch(`/api/briefs/show?${new URLSearchParams({ id: key })}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "We couldn't load that show.");
      setResult({ topic: lastSearch.current?.topic || "", mode: "full", items: data.items, show: data.show, from: lastSearch.current });
      setShowAll(false);
      setLinkMsg(note);
      requestAnimationFrame(() => document.getElementById("brief-results")?.scrollIntoView({ behavior: "smooth", block: "start" }));
    } catch (err) {
      setError(err.message);
    }
    setOpening("");
  }
  function backToSearch() {
    setResult(lastSearch.current);
    setShowAll(false);
  }

  const hasShow = (s) => !!s && picked.includes(itemKey(showItem(s)));

  // Tick or untick an episode or a whole show (up to 12 in a list).
  function toggle(item) {
    const k = itemKey(item);
    if (picked.includes(k)) return setPicked((p) => p.filter((x) => x !== k));
    if (picked.length >= MAX_ITEMS) return;
    setPool((o) => ({ ...o, [k]: item }));
    setPicked((p) => [...p, k]);
  }

  // Add one episode by pasting its Apple Podcasts or Spotify link. It goes straight into the brief.
  // (A link pasted into the topic box is added the same way: see submitTopic.)
  const [link, setLink] = useState("");
  const [adding, setAdding] = useState(false);
  const [linkMsg, setLinkMsg] = useState("");
  async function addLink(e, value) {
    e?.preventDefault();
    const url = (value ?? link).trim();
    if (!url) return;
    setAdding(true);
    setLinkMsg("");
    try {
      const typed = (result?.topic || topic).trim();
      const t = isLink(typed) ? "" : typed;
      const res = await fetch(`/api/briefs/add?${new URLSearchParams({ url, topic: t, mode: briefMode })}`);
      const data = await res.json();
      if (res.ok && data.show) {
        setLink("");
        setAdding(false);
        return openShow(data.show, data.note);
      }
      if (!res.ok || !data.item) throw new Error(data.error || "We couldn't find that episode.");
      const item = data.item;
      const k = itemKey(item);
      if (!picked.includes(k) && picked.length >= MAX_ITEMS) throw new Error(`A list can hold ${MAX_ITEMS} picks. Remove one first.`);
      setPool((o) => ({ ...o, [k]: item }));
      setPicked((p) => (p.includes(k) ? p : [...p, k]));
      setLink("");
      setLinkMsg(`Added “${item.episode}”.`);
    } catch (err) {
      setLinkMsg(err.message);
    }
    setAdding(false);
  }

  // The topic box: a pasted link adds that episode (and clears the box) instead of searching for the link.
  function submitTopic(e) {
    if (!isLink(topic)) return find(e);
    e?.preventDefault();
    const url = topic.trim();
    setTopic("");
    addLink(null, url);
  }

  // The brief as it's saved. Our ids go with each item; the database fills them in from Podcast Index numbers.
  function briefRow() {
    const items = chosen.map((x) => savedItem(x, briefMode));
    return {
      title: title.trim().slice(0, 80) || (briefTopic ? titleCase(briefTopic).slice(0, 80) : UNTITLED),
      dek: dek.trim() || null,
      topic: briefTopic,
      color,
      mode: briefMode,
      items,
      total_seconds: Math.round(briefSeconds(items, briefMode)),
    };
  }

  // Save the draft a moment after each change. Never while publishing, and never for a published brief.
  const canDraft = !!state?.user && !(editing && !editing.draft) && chosen.length > 0;
  const draftKey = canDraft ? JSON.stringify({ ...briefRow(), title: title.trim().slice(0, 80) || UNTITLED }) : "";
  // One save at a time (so a new draft is only created once). Resolves true once saved.
  function writeDraft(key, how = "saved") {
    const job = (autosaving.current ||= {});
    clearTimeout(job.timer);
    const before = job.running;
    job.running = (async () => {
      await before;
      setDraftSaved("saving");
      const row = { ...JSON.parse(key), draft: true };
      const id = job.id || draftId;
      const q = id ? supabase().from("briefs").update(row).eq("id", id) : supabase().from("briefs").insert(row);
      const { data, error: err } = await q.select("id").single();
      setWordNote(cleanWordsMessage(err) || "");
      if (err) {
        setDraftSaved("failed");
        return false;
      }
      if (!id) {
        job.id = data.id;
        setDraftId(data.id);
        // Reloading (or coming back later) opens this draft.
        window.history.replaceState(null, "", `/lists/b/${data.id}/edit`);
        try {
          sessionStorage.removeItem(DRAFT);
        } catch {}
      }
      setDraftSaved(how);
      return true;
    })();
    return job.running;
  }
  useEffect(() => {
    if (!draftKey || saving) return;
    const job = (autosaving.current ||= {});
    clearTimeout(job.timer);
    job.timer = setTimeout(() => writeDraft(draftKey), 1200);
    return () => clearTimeout(job.timer);
  }, [draftKey, saving]); // eslint-disable-line react-hooks/exhaustive-deps

  async function publish() {
    if (!state?.user) {
      try {
        sessionStorage.setItem(DRAFT, JSON.stringify({ topic, mode, result, picked, pool, title, titleTouched, dek, color }));
      } catch {}
      router.push("/login?next=/lists/new");
      return;
    }
    setSaving(true);
    setError("");
    clearTimeout(autosaving.current?.timer);
    await autosaving.current?.running;
    const base = briefRow();
    const row = { ...base, items: await withOurIds(base.items) };
    // Publishing a draft turns it public. (Only drafts send `draft`, so publishing works before that column exists.)
    const draft = autosaving.current?.id || draftId;
    const id = draft || editing?.id;
    const q = id ? supabase().from("briefs").update(draft ? { ...row, draft: false } : row).eq("id", id) : supabase().from("briefs").insert(row);
    const { data, error: err } = await q.select("id").single();
    setWordNote(cleanWordsMessage(err) || "");
    if (err) {
      setSaving(false);
      if (cleanWordsMessage(err)) return;
      setError(state.profile?.handle ? `Couldn't publish (${err.message}). Try again in a moment.` : "Pick a handle on My log first, then publish.");
      return;
    }
    for (const it of row.items) if (it.episodeId != null) refreshCatalog({ episodeId: it.episodeId });
    try {
      sessionStorage.removeItem(DRAFT);
    } catch {}
    router.push(`/lists/b/${data.id}`);
    router.refresh();
  }

  const LIMIT = 8;
  const shown = result ? (showAll ? result.items : result.items.slice(0, LIMIT)) : [];
  const scrollToBrief = () => document.getElementById("your-brief")?.scrollIntoView({ behavior: "smooth", block: "start" });

  return (
    <>
      <BackButton fallback={isPublished ? `/lists/b/${editing.id}` : "/lists"} />
      <h1 className="display h-lg" style={{ margin: "18px 0 8px" }}>
        {isPublished ? "Edit list" : editing?.draft ? "Your draft" : "New list"}
      </h1>
      <p className="muted" style={{ fontSize: 19 }}>
        Name it, then add episodes from any show, person or topic.
      </p>

      {/* The name comes first (YY, 2026-11-30): people know what the list is before they know what's in it. */}
      <label className="mono small brief-step" htmlFor="brief-title">
        Name
      </label>
      <input
        id="brief-title"
        className="input"
        placeholder="Like Kid-friendly pods"
        spellCheck
        autoCorrect="on"
        autoCapitalize="sentences"
        value={title}
        onChange={(e) => {
          setTitle(e.target.value);
          setTitleTouched(!!e.target.value.trim());
        }}
        maxLength={80}
      />

      <label className="mono small brief-step" htmlFor="brief-search">
        Add episodes
      </label>
      <form onSubmit={submitTopic} className="stack">
        <input
          id="brief-search"
          className="input"
          placeholder="Search a show, person or topic"
          value={topic}
          onChange={(e) => setTopic(e.target.value)}
          required
          minLength={2}
          maxLength={600} // room for a pasted link; topics are cut to 80 in find()
        />
        <button className="btn btn--cobalt btn--shadow-sm" disabled={loading || topic.trim().length < 2}>
          {loading ? (mode === "clips" ? "Reading transcripts…" : "Searching…") : "Search"}
        </button>
      </form>

      <form className="paste" onSubmit={addLink} style={{ marginTop: 14 }}>
        <label className="mono small paste__label" htmlFor="brief-link">
          Or paste an Apple Podcasts or Spotify link (an episode or a show)
        </label>
        <div className="paste__row">
          <input
            id="brief-link"
            className="input"
            type="url"
            inputMode="url"
            placeholder="https://open.spotify.com/…"
            value={link}
            onChange={(e) => setLink(e.target.value)}
            onPaste={(e) => {
              const t = e.clipboardData.getData("text").trim();
              if (!t) return;
              e.preventDefault();
              setLink(t);
              addLink(null, t);
            }}
          />
          <button className="btn btn--cobalt" disabled={adding || !link.trim()}>
            {adding ? "Adding…" : "Add"}
          </button>
        </div>
        {linkMsg && <p className="paste__msg">{linkMsg}</p>}
      </form>

      {error && <p className="nudge" style={{ marginTop: 14 }}>{error}</p>}

      {result && (
        <section id="brief-results" style={{ scrollMarginTop: 20 }}>
          {result.show ? (
            <>
              {result.from && (
                <button type="button" className="brief-back" onClick={backToSearch}>
                  ← Back to “{result.from.topic}”
                </button>
              )}
              <div className="brief-showhead">
                <Art src={result.show.image} title={result.show.title} size={56} radius={12} />
                <span className="min0">
                  <span className="brief-showhead__title">{result.show.title}</span>
                  <span className="mono small muted">Newest {result.items.length} episodes</span>
                </span>
              </div>
              <button type="button" className={`btn btn--sm brief-wholeshow ${hasShow(result.show) ? "btn--butter" : ""}`} onClick={() => toggle(showItem(result.show))} aria-pressed={hasShow(result.show)}>
                {hasShow(result.show) ? "✓ Whole show added" : "+ Add the whole show"}
              </button>
              <p className="muted small brief-hint">Or tick just the episodes you want.</p>
            </>
          ) : (
            <>
              {result.shows?.length > 0 && (
                <>
                  <h2 className="label">Shows</h2>
                  <p className="muted small brief-hint">Tick a show to add the whole show, or open it to pick episodes.</p>
                  <ul className="brief-shows">
                    {result.shows.map((s) => (
                      <li key={s.key} className="brief-show">
                        <button type="button" className={`brief-show__pick ${hasShow(s) ? "is-on" : ""}`} onClick={() => toggle(showItem(s))} aria-pressed={hasShow(s)}>
                          <span className="pick__box" aria-hidden="true">{hasShow(s) ? "✓" : ""}</span>
                          <Art src={s.image} title={s.title} size={44} radius={10} />
                          <span className="min0 grow">
                            <span className="brief-show__title">{s.title}</span>
                            {s.author && <span className="brief-show__by">{s.author}</span>}
                          </span>
                        </button>
                        <button type="button" className="brief-show__go mono small" onClick={() => openShow(s.key)} disabled={!!opening}>
                          {opening === s.key ? "Opening…" : "Episodes →"}
                        </button>
                      </li>
                    ))}
                  </ul>
                </>
              )}
              <h2 className="label">
                {result.items.length
                  ? `${result.items.length} ${result.items.length === 1 ? "episode" : "episodes"}${result.topic ? ` · “${result.topic}”` : ""}`
                  : `No episodes found for “${result.topic}”`}
              </h2>
              {!result.items.length && (
                <p className="muted small">{result.shows?.length ? "Try one of the shows above, or" : "Try"} a show&apos;s name, or a word that&apos;s in episode titles.</p>
              )}
            </>
          )}

          {result.mode === "clips" && result.items.length > 0 && clipCount === 0 && (
            <div className="notice">
              <p>
                None of these publish a timed transcript that mentions “{result.topic}”, so there's nothing to cut yet. You can
                still make it with whole episodes.
              </p>
              <button className="btn btn--sm" style={{ marginTop: 12 }} onClick={() => find(null, "full")}>
                Use whole episodes
              </button>
            </div>
          )}

          <ul>
            {shown.map((x) => {
              const on = picked.includes(itemKey(x));
              const clips = result.mode === "clips" ? x.clips || [] : [];
              const partial = clips.length > 0 && !clips[0].whole;
              return (
                <li key={itemKey(x)}>
                  {/* The box adds it; the cover and title open a preview, to check it's the right one (YY, 2026-12-01). */}
                  <div className={`pick ${on ? "is-on" : ""}`}>
                  <button type="button" className="pick__box pick__tick" onClick={() => toggle(x)} aria-pressed={on} aria-label={on ? `Remove “${x.episode}”` : `Add “${x.episode}”`}>
                    {on ? "✓" : ""}
                  </button>
                  <button type="button" className="pick__open" onClick={() => setPreview((p) => (p === itemKey(x) ? null : itemKey(x)))} aria-expanded={preview === itemKey(x)}>
                    <Art src={x.image} title={x.show} size={56} radius={12} />
                    <span className="min0 grow">
                      {!result.show && <span className="pick__show">{x.show}</span>}
                      <span className="pick__title">{x.episode}</span>
                      <span className="pick__meta mono">
                        {partial
                          ? `${clips.length} ${clips.length === 1 ? "clip" : "clips"} · ${clock(clipSeconds(clips))}`
                          : [shortDate(x.date), minutes(x.duration), result.mode === "clips" ? "plays in full" : null].filter(Boolean).join(" · ")}
                      </span>
                      {partial && clips[0].quote && <span className="pick__quote">“…{clips[0].quote}…”</span>}
                    </span>
                  </button>
                  </div>
                  {preview === itemKey(x) && (
                    <div className="pick__preview">
                      <p className="pick__about">{x.about || "No description from the show for this one."}</p>
                      <div className="row gap center wrap">
                        <button type="button" className={`btn btn--sm ${on ? "btn--butter" : "btn--cobalt"}`} onClick={() => toggle(x)}>
                          {on ? "✓ In your list" : "+ Add to list"}
                        </button>
                        {(x.episodeRef || x.episodeId != null) && (
                          <a href={episodeHref(x.episodeRef, x.episodeId)} target="_blank" rel="noopener" className="u-link small">
                            Open episode page ↗
                          </a>
                        )}
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
          {result.items.length > shown.length && (
            <button type="button" className="btn btn--sm brief-more" onClick={() => setShowAll(true)}>
              Show {result.items.length - shown.length} more
            </button>
          )}

          {/* Stays in view while you scroll the results, then settles just above your brief. */}
          {chosen.length > 0 && (
            <div className="briefbar" role="status">
              <span className="briefbar__text">
                <span className="mono briefbar__label">Your list</span>
                <span className="briefbar__sum">
                  {[countText(chosen), total ? (briefMode === "clips" ? clock(total) : minutes(total)) : null].filter(Boolean).join(" · ")}
                </span>
              </span>
              <button type="button" className="btn btn--sm btn--butter" onClick={scrollToBrief}>
                Review ↓
              </button>
            </div>
          )}
        </section>
      )}

      {chosen.length > 0 && (
        <section id="your-brief" className="card stack" style={{ marginTop: 26, scrollMarginTop: 20 }}>
          {/* The name can be changed here too (YY, 2026-12-01); it's the same as the box at the top. */}
          <input
            className="input brief-cardtitle"
            aria-label="List name"
            placeholder="Name your list"
            spellCheck
            autoCorrect="on"
            autoCapitalize="sentences"
            value={title}
            onChange={(e) => {
              setTitle(e.target.value);
              setTitleTouched(!!e.target.value.trim());
            }}
            maxLength={80}
          />
          <textarea
            className="input textarea"
            rows={2}
            placeholder="A caption for the whole list (optional)"
            spellCheck
            autoCorrect="on"
            autoCapitalize="sentences"
            value={dek}
            onChange={(e) => setDek(e.target.value)}
            maxLength={300}
          />
          {isDraft && (
            <p className="mono small muted" style={{ margin: 0 }} role="status">
              {draftSaved === "failed" ? "Couldn't save the draft just now." : "Draft · saved as you go · only you can see it"}
            </p>
          )}
          <p className="mono">
            {countText(chosen)}
            {total ? ` · ${briefMode === "clips" ? clock(total) : minutes(total)}${chosen.some((x) => x.kind === "show") ? " of episodes" : " total"}` : ""}
          </p>
          <BriefOrder items={chosen} keyOf={itemKey} onMove={move} onRemove={toggle} onCaption={(x, caption) => setPool((o) => ({ ...o, [itemKey(x)]: { ...o[itemKey(x)], caption } }))} />
          <div className="row gap center">
            <span className="small" style={{ fontWeight: 700 }}>Color</span>
            {COLORS.map((c) => (
              <button
                key={c}
                type="button"
                className={`swatch tone-${c} ${color === c ? "is-on" : ""}`}
                onClick={() => setColor(c)}
                aria-label={c}
                aria-pressed={color === c}
              />
            ))}
          </div>
          {wordNote && <p className="nudge small" role="alert">{wordNote}</p>}
          <button className="btn btn--big btn--display btn--cobalt" style={{ marginTop: 10 }} onClick={publish} disabled={saving || !state?.accounts}>
            {saving ? (isPublished ? "Saving…" : "Publishing…") : !state?.user ? "Sign in to publish" : isPublished ? "Save changes" : "Publish list"}
          </button>
          <div className="row gap center wrap" style={{ justifyContent: "center" }}>
            {canDraft && (
              <button type="button" className="btn btn--sm" onClick={() => writeDraft(draftKey, "kept")} disabled={saving || draftSaved === "saving"}>
                {draftSaved === "saving" ? "Saving…" : "Save draft"}
              </button>
            )}
            {(editing || draftId) && (
              <button type="button" className={`btn btn--sm ${confirmDelete ? "btn--ink" : ""}`} onClick={remove} disabled={saving}>
                {confirmDelete ? "Tap again to delete for good" : isDraft ? "Delete this draft" : "Delete this list"}
              </button>
            )}
          </div>
          {draftSaved === "kept" && (
            <p className="small" style={{ margin: 0, textAlign: "center" }} role="status">
              ✓ Draft saved. It&apos;s under My lists on{" "}
              <Link href="/me" className="u-link">
                My log
              </Link>
              , ready when you are.
            </p>
          )}
          {state && !state.accounts && <p className="muted small">Publishing needs profiles switched on (Supabase keys in Vercel).</p>}
        </section>
      )}

      {/* With every episode taken out, the card above is gone: deleting still works. */}
      {chosen.length === 0 && (editing || draftId) && (
        <div className="row gap center" style={{ justifyContent: "center", marginTop: 26 }}>
          <button type="button" className={`btn btn--sm ${confirmDelete ? "btn--ink" : ""}`} onClick={remove} disabled={saving}>
            {confirmDelete ? "Tap again to delete for good" : isDraft ? "Delete this draft" : "Delete this list"}
          </button>
        </div>
      )}
    </>
  );
}
