"use client";
// The category picker in "In [the news ▾], explained" on Search (Erin, 2026-12-05: the dropdown from the mockups, in
// place of the rolling wheel). Tap the blue words to open a short menu; tap a category to switch. Escape or a tap
// outside closes it; arrow keys move through the menu.
import { useEffect, useRef, useState } from "react";
import { haptic } from "@/lib/haptics";

/** options: [{ key, word }]; value: the chosen key; onChange(key). */
export default function CategoryMenu({ options, value, onChange }) {
  const [open, setOpen] = useState(false);
  const wrap = useRef(null);
  const button = useRef(null);
  const items = useRef([]);
  const chosen = options.find((o) => o.key === value) || options[0];

  // A tap outside, or Escape, closes it.
  useEffect(() => {
    if (!open) return;
    const away = (e) => !wrap.current?.contains(e.target) && setOpen(false);
    const esc = (e) => e.key === "Escape" && (setOpen(false), button.current?.focus());
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc);
    // The chosen one gets focus, so arrow keys start from it.
    items.current[options.indexOf(chosen)]?.focus();
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open, options, chosen]);

  const pick = (key) => {
    haptic();
    setOpen(false);
    if (key !== value) onChange(key);
    button.current?.focus();
  };

  const onMenuKey = (e, i) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const next = (i + (e.key === "ArrowDown" ? 1 : -1) + options.length) % options.length;
    items.current[next]?.focus();
  };

  return (
    <span className="news-x__menu-wrap" ref={wrap}>
      <button
        ref={button}
        type="button"
        className="news-x__menu-btn"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => (haptic(), setOpen(!open))}
      >
        {chosen.word}
        <svg viewBox="0 0 12 8" width="12" height="8" aria-hidden="true" className="news-x__menu-caret">
          <path d="M1 1.5 6 6.5 11 1.5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {open && (
        <span className="news-x__menu" role="listbox" aria-label="Category">
          {options.map((o, i) => (
            <button
              key={o.key}
              ref={(el) => (items.current[i] = el)}
              type="button"
              role="option"
              aria-selected={o.key === chosen.key}
              className={`news-x__menu-opt ${o.key === chosen.key ? "is-on" : ""}`}
              onClick={() => pick(o.key)}
              onKeyDown={(e) => onMenuKey(e, i)}
            >
              {o.word}
            </button>
          ))}
        </span>
      )}
    </span>
  );
}
