// The iPhone app's own audio player (YY, 2026-12-03), dressed up as an <audio> element for components/Player.js.
//
// Inside the app (docs/IOS_APP.md), the sound plays through the phone (ios/App/App/HookedAudioPlugin.swift) instead of
// the web page. That's what gives the lock screen back 15 / forward 30 (a web page only ever gets "10"), and it keeps
// playing when you switch apps. The website's player still decides everything else; it talks to this object exactly as
// it talks to <audio>: src, load(), play(), pause(), currentTime, duration, paused, readyState, seeking, error,
// playbackRate and the same events (play, playing, pause, timeupdate, loadedmetadata, seeked, ended, error).
//
// Downloaded episodes (/downloads/audio/…) live in the browser's storage, which the phone's player can't reach, so
// those still play through the page's real <audio> element: this object just passes everything through to it.
//
// The app can pause the page in the background, so the phone-side player does a few things by itself (lock-screen
// buttons, the sleep timer, counting the seconds heard, starting the next episode on Up next) and tells the page
// afterwards. Old app builds don't have the plugin: they get the plain <audio> element, as before.

const DOWNLOADED = "/downloads/audio/";
const POLL_MS = 500; // how often the page asks where the phone's player is while it plays
const WEB_EVENTS = ["play", "playing", "pause", "timeupdate", "loadedmetadata", "durationchange", "seeked", "ended", "error", "ratechange"];

/** The app's audio plugin, or null on the website and in app builds that don't have it yet. */
export function nativeAudioPlugin() {
  if (typeof window === "undefined") return null;
  const c = window.Capacitor;
  if (!c?.isNativePlatform?.() || !c.isPluginAvailable?.("HookedAudio")) return null;
  return c.Plugins?.HookedAudio || null;
}

const noop = () => {};
const quiet = (p) => p?.catch?.(noop);

export class NativeAudio extends EventTarget {
  constructor(web, plugin) {
    super();
    this.native = true; // the player checks this for the app-only extras (setMeta, setNext, setSleep, takeHeard)
    this.web = web; // the page's real <audio>, for downloads
    this.P = plugin;
    this.mode = "native"; // "web" while a download plays
    this._src = ""; // what the player asked for
    this.loaded = ""; // what the phone's player has
    this.advancedTo = ""; // moved on to this by itself (Up next), until the page catches up (adopt)
    this.s = { time: 0, duration: NaN, wall: Date.now() }; // last known position, and when (phone clock, ms)
    this._paused = true;
    this._ready = 0;
    this._seeking = false;
    this._rate = 1;
    this._defaultRate = 1;
    this.error = null;
    this.heardPending = 0;
    this.title = "";
    this.poll = null;
    quiet(plugin.addListener?.("event", (e) => this.onNative(e)));
    for (const type of WEB_EVENTS) {
      web.addEventListener(type, () => {
        if (this.mode === "web") this.fire(type);
      });
    }
  }

  fire(type, detail) {
    this.dispatchEvent(detail === undefined ? new Event(type) : new CustomEvent(type, { detail }));
  }

  get isWeb() {
    return this.mode === "web";
  }

  // ---------- The <audio> properties ----------

  get currentTime() {
    if (this.isWeb) return this.web.currentTime;
    let t = this.s.time;
    if (!this._paused && this._ready >= 1 && !this._seeking) t += ((Date.now() - this.s.wall) / 1000) * this._rate;
    const d = this.duration;
    return d > 0 ? Math.min(t, d) : t;
  }
  set currentTime(v) {
    if (this.isWeb) {
      this.web.currentTime = v;
      return;
    }
    const t = Math.max(0, Number(v) || 0);
    this.s = { ...this.s, time: t, wall: Date.now() };
    this._seeking = true;
    quiet(this.P.seek({ time: t }));
  }

  get duration() {
    if (this.isWeb) return this.web.duration;
    return this.s.duration > 0 ? this.s.duration : NaN;
  }
  get paused() {
    return this.isWeb ? this.web.paused : this._paused;
  }
  get readyState() {
    return this.isWeb ? this.web.readyState : this._ready;
  }
  get seeking() {
    return this.isWeb ? this.web.seeking : this._seeking;
  }

  get playbackRate() {
    return this.isWeb ? this.web.playbackRate : this._rate;
  }
  set playbackRate(v) {
    this.web.playbackRate = v;
    this._rate = Number(v) || 1;
    if (!this.isWeb) quiet(this.P.setRate({ rate: this._rate }));
  }
  get defaultPlaybackRate() {
    return this._defaultRate;
  }
  set defaultPlaybackRate(v) {
    this._defaultRate = Number(v) || 1;
    this.web.defaultPlaybackRate = v;
    this.playbackRate = v;
  }

  get src() {
    return this._src;
  }
  set src(v) {
    const url = String(v || "");
    this._src = url;
    this.advancedTo = "";
    const web = url.includes(DOWNLOADED);
    if (web && !this.isWeb) {
      // A download: stop the phone's player and use the page's.
      this.stopNative();
      this.mode = "web";
    } else if (!web && this.isWeb) {
      this.web.pause();
      this.web.removeAttribute("src");
      this.web.load();
      this.mode = "native";
    }
    if (this.isWeb) this.web.src = url;
  }
  getAttribute(name) {
    return name === "src" ? this._src || null : null;
  }
  removeAttribute(name) {
    if (name !== "src") return;
    this._src = "";
    if (this.isWeb) this.web.removeAttribute("src");
  }

