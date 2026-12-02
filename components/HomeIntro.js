"use client";
// Signed out, the first thing on Home: what Hooked is, in plain words, with Make a profile / Sign in (Erin,
// 2026-12-02: the box used to sit lower down and only talked about following people). The headline stays; the text
// says plainly what Hooked does: listen and track, follow friends, find your next favorite.
import Link from "next/link";
import { useStore } from "@/lib/store";

export default function HomeIntro() {
  const state = useStore();
  if (!state?.accounts || state.user) return null;
  return (
    <section className="card friends-cta home-intro">
      <h1 className="display h-md home-intro__title">Podcasts are better with friends.</h1>
      <p className="home-intro__text">
        Listen to episodes and track what you hear. Follow people to see what they&apos;re listening to, and find your
        next favorite podcast.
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
