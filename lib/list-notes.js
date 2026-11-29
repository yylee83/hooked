// A 'list' notification (someone sent you a list, 20261129180000_list_sends.sql): its title and where it opens.
// Listener lists carry their title (copied by the database); built-in lists only their slug, so the title comes from
// lib/briefs.js. Shared by the bell (components/Notifications.js) and the email (lib/notify-email.js).
import { getBrief } from "./briefs";

export function listNote(n) {
  if (n.brief_id) return { title: n.title || "a list", href: `/lists/b/${n.brief_id}` };
  const b = n.brief_slug ? getBrief(n.brief_slug) : null;
  return { title: b?.title || n.title || "a list", href: b ? `/lists/${b.slug}` : "/lists" };
}
