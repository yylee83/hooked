"use client";
// The rolling wheel in "In [the news] explained" on Search (Erin, 2026-12-04, picked from three mockups: like the
// wheels phones use for dates). Flick it up or down, or tap a word; arrow keys work too. One word shows in the middle,
// its neighbours faded above and below.
import { useEffect, useRef } from "react";
import { haptic } from "@/lib/haptics";

const ROW = 30; // px per word; the wheel shows three rows

/** options: [{ key, word }]; value: the chosen key; onChange(key). */
export default function CategoryWheel({ options, value, onChange }) {
  const box = useRef(null);
  const settle = useRef(null);
  const index = Math.max(0, options.findIndex((o) => o.key === value));

  // Start on the chosen word, without animating; and stay on it when more categories arrive (/api/explained), since
  // new words above it move it down. Other changes come from the wheel itself.
  const words = options.map((o) => o.key).join(",");
  useEffect(() => {
    if (box.current) box.current.scrollTop = index * ROW;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [words]);

  const go = (i) => box.current?.scrollTo({ top: Math.min(options.length - 1, Math.max(0, i)) * ROW, behavior: "smooth" });

  // When the wheel stops, the word in the middle is the choice.
  const onScroll = () => {
    clearTimeout(settle.current);
    settle.current = setTimeout(() => {
      const el = box.current;
      if (!el) return;
      const i = Math.min(options.length - 1, Math.max(0, Math.round(el.scrollTop / ROW)));
      if (options[i].key !== value) {
        haptic();
        onChange(options[i].key);
      }
    }, 90);
  };
  useEffect(() => () => clearTimeout(settle.current), []);

  const onKeyDown = (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      go(index + (e.key === "ArrowDown" ? 1 : -1));
    }
  };

  return (
    <span className="news-x__wheel-box">
      <span
        ref={box}
        className="news-x__wheel"
        role="listbox"
        aria-label="Category"
        aria-activedescendant={`news-cat-${options[index].key}`}
        tabIndex={0}
        onScroll={onScroll}
        onKeyDown={onKeyDown}
      >
        <span className="news-x__wheel-pad" aria-hidden="true" />
        {options.map((o, i) => (
          <span
            key={o.key}
            id={`news-cat-${o.key}`}
            role="option"
            aria-selected={i === index}
            className={`news-x__wheel-opt ${i === index ? "is-on" : ""}`}
            onClick={() => go(i)}
          >
            {o.word}
          </span>
        ))}
        <span className="news-x__wheel-pad" aria-hidden="true" />
      </span>
    </span>
  );
}
