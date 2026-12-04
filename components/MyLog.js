"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import FinishedNotLogged from "./FinishedNotLogged";
import KeepListening from "./KeepListening";
import { DownloadCount, DownloadsList } from "./Downloads";
import HistoryNote from "./HistoryNote";
import Art from "./Art";
import HookedShows from "./HookedShows";
import HookedOrder from "./HookedOrder";
import { listenedHours, useMyListening } from "@/lib/my-listening";
import PasswordForm from "./PasswordForm";
import { NotificationBell } from "./Notifications";
import { OPEN_SETTINGS } from "./AccountMenu";
import { supabase as sb } from "@/lib/supabase/client";
import { useEffect, useState } from "react";
import { hookedShows, initialsOf, saveProfile, setAutolog, signOut, useStore } from "@/lib/store";
import { autologOn } from "@/lib/autolog-rule";
import { Diary, UpNextView } from "./LogViews";
import UpNextCard from "./UpNextCard";
import { myBriefs } from "@/lib/briefs-client";
import { minutes, plural, starStats } from "@/lib/format";
import { showHref } from "@/lib/addresses";

// Settings (the gear on My log, or Settings in the account menu): a white card of on/off rows, each saved to your
// profile straight away (Erin, 2026-12-02, from the mockup). Every row's text is the same size; a note under one is
// small and grey.
function SettingSwitch({ id, label, note, on, onFlip, busy }) {
  return (
    <div className="settings-card__row">
      <div className="settings-card__text">
        <label htmlFor={id} className="settings-card__label">{label}</label>
        {note && <p className="settings-card__note">{note}</p>}
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={on}
        className={`settings-switch ${on ? "is-on" : ""}`}
        onClick={onFlip}
        disabled={busy}
      >
        <span className="settings-switch__knob" aria-hidden="true" />
      </button>
    </div>
  );
}

// Autolog (Erin, 2026-12-02): log episodes for you near the end, then ask how they were. On unless turned off.
function AutologToggle({ state }) {
  const on = autologOn(state.profile);
  const [busy, setBusy] = useState(false);
  async function flip() {
    setBusy(true);
    await setAutolog(!on).catch(() => {});
    setBusy(false);
  }
  return (
    <SettingSwitch
      id="setting-autolog"
      label="Log episodes automatically when I finish them"
      note="With 3 minutes left (or the last 10% of a short episode) of one you've mostly listened to, Hooked logs it for you, then asks how it was. It shows on your profile and in friends' feeds like any log."
      on={on}
      onFlip={flip}
      busy={busy}
    />
  );
}

// An on/off column on your profile (email_notify, email_digest): on unless turned off; taken back if the save fails.
function ProfileSwitch({ state, column, id, label }) {
  const [on, setOn] = useState(state.profile?.[column] !== false);
  const [busy, setBusy] = useState(false);
  async function flip() {
    setBusy(true);
    const next = !on;
    setOn(next);
    const { error } = await sb().from("profiles").update({ [column]: next }).eq("id", state.user.id);
    if (error) setOn(!next);
    setBusy(false);
  }
  return <SettingSwitch id={id} label={label} on={on} onFlip={flip} busy={busy} />;
}

// Notification emails (lib/notify-email.js): follows, replies, sends, thumbs up and + on your reviews.
const NotifyEmailToggle = ({ state }) => (
  <ProfileSwitch state={state} column="email_notify" id="setting-notify" label="Email me when someone follows me, replies or sends me an episode" />
);

// Weekly email: a Sunday roundup of what friends logged and sent you.
const DigestToggle = ({ state }) => (
  <ProfileSwitch state={state} column="email_digest" id="setting-digest" label="Weekly email: what friends logged and sent you" />
);

