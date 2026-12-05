import NewsExplainedClient from "./NewsExplainedClient";
import { explainedCategories } from "@/lib/news-explained";
import { forWheel } from "@/lib/news-week";

// Search's "In the news, explained" (YY, 2026-11-25), in place of the Google Trends bar: chips of this week's stories,
// picked by news podcasts, with the week's dates. Since 2026-12-04 (Erin) a wheel in the title switches between six
// categories, each with its own shows (lib/news-categories.js); every category with stories is sent along at once, so
// switching never waits (a category not built yet is fetched by the page from /api/explained); tapping one opens a card with an episode to catch up, older ones that
// go deeper, Play all and Follow story (components/NewsTopics.js, lib/news-explained.js). Hidden when nothing is
// strong enough.
export default async function NewsExplained() {
  const { categories, missing } = await explainedCategories();
  if (!categories.length && !missing) return null;
  return <NewsExplainedClient categories={categories.map(forWheel)} missing={missing} />;
}
