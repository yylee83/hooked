"use client";
// Search's "In … explained" (components/NewsExplained.js loads it): the title's wheel picks a category (Erin,
// 2026-12-04), and the date pill, the line under the title and the story pills follow it. Starts on the first category
// with stories (the news, when it has any), every visit.
import { useState } from "react";
import CategoryWheel from "./CategoryWheel";
import NewsTopics from "./NewsTopics";

/** categories: [{ key, word, kind, week, topics }], only ones with stories, in wheel order. */
export default function NewsExplainedClient({ categories }) {
  const [key, setKey] = useState(categories[0].key);
  const c = categories.find((x) => x.key === key) || categories[0];
  return (
    <section className="news-x">
      <div className="news-x__head">
        <h2 className="news-x__heading">
          <span className="news-x__sr">{`In ${c.word}, explained`}</span>
          <span aria-hidden="true">In</span>
          {categories.length > 1 ? (
            <CategoryWheel options={categories} value={c.key} onChange={setKey} />
          ) : (
            <span aria-hidden="true">{c.word}</span>
          )}
          <span aria-hidden="true">explained</span>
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
