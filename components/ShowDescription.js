"use client";

import { useLayoutEffect, useRef, useState } from "react";

// A show's description: four lines, then a small "More" that opens the rest (YY, 2026-11-29).
// "More" only appears when the four lines actually hide something.
export default function ShowDescription({ text }) {
  const [open, setOpen] = useState(false);
  const [cut, setCut] = useState(false);
  const ref = useRef(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || open) return;
    const check = () => {
      if (el.isConnected) setCut(el.scrollHeight > el.clientHeight + 1);
    };
    check();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(check) : null;
    ro?.observe(el);
    return () => ro?.disconnect();
  }, [text, open]);

  return (
    <div className="show-desc">
      <p ref={ref} className={`show__desc ${open ? "is-open" : ""}`}>
        {text}
      </p>
      {(cut || open) && (
        <button type="button" className="show-desc__more" onClick={() => setOpen(!open)} aria-expanded={open}>
          {open ? "Less" : "More"}
        </button>
      )}
    </div>
  );
}
