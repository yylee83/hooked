import NewsExplainedClient from "./NewsExplainedClient";
import { explainedCategories } from "@/lib/news-explained";

// Search's "In the news, explained" (YY, 2026-11-25), in place of the Google Trends bar: chips of this week's stories,
// picked by news podcasts, with the week's dates. Since 2026-12-04 (Erin) a wheel in the title switches between six
// categories, each with its own shows (lib/news-categories.js); every category with stories is sent along at once, so
// switching never waits; tapping one opens a card with an episode to catch up, older ones that
// go deeper, Play all and Follow story (components/NewsTopics.js, lib/news-explained.js). Hidden when nothing is
// strong enough.
const day = (t, opts) => new Date(t * 1000).toLocaleDateString("en-US", { timeZone: "America/New_York", ...opts });

// "Nov 19–25", or "Nov 28 – Dec 4" across months.
function weekLabel(since, until) {
  since += 86400; // the chips' window (4 days since 2026-12-01), counted in whole days
  const a = day(since, { month: "short" });
  const b = day(until, { month: "short" });
  return a === b ? `${a} ${day(since, { day: "numeric" })}–${day(until, { day: "numeric" })}` : `${a} ${day(since, { day: "numeric" })} – ${b} ${day(until, { day: "numeric" })}`;
}

export default async function NewsExplained() {
  const categories = await explainedCategories();
  if (!categories.length) return null;
  return <NewsExplainedClient categories={categories.map(({ since, builtAt, ...c }) => ({ ...c, week: weekLabel(since, builtAt) }))} />;
}