// Log out, at the bottom of settings (the gear on My log). YY, 2026-11-21: there was no clear way to log out.
function LogOutButton() {
  const [busy, setBusy] = useState(false);
  return (
    <div className="me-logout">
      <button type="button" className="btn btn--sm" disabled={busy} onClick={() => (setBusy(true), signOut().finally(() => setBusy(false)))}>
        {busy ? "Logging out…" : "Log out"}
      </button>
      <p className="muted small legal-links">
        <Link href="/privacy">Privacy policy</Link> · <Link href="/terms">Terms</Link>
      </p>
    </div>
  );
}

// Delete account, under Log out (Apple requires it in any app with accounts). Asks once, with the handle typed in, so
// it can't happen by a slip. Reviews, replies and lists stay up under "[deleted]" unless the box is ticked (YY,
// 2026-12-01, Reddit style). The server does the deleting (app/api/account/delete/route.js).
function DeleteAccount({ state }) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [deletePosts, setDeletePosts] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const router = useRouter();
  const handle = state.profile?.handle || "";
  const ready = typed.trim().replace(/^@/, "").toLowerCase() === handle.toLowerCase();

  async function remove() {
    setBusy(true);
    setError("");
    try {
      const { data } = await sb().auth.getSession();
      const token = data?.session?.access_token;
      const res = await fetch("/api/account/delete", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ deletePosts }),
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok || !out.deleted) throw new Error(out.error || "Couldn't delete your account just now. Try again.");
      await signOut({ local: true });
      router.replace("/");
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <button type="button" className="link-btn small account-delete__open" onClick={() => setOpen(true)}>
        Delete account
      </button>
    );
  }
  return (
    <div className="account-delete">
      <p className="account-delete__title">Delete your account?</p>
      <p className="muted small">
        This removes your profile, name, email, follows, Up next and listening history for good. It can&rsquo;t be undone.
        Your reviews, replies and lists stay up as by &ldquo;[deleted]&rdquo;, so conversations still make sense.
      </p>
      <label className="digest account-delete__posts">
        <input type="checkbox" checked={deletePosts} onChange={(e) => setDeletePosts(e.target.checked)} disabled={busy} />
        <span>Also delete my reviews, replies and lists</span>
      </label>
      <label className="small account-delete__label" htmlFor="account-delete-handle">
        Type your handle, @{handle}, to confirm
      </label>
      <input
        id="account-delete-handle"
        className="input"
        value={typed}
        onChange={(e) => setTyped(e.target.value)}
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        disabled={busy}
      />
      {error && <p className="small account-delete__error">{error}</p>}
      <div className="row gap center" style={{ marginTop: 12 }}>
        <button type="button" className="btn btn--sm btn--ink" disabled={!ready || busy} onClick={remove}>
          {busy ? "Deleting…" : "Delete my account"}
        </button>
        <button type="button" className="link-btn small" disabled={busy} onClick={() => (setOpen(false), setTyped(""), setError(""))}>
          Cancel
        </button>
      </div>
    </div>
  );
}

