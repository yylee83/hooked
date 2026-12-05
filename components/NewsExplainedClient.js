"use client";
// Search's "In … explained" (components/NewsExplained.js loads it): "In [the news ▾], explained", where the blue words
// open a menu of categories (Erin, 2026-12-04; a dropdown since 2026-12-05), and the date pill, the line under the title
// and the story pills follow the choice. Starts on the first category with stories (the news, when it has any), every
// visit. Only categories already built are here, so switching is instant.
import { useState } from "react";
import CategoryMenu from "./CategoryMenu";
import NewsTopics from "./NewsTopics";

/** categories: [{ key, word, kind, week, topics }], only ones with stories, in menu order. */
export default function NewsExplainedClient({ categories }) {
  const [key, setKey] = useState(categories[0].key);
  const c = categories.find((x) => x.key === key) || categories[0];
  return (
    <section className="news-x">
      <div className="news-x__head">
        <h2 className="news-x__heading">
          In{" "}
          {categories.length > 1 ? <CategoryMenu options={categories} value={c.key} onChange={setKey} /> : c.word}
          , explained
        </h2>
        <span className="news-x__week mono">{c.week}</span>
      </div>
      <p className="muted small news-x__dek">
        This week&apos;s big stories, according to {c.kind} podcasts. Tap one to catch up, then go deeper.
      </p>
      {/* key: a new category starts with every card closed. */}
      <NewsTopics key={c.key} topics={c.topics} />
    </section>
  );
}