  // ---------- The <audio> methods ----------

  load() {
    if (this.isWeb) return this.web.load();
    if (!this._src) {
      this.stopNative();
      return;
    }
    if (this._src === this.loaded && !this.error) return;
    this.loaded = this._src;
    this.reset();
    quiet(this.P.setSource({ url: this._src }));
    quiet(this.P.setRate({ rate: this._rate }));
  }

  play() {
    if (this.isWeb) return this.web.play();
    if (!this._src) return Promise.reject(Object.assign(new Error("Nothing to play"), { name: "NotSupportedError" }));
    if (this.error || this._src !== this.loaded) this.load(); // trying again after an error
    if (this._paused) {
      this._paused = false;
      this.s = { ...this.s, wall: Date.now() };
      this.fire("play");
    }
    this.startPoll();
    return this.P.play().then(noop, (e) => {
      throw Object.assign(new Error(e?.message || "Couldn't play"), { name: e?.code || "NotSupportedError" });
    });
  }

  pause() {
    if (this.isWeb) return this.web.pause();
    if (!this._paused) {
      this.s = { ...this.s, time: this.currentTime, wall: Date.now() };
      this._paused = true;
      this.fire("pause");
    }
    this.stopPoll();
    quiet(this.P.pause());
  }

  // ---------- App-only extras, used by components/Player.js when `native` is set ----------

  /** The lock screen's card: { title, artist, album, artwork, prevTrack, nextTrack }. */
  setMeta(meta) {
    quiet(this.P.setMeta(meta || {}));
  }
  /** What to start by itself when this episode ends: { url, start, title, artist, album, artwork }, or null. */
  setNext(next) {
    quiet(this.P.setNext(next || {}));
  }
  /** Sleep timer: { until: ms } or { end: true }, or null. */
  setSleep(sleep) {
    quiet(this.P.setSleep({ until: sleep?.until || 0, end: !!sleep?.end }));
  }
  /** Seconds heard since last asked (null while a download plays: the player counts those itself). */
  takeHeard() {
    if (this.isWeb) return null;
    const h = this.heardPending;
    this.heardPending = 0;
    return h;
  }
  /** The phone already moved on to this episode by itself (Up next): take it as is, without loading it again. */
  adopt(url) {
    if (this.isWeb || !url || url !== this.advancedTo || url !== this.loaded) return false;
    this._src = url;
    this.advancedTo = "";
    return true;
  }

  // ---------- Inside ----------

  reset() {
    this._ready = 0;
    this._seeking = false;
    this.error = null;
    this.heardPending = 0;
    this.s = { time: 0, duration: NaN, wall: Date.now() };
  }

  stopNative() {
    this.stopPoll();
    if (this.loaded) quiet(this.P.stop());
    this.loaded = "";
    this.advancedTo = "";
    this._paused = true;
    this.reset();
  }

  take(e) {
    if (e?.heard > 0) this.heardPending += e.heard;
    this.s = { time: Number(e?.time) || 0, duration: Number(e?.duration) || NaN, wall: Number(e?.at) || Date.now() };
    if (e?.rate > 0) this._rate = e.rate;
  }

  startPoll() {
    if (this.poll) return;
    this.poll = setInterval(() => {
      this.P.getState()
        .then((st) => {
          if (this.isWeb || !st || st.src !== this.loaded) {
            if (st?.heard > 0 && !this.isWeb) this.heardPending += st.heard;
            return;
          }
          this.take(st);
          if (st.ready && this._ready < 1) this._ready = 1;
          this.fire("timeupdate");
        })
        .catch(noop);
    }, POLL_MS);
  }

  stopPoll() {
    clearInterval(this.poll);
    this.poll = null;
  }

  onNative(e) {
    if (!e || this.isWeb) return;
    const type = e.type;
    // Moved on to the next episode by itself: the ended event still describes the one that finished.
    if (type === "ended") {
      if (e.src !== this.loaded) return;
      this.take(e);
      if (e.next) {
        this.loaded = e.next;
        this.advancedTo = e.next;
        this._ready = 0;
      } else {
        this._paused = true;
        this.stopPoll();
      }
      this.fire("timeupdate");
      this.fire("ended");
      return;
    }
    if (type === "remote") return this.fire("remotetrack", e.action);
    if (e.src !== this.loaded) {
      // About an episode we've moved off: only keep the seconds heard.
      if (e.heard > 0) this.heardPending += e.heard;
      return;
    }
    this.take(e);
    switch (type) {
      case "loadedmetadata":
        this._ready = Math.max(this._ready, 1);
        this.fire("durationchange");
        this.fire("loadedmetadata");
        break;
      case "play":
        if (this._paused) {
          this._paused = false;
          this.fire("play");
        }
        this.startPoll();
        break;
      case "playing":
        this._ready = 4;
        if (this._paused) {
          this._paused = false;
          this.fire("play");
        }
        this.startPoll();
        this.fire("playing");
        break;
      case "pause":
        this.stopPoll();
        if (!this._paused) {
          this._paused = true;
          this.fire("pause");
        }
        break;
      case "seeked":
        this._seeking = false;
        this.fire("seeked");
        this.fire("timeupdate");
        break;
      case "error":
        this.error = { code: 4, message: e.message || "" };
        this.fire("error");
        break;
    }
  }
}
