import Link from "next/link";

// Help and contact. The App Store listing needs a support page (YY, 2026-12-03), so this is its Support URL.
export const metadata = {
  title: "Help",
  description: "Get help with Hooked on Pods, or get in touch.",
};

export default function SupportPage() {
  return (
    <article className="legal">
      <h1 className="display h-lg">Help</h1>

      <h2>Get in touch</h2>
      <p>
        Questions, bugs or ideas: email <a href="mailto:hello@hookedonpods.com">hello@hookedonpods.com</a>. A real person
        reads every message, usually within a day or two.
      </p>

      <h2>Common questions</h2>
      <p>
        <strong>How do I join?</strong> Sign-up is by invite for now. Ask a friend on Hooked for their invite link, or join the
        waitlist on the sign-up page.
      </p>
      <p>
        <strong>How do I change my settings?</strong> Open My log and tap the gear at the top.
      </p>
      <p>
        <strong>How do I delete my account?</strong> Open My log, tap the gear, then Delete account. You can also email us and
        we&rsquo;ll do it for you.
      </p>
      <p>
        <strong>An episode won&rsquo;t play.</strong> Some shows move older episodes behind a paywall or take them down. Hooked
        marks those &ldquo;No longer free&rdquo;. If another episode won&rsquo;t play, email us the show and episode.
      </p>

      <p>
        See also our <Link href="/privacy">Privacy policy</Link> and <Link href="/terms">Terms</Link>.
      </p>
    </article>
  );
}
