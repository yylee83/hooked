"use client";
// Share an episode: send it to friends inside the app, or anywhere else with a link
// that opens a no-login page with your review on it.
import { useEffect, useState } from "react";
import Link from "next/link";
import Art from "./Art";
import Stars from "./Stars";
import { findLog, sendList, sendRecommendation, useStore } from "@/lib/store";
import { site } from "@/lib/site";
import { recordShare } from "@/lib/history";
import { briefPreviewPath, episodePreviewPath, reviewSharePath, warmPreview } from "@/lib/og-paths";
import { isDeletedHandle } from "@/lib/deleted-person";

export function starText(rating) {
  if (!rating) return "";
  return "★".repeat(Math.floor(rating)) + (rating % 1 ? "½" : "");
}

export function shareText(ep, review) {
  let text = `I thought you would enjoy this podcast: "${ep.title}"${ep.feedTitle ? ` from ${ep.feedTitle}` : ""}.`;
  if (review) {
    const take = [starText(review.rating), review.hook ? `"${review.hook}"` : ""].filter(Boolean).join(" ");
    if (take) text += ` My take: ${take}`;
  }
  return text;
}

function ShareIcon({ size = 18 }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 3v12M7 8l5-5 5 5" />
      <path d="M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6" />
    </svg>
  );
}

export function ShareButton({ episode, compact = false, label = "Share" }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        className={compact ? "share-icon" : "btn btn--sm"}
        onClick={() => setOpen(true)}
        aria-label={compact ? `Share ${episode.title}` : undefined}
        title={compact ? "Share" : undefined}
      >
        <ShareIcon size={compact ? 18 : 15} />
        {!compact && label}
      </button>
      {open && <ShareSheet episode={episode} onClose={() => setOpen(false)} />}
    </>
  );
}

export function ShareSheet({ episode, onClose }) {
  const state = useStore();
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);

  const mine = findLog(state, episode);
  const review = mine ? { rating: mine.rating, hook: mine.hook } : null;
  const handle = state?.profile?.handle;
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  // Our short address when we know it; otherwise the Podcast Index number, which redirects to it.
  // With a review, `v` changes whenever the review does, so Messages treats it as a new link and shows the new preview
  // instead of one it saved earlier (the page itself ignores it).
  const url = `${origin}${reviewSharePath(episode, handle, review, handle)}`;
  const text = shareText(episode, review);
  const full = `${text}\n${url}`;
  const enc = encodeURIComponent;

  // Each way of sharing outside Hooked is saved for the team and counts in trending (lib/history.js, recordShare).
  const withReview = !!(review && (review.rating > 0 || review.hook));
  const noteShare = (method) => recordShare({ ep: episode, method, withReview });

  async function nativeShare() {
    try {
      await navigator.share({ title: `${episode.title} · ${site.name}`, text, url });
      noteShare("share_menu"); // only once the share went through (closing the menu throws)
    } catch {}
  }

  // "Copy link" copies just the address. Share…, Messages, Email and the rest send the message with it.
  async function copy() {
    try {
      await navigator.clipboard.writeText(copyAll ? full : url);
      setCopied(true);
      noteShare("copy");
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("Couldn't copy. Press and hold the link to copy it.");
    }
  }

  // Get the link's preview picture drawn now, so it's ready when Messages (or anything else) asks for it. A phone
  // gives up after a few seconds and shows only a small icon.
  useEffect(() => {
    if (episode.ref) warmPreview(episodePreviewPath(episode.ref, handle, review));
  }, [episode.ref, handle, review?.rating, review?.hook]); // eslint-disable-line react-hooks/exhaustive-deps

  const canNative = typeof navigator !== "undefined" && !!navigator.share;

  return (
    <div className="plus-sheet share-sheet" role="dialog" aria-modal="true" aria-label="Share" onClick={onClose}>
      <div className="plus-sheet__panel" onClick={(e) => e.stopPropagation()}>
        <div className="row center" style={{ justifyContent: "space-between" }}>
          <p className="display plus-sheet__title" style={{ margin: 0 }}>Share it</p>
          <button className="mini__close" onClick={onClose} aria-label="Close">
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
            </svg>
          </button>
        </div>

        <div className="share-ep">
          <Art src={episode.image} title={episode.feedTitle || ""} size={64} radius={12} />
          <div className="min0">
            <p className="title-sm">{episode.title}</p>
            <p className="muted small">{episode.feedTitle}</p>
            {review && (review.rating > 0 || review.hook) && (
              <p className="small row gap-xs center wrap" style={{ marginTop: 4 }}>
                <span className="mono" style={{ fontSize: 11 }}>Your take:</span>
                {review.rating > 0 && <Stars value={review.rating} size={14} />}
                {review.hook && <span className="share-hook">“{review.hook}”</span>}
              </p>
            )}
          </div>
        </div>

        <SendInHooked
          what="episodes"
          onClose={onClose}
          onSend={(ids, note) => sendRecommendation(ids, episode, { note, review })}
        />

        <section className="share-section">
          <p className="label" style={{ margin: "0 0 4px" }}>Share anywhere</p>
          <p className="muted small" style={{ marginBottom: 12 }}>
            Opens a page where anyone can listen{review ? " and see your review" : ""}. No sign-up needed.
          </p>
          <div className="share-grid">
            {canNative && (
              <button className="share-opt share-opt--main" onClick={nativeShare}>
                Share…
              </button>
            )}
            <button className="share-opt" onClick={copy}>
              {copied ? "Copied ✓" : copyAll ? "Copy invite" : "Copy link"}
            </button>
            <a className="share-opt" href={`sms:?&body=${enc(full)}`} onClick={() => noteShare("messages")}>
              Messages
            </a>
            <a className="share-opt" href={`mailto:?subject=${enc(`A podcast for you: ${episode.title}`)}&body=${enc(full)}`} onClick={() => noteShare("email")}>
              Email
            </a>
            <a className="share-opt" href={`https://wa.me/?text=${enc(full)}`} target="_blank" rel="noopener noreferrer" onClick={() => noteShare("whatsapp")}>
              WhatsApp
            </a>
            <a className="share-opt" href={`https://twitter.com/intent/tweet?text=${enc(text)}&url=${enc(url)}`} target="_blank" rel="noopener noreferrer" onClick={() => noteShare("x")}>
              X
            </a>
          </div>
          <p className="share-preview">{full}</p>
          {error && <p className="nudge small">{error}</p>}
        </section>
      </div>
    </div>
  );
}

