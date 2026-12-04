"use client";
// Your initials at the top of Home, Search and Lists open a small menu (Erin, 2026-12-02): your profile, Invite
// friends, Find people, Your Wrapped, Settings, Send feedback, Sign out. Signed out, the same spot shows "Sign in".
// Invite friends uses the same invite link as Find people's "Bring your friends" card (lib/invites.js).
import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { SignInButton } from "./Account";
import { LinkSheet } from "./Share";
import { initialsOf, signOut, useStore } from "@/lib/store";
import { inviteUrl, myInvite } from "@/lib/invites";
import { haptic } from "@/lib/haptics";

// My log listens for this, so Settings opens its gear panel when you're already on My log (components/MyLog.js).
export const OPEN_SETTINGS = "hooked:open-settings";
const FEEDBACK = "mailto:hello@hookedonpods.com?subject=Hooked%20feedback";

const Icon = ({ children }) => (
  <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
    {children}
  </svg>
);

// `holdSpace`: show a plain circle while your account loads (Home's header), so the row doesn't jump.
export default function AccountMenu({ holdSpace = false }) {
  const state = useStore();
  const path = usePathname();
  // The menu remembers the page it was opened on, so it's closed on any other page without an extra render.
  const [openOn, setOpenOn] = useState(null);
  const open = openOn !== null && openOn === path;
  const setOpen = (v) => setOpenOn(v ? path : null);
  const [inviting, setInviting] = useState(false);
  // The invite link (or why it couldn't be read), kept with whose it is, so another account never sees it.
  const [inv, setInv] = useState(null);
  const [leaving, setLeaving] = useState(false);
  const me = state?.user?.id;
  const invite = inv && inv.me === me ? inv.data : null;
  const inviteError = inv && inv.me === me ? inv.error : "";

  // Close on Escape.
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => e.key === "Escape" && setOpenOn(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);
  // Fetch the invite link when the menu opens, so Invite friends is ready to share.
  useEffect(() => {
    if (!open || !me || invite) return;
    let live = true;
    myInvite()
      .then((data) => live && setInv({ me, data, error: "" }))
      .catch((e) => live && setInv({ me, data: null, error: e.message }));
    return () => {
      live = false;
    };
  }, [open, me, invite]);

  if (!state) return holdSpace ? <span className="avatar acct-menu__btn" aria-hidden="true" /> : null;
  if (state.accounts && !state.user) return <SignInButton />;
  if (!state.user) return null;

  const handle = state.profile?.handle;
  const name = state.profile?.display_name || (handle ? `@${handle}` : "Your account");
  const close = () => setOpen(false);
  const url = invite ? inviteUrl(invite.code) : "";
  const text = `Come join me on Hooked on Pods, where we log and talk about podcasts${handle ? ` (I'm @${handle})` : ""}. Here's your invite:`;

  function openSettings() {
    close();
    if (path === "/me") window.dispatchEvent(new Event(OPEN_SETTINGS));
  }

  async function nativeShare() {
    try {
      await navigator.share({ title: "Join me on Hooked on Pods", text, url });
    } catch {}
  }

  async function leave() {
    setLeaving(true);
    try {
      await signOut();
    } finally {
      setLeaving(false);
      close();
    }
  }

  return (
    <div className="acct-menu">
      <button
        type="button"
        className={`avatar acct-menu__btn ${open ? "is-open" : ""}`}
        onClick={() => (haptic(), setOpen(!open))}
        aria-label="Account menu"
        aria-haspopup="true"
        aria-expanded={open}
      >
        {initialsOf(state.profile)}
      </button>

      {open && (
        <>
          <div className="acct-menu__backdrop" onClick={close} aria-hidden="true" />
          <nav className="acct-menu__panel" aria-label="Account">
            <Link href={handle ? `/u/${handle}` : "/me"} className="acct-menu__me" onClick={close}>
              <span className="avatar acct-menu__face" aria-hidden="true">{initialsOf(state.profile)}</span>
              <span className="acct-menu__who">
                <span className="acct-menu__name">{name}</span>
                <span className="acct-menu__sub">{handle ? `@${handle} · View profile` : "Finish setting up"}</span>
              </span>
            </Link>

            <button
              type="button"
              className="acct-menu__row acct-menu__row--invite"
              onClick={() => (close(), setInviting(true))}
              disabled={!invite && !inviteError}
            >
              <Icon>
                <path d="M4 12v8h16v-8" />
                <path d="M2 8h20v4H2z" />
                <path d="M12 8v12" />
                <path d="M12 8c-2-4-6-4-6-1.5S9 8 12 8c3 0 6-.5 6-1.5S14 4 12 8z" />
              </Icon>
              Invite friends
            </button>
            <Link href="/people" className="acct-menu__row" onClick={close}>
              <Icon>
                <circle cx="9" cy="8" r="4" />
                <path d="M2 21c0-4 3-6.5 7-6.5s7 2.5 7 6.5" />
                <path d="M19 8v6M16 11h6" />
              </Icon>
              Find people
            </Link>
            <Link href="/me/wrapped" className="acct-menu__row" onClick={close}>
              <Icon>
                <path d="M12 3l2.4 5.6L20 9.3l-4.3 3.9 1.2 5.8L12 16.1 7.1 19l1.2-5.8L4 9.3l5.6-.7z" />
              </Icon>
              Your Wrapped
            </Link>
            <Link href="/me?settings=1" className="acct-menu__row" onClick={openSettings}>
              <Icon>
                <circle cx="12" cy="12" r="3" />
                <path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1" />
              </Icon>
              Settings
            </Link>
            <a href={FEEDBACK} className="acct-menu__row" onClick={close}>
              <Icon>
                <path d="M4 5h16v11H9l-5 4z" />
              </Icon>
              Send feedback
            </a>

            <div className="acct-menu__rule" />
            <button type="button" className="acct-menu__row" onClick={leave} disabled={leaving}>
              <Icon>
                <path d="M14 4h5v16h-5" />
                <path d="M10 8l-4 4 4 4" />
                <path d="M6 12h10" />
              </Icon>
              {leaving ? "Signing out…" : "Sign out"}
            </button>
            <p className="acct-menu__fine">
              <Link href="/privacy" onClick={close}>Privacy</Link> · <Link href="/terms" onClick={close}>Terms</Link>
            </p>
          </nav>
        </>
      )}

      {inviting && (
        <LinkSheet
          title="Invite friends"
          url={url}
          text={text}
          subject="Join me on Hooked on Pods"
          copyAll
          note={
            inviteError
              ? `Couldn't get your invite link: ${inviteError}`
              : "Anyone with this link can make an account, and they'll follow you from the start. Make a new link anytime on Find people."
          }
          onNative={url ? nativeShare : null}
          onClose={() => setInviting(false)}
        />
      )}
    </div>
  );
}
