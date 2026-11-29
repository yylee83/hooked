"use client";
// Every new account goes through the three welcome steps (favorite shows, follow a few people, two quick questions),
// whichever Sign in button they started from (YY, 2026-11-29). The page they were headed to rides along as ?next=
// and they land there at the end; without one (signed up from My log, or an invite link) they land on Home.
import { useEffect, useState } from "react";
import { safePath } from "./safe-path";

// The first step, carrying where they were headed. "/me" and "/" end on Home, as before.
export function welcomeStart(next) {
  const to = safePath(next, "/");
  return to === "/" || to === "/me" ? "/welcome/shows" : `/welcome/shows?next=${encodeURIComponent(to)}`;
}

// Where this welcome step's ?next= points (read after the page loads, so ready-made pages stay ready-made), and a
// helper that adds it to the next step's address.
export function useWelcomeNext() {
  const [next, setNext] = useState("/");
  useEffect(() => {
    const n = new URLSearchParams(window.location.search).get("next");
    setNext(safePath(n, "/"));
  }, []);
  const step = (path) => (next === "/" ? path : `${path}?next=${encodeURIComponent(next)}`);
  return { next, step };
}
