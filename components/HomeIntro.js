"use client";
// Signed out, the first thing on Home: what Hooked is, in plain words, with Make a profile / Sign in (Erin,
// 2026-12-02: it used to sit lower down as "Podcasts are better with friends." and didn't say what Hooked does).
// The headline matches the site title (app/layout.js, YY #229).
import Link from "next/link";
import { useStore } from "@/lib/store";

export default function HomeIntro() {
  const state = useStore();
  if (!state?.accounts || state.user) return null;
  return (
    <section className="card friends-cta home-intro">
      <h1 className="display h-md home-intro__title">Log, rate and share the podcasts you love.</h1>
      <p className="home-intro__text">
        Keep a diary of the episodes you listen to, give them stars and a one-line review, and follow friends to see
        what they&apos;re hooked on. Send each other the ones you can&apos;t stop thinking about.
      </p>
      <div className="row gap wrap">
        <Link href="/login?mode=signup" className="btn btn--cobalt btn--shadow-sm">
          Make a profile
        </Link>
        <Link href="/login" className="btn">
          Sign in
        </Link>
      </div>
    </section>
  );
}
