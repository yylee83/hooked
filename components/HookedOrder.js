"use client";
// My log → Hooked on → "Edit order" (Erin, 2026-12-04): drag your hooked shows into the order you want; the first 4 are
// the ones your profile (and My log) shows. Done saves (`reorderHookedShows`), Cancel leaves it as it was.
// Finger or mouse (pointer events); arrow keys move the focused tile too.
import { useRef, useState } from "react";
import Art from "./Art";
import { reorderHookedShows, showKey } from "@/lib/store";

const SHOWN = 4; // how many tiles the profile shows before "+N more"

const move = (list, from, to) => {
  const out = list.slice();
  const [x] = out.splice(from, 1);
  out.splice(to, 0, x);
  return out;
};

export default function HookedOrder({ shows, onClose }) {
  const [order, setOrder] = useState(shows);
  const [dragging, setDragging] = useState(null); // showKey of the tile in your finger
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const grid = useRef(null);

  const indexOf = (key) => order.findIndex((x) => showKey(x) === key);

  const onPointerMove = (e) => {
    if (!dragging) return;
    const over = document.elementFromPoint(e.clientX, e.clientY)?.closest("[data-order-key]");
    const key = over?.getAttribute("data-order-key");
    if (!key || key === dragging || !grid.current?.contains(over)) return;
    setOrder((list) => move(list, list.findIndex((x) => showKey(x) === dragging), list.findIndex((x) => showKey(x) === key)));
  };

  const onKeyDown = (e, key) => {
    const step = { ArrowLeft: -1, ArrowUp: -SHOWN, ArrowRight: 1, ArrowDown: SHOWN }[e.key];
    if (!step) return;
    e.preventDefault();
    const from = indexOf(key);
    const to = Math.max(0, Math.min(order.length - 1, from + step));
    if (to === from) return;
    setOrder((list) => move(list, from, to));
    requestAnimationFrame(() => grid.current?.querySelector(`[data-order-key="${CSS.escape(key)}"]`)?.focus());
  };

  const save = async () => {
    setSaving(true);
    setError(null);
    const { error } = await reorderHookedShows(order);
    setSaving(false);
    if (error) return setError("Couldn't save the new order. Try again.");
    onClose();
  };

  return (
    <div className="hooked-order">
      <p className="muted small hooked-order__help">Drag to reorder. The first {SHOWN} show on your profile.</p>
      <div
        ref={grid}
        className="hooked-on hooked-order__grid"
        onPointerMove={onPointerMove}
        onPointerUp={() => setDragging(null)}
        onPointerCancel={() => setDragging(null)}
      >
        {order.map((s, i) => {
          const key = showKey(s);
          return (
            <button
              type="button"
              key={key}
              data-order-key={key}
              className={`hooked-order__tile${dragging === key ? " is-dragging" : ""}${i >= SHOWN ? " is-hidden-on-profile" : ""}`}
              aria-label={`${s.title || "Show"}, ${i + 1} of ${order.length}. Arrow keys move it.`}
              onPointerDown={(e) => {
                e.preventDefault();
                e.currentTarget.releasePointerCapture?.(e.pointerId); // let the grid see which tile the finger is over
                setDragging(key);
              }}
              onKeyDown={(e) => onKeyDown(e, key)}
            >
              <Art src={s.image} title={s.title} size="100%" radius={18} className="art--fluid" />
            </button>
          );
        })}
      </div>
      {error && <p className="small hooked-order__error">{error}</p>}
      <div className="row gap hooked-order__actions">
        <button type="button" className="btn btn--sm btn--cobalt" onClick={save} disabled={saving}>
          {saving ? "Saving…" : "Done"}
        </button>
        <button type="button" className="link-btn small" onClick={onClose} disabled={saving}>
          Cancel
        </button>
      </div>
    </div>
  );
}
