"use client";
// The player above the bottom bar. Its progress bar is the Hooked playhead.
// It can play one episode, or a queue of clips back to back (a brief's "cut").
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import Art from "./Art";
import FinishPrompt from "./FinishPrompt";
import { addLog, findLog, getState, needsAccount, removeFromList, sameEpisode, setNowPlaying, upNext, useStore } from "@/lib/store";
import { signInHref } from "@/lib/sign-in-first";
import { episodeHref, logHref } from "@/lib/addresses";
import { clearLast, clearProgress, loadLast, resumeAt, savedLength, saveLast, saveProgress } from "@/lib/progress";
import { flushSpots, pullSpots } from "@/lib/progress-sync";
import { askOnReturn, finishedStage, markFinished, useFinished } from "@/lib/finished";
import { autologOn, shouldAutolog } from "@/lib/autolog-rule";
import { addHeard, flushHeard, heardOf } from "@/lib/heard";
import { pullFinished } from "@/lib/finished-sync";
import { listenPlay, listenSave, listenTick } from "@/lib/history";
import { ensureRefs } from "@/lib/catalog-client";
import { haptic } from "@/lib/haptics";
import { downloadKey, localAudioUrl, nextDownload, savedDownload } from "@/lib/downloads";
import { NativeAudio, nativeAudioPlugin } from "@/lib/native-audio";

const FINISH = 60; // the last minute of an episode counts as finished

// Finished an episode (not a brief's clip) you haven't logged: ask "Log it?" (lib/finished.js).
// The player checks several times a second near the end, so each episode is handled once per visit.
const marked = new Set();
const finished = (ep) => {
  const key = ep?.ref || ep?.id;
  if (!key || marked.has(key) || autologging.has(key)) return; // autolog is asking instead
  marked.add(key);
  const st = getState();
  if (!findLog(st, ep) && !needsAccount(st)) markFinished(ep); // signed out: nothing to log it to
};

// Autolog (Erin, 2026-12-02): near the end of an episode you've mostly heard, log it for you (no stars yet), then
// ask "How was it?" (lib/autolog-rule.js, components/FinishPrompt.js). Signed in with the setting on only; never an
// episode you've logged or one whose autolog you undid. If it can't save, the last minute still asks "Log it?".
const UNAVAILABLE = "This episode isn't free to play anymore. It may have moved to a paid subscription.";
const TRY_AGAIN = "Couldn't play this episode. Try again in a bit.";
const HEARD_STEP = 5; // a jump bigger than this (seconds) is a skip, not listening
const autologged = new Set(); // looked at once per visit
const autologging = new Set(); // logged (or being logged) for you: the "Log it?" in the last minute stays out of it
const maybeAutolog = (ep, t, duration) => {
  const key = ep?.ref || ep?.id;
  if (!key || autologged.has(key) || !shouldAutolog({ duration, t, heard: heardOf(ep) })) return;
  autologged.add(key);
  const st = getState();
  if (!st?.user || needsAccount(st) || !autologOn(st.profile) || findLog(st, ep) || finishedStage(ep) === "gone") return;
  autologging.add(key);
  addLog({ ...ep, rating: 0, hook: "", auto: true })
    .then(() => markFinished(ep))
    .catch(() => autologging.delete(key)); // couldn't save: the last minute asks "Log it?" as before
};

// Where a play started, for listening history (lib/history.js): the page you were on.
function sourceOf(path) {
  if (path === "/") return "home";
  for (const [start, source] of [["/search", "search"], ["/episode", "episode"], ["/show", "show"], ["/lists", "brief"], ["/u/", "profile"], ["/me", "my_log"]]) {
    if (path.startsWith(start)) return source;
  }
  return "other";
}

// The cover for the lock screen. iPhone often fails on huge or off-site covers, so it gets one 512×512 copy served
// from this site.
function coverFor(ep) {
  const origin = window.location.origin;
  const abs = (u) => (!u ? "" : u.startsWith("//") ? `https:${u}` : u.startsWith("/") ? origin + u : u);
  const cover = abs(ep?.image || ep?.feedImage || "");
  return cover && /^https?:\/\//.test(cover) ? `${origin}/_next/image?url=${encodeURIComponent(cover)}&w=512&q=75` : "";
}

const PlayerContext = createContext(null);

