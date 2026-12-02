// The Hooked logo for link preview pictures: the site's own "hooked" wordmark with the pink and yellow playhead bar
// under it, drawn to the same proportions as components/Wordmark.js (.wordmark in globals.css). Every preview
// (episodes, reviews, lists, the home page) uses this one, so they all match (YY, 2026-12-02).
// `size` is the wordmark's font size; the bar is as wide as the word and scales with it.
export function OgLogo({ size = 54, color = "#2340FF" }) {
  const k = size / 44; // the site's sizes are set at 44px
  const line = Math.max(2, Math.round(2.5 * k));
  const bar = Math.round(12 * k);
  const knob = Math.round(22 * k);
  const width = Math.round(size * 3.25); // "hooked" in Bagel Fat One with the site's -0.02em spacing
  return (
    <div style={{ display: "flex", flexDirection: "column", width, flexShrink: 0 }}>
      <div style={{ display: "flex", fontFamily: "Bagel", fontSize: size, color, lineHeight: 1, letterSpacing: -0.02 * size }}>hooked</div>
      <div style={{ display: "flex", position: "relative", width, height: bar + line * 2, border: `${line}px solid #15131D`, borderRadius: 999, background: "#fff", marginTop: Math.round(size * 0.06) }}>
        <div style={{ display: "flex", width: "34%", height: bar, background: "#FF7AC6", borderRadius: "999px 0 0 999px" }} />
        <div
          style={{
            display: "flex",
            position: "absolute",
            left: Math.round((width - line * 2) * 0.34 - (knob + line * 2) / 2),
            top: Math.round((bar - knob) / 2 - line),
            width: knob + line * 2,
            height: knob + line * 2,
            borderRadius: 999,
            border: `${line}px solid #15131D`,
            background: "#FFE14D",
          }}
        />
      </div>
    </div>
  );
}