// Sign-in prompt, first-time handle setup, or profile controls.
function ProfilePanel({ state }) {
  const [editing, setEditing] = useState(false);
  const [handle, setHandle] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [pwOpen, setPwOpen] = useState(false);
  const [pwSaved, setPwSaved] = useState(false);
  const router = useRouter();

  if (!state.accounts) return null;

  if (!state.user) {
    return (
      <div className="card profile-cta">
        <p className="display h-md" style={{ margin: 0 }}>Make it yours.</p>
        <p style={{ margin: "8px 0 16px" }}>
          Make a profile to log, share and discover your favorite shows.
        </p>
        <Link href="/login?mode=signup&next=/me" className="btn btn--cobalt btn--shadow-sm">
          Make a profile
        </Link>
        <Link href="/login?next=/me" className="link-btn small" style={{ marginLeft: 14 }}>
          or sign in
        </Link>
      </div>
    );
  }

  const needsHandle = !state.profile?.handle;
  if (!needsHandle && !editing) {
    return (
      <>
      <div className="row gap center wrap" style={{ marginTop: 14 }}>
        <button
          className="btn btn--sm"
          onClick={() => {
            setHandle(state.profile.handle || "");
            setName(state.profile.display_name || "");
            setEditing(true);
          }}
        >
          Edit profile
        </button>
        <Link href={`/u/${state.profile.handle}`} className="btn btn--sm">
          View public profile
        </Link>
        <Link href="/people" className="btn btn--sm">
          Find friends
        </Link>
        <button className="btn btn--sm" onClick={() => (setPwOpen(!pwOpen), setPwSaved(false))} aria-expanded={pwOpen}>
          {pwSaved ? "Password saved ✓" : "Set password"}
        </button>
      </div>
      <section className="settings-card" aria-label="Settings">
        <p className="settings-card__title">Settings</p>
        <AutologToggle state={state} />
        <NotifyEmailToggle state={state} />
        <DigestToggle state={state} />
        <div className="settings-card__end">
          <LogOutButton />
          <DeleteAccount state={state} />
        </div>
      </section>
      <HistoryNote style={{ marginTop: 10 }} />
      {pwOpen && (
        <div className="card" style={{ marginTop: 16 }}>
          <p className="label" style={{ marginTop: 0 }}>Set a password</p>
          <p className="muted small" style={{ marginBottom: 10 }}>So you can sign in with your email and password, no link needed.</p>
          <PasswordForm onDone={() => (setPwOpen(false), setPwSaved(true))} />
        </div>
      )}
      </>
    );
  }

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await saveProfile({ handle, displayName: name });
      setEditing(false);
      // A brand-new account: next, follow a few people.
      if (needsHandle) router.push("/welcome/people");
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="card stack" onSubmit={submit} style={{ marginTop: 22 }}>
      <p className="display h-md" style={{ margin: 0 }}>{needsHandle ? "Pick your handle." : "Edit profile"}</p>
      {needsHandle && <p className="muted">It's how friends find you, like @maya.k.</p>}
      <input className="input" placeholder="handle" value={handle} onChange={(e) => setHandle(e.target.value)} autoCapitalize="none" required />
      <input className="input" placeholder="Your name (optional)" value={name} onChange={(e) => setName(e.target.value)} />
      {error && <p className="nudge">{error}</p>}
      <div className="row gap">
        <button className="btn btn--cobalt btn--shadow-sm" disabled={busy}>
          {busy ? "Saving…" : "Save"}
        </button>
        {!needsHandle && (
          <button type="button" className="btn" onClick={() => setEditing(false)}>
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}

// Briefs you've made: drafts first (they open in the builder), then published ones.
function MyBriefs({ userId }) {
  const [briefs, setBriefs] = useState(null);
  useEffect(() => {
    let live = true;
    myBriefs(userId).then(
      (data) => live && setBriefs(data),
      () => live && setBriefs([])
    );
    return () => {
      live = false;
    };
  }, [userId]);
  if (!briefs?.length) return null;
  return (
    <section>
      <h2 className="label">My lists</h2>
      <div className="row gap wrap">
        {briefs.map((b) => (
          <Link key={b.id} href={b.draft ? `/lists/b/${b.id}/edit` : `/lists/b/${b.id}`} className={`brief-chip tone-${b.color}`}>
            <span className="display">{b.title}</span>
            <span className="mono small">
              {b.draft ? "Draft · " : ""}
              {plural(b.items.length, "show")}{b.total_seconds ? ` · ${minutes(b.total_seconds)}` : ""}
            </span>
          </Link>
        ))}
      </div>
    </section>
  );
}

const TABS = [
  ["diary", "Episodes"], // was "Diary"; the address stays #diary so old links work
  ["shows", "Shows"], // back as a tab, after Episodes (YY, 2026-11-26); Wrapped is its own page, /me/wrapped
  ["upnext", "Up next"],
  ["downloads", "Downloads"], // its own tab so it's easy to find (YY, 2026-11-25); always last (YY, 2026-11-26)
];

function useTab() {
  const [tab, setTab] = useState("diary");
  useEffect(() => {
    const h = window.location.hash.slice(1);
    // Old links to the Wrapped tab
    if (h === "stats") return void window.location.replace("/me/wrapped");
    if (TABS.some(([k]) => k === h)) setTab(h);
  }, []);
  return [
    tab,
    (k) => {
      setTab(k);
      try {
        window.history.replaceState(null, "", `#${k}`);
      } catch {}
    },
  ];
}

// Wrapped, a slim one-line pill under the stats (YY 2026-11-26: small and discreet, but with some sparkle): a
// twinkling star on a slowly drifting tie-dye (no shine, YY 2026-11-26).
function WrappedTeaser() {
  return (
    <Link href="/me/wrapped" className="me-wrapped" aria-label="Your Wrapped: what do your listening habits say about you?">
      <span className="me-wrapped__spark" aria-hidden="true">✦</span>
      <span className="me-wrapped__title">What do your listening habits say about you?</span>
      <span className="me-wrapped__go" aria-hidden="true">→</span>
    </Link>
  );
}

export default function MyLog() {
  const state = useStore();
  const [tab, setTab] = useTab();
  const [settings, setSettings] = useState(false);
  // The account menu's Settings (components/AccountMenu.js) opens the gear panel: /me?settings=1 from another page,
  // or an event when you're already here.
  useEffect(() => {
    const show = () => {
      setSettings(true);
      requestAnimationFrame(() => document.querySelector(".me-top")?.scrollIntoView({ behavior: "smooth", block: "start" }));
    };
    if (new URLSearchParams(window.location.search).get("settings") === "1") show();
    window.addEventListener(OPEN_SETTINGS, show);
    return () => window.removeEventListener(OPEN_SETTINGS, show);
  }, []);
  const listening = useMyListening(state?.user?.id || null);
  const [ordering, setOrdering] = useState(false); // Hooked on → Edit order (Erin, 2026-12-04)
  if (!state) return <div className="loading" aria-label="Loading" />;

  const shows = hookedShows(state);
  const logs = state.logs;
  const showCount = new Set(logs.map((l) => l.feedId || l.feedTitle)).size;
  const stars = starStats(logs);
  // Hours actually played in Hooked's player (YY, 2026-11-20), not the length of what you logged.
  const hours = listening?.seconds >= 360 ? listenedHours(listening.seconds) : 0;
  const queue = state.list.length;
  const needsSetup = !state.user || !state.profile?.handle;
  // From the "shows" count or "All your shows": open the Shows tab and bring it into view.
  const openShows = () => {
    setTab("shows");
    requestAnimationFrame(() => document.querySelector(".me-sections")?.scrollIntoView({ behavior: "smooth", block: "start" }));
  };

  return (
    <>
      {/* "My log" and its buttons share the top row, like the other pages' headers, so the buttons never sit on
          the title (YY, 2026-11-21). */}
      <div className="me-top">
        <h1 className="display me__title">My log</h1>
        <div className="me__bell">
          {state.user && state.profile?.handle && (
            <button className={`icon-btn ${settings ? "is-on" : ""}`} onClick={() => setSettings(!settings)} aria-label="Settings" aria-expanded={settings}>
              <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="12" cy="12" r="3" />
                <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
              </svg>
            </button>
          )}
          <NotificationBell />
        </div>
      </div>
      <header className="me">
        <div className="avatar avatar--lg" aria-hidden={!state.user}>
          {state.user ? (
            initialsOf(state.profile)
          ) : (
            <svg viewBox="0 0 24 24" width="44" height="44" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
              <circle cx="12" cy="8.5" r="4" />
              <path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7" />
            </svg>
          )}
        </div>
        <div className="min0">
          {state.profile?.handle && (
            <p className="me__handle">
              <Link href={`/u/${state.profile.handle}`}>@{state.profile.handle}</Link>
            </p>
          )}
          {state.user && (
            <p className="me__people small">
              <Link href="/people?tab=following"><b>{state.following?.length || 0}</b> following</Link>
              <span aria-hidden="true"> · </span>
              <Link href="/people?tab=followers"><b>{state.followerCount || 0}</b> {state.followerCount === 1 ? "follower" : "followers"}</Link>
            </p>
          )}
        </div>
      </header>

      {(logs.length > 0 || hours > 0) && (
        <div className="me-stats">
          <span><b>{logs.length}</b> episodes</span>
          <button type="button" onClick={openShows}><b>{showCount}</b> shows</button>
          {stars.count > 0 && <span><b>★ {stars.avg}</b> avg</span>}
          <span><b>{shows.length}</b> hooked</span>
          {hours > 0 && <span><b>{hours}</b> hrs listened</span>}
        </div>
      )}

      {/* Wrapped left the tabs for Shows (YY, 2026-11-26): a slim sparkly line near the top opens it. */}
      {(logs.length > 0 || hours > 0) && <WrappedTeaser />}

      {state.error && <div className="notice"><p>{state.error}</p></div>}
      {(needsSetup || settings) && <ProfilePanel state={state} />}
      {state.user && <MyBriefs userId={state.user.id} />}

      {shows.length > 0 && (
        <section>
          <h2 className="label">Hooked on</h2>
          {ordering ? (
            <HookedOrder shows={shows} onClose={() => setOrdering(false)} />
          ) : (
          <>
          <div className="hooked-on">
            {shows.slice(0, 4).map((s, i) => (
              <Link key={s.showRef || s.feedId} href={showHref(s.showRef, s.feedId)}>
                <Art src={s.image} title={s.title} size="100%" radius={18} className="art--fluid" />
              </Link>
            ))}
          </div>
          <p className="muted">
            {shows.slice(0, 4).map((s) => s.title).join(" · ")}
            <button type="button" className="link-btn small hooked-more" style={{ marginLeft: 8 }} onClick={openShows}>
              {shows.length > 4 ? `+${shows.length - 4} more` : "All your shows"}
            </button>
            {shows.length > 1 && state.user && (
              <button type="button" className="link-btn small hooked-more" style={{ marginLeft: 12 }} onClick={() => setOrdering(true)}>
                Edit order
              </button>
            )}
          </p>
          </>
          )}
        </section>
      )}

      {/* Your Up next queue (moved here from Home, YY 2026-11-20), where "Listening now" used to be: the player already
          has its own Log it button. */}
      {tab !== "upnext" && <UpNextCard onSeeAll={() => setTab("upnext")} />}

      {/* Sections, drawn like browser tabs sitting on a line, so they don't look like the filter pills inside them
          (YY, 2026-11-21). */}
      <div className="me-sections" role="tablist">
        {TABS.map(([k, label]) => (
          <button key={k} className={`me-sections__tab ${tab === k ? "is-on" : ""}`} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>
            {label}
            {k === "upnext" && queue > 0 && <span className="me-sections__n">{queue}</span>}
            {k === "downloads" && <DownloadCount />}
          </button>
        ))}
      </div>

      {tab === "diary" && <FinishedNotLogged />}

      {tab === "upnext" ? (
        <>
          {/* Your queue first, then "Keep listening" (episodes you started) under it (YY, 2026-12-04). */}
          <UpNextView state={state} />
          <KeepListening />
        </>
      ) : tab === "downloads" ? (
        <DownloadsList />
      ) : tab === "shows" ? (
        <HookedShows inTab />
      ) : logs.length === 0 ? (
        <section className="empty card" style={{ marginTop: 16 }}>
          <p className="display h-md">Nothing logged yet.</p>
          <p className="muted">Find an episode, hit play, then rate it and say what you thought.</p>
          <Link className="btn btn--cobalt btn--shadow-sm" href="/search">
            Find something
          </Link>
        </section>
      ) : (
        <Diary logs={logs} />
      )}
    </>
  );
}