export function PlayerProvider({ children }) {
  const audio = useRef(null);
  // Inside the iPhone app the sound plays through the phone itself (lib/native-audio.js, YY 2026-12-03): `audio` is
  // then an object that behaves like the <audio> element. On the website, and in older app builds, it's the element.
  const attachAudio = useCallback((node) => {
    if (!node || audio.current === node || audio.current?.web === node) return;
    const P = nativeAudioPlugin();
    audio.current = P ? new NativeAudio(node, P) : node;
  }, []);
  // The phone's own player is playing (not a download, which plays in the page): it runs the lock screen itself.
  const phonePlays = () => !!audio.current?.native && !audio.current.isWeb;
  const src = useRef("");
  const q = useRef({ segs: [], i: 0, meta: null });
  const [, force] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [times, setTimes] = useState({ elapsed: 0, length: 0 });
  const [rate, setRate] = useState(1);
  const rateRef = useRef(1);
  const [drag, setDrag] = useState(null); // fraction while dragging the knob
  // Sleep timer (YY, 2026-12-02, like Spotify): { until: ms } pauses at that time, { end: true } pauses when the episode
  // (or a list's clip) ends instead of moving on to Up next. Off when null. Only for this visit.
  const [sleep, setSleepState] = useState(null);
  const sleepRef = useRef(null);
  const [sleepNow, setSleepNow] = useState(0); // the clock the minutes left are counted from
  const setSleep = useCallback((v) => {
    sleepRef.current = v;
    setSleepState(v);
    setSleepNow(Date.now());
  }, []);
  // Minimized: the X tucks the player into a small tab in the bottom-left corner (it keeps playing).
  // Remembered on this device, so it stays tucked away across pages and reloads.
  const [min, setMin] = useState(false);
  useEffect(() => {
    try {
      setMin(localStorage.getItem(MIN_KEY) === "1");
    } catch {}
  }, []);
  const minimize = useCallback((on) => {
    setMin(on);
    try {
      on ? localStorage.setItem(MIN_KEY, "1") : localStorage.removeItem(MIN_KEY);
    } catch {}
  }, []);
  // After a reload the player comes back paused, before its audio has loaded.
  // `pending` holds the spot (in seconds) to start from when you press play.
  const pending = useRef(null);
  const lastSaved = useRef(0);
  const heardAt = useRef(0); // where the player was at the last tick, to count seconds heard (lib/heard.js)
  // The audio wouldn't load (Erin, 2026-12-02: Hysterical's episodes had moved to Audible): { ep: { ref, id }, msg }.
  // Matched with sameEpisode, since an episode new to Hooked gets our id a moment after it starts (addRef).
  const [failed, setFailed] = useState(null);
  const path = usePathname() || "";
  const pathRef = useRef(path);
  const source = useRef("other"); // where the episode now playing was started from (listening history)
  useEffect(() => {
    pathRef.current = path;
  }, [path]);
  const store = useStore();
  const userId = store?.user?.id || null;
  // The newest finished episode still being asked about in the player. It stays while its log is saving (the log
  // shows as yours straight away); FinishPrompt clears it once saved, or if it was logged somewhere else.
  const asking = useFinished().find((f) => f.stage === "prompt");
  // Finished (or autologged) while Hooked wasn't on screen: ask when you open it or come back (lib/ask-on-return.js).
  // Waits for your account to load, so the prompt knows the episode is already logged ("✓ Logged · How was it?").
  const accountReady = !!(store?.ready && store?.user);
  useEffect(() => {
    if (!accountReady) return;
    const back = () => document.visibilityState === "visible" && askOnReturn();
    back();
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, [accountReady]);

  const seg = () => q.current.segs[q.current.i];
  const segLen = (s) => Math.max(0, (s.end ?? s.ep.duration ?? 0) - s.start);
  const total = () => q.current.segs.reduce((sum, s) => sum + segLen(s), 0);

  // An episode played straight from search (or a chart) may only have Podcast Index's number. Get our id as soon as
  // it starts, so listening history, your spot, "Log it?" and the log itself all save with it. The server creates
  // our entry if needed, from Podcast Index; playback never waits for it.
  const addRef = useCallback(async (id) => {
    const ref = (await ensureRefs({ episodeIds: [id] })).episodes[String(id)];
    if (!ref) return; // history, your spot and saves still ask again later
    const mine = (x) => !x.ep.ref && x.ep.id != null && String(x.ep.id) === String(id);
    if (!q.current.segs.some(mine)) return; // something else is playing now
    q.current = { ...q.current, segs: q.current.segs.map((x) => (mine(x) ? { ...x, ep: { ...x.ep, ref } } : x)) };
    const cur = q.current.segs[q.current.i];
    if (cur && String(cur.ep.id) === String(id)) {
      if (!q.current.meta) saveLast(cur.ep);
      setNowPlaying({ ...cur.ep });
    }
    force((n) => n + 1);
  }, []);

  // Audio that won't load: ask the server whether it's gone or behind a paywall (/api/episode/check-audio, which also
  // labels the episode "No longer free" for everyone), and say so instead of failing silently. Browsers report it
  // differently (Erin, 2026-12-02: Chrome fires "error"; Safari may only refuse play() or never load), so this is
  // called from all three: the error event, a refused play(), and a check 8 seconds after Play if nothing loaded.
  const checkedSrc = useRef("");
  const playWatch = useRef(null);
  const reportFail = useCallback(() => {
    const el = audio.current;
    const s = q.current.segs[q.current.i];
    const at = el?.getAttribute("src") || "";
    if (!el || !s || !at || at.includes("/downloads/audio/")) return; // swapping episodes, or a saved copy
    if (checkedSrc.current === at) return; // asked about this audio already
    checkedSrc.current = at;
    const ep = { ref: s.ep.ref, id: s.ep.id };
    setFailed({ ep, msg: "Couldn't play this episode. Checking why…" });
    fetch("/api/episode/check-audio", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(ep) })
      .then((r) => r.json())
      .then((d) => setFailed({ ep, msg: d?.unavailable ? UNAVAILABLE : TRY_AGAIN }))
      .catch(() => setFailed({ ep, msg: TRY_AGAIN }));
  }, []);
  // play() refused because the audio can't be used (Safari's way of saying it didn't load).
  const playRefused = useCallback((e) => {
    if (e?.name === "NotSupportedError") reportFail();
  }, [reportFail]);

  const startSeg = useCallback((i, offset = 0) => {
    const el = audio.current;
    const s = q.current.segs[i];
    if (!el || !s) return;
    q.current.i = i;
    force((n) => n + 1);
    // Already known not to be free (a show or episode page marked it "No longer free"): don't load the audio, show
    // the message straight away (Erin, 2026-12-02: going through the full player first felt clunky).
    if (s.ep.unavailable) {
      el.pause();
      el.removeAttribute("src");
      el.load();
      src.current = "";
      setFailed({ ep: { ref: s.ep.ref, id: s.ep.id }, msg: UNAVAILABLE });
      return;
    }
    const at = s.start + offset;
    pending.current = null;
    lastSaved.current = at;
    // Remember a single episode so it comes back after a reload. (A brief's cut doesn't.)
    if (q.current.meta) clearLast();
    else saveLast(s.ep);
    if (src.current !== s.ep.audio && el.adopt?.(localAudioUrl(s.ep) || s.ep.audio)) {
      // In the app, the phone already moved on to this episode by itself (Up next) while the page was asleep: keep
      // it playing where it is.
      src.current = s.ep.audio;
      el.play().catch(playRefused);
    } else if (src.current !== s.ep.audio) {
      src.current = s.ep.audio;
      // A downloaded episode plays from the copy saved on this device (lib/downloads.js).
      el.src = localAudioUrl(s.ep) || s.ep.audio;
      el.defaultPlaybackRate = rateRef.current;
      const seekWhenReady = () => {
        if (at > 0) el.currentTime = at;
        el.playbackRate = rateRef.current;
        el.play().catch(playRefused);
      };
      el.addEventListener("loadedmetadata", seekWhenReady, { once: true });
      el.load();
      // Starting from the top: ask to play right away rather than after the audio's details arrive, so an
      // episode that starts by itself (the next one on Up next) keeps going on a locked phone.
      if (at <= 0) el.play().catch(playRefused);
    } else {
      el.currentTime = at;
      el.playbackRate = rateRef.current;
      el.play().catch(playRefused);
    }
    setNowPlaying({ ...s.ep });
    if (!s.ep.ref && s.ep.id != null) addRef(s.ep.id);
    // An episode on Up next comes off it as soon as it starts playing, from anywhere (Erin, 2026-11-18). Finishing
    // it (or any other episode) still moves on to the next one (advanceUpNext).
    if (!q.current.meta) {
      const item = upNext(getState()).find((x) => sameEpisode({ ref: x.episodeRef, id: x.episodeId }, s.ep));
      if (item) removeFromList(item);
    }
  }, [addRef, playRefused]);

  // Play a list of segments: [{ ep, start, end }], with optional { title } for a brief.
  const playQueue = useCallback(
    (segs, meta = null, offset = 0) => {
      if (!segs.length) return;
      q.current = { segs, i: 0, meta };
      setProgress(0);
      startSeg(0, offset);
    },
    [startSeg]
  );

  // Play/pause one episode, picking up where you left off.
  const play = useCallback(
    (ep) => {
      const el = audio.current;
      if (!el || !ep?.audio) return;
      const cur = seg();
      const same = !q.current.meta && sameEpisode(cur?.ep, ep);
      if (same && src.current === ep.audio) {
        el.paused ? el.play() : el.pause();
        return;
      }
      source.current = same && pending.current ? "resume" : sourceOf(pathRef.current);
      playQueue([{ ep, start: 0, end: null }], null, (same && pending.current) || resumeAt(ep));
    },
    [playQueue]
  );

  // Play something saved to Up next (those don't store the audio link, so look it up first).
  const playItem = useCallback(
    async (item) => {
      if (!item?.episodeRef && !item?.episodeId) return false;
      // Downloaded: its saved details are enough, so it plays with no signal too.
      const saved = savedDownload({ ref: item.episodeRef, id: item.episodeId });
      if (saved?.audio) {
        const ep = { id: saved.id ?? undefined, ref: saved.ref || undefined, title: saved.title, feedTitle: saved.feedTitle, image: saved.image, audio: saved.audio, duration: saved.duration };
        source.current = "up_next";
        playQueue([{ ep, start: 0, end: null }], null, resumeAt(ep));
        return true;
      }
      try {
        const q = item.episodeRef ? `ref=${encodeURIComponent(item.episodeRef)}` : `id=${item.episodeId}`;
        const res = await fetch(`/api/episode?${q}`);
        if (!res.ok) return false;
        const ep = await res.json();
        if (!ep.audio) return false;
        source.current = "up_next";
        playQueue([{ ep, start: 0, end: null }], null, resumeAt(ep));
        return true;
      } catch {
        return false;
      }
    },
    [playQueue]
  );

  // The next episode on Up next, looked up shortly before the one playing ends, so it can start the moment this one
  // finishes. On a locked iPhone, waiting for the internet at that moment can leave the player stopped.
  const nextUp = useRef(null); // { key, ep } (ep is null if it has no audio)
  const itemKey = (i) => i?.episodeRef || (i?.episodeId != null ? String(i.episodeId) : "");
  const upNextAfter = (ep) => upNext(getState()).filter((i) => !sameEpisode({ ref: i.episodeRef, id: i.episodeId }, ep));
  const prefetchNext = useCallback(async (ep) => {
    const item = upNextAfter(ep)[0];
    const key = itemKey(item);
    if (!key || nextUp.current?.key === key) return;
    nextUp.current = { key, ep: null, loading: true };
    try {
      const qs = item.episodeRef ? `ref=${encodeURIComponent(item.episodeRef)}` : `id=${item.episodeId}`;
      const res = await fetch(`/api/episode?${qs}`);
      const found = res.ok ? await res.json() : null;
      if (nextUp.current?.key === key) {
        nextUp.current = { key, ep: found?.audio ? found : null };
        // In the app, the phone starts it by itself when this one ends, even if the page is asleep by then. (Not a
        // download: those play in the page.)
        const el = audio.current;
        if (el?.native && found?.audio && !savedDownload(found)) {
          el.setNext({ url: found.audio, start: resumeAt(found), title: found.title || "", artist: found.feedTitle || "", album: "Hooked", artwork: coverFor(found) });
        }
      }
    } catch {
      if (nextUp.current?.key === key) nextUp.current = null; // try again later
    }
  }, []);

  // When an episode finishes, start the next one on Up next, wherever the finished one was played from (YY,
  // 2026-11-19). Before, this only happened if the player remembered the episode came from Up next, and it forgot
  // that whenever the page reloaded or the player was brought back, so playback just stopped.
  const doneDownloads = useRef(new Set()); // downloads played to the end since the page opened
  const advanceUpNext = useCallback(
    async (finishedEp) => {
      // After a download, the next download first (YY, 2026-11-25), then Up next once they've all been played.
      const dk = downloadKey(finishedEp);
      if (dk && savedDownload(finishedEp)) {
        doneDownloads.current.add(dk);
        const st = getState();
        const nextDl = nextDownload(finishedEp, doneDownloads.current, (ep) => !!(st && findLog(st, ep)));
        if (nextDl) {
          source.current = "my_log"; // Downloads live in My log
          playQueue([{ ep: nextDl, start: 0, end: null }], null, resumeAt(nextDl));
          return;
        }
      }
      const list = upNext(getState());
      const again = list.find((i) => sameEpisode({ ref: i.episodeRef, id: i.episodeId }, finishedEp));
      if (again) removeFromList(again); // added again while listening: it's done now
      const rest = list.filter((i) => i !== again);
      const ready = nextUp.current;
      nextUp.current = null;
      if (rest.length && ready?.ep && ready.key === itemKey(rest[0])) {
        // Already looked up: start straight away, without waiting for the internet.
        source.current = "up_next";
        playQueue([{ ep: ready.ep, start: 0, end: null }], null, resumeAt(ready.ep));
        return;
      }
      for (const item of rest) {
        if (await playItem(item)) return;
      }
    },
    [playItem, playQueue]
  );

  // Stop, unload and empty the player (without saving anything).
  const unload = useCallback(() => {
    const el = audio.current;
    pending.current = null;
    if (el) {
      el.pause();
      el.removeAttribute("src");
      el.load();
    }
    src.current = "";
    q.current = { segs: [], i: 0, meta: null };
    setProgress(0);
    setTimes({ elapsed: 0, length: 0 });
    setPlaying(false);
    try {
      navigator.mediaSession.metadata = null;
    } catch {}
    force((n) => n + 1);
  }, []);

  // Close the player: stop, unload, hide.
  const close = useCallback(() => {
    const el = audio.current;
    // Keep your spot in the episode, but don't bring the player back after a reload (or on another device).
    const cur = q.current.segs[q.current.i];
    if (el && cur && !q.current.meta && src.current === cur.ep.audio && el.readyState >= 1) saveProgress(cur.ep, el.currentTime, el.duration);
    clearLast();
    flushSpots();
    unload();
  }, [unload]);

  // Put an episode in the player, paused at your spot, without loading its audio yet.
  const showPaused = useCallback((ep) => {
    q.current = { segs: [{ ep, start: 0, end: null }], i: 0, meta: null };
    const t = resumeAt(ep);
    // The length the audio really had when your spot was saved, not the feed's (which leaves out added ads).
    const d = savedLength(ep) || ep.duration || 0;
    pending.current = t;
    setTimes({ elapsed: t, length: d });
    setProgress(d ? Math.min(1, t / d) : 0);
    force((n) => n + 1);
  }, []);

  const toggle = () => {
    const el = audio.current;
    const cur = seg();
    // Brought back after a reload: load the audio and start from the saved spot.
    if (el && cur && src.current !== cur.ep.audio) {
      source.current = "resume";
      startSeg(q.current.i, pending.current ?? resumeAt(cur.ep));
      return;
    }
    if (el) el.paused ? el.play().catch(() => {}) : el.pause();
  };

  // After a reload, bring back the episode you were on, paused at your spot.
  useEffect(() => {
    const ep = loadLast();
    if (!ep || q.current.segs.length) return;
    showPaused(ep);
  }, [showPaused]);

  // Signed in: when you open Hooked or come back to the tab, show what you played last on any device
  // (lib/progress-sync.js). Something playing here is never interrupted.
  useEffect(() => {
    if (!userId) return;
    let alive = true;
    const isPlaying = () => audio.current && !audio.current.paused;
    const sync = async () => {
      const cur = q.current.segs[q.current.i];
      pullFinished(); // "Finished, not logged" from your other devices
      const r = await pullSpots(isPlaying() ? cur?.ep || {} : null);
      if (!alive || !r || isPlaying()) return;
      if (!r.ep) {
        if (q.current.segs.length && !q.current.meta) unload();
        return;
      }
      const now = q.current.segs[q.current.i];
      const el = audio.current;
      if (now && !q.current.meta && sameEpisode(now.ep, r.ep) && el && src.current === now.ep.audio && el.readyState >= 1) {
        // Same episode, already loaded here: just move to the newer spot.
        const t = resumeAt(r.ep);
        lastSaved.current = t; // came from your account: nothing new to save back
        el.currentTime = t;
        return;
      }
      if (src.current) unload();
      showPaused(r.ep);
    };
    sync();
    const onShow = () => document.visibilityState === "visible" && sync();
    document.addEventListener("visibilitychange", onShow);
    return () => {
      alive = false;
      document.removeEventListener("visibilitychange", onShow);
    };
  }, [userId, unload, showPaused]);

  // Save your spot when you pause, and when you leave the page or switch apps.
  useEffect(() => {
    const el = audio.current;
    if (!el) return;
    const save = () => {
      const cur = q.current.segs[q.current.i];
      if (!cur || q.current.meta || src.current !== cur.ep.audio || el.readyState < 1 || el.seeking) return;
      saveProgress(cur.ep, el.currentTime, el.duration);
      lastSaved.current = el.currentTime;
      // Stopped in the last minute: that's finished, same as playing to the very end, so don't bring the episode
      // back (at 0:00) next time you open Hooked, here or on another device.
      if (el.duration > FINISH && el.currentTime >= el.duration - FINISH) clearLast();
      flushSpots(); // pausing or leaving sends your spot to your account right away
      listenSave();
    };
    const onHide = () => {
      if (document.visibilityState === "hidden") save();
    };
    el.addEventListener("pause", save);
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", save);
    return () => {
      el.removeEventListener("pause", save);
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", save);
    };
  }, []);

  // Remember your playback speed between visits.
  useEffect(() => {
    try {
      const saved = parseFloat(localStorage.getItem("hooked:rate"));
      if (RATES.includes(saved)) {
        rateRef.current = saved;
        setRate(saved);
      }
    } catch {}
  }, []);

  useEffect(() => {
    const el = audio.current;
    if (!el) return;
    const next = () => {
      const { i, segs } = q.current;
      // Sleep timer set to the end of the episode: stop here. Play again carries on with the next clip of a list.
      if (sleepRef.current?.end) {
        setSleep(null);
        if (!q.current.meta && segs[i]) {
          finished(segs[i].ep);
          clearProgress(segs[i].ep);
          clearLast();
        }
        el.pause();
        return;
      }
      if (i + 1 < segs.length) startSeg(i + 1);
      else {
        // In the app the page may have slept through the end: count what the phone heard, and autolog if it's due.
        const h = el.takeHeard?.();
        if (!q.current.meta && segs[i] && el.native) {
          if (h > 0) addHeard(segs[i].ep, h);
          const d = el.duration || segs[i].ep.duration;
          if (d) maybeAutolog(segs[i].ep, d, d);
        }
        // Finished: next time this episode starts from the top.
        if (!q.current.meta && segs[i]) {
          finished(segs[i].ep);
          clearProgress(segs[i].ep);
          clearLast();
        }
        el.pause();
        if (!q.current.meta) advanceUpNext(segs[i]?.ep);
      }
    };
    const onTime = () => {
      // Sleep timer: checked as it plays too, since a locked phone can hold back the page's own clock.
      if (sleepRef.current?.until && Date.now() >= sleepRef.current.until) {
        setSleep(null);
        el.pause();
      }
      const s = seg();
      // Ignore the audio element while it isn't playing this episode (e.g. just emptied to swap episodes).
      if (!s || src.current !== s.ep.audio) return;
      const end = s.end ?? el.duration;
      if (s.end && el.currentTime >= s.end) return next();
      if (q.current.meta) {
        const before = q.current.segs.slice(0, q.current.i).reduce((sum, x) => sum + segLen(x), 0);
        const t = total();
        const elapsed = Math.max(0, before + el.currentTime - s.start);
        setProgress(t ? Math.min(1, elapsed / t) : 0);
        setTimes({ elapsed, length: t });
      } else {
        setProgress(end ? el.currentTime / end : 0);
        setTimes({ elapsed: el.currentTime, length: end || 0 });
        // Seconds actually heard (small steps forward while playing; jumps are skips).
        // In the app the phone counts them (it keeps counting while the page sleeps).
        const phoneHeard = el.takeHeard?.();
        const step = el.currentTime - heardAt.current;
        if (phoneHeard != null) phoneHeard > 0 && addHeard(s.ep, phoneHeard);
        else if (!el.paused && !el.seeking && step > 0 && step <= HEARD_STEP) addHeard(s.ep, step);
        heardAt.current = el.currentTime;
        if (end && !el.paused && !el.seeking) maybeAutolog(s.ep, el.currentTime, end);
        if (end > FINISH && !el.paused && !el.seeking && el.currentTime >= end - FINISH) finished(s.ep);
        // Two minutes from the end, look up what's next on Up next so it can start the moment this one ends.
        if (end && !el.paused && el.currentTime >= end - 120) prefetchNext(s.ep);
        if (!el.paused && !el.seeking) listenTick(s.ep, el.currentTime, el.duration);
        // Save your spot every 5 seconds of listening.
        if (src.current === s.ep.audio && el.readyState >= 1 && !el.seeking && Math.abs(el.currentTime - lastSaved.current) >= 5) {
          saveProgress(s.ep, el.currentTime, el.duration);
          lastSaved.current = el.currentTime;
        }
      }
    };
    const on = () => {
      setPlaying(true);
      const s = seg();
      if (s && !q.current.meta && src.current === s.ep.audio) listenPlay(s.ep, el.currentTime, el.duration, source.current);
      // In the app, tell the phone what's next on Up next now: the page may be asleep when this one ends.
      if (s && !q.current.meta && el.native) prefetchNext(s.ep);
    };
    const off = () => (setPlaying(false), flushHeard());
    const onError = () => reportFail();
    // Pressed Play: if nothing has loaded 8 seconds later (Safari can stall without an error), check why.
    const watch = () => {
      clearTimeout(playWatch.current);
      playWatch.current = setTimeout(() => {
        if (el.error || el.readyState === 0) reportFail();
      }, 8000);
    };
    const ok = () => (clearTimeout(playWatch.current), setFailed(null));
    el.addEventListener("timeupdate", onTime);
    el.addEventListener("error", onError);
    el.addEventListener("playing", ok);
    el.addEventListener("play", watch);
    el.addEventListener("play", on);
    el.addEventListener("pause", off);
    el.addEventListener("ended", next);
    return () => {
      el.removeEventListener("timeupdate", onTime);
      el.removeEventListener("error", onError);
      el.removeEventListener("playing", ok);
      el.removeEventListener("play", watch);
      clearTimeout(playWatch.current);
      el.removeEventListener("play", on);
      el.removeEventListener("pause", off);
      el.removeEventListener("ended", next);
    };
  }, [startSeg, advanceUpNext, prefetchNext, setSleep, reportFail]);

  // Sleep timer's clock: pauses on time even between the audio's own updates, and keeps the minutes left fresh.
  useEffect(() => {
    if (!sleep?.until) return;
    const id = setInterval(() => {
      if (Date.now() >= sleepRef.current?.until) {
        setSleep(null);
        audio.current?.pause();
      } else setSleepNow(Date.now());
    }, 1000);
    return () => clearInterval(id);
  }, [sleep, setSleep]);

  // Jump to a point, as a fraction of the episode (or of the whole cut).
  function seekTo(f) {
    const el = audio.current;
    f = Math.max(0, Math.min(1, f));
    if (q.current.meta) {
      let target = f * total();
      for (let i = 0; i < q.current.segs.length; i++) {
        const len = segLen(q.current.segs[i]);
        if (target <= len || i === q.current.segs.length - 1) return startSeg(i, Math.min(target, len));
        target -= len;
      }
    } else if (seg() && src.current !== seg().ep.audio && times.length) {
      // Brought back after a reload and not loaded yet: just move the saved spot.
      const t = f * times.length;
      pending.current = t;
      setProgress(f);
      setTimes({ elapsed: t, length: times.length });
      saveProgress(seg().ep, t, times.length);
    } else if (el?.duration) {
      el.currentTime = f * el.duration;
    }
  }

  // Back 15 / forward 30 seconds.
  function skip(seconds) {
    const el = audio.current;
    if (!el) return;
    if (q.current.meta) {
      const t = total();
      if (t) seekTo((times.elapsed + seconds) / t);
    } else if (seg() && src.current !== seg().ep.audio && times.length) {
      seekTo((times.elapsed + seconds) / times.length);
    } else if (el.duration) {
      el.currentTime = Math.max(0, Math.min(el.duration - 0.5, el.currentTime + seconds));
    }
  }

  function cycleRate() {
    const next = RATES[(RATES.indexOf(rate) + 1) % RATES.length];
    rateRef.current = next;
    setRate(next);
    try {
      localStorage.setItem("hooked:rate", String(next));
    } catch {}
    const el = audio.current;
    if (el) {
      el.defaultPlaybackRate = next;
      el.playbackRate = next;
    }
  }

  // Drag the playhead knob (mouse or finger), or tap anywhere on the bar.
  const fracAt = (e, bar) => {
    const r = bar.getBoundingClientRect();
    return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
  };
  const onDown = (e) => {
    e.currentTarget.setPointerCapture?.(e.pointerId);
    setDrag(fracAt(e, e.currentTarget));
  };
  const onMove = (e) => {
    if (drag !== null) setDrag(fracAt(e, e.currentTarget));
  };
  const onUp = (e) => {
    if (drag === null) return;
    const f = fracAt(e, e.currentTarget);
    setDrag(null);
    seekTo(f);
  };
  const onKey = (e) => {
    const step = { ArrowLeft: -5, ArrowRight: 5, PageDown: -15, PageUp: 30 }[e.key];
    if (step) {
      e.preventDefault();
      skip(step);
    } else if (e.key === "Home") seekTo(0);
    else if (e.key === "End") seekTo(0.999);
  };

  const s = seg();
  const meta = q.current.meta;

  // ---------- Lock screen / Control Center ("Now Playing") ----------
  // Tells the phone what's playing (title, show, cover art) and wires its buttons to the player.
  const actions = useRef({});
  actions.current = { toggle, skip, seekTo, startSeg, total };
  const msEp = s?.ep;
  const msKey = `${msEp?.ref || msEp?.id || ""}|${q.current.i}|${meta?.title || ""}`;

  // Fill in the Now Playing card. iPhone Safari wipes it every time a new audio file loads,
  // so this runs again once the audio is actually playing (see the listener below).
  const applyNowPlaying = useRef(() => {});
  applyNowPlaying.current = () => {
    if (typeof navigator === "undefined" || !msEp) return;
    const origin = window.location.origin;
    // iPhone Safari only uses the first image, so it gets one.
    const art = coverFor(msEp);
    const album = meta ? `${meta.title} · clip ${q.current.i + 1} of ${q.current.segs.length}` : "Hooked";
    const many = q.current.segs.length > 1;
    if (audio.current) audio.current.title = `${msEp.title || ""} · ${msEp.feedTitle || ""}`;
    // In the app, the phone's own player fills in the lock screen, with back 15 / forward 30 (HookedAudioPlugin.swift).
    if (audio.current?.native) {
      audio.current.setMeta({
        title: msEp.title || "",
        artist: msEp.feedTitle || "",
        album,
        artwork: art || `${origin}/apple-icon.png`,
        prevTrack: many && q.current.i > 0,
        nextTrack: many && q.current.i + 1 < q.current.segs.length,
      });
      if (phonePlays()) {
        try {
          navigator.mediaSession.metadata = null;
        } catch {}
        return;
      }
    }
    if (!("mediaSession" in navigator)) return;
    const ms = navigator.mediaSession;
    try {
      ms.metadata = new window.MediaMetadata({
        title: msEp.title || "",
        artist: msEp.feedTitle || "",
        album,
        artwork: art
          ? [{ src: art, sizes: "512x512" }]
          : [{ src: `${origin}/apple-icon.png`, sizes: "180x180", type: "image/png" }],
      });
    } catch {}
    const set = (name, fn) => {
      try {
        ms.setActionHandler(name, fn);
      } catch {}
    };
    set("play", () => audio.current?.play().catch(() => {}));
    set("pause", () => audio.current?.pause());
    // On the website the lock screen skips 10 seconds each way, matching the "10" its buttons show: websites can't
    // change that picture, so the player's own −15 / +30 would jump further than the button says (Erin, 2026-11-21).
    // The iPhone app plays through the same web player, and iOS gives that player's lock-screen controls to WebKit, so
    // the app's 15 / 30 needed the app's own player: newer app builds use it (lib/native-audio.js) and skip this part;
    // older builds keep the website's 10s.
    set("seekbackward", () => actions.current.skip(-10));
    set("seekforward", () => actions.current.skip(10));
    set("seekto", (d) => {
      const t = actions.current.total();
      const el = audio.current;
      if (d?.seekTime == null) return;
      if (q.current.meta && t) actions.current.seekTo(d.seekTime / t);
      else if (el?.duration) el.currentTime = d.seekTime;
    });
    // In a brief's cut, the track buttons jump between clips.
    set("previoustrack", many ? () => actions.current.startSeg(Math.max(0, q.current.i - 1)) : null);
    set("nexttrack", many && q.current.i + 1 < q.current.segs.length ? () => actions.current.startSeg(q.current.i + 1) : null);
  };

  useEffect(() => {
    applyNowPlaying.current();
  }, [msKey]);

  // In the app: the lock screen's track buttons (a list's clips) come from the phone's player.
  useEffect(() => {
    const el = audio.current;
    if (!el?.native) return;
    const onTrack = (e) => {
      const i = q.current.i + (e.detail === "nexttrack" ? 1 : -1);
      if (i >= 0 && i < q.current.segs.length) actions.current.startSeg(i);
    };
    el.addEventListener("remotetrack", onTrack);
    return () => el.removeEventListener("remotetrack", onTrack);
  }, []);

  // In the app, the phone keeps the sleep timer too, so it stops on time even while the page sleeps.
  useEffect(() => {
    audio.current?.setSleep?.(sleep);
  }, [sleep]);

  useEffect(() => {
    const el = audio.current;
    if (!el) return;
    const again = () => applyNowPlaying.current();
    el.addEventListener("playing", again);
    el.addEventListener("loadedmetadata", again);
    // Safari can drop the Now Playing card when the page goes to the background
    // (e.g. locking the phone), so put it back whenever the page hides or shows.
    document.addEventListener("visibilitychange", again);
    window.addEventListener("pageshow", again);
    return () => {
      el.removeEventListener("playing", again);
      el.removeEventListener("loadedmetadata", again);
      document.removeEventListener("visibilitychange", again);
      window.removeEventListener("pageshow", again);
    };
  }, []);

  useEffect(() => {
    if (typeof navigator === "undefined" || !("mediaSession" in navigator) || phonePlays()) return;
    navigator.mediaSession.playbackState = !msEp ? "none" : playing ? "playing" : "paused";
  }, [playing, msEp]);

  // Keep the lock screen's progress bar in step (a few times a minute is plenty).
  const lastPos = useRef(0);
  useEffect(() => {
    if (typeof navigator === "undefined" || !navigator.mediaSession?.setPositionState || !times.length || phonePlays()) return;
    if (Math.abs(times.elapsed - lastPos.current) < 5 && times.elapsed > 1) return;
    lastPos.current = times.elapsed;
    try {
      navigator.mediaSession.setPositionState({
        duration: times.length,
        position: Math.min(times.elapsed, times.length),
        playbackRate: rate,
      });
    } catch {}
  }, [times, rate]);

  const hidden = !s || path.startsWith("/log/");

  // Starting something yourself (a Play button anywhere) opens the player back up; Up next moving on by itself
  // doesn't, so a tucked-away player stays tucked away.
  const playOpen = useCallback((...a) => (minimize(false), play(...a)), [minimize, play]);
  const playQueueOpen = useCallback((...a) => (minimize(false), playQueue(...a)), [minimize, playQueue]);
  const playItemOpen = useCallback((...a) => (minimize(false), playItem(...a)), [minimize, playItem]);
  const shown = drag ?? progress;
  const shownElapsed = drag !== null ? drag * times.length : times.elapsed;

  // The current episode's audio wouldn't load. `gone`: while checking why, or once it's not free, only the message
  // shows (one change of size, not two); "try again" brings the controls back.
  const failedHere = !!failed && !!s && sameEpisode(failed.ep, s.ep);
  const gone = failedHere && failed.msg !== TRY_AGAIN; // checking, or not free: only the message
  return (
    <PlayerContext.Provider value={{ play: playOpen, playQueue: playQueueOpen, playItem: playItemOpen, toggle, close, current: s?.ep || null, playing, queueMeta: meta }}>
      {children}
      <audio ref={attachAudio} preload="none" />
      {asking && !path.startsWith("/log/") && <FinishPrompt key={asking.at} entry={asking} current={s?.ep || null} />}
      {!hidden && !asking && min && (
        // A small rectangle in the bottom-left corner: cover, Play/Pause, caret. Wider than the first square tab, which
        // sat awkwardly against the Play buttons on Home's cards (YY, 2026-11-21: "slightly wider, not the whole bar").
        <div className="player-tab">
          {/* The whole bar opens the player; the Play/Pause button sits above it. */}
          <button type="button" className="player-tab__open" onClick={() => minimize(false)} aria-label={`${playing ? "Playing" : "Paused"}: ${s.ep.title}. Open player.`} aria-expanded="false" />
          <span className="player-tab__cover" aria-hidden="true">
            <Art src={s.ep.image} title={s.ep.feedTitle} size={36} radius={7} />
            {/* Bouncing sound bars over the cover while it plays, so it's clear where the sound is coming from. */}
            {playing && (
              <span className="player-tab__eq">
                <i />
                <i />
                <i />
              </span>
            )}
          </span>
          <button type="button" className="player-tab__play" onClick={() => (haptic(), toggle())} aria-label={playing ? "Pause" : "Play"}>
            {playing ? <PauseIcon size={16} /> : <PlayIcon size={16} />}
          </button>
          <svg className="player-tab__caret" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
            <path d="M6 15l6-6 6 6" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </div>
      )}
      {!hidden && !asking && !min && (
        <div className="mini">
          <div className="mini__inner">
            <div className="mini__top">
              <Art src={s.ep.image} title={s.ep.feedTitle} size={46} radius={10} episodeRef={s.ep.ref} episodeId={s.ep.id} />
              <div className="mini__text">
                {meta && (
                  <p className="mini__meta mono">
                    {meta.title} · clip {q.current.i + 1} of {q.current.segs.length}
                  </p>
                )}
                <Link href={episodeHref(s.ep.ref, s.ep.id)} className="mini__title">
                  {s.ep.title}
                </Link>
                {failedHere ? (
                  <p className="mini__show mini__show--error" role="status">{failed.msg}</p>
                ) : (
                  <p className="mini__show">{s.ep.feedTitle}</p>
                )}
              </div>
              {!gone && <SleepButton sleep={sleep} now={sleepNow} setSleep={setSleep} />}
              <button className="mini__close" onClick={() => minimize(true)} aria-label="Minimize player" aria-expanded="true">
                <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
                  <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
                </svg>
              </button>
            </div>

            {/* No longer free (Erin, 2026-12-02): just the message, no progress bar or controls. */}
            {!gone && (
            <>
            <div className="mini__scrub">
              <span className="mini__time mono">{clockTime(shownElapsed)}</span>
              <div
                className={`playhead playhead--live ${drag !== null ? "is-dragging" : ""}`}
                onPointerDown={onDown}
                onPointerMove={onMove}
                onPointerUp={onUp}
                onPointerCancel={() => setDrag(null)}
                onKeyDown={onKey}
                tabIndex={0}
                role="slider"
                aria-label="Playback position"
                aria-valuemin={0}
                aria-valuemax={Math.round(times.length)}
                aria-valuenow={Math.round(shownElapsed)}
                aria-valuetext={`${clockTime(shownElapsed)} of ${clockTime(times.length)}`}
              >
                <span className="playhead__fill" style={{ width: `${shown * 100}%` }} />
                <span className="playhead__knob" style={{ left: `${shown * 100}%` }} />
              </div>
              <span className="mini__time mono">-{clockTime(Math.max(0, times.length - shownElapsed))}</span>
            </div>

            <div className="mini__controls">
              <button className="mini__rate mono" onClick={cycleRate} aria-label={`Playback speed ${rate}x. Tap to change.`}>
                {rate}×
              </button>
              <button className="mini__jump" onClick={() => skip(-15)} aria-label="Back 15 seconds">
                <JumpIcon back />
              </button>
              <button className="mini__btn" onClick={() => (haptic(), toggle())} aria-label={playing ? "Pause" : "Play"}>
                {playing ? <PauseIcon size={22} /> : <PlayIcon size={22} />}
              </button>
              <button className="mini__jump" onClick={() => skip(30)} aria-label="Forward 30 seconds">
                <JumpIcon />
              </button>
              {meta && q.current.i + 1 < q.current.segs.length ? (
                <button className="mini__skip" onClick={() => startSeg(q.current.i + 1)} aria-label="Next clip">
                  <NextIcon />
                </button>
              ) : !meta ? (
                <LogPill ep={s.ep} />
              ) : (
                <span className="mini__spacer" aria-hidden="true" />
              )}
            </div>
            </>
            )}
          </div>
        </div>
      )}
    </PlayerContext.Provider>
  );
}

