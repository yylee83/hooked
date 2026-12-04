import Wordmark from "@/components/Wordmark";
import KeysNotice from "@/components/KeysNotice";
import AccountMenu from "@/components/AccountMenu";
import { FindFriendsLink, FriendsFeed } from "@/components/Friends";
import UpNextHome from "@/components/UpNextHome";
import NewEpisodes from "@/components/NewEpisodes";
import ListeningOnHooked from "@/components/ListeningOnHooked";
import FeaturedDiscussions from "@/components/FeaturedDiscussions";
import TrendingEpisodes from "@/components/TrendingEpisodes";
import HomeIntro from "@/components/HomeIntro";
import { NotificationBell } from "@/components/Notifications";
import HomeRefresh from "@/components/HomeRefresh";
import JsonLd from "@/components/JsonLd";
import { siteData } from "@/lib/structured-data";

export const metadata = { alternates: { canonical: "/" } };

// Home: what's happening on Hooked. Apple's chart lives on Search.
export default function FriendsPage() {
  return (
    <HomeRefresh>
      <JsonLd data={siteData()} />
      <header className="topbar">
        <Wordmark size={34} />
        <div className="row gap center">
          <FindFriendsLink />
          <NotificationBell />
          <AccountMenu holdSpace />
        </div>
      </header>

      <KeysNotice />

      {/* Signed out: what Hooked is, first (Erin, 2026-12-02). */}
      <HomeIntro />

      {/* The top of Home: the episodes with the most going on lately (Erin, 2026-11-21). */}
      <TrendingEpisodes />

      {/* The newest episodes of your hooked shows (signed out: of popular shows), ready to play. */}
      <NewEpisodes />

      {/* Up next lives on My log; this slim line leads back there. After New from your shows (Erin, 2026-12-02). */}
      <UpNextHome />

      {/* Signed out: what people on Hooked are listening to, without names. Signed in: Friends listening now, in the feed. */}
      <ListeningOnHooked />

      <FriendsFeed />

      {/* Trending conversations: reviews and the replies around them, as a list. At the top of Home from 2026-11-20 (YY);
          moved under "From people you follow", and Just logged removed (Erin, 2026-11-21). */}
      <FeaturedDiscussions />
    </HomeRefresh>
  );
}
