"use client";
// Search's typing box, with show-name suggestions as you type (YY, 2026-12-03). The suggestions come from
// /api/suggest: only shows whose name starts the way you're typing, or a small typo away from a well-known one.
// Tapping one opens the show; pressing Search still searches as before. Never focuses itself (#241: opening Search
// shouldn't pop the keyboard up).
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

const WAIT_MS = 120;
// Two letters or more, and not a pasted link.
const wantsSuggestions = (q) => q.length >= 2 && !/^https?:\/\//i.test(q);

export default function SearchBox({ defaultValue = "" }) {
  const [text, setText] = useState(defaultValue);
  const [shows, setShows] = useState([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const latest = useRef("");
  const typed = useRef(false);
  const box = useRef(null);

  // Pressing Search closes the list.
  useEffect(() => {
    const form = box.current?.form;
    if (!form) return;
    const close = () => setOpen(false);
    form.addEventListener("submit", close);
    return () => form.removeEventListener("submit", close);
  }, []);

  useEffect(() => {
    // Only after typing: not for the search already in the box when the page opens.
    if (!typed.current) return;
    const q = text.trim();
    latest.current = q;
    if (!wantsSuggestions(q)) return;
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      try {
        const res = await fetch(`/api/suggest?q=${encodeURIComponent(q)}`, { signal: ctrl.signal });
        const data = await res.json();
        if (latest.current === q) {
          setShows(data.shows || []);
          setActive(-1);
        }
      } catch {
        // a newer keystroke took over, or no signal: keep what's shown
      }
    }, WAIT_MS);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [text]);

  // The last answer stays up while the next one loads, so the list doesn't flicker as you type.
  const showing = open && shows.length > 0 && wantsSuggestions(text.trim());

  const onKeyDown = (e) => {
    if (!showing) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const n = shows.length;
      setActive((i) => (e.key === "ArrowDown" ? (i + 1) % n : (i - 1 + n) % n));
    } else if (e.key === "Enter" && active >= 0) {
      e.preventDefault();
      document.getElementById(`search-suggest-${active}`)?.click();
    } else if (e.key === "Escape") {
      // Closes the list only; a search box's own Escape would also empty it.
      e.preventDefault();
      setOpen(false);
    }
  };

  return (
    <div className="search-box">
      <input
        ref={box}
        className="input"
        type="search"
        name="q"
        value={text}
        onChange={(e) => {
          typed.current = true;
          setText(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={onKeyDown}
        placeholder="People, shows, topics"
        aria-label="Search podcasts"
        autoComplete="off"
        role="combobox"
        aria-expanded={showing}
        aria-controls="search-suggest"
        aria-autocomplete="list"
        aria-activedescendant={showing && active >= 0 ? `search-suggest-${active}` : undefined}
      />
      {showing && (
        // mousedown would blur the box (and close the list) before the tap lands.
        <ul id="search-suggest" className="search-suggest" role="listbox" aria-label="Shows" onMouseDown={(e) => e.preventDefault()}>
          {shows.map((s, i) => (
            <li key={s.href} role="option" aria-selected={i === active}>
              <Link
                id={`search-suggest-${i}`}
                href={s.href}
                prefetch={false}
                className={`search-suggest__row${i === active ? " is-active" : ""}`}
                onClick={() => setOpen(false)}
              >
                <span className="search-suggest__name">{s.name}</span>
                {s.author && <span className="search-suggest__by muted small">{s.author}</span>}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