// Sleep timer (YY, 2026-12-02, like Spotify): a moon next to the player's X. Tap it to pick when to stop; while it's
// on, the moon is yellow and shows the minutes left ("12m") or "End".
const SLEEP_CHOICES = [5, 15, 30, 45, 60];
function SleepButton({ sleep, now, setSleep }) {
  const [open, setOpen] = useState(false);
  const box = useRef(null);
  useEffect(() => {
    if (!open) return;
    const away = (e) => {
      if (!box.current?.contains(e.target)) setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);
  const left = sleep?.until ? Math.max(1, Math.ceil((sleep.until - now) / 60000)) : null;
  const label = sleep?.end ? "End" : left ? `${left}m` : null;
  const pick = (v) => {
    haptic();
    setSleep(v);
    setOpen(false);
  };
  return (
    <div className="sleep-timer" ref={box}>
      <button
        type="button"
        className={`sleep-timer__btn ${sleep ? "is-on" : ""}`}
        onClick={() => setOpen((o) => !o)}
        aria-label={sleep ? `Sleep timer: ${sleep.end ? "end of episode" : `${left} minutes left`}. Change it.` : "Sleep timer"}
        aria-expanded={open}
      >
        <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
          <path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z" fill="currentColor" />
        </svg>
        {label && <span className="sleep-timer__left mono">{label}</span>}
      </button>
      {open && (
        <div className="sleep-timer__menu" role="menu">
          <p className="sleep-timer__title mono">Sleep timer</p>
          {SLEEP_CHOICES.map((m) => (
            <button key={m} type="button" role="menuitem" onClick={() => pick({ until: Date.now() + m * 60000 })}>
              {m === 60 ? "1 hour" : `${m} minutes`}
            </button>
          ))}
          <button type="button" role="menuitem" className={sleep?.end ? "is-picked" : ""} onClick={() => pick({ end: true })}>
            End of episode
          </button>
          {sleep && (
            <button type="button" role="menuitem" className="sleep-timer__off" onClick={() => pick(null)}>
              Turn off
            </button>
          )}
        </div>
      )}
    </div>
  );
}

// "Log it" in the player, the speed pill's twin on the right: log the episode without leaving it (it keeps playing;
// the player hides on the Log it page). Yellow "Logged" once it is (no ✓: the row has no room for it on a phone),
// which opens your log to edit.
function LogPill({ ep }) {
  const state = useStore();
  const logged = !!findLog(state, ep);
  const href = needsAccount(state) ? signInHref(logHref(ep.ref, ep.id)) : logHref(ep.ref, ep.id);
  return (
    <Link href={href} className={`mini__log ${logged ? "is-logged" : ""}`} onClick={() => haptic()}>
      {logged ? "Logged" : "Log it"}
    </Link>
  );
}

const MIN_KEY = "hooked:player-min";

const RATES = [1, 1.25, 1.5, 1.75, 2, 0.75];

function clockTime(sec = 0) {
  const t = Math.max(0, Math.floor(sec || 0));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const r = String(t % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${r}` : `${m}:${r}`;
}

// Circular arrow with the number of seconds inside: back 15 or forward 30.
function JumpIcon({ back = false }) {
  return (
    <svg viewBox="0 0 32 32" width="30" height="30" aria-hidden="true">
      {back ? (
        <>
          <path d="M8.5 9.5A10 10 0 1 1 6 16" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
          <path d="M8.8 4.5v5.6h5.6" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
        </>
      ) : (
        <>
          <path d="M23.5 9.5A10 10 0 1 0 26 16" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
          <path d="M23.2 4.5v5.6h-5.6" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
        </>
      )}
      <text x="16" y="20.2" textAnchor="middle" fontSize="9.5" fontWeight="800" fontFamily="system-ui, sans-serif" fill="currentColor">
        {back ? "15" : "30"}
      </text>
    </svg>
  );
}

export function usePlayer() {
  return useContext(PlayerContext);
}

export function PlayIcon({ size = 18 }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
      <path d="M7 4.5v15l12.5-7.5z" fill="currentColor" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
    </svg>
  );
}

export function PauseIcon({ size = 18 }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
      <rect x="5.5" y="4.5" width="4.5" height="15" rx="1.5" fill="currentColor" />
      <rect x="14" y="4.5" width="4.5" height="15" rx="1.5" fill="currentColor" />
    </svg>
  );
}

function NextIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
      <path d="M5 5v14l10-7z" fill="currentColor" />
      <rect x="16" y="5" width="3" height="14" rx="1" fill="currentColor" />
    </svg>
  );
}

// "Play" button used on episode rows.
export function PlayButton({ episode, icon = false }) {
  const p = usePlayer();
  if (!episode.audio) return null;
  const isThis = !p?.queueMeta && sameEpisode(p?.current, episode);
  // Icon only (small cards): a round button with the play/pause sign.
  if (icon)
    return (
      <button type="button" className="icon-act icon-act--play" onClick={() => (haptic(), p.play(episode))} aria-label={isThis && p.playing ? `Pause ${episode.title}` : `Play ${episode.title}`}>
        {isThis && p.playing ? <PauseIcon size={14} /> : <PlayIcon size={14} />}
      </button>
    );
  return (
    <button className="btn btn--sm" onClick={() => (haptic(), p.play(episode))}>
      {isThis && p.playing ? <PauseIcon size={14} /> : <PlayIcon size={14} />}
      {isThis && p.playing ? "Pause" : "Play"}
    </button>
  );
}

// Big button that plays a brief's clips back to back as one listen.
export function PlayCut({ segs, title, label, tone }) {
  const p = usePlayer();
  if (!segs.length) return null;
  const isThis = p?.queueMeta?.title === title;
  return (
    <button
      className={`btn btn--big btn--display ${tone === "cobalt" ? "btn--butter" : "btn--cobalt"} play-cut`}
      onClick={() => (haptic(), isThis ? p.toggle() : p.playQueue(segs, { title }))}
    >
      {isThis && p.playing ? <PauseIcon size={26} /> : <PlayIcon size={26} />}
      {isThis && p.playing ? "Pause" : label}
    </button>
  );
}

// A clip time chip ("12:04–14:30") that plays just that clip.
export function ClipChip({ seg, label, title }) {
  const p = usePlayer();
  if (!seg.ep.audio) return <span className="clip-chip">{label}</span>;
  return (
    <button className="clip-chip" onClick={() => p.playQueue([seg], { title })}>
      <PlayIcon size={11} /> {label}
    </button>
  );
}