// "Send in Hooked": a "To:" box like Messages. Type a name to find people you follow (a few show when you tap in);
// picked people sit in the box as small pills with ×. Then a note and Send. Used for episodes and lists.
// `onSend(ids, note)` saves it. (YY, 2026-11-29: a pill for everyone you follow got overwhelming.)
function SendInHooked({ what, onSend, onClose }) {
  const state = useStore();
  const [picked, setPicked] = useState([]);
  const [query, setQuery] = useState("");
  const [focused, setFocused] = useState(false);
  const [note, setNote] = useState("");
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState("");
  const [error, setError] = useState("");

  const following = state?.following || [];
  const people = picked.map((id) => following.find((f) => f.id === id)).filter(Boolean);
  const q = query.trim().replace(/^@/, "").toLowerCase();
  const matches = following
    .filter((f) => !picked.includes(f.id))
    .filter((f) => !q || f.handle.toLowerCase().includes(q) || (f.display_name || "").toLowerCase().includes(q))
    .sort((x, y) => (q ? Number(!x.handle.toLowerCase().startsWith(q)) - Number(!y.handle.toLowerCase().startsWith(q)) : 0))
    .slice(0, q ? 6 : 4);
  const showList = (focused || q) && matches.length > 0;

  function add(f) {
    setPicked([...picked, f.id]);
    setQuery("");
    setSent("");
  }

  async function send() {
    setSending(true);
    setError("");
    try {
      await onSend(people.map((f) => f.id), note);
      setSent(`Sent to ${people.map((f) => `@${f.handle}`).join(", ")}.`);
      setPicked([]);
      setNote("");
    } catch (e) {
      setError(e.message);
    } finally {
      setSending(false);
    }
  }

  return (
    <section className="share-section">
      <p className="label" style={{ margin: "0 0 10px" }}>Send in {site.name}</p>
      {!state?.user ? (
        <p className="muted small">
          <Link href="/login" className="u-link" onClick={onClose}>
            Sign in
          </Link>{" "}
          to send to friends here.
        </p>
      ) : !following.length ? (
        <p className="muted small">
          Follow friends to send them {what}.{" "}
          <Link href="/people" className="u-link" onClick={onClose}>
            Find friends
          </Link>
        </p>
      ) : (
        <>
          <label className="send-to">
            <span className="send-to__label">To:</span>
            {people.map((f) => (
              <span key={f.id} className="send-to__pill">
                @{f.handle}
                <button type="button" aria-label={`Remove @${f.handle}`} onClick={() => setPicked(picked.filter((x) => x !== f.id))}>
                  ×
                </button>
              </span>
            ))}
            <input
              className="send-to__input"
              placeholder={people.length ? "" : "Type a name"}
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onFocus={() => setFocused(true)}
              onBlur={() => setFocused(false)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && matches[0]) {
                  e.preventDefault();
                  add(matches[0]);
                } else if (e.key === "Backspace" && !query && picked.length) {
                  setPicked(picked.slice(0, -1));
                }
              }}
            />
          </label>
          {showList && (
            <ul className="send-to__list">
              {matches.map((f) => (
                <li key={f.id}>
                  {/* onMouseDown keeps the box focused, so you can pick several in a row */}
                  <button type="button" className="send-to__row" onMouseDown={(e) => e.preventDefault()} onClick={() => add(f)}>
                    <b>@{f.handle}</b>
                    {f.display_name && <span className="muted"> {f.display_name}</span>}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {focused && q && !matches.length && <p className="muted small" style={{ marginTop: 8 }}>No one you follow matches “{query.trim()}”.</p>}
          {people.length > 0 && (
            <>
              <input className="input" style={{ marginTop: 12 }} placeholder="Add a note (optional)" spellCheck autoCorrect="on" autoCapitalize="sentences" maxLength={280} value={note} onChange={(e) => setNote(e.target.value)} />
              <button className="btn btn--cobalt btn--shadow-sm" style={{ marginTop: 12 }} onClick={send} disabled={sending}>
                {sending ? "Sending…" : `Send to ${people.length}`}
              </button>
            </>
          )}
          {sent && <p className="share-ok">{sent}</p>}
          {error && <p className="nudge small">{error}</p>}
        </>
      )}
    </section>
  );
}

// Share a brief (a list). Signed in, a sheet opens: "Send in Hooked" to people you follow (YY, 2026-11-29), then
// "Share anywhere" (the phone's own share menu, Copy link, Messages, Email). Signed out, the phone's share menu opens
// straight away; where there isn't one (most computers), a small sheet with Copy link and a few apps.
// The link opens the brief for anyone, signed in or not.
export function BriefShareButton({ title, path, count, briefId }) {
  const state = useStore();
  const [open, setOpen] = useState(false);
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const url = `${origin}${path}`;
  const text = `A podcast list for you: "${title}"${count ? `, ${count} ${count === 1 ? "episode" : "episodes"}` : ""}.`;
  const signedIn = !!state?.user;

  // The phone's share menu opens straight away, so get the preview picture ready while the page is open: a phone gives
  // up on a slow one after a few seconds and shows only a small icon.
  useEffect(() => {
    const key = path.split("?")[0].split("/").filter(Boolean).pop();
    const t = setTimeout(() => warmPreview(briefPreviewPath(key)), 2000);
    return () => clearTimeout(t);
  }, [path]);

  async function nativeShare() {
    try {
      await navigator.share({ title: `${title} · ${site.name}`, text, url });
      recordShare({ briefId, method: "share_menu" });
      return true;
    } catch (e) {
      return e?.name === "AbortError"; // they closed the menu
    }
  }

  async function share() {
    if (!signedIn && typeof navigator !== "undefined" && navigator.share && (await nativeShare())) return;
    setOpen(true);
  }

  return (
    <>
      <button type="button" className="btn btn--sm brief-share" onClick={share}>
        <ShareIcon size={15} />
        Share
      </button>
      {open && (
        <LinkSheet
          title="Share this list"
          url={url}
          text={text}
          subject={`A podcast list for you: ${title}`}
          onShare={(method) => recordShare({ briefId, method })}
          onNative={signedIn ? nativeShare : null}
          onClose={() => setOpen(false)}
        >
          {signedIn && <SendInHooked what="lists" onClose={() => setOpen(false)} onSend={(ids, note) => sendList(ids, briefId, { note })} />}
        </LinkSheet>
      )}
    </>
  );
}

// Share a whole show page (YY, 2026-12-03). The phone's share menu opens straight away; where there isn't one (most
// computers), a small sheet with Copy link, Messages, Email and WhatsApp. The preview picture is the show's cover (the
// show page's own metadata). Not counted in share_events yet: that only knows episodes and lists.
export function ShowShareButton({ title, path }) {
  const [open, setOpen] = useState(false);
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const url = `${origin}${path}`;
  const text = `A podcast for you: ${title}.`;

  async function share() {
    if (typeof navigator !== "undefined" && navigator.share) {
      try {
        await navigator.share({ title: `${title} · ${site.name}`, text, url });
        return;
      } catch (e) {
        if (e?.name === "AbortError") return; // they closed the menu
      }
    }
    setOpen(true);
  }

  return (
    <>
      <button type="button" className="btn btn--sm show-share" onClick={share}>
        <ShareIcon size={15} />
        Share
      </button>
      {open && (
        <LinkSheet
          title="Share this show"
          url={url}
          text={text}
          subject={`A podcast for you: ${title}`}
          note="Anyone with the link can open it and listen. No sign-up needed."
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

// A small share icon on a review, next to its thumbs and Reply (YY, 2026-12-02: share someone's review, like a Reddit
// comment). Your own review opens the usual Share sheet. Someone else's gets a link that opens the episode page on
// their review, highlighted, and whose preview picture is the review itself. `episode` needs ref (or id) and title.
export function ReviewShareButton({ episode, author, review }) {
  const state = useStore();
  const [open, setOpen] = useState(false);
  if (!author || isDeletedHandle(author) || !episode?.title) return null;
  const me = state?.profile?.handle;
  const own = !!me && me === author;
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const url = `${origin}${reviewSharePath(episode, author, review, me)}`;
  const text = `@${author} on "${episode.title}"${review?.hook ? `: “${review.hook}”` : ""}`;
  const noteShare = (method) => recordShare({ ep: episode, method, withReview: true });

  function show() {
    // Get the preview picture drawn while the sheet is open, so it's ready when Messages asks for it.
    if (!own && episode.ref) warmPreview(episodePreviewPath(episode.ref, author, review, false));
    setOpen(true);
  }

  async function nativeShare() {
    try {
      await navigator.share({ title: `@${author} on ${episode.title} · ${site.name}`, text, url });
      noteShare("share_menu");
    } catch {}
  }

  return (
    <>
      <button type="button" className="react-i thread__share" onClick={show} aria-label="Share this review" title="Share this review">
        <ShareIcon size={17} />
      </button>
      {open &&
        (own ? (
          <ShareSheet episode={episode} onClose={() => setOpen(false)} />
        ) : (
          <LinkSheet
            title="Share this review"
            url={url}
            text={text}
            subject={`@${author} on ${episode.title}`}
            note="The link opens this review. Anyone can read it and listen, no sign-up needed."
            onShare={noteShare}
            onNative={nativeShare}
            onClose={() => setOpen(false)}
          />
        ))}
    </>
  );
}

// Copy link, Messages, Email and WhatsApp for a link. With `children` (e.g. "Send in Hooked"), they go first and the
// link options sit under "Share anywhere". With `onNative`, the phone's own share menu leads ("Share…").
// copyAll: "Copy link" copies the message with the link (invites, so the "Come join me…" words come along).
export function LinkSheet({ title, url, text, subject, note = "Anyone with the link can open it and listen. No sign-up needed.", onShare = () => {}, onNative = null, copyAll = false, onClose, children }) {
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");
  const full = `${text}\n${url}`;
  const enc = encodeURIComponent;
  const native = !!onNative && typeof navigator !== "undefined" && !!navigator.share;

  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(copyAll ? full : url);
      setCopied(true);
      onShare("copy");
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("Couldn't copy. Press and hold the link to copy it.");
    }
  }

  return (
    <div className="plus-sheet share-sheet" role="dialog" aria-modal="true" aria-label={title} onClick={onClose}>
      <div className="plus-sheet__panel" onClick={(e) => e.stopPropagation()}>
        <div className="row center" style={{ justifyContent: "space-between" }}>
          <p className="display plus-sheet__title" style={{ margin: 0 }}>{title}</p>
          <button className="mini__close" onClick={onClose} aria-label="Close">
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
            </svg>
          </button>
        </div>
        {children}
        <div className={children ? "share-section" : undefined}>
          {children && <p className="label" style={{ margin: "0 0 4px" }}>Share anywhere</p>}
          <p className="muted small" style={children ? { marginBottom: 12 } : undefined}>{note}</p>
          <div className="share-grid">
            {native && (
              <button className="share-opt share-opt--main" onClick={onNative}>
                Share…
              </button>
            )}
            <button className={`share-opt ${native ? "" : "share-opt--main"}`} onClick={copy}>
              {copied ? "Copied ✓" : copyAll ? "Copy invite" : "Copy link"}
            </button>
            <a className="share-opt" href={`sms:?&body=${enc(full)}`} onClick={() => onShare("messages")}>
              Messages
            </a>
            <a className="share-opt" href={`mailto:?subject=${enc(subject)}&body=${enc(full)}`} onClick={() => onShare("email")}>
              Email
            </a>
            {!native && (
              <a className="share-opt" href={`https://wa.me/?text=${enc(full)}`} target="_blank" rel="noopener noreferrer" onClick={() => onShare("whatsapp")}>
                WhatsApp
              </a>
            )}
          </div>
          <p className="share-preview">{full}</p>
          {error && <p className="nudge small">{error}</p>}
        </div>
      </div>
    </div>
  );
}
