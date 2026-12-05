"use client";
// Search's "In … explained" (components/NewsExplained.js loads it): the title's wheel picks a category (Erin,
// 2026-12-04), and the date pill, the line under the title and the story pills follow it. Starts on the first category
// with stories (the news, when it has any), every visit. When Search was saved before some categories were built
// (`missing`), they're fetched from /api/explained right after the page opens and join the wheel.
import { useEffect, useState } from "react";
import CategoryWheel from "./CategoryWheel";
import NewsTopics from "./NewsTopics";

/** categories: [{ key, word, kind, week, topics }], only ones with stories, in wheel order. */
export default function NewsExplainedClient({ categories: initial, missing = false }) {
  const [categories, setCategories] = useState(initial);
  const [key, setKey] = useState(initial[0]?.key);

  useEffect(() => {
    if (!missing) return;
    let gone = false;
    fetch("/api/explained")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (gone || !data?.categories?.length) return;
        setCategories(data.categories);
        setKey((k) => (data.categories.some((c) => c.key === k) ? k : data.categories[0].key));
      })
      .catch(() => {}); // no signal: keep what's shown
    return () => {
      gone = true;
    };
  }, [missing]);

  const c = categories.find((x) => x.key === key) || categories[0];
  if (!c) return null;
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
