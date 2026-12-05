"use client";
import { useEffect, useState } from "react";
import Link, { useLinkStatus } from "next/link";
import { usePathname } from "next/navigation";
import PasteLink from "./PasteLink";
import { HOME_TAP } from "@/lib/home-refresh";
import { useStore } from "@/lib/store";
import { useUnread, badgeText } from "@/lib/unread";

// The tabs float in a frosted pill, each an icon over a small label, with the + beside the pill (Erin, 2026-12-05:
// "feel like a real app", like Apple Podcasts on iOS 26). Icons are outlines, filled in on the tab you're on.
const tabs = [
  { href: "/", label: "Home", icon: <path className="nav__fill" d="M3.5 10.2 12 3.5l8.5 6.7V19a1.5 1.5 0 0 1-1.5 1.5h-4v-6H9v6H5A1.5 1.5 0 0 1 3.5 19z" /> },
  { href: "/lists", label: "Lists", icon: <><rect className="nav__fill" x="4" y="8" width="16" height="12.5" rx="2.5" /><path d="M6.5 5h11M9 2.5h6" /></> },
  { href: "/search", label: "Search", icon: <><circle cx="10.5" cy="10.5" r="6.5" /><path d="M15.5 15.5 20.5 20.5" /></> },
  { href: "/me", label: "My log", icon: <><circle className="nav__fill" cx="12" cy="8" r="4" /><path className="nav__fill" d="M4.5 20.5c1.2-3.8 4-5.8 7.5-5.8s6.3 2 7.5 5.8z" /></> },
];

// A tab turns blue the moment it's tapped, even while a slower page (Search) is still loading, so a tap never
// looks ignored (YY, 2026-11-21: "sometimes hitting Search doesn't work").
function NavItem({ icon, badge, children }) {
  const { pending } = useLinkStatus();
  return (
    <span className={`nav__item ${pending ? "is-pending" : ""}`}>
      <span className="nav__icon">
        <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">{icon}</svg>
        {badge}
      </span>
      <span className="nav__label">{children}</span>
    </span>
  );
}

// The + button: write a review, or make a brief.
function PlusSheet({ onClose }) {
  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="plus-sheet" role="dialog" aria-modal="true" aria-label="Create" onClick={onClose}>
      <div className="plus-sheet__panel" onClick={(e) => e.stopPropagation()}>
        <p className="display plus-sheet__title">What are we making?</p>
        <Link href="/search/find?type=episodes" className="plus-option tone-cobalt" onClick={onClose}>
          <span className="display">Log a review</span>
          <span>Find an episode, rate it, say what you thought.</span>
        </Link>
        <PasteLink onDone={onClose} />
        <Link href="/lists/new" className="plus-option tone-bubblegum" onClick={onClose}>
          <span className="display">Make a list</span>
          <span>Name it, then add episodes from your favorite shows.</span>
        </Link>
        <button className="link-btn" style={{ marginTop: 6 }} onClick={onClose}>
          Never mind
        </button>
      </div>
    </div>
  );
}

// Keeps the bars pinned to the bottom (this nav, the mini player) at the bottom of what's actually on screen.
// On iPhone (seen on iOS 26, opened from the Home Screen), after the keyboard closes Safari can keep laying out
// the page as if it were still open, so bottom-pinned bars sit a keyboard's height up the screen. The browser's
// visual viewport says where the visible area really ends: --vv-shift moves the bars there (globals.css).
// While the keyboard is up, the nav steps aside (html.keyboard-open) instead of riding up on it.
const TEXT_INPUT = 'input:not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"]):not([type="range"]), textarea, select, [contenteditable="true"], [contenteditable=""]';

const STUCK = 150; // px: bigger than Safari's toolbars, smaller than any keyboard

function useBottomPinned() {
  useEffect(() => {
    const vv = window.visualViewport;
    const root = document.documentElement;
    const typing = () => !!document.activeElement?.matches?.(TEXT_INPUT);
    // A focused box isn't enough (Search focuses its own box, and iPhone doesn't open the keyboard for that): the
    // keyboard is up when the visible area has also shrunk by a keyboard's height.
    const keyboardUp = () => typing() && !!vv && window.innerHeight - (vv.offsetTop + vv.height) > STUCK;
    const update = () => {
      root.classList.toggle("keyboard-open", keyboardUp());
      if (!vv || Math.abs(vv.scale - 1) > 0.01) return root.style.removeProperty("--vv-shift"); // zoomed in: leave it
      // How far below the bars' spot the visible area really ends. Only a gap the size of a keyboard counts: the
      // address bar growing and shrinking while you scroll makes small, passing gaps the bars shouldn't chase.
      const shift = Math.round(vv.offsetTop + vv.height - window.innerHeight);
      if (shift > STUCK) root.style.setProperty("--vv-shift", `${shift}px`);
      else root.style.removeProperty("--vv-shift");
    };
    // After the keyboard closes iOS settles over a few hundred milliseconds: look again, and nudge it to lay out.
    const timers = [];
    const afterTyping = () => {
      update();
      for (const ms of [100, 400]) timers.push(setTimeout(() => (typing() ? null : (window.scrollTo(window.scrollX, window.scrollY), update())), ms));
    };
    update();
    vv?.addEventListener("resize", update);
    vv?.addEventListener("scroll", update);
    window.addEventListener("focusin", update);
    window.addEventListener("focusout", afterTyping);
    window.addEventListener("pageshow", update);
    return () => {
      timers.forEach(clearTimeout);
      vv?.removeEventListener("resize", update);
      vv?.removeEventListener("scroll", update);
      window.removeEventListener("focusin", update);
      window.removeEventListener("focusout", afterTyping);
      window.removeEventListener("pageshow", update);
    };
  }, []);
}

export default function BottomNav() {
  const path = usePathname() || "/";
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [path]);
  // New notifications show as a pink count on My log, so you see them from any page (the bell lives on Home and My log).
  const uid = useStore()?.user?.id;
  const { count: unread } = useUnread(uid, path);
  useBottomPinned();
  if (path.startsWith("/log/")) return null; // the Log it sheet is full-screen
  const active = (href) => (href === "/" ? path === "/" : path.startsWith(href));
  return (
    <>
      <nav className="nav" aria-label="Main">
        <div className="nav__inner">
          <div className="nav__pill">
            {tabs.map((t) => (
              <Link
                key={t.label}
                href={t.href}
                className={`nav__link ${active(t.href) ? "is-active" : ""}`}
                aria-current={active(t.href) ? "page" : undefined}
                // Home, tapped while on Home: back to the top and refresh, instead of a page change that does nothing.
                onClick={t.href === "/" && path === "/" ? (e) => (e.preventDefault(), window.dispatchEvent(new Event(HOME_TAP))) : undefined}
              >
                <NavItem
                  icon={t.icon}
                  badge={
                    t.href === "/me" && unread > 0 ? (
                      <span className="nav__badge" aria-label={`${unread} new notifications`}>
                        {badgeText(unread)}
                      </span>
                    ) : null
                  }
                >
                  {t.label}
                </NavItem>
              </Link>
            ))}
          </div>
          <button className={`nav__plus ${open ? "is-open" : ""}`} aria-label="Create" aria-expanded={open} onClick={() => setOpen(!open)}>
            <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
              <path d="M12 5v14M5 12h14" stroke="#fff" strokeWidth="2.8" strokeLinecap="round" />
            </svg>
          </button>
        </div>
      </nav>
      {open && <PlusSheet onClose={() => setOpen(false)} />}
    </>
  );
}
