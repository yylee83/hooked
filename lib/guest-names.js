// Names in episode titles, for learning the guests you keep listening to (YY, 2026-12-04). Plain rules, no AI: a
// run of 2 or 3 capitalized words ("Tig Notaro", "Conan O'Brien", "Mary Louise Kelly") that isn't made of everyday
// title words ("The Supreme Court", "Part Two", "New Year") and isn't the show's own name. lib/guests.js then checks
// each name against Podcast Index's person search before trusting it.

import { norm } from "./rank.js";

// Words that start or sit inside titles but are rarely part of a person's name.
const NOT_NAMES = new Set(
  (
    "a an and the of with without for from to in on at by or vs about after before between into over under is are was " +
    "were be been being i im my me we our you your he she they them his her their it its this that these those who what " +
    "when where why how which not no yes all any some more most every one two three four five six seven eight nine ten " +
    "first second third last next new old best worst big little good bad great live bonus part episode ep chapter season " +
    "series special edition extra mailbag q qa ask update encore rerun replay rewind classic trailer intro introducing " +
    "presents preview recap review interview conversation show podcast radio hour minute day days week weekend month year " +
    "years today tonight tomorrow yesterday news world america american americas united states state nation national " +
    "city county street house home white black red blue green gold golden court supreme congress senate president " +
    "presidential election war peace love life death money business tech science history music movie movies film films " +
    "book books game games sports football basketball baseball soccer olympics super bowl cup league team club church god " +
    "jesus christ christmas easter halloween thanksgiving valentines mothers fathers mother father mom dad family kids " +
    "baby man woman men women boy girl boys girls guy guys people friend friends brother sister king queen prince princess " +
    "lord lady sir mr mrs ms dr doctor professor uncle aunt saint st mount lake river island north south east west " +
    "january february march april may june july august september october november december monday tuesday wednesday " +
    "thursday friday saturday sunday spring summer fall autumn winter ai tv usa uk eu nfl nba mlb nhl ufc fbi cia covid " +
    "true crime mystery murder case files story stories secret secrets inside behind truth real final full official " +
    "breaking deep dive explained daily morning evening night late early hot take takes taking talk talks talking " +
    "meet meets ft feat featuring guest guests host hosts cohost re why whats hows dont cant wont its " +
    "returns return needs talks says explains joins reads answers sings tells gets goes makes takes loves hates wants " +
    "knows thinks back again remembers discusses reveals opens breaks code data"
  ).split(" ")
);

const WORD = "\\p{Lu}[\\p{Ll}'’.-]*(?:\\p{Lu}[\\p{Ll}'’-]+)?"; // Tig, O'Brien, McDonald, DeVito, J.
const RUN = new RegExp(`(?<![\\p{L}'’])(${WORD})(?:\\s+(${WORD})){1,2}(?![\\p{L}'’])`, "gu");

/** Likely person names in an episode title, as written ("Tig Notaro"), leaving out the show's own name. */
export function namesIn(title = "", show = "") {
  const showWords = new Set(norm(show).split(/\s+/).filter(Boolean));
  const out = [];
  for (const m of String(title).matchAll(RUN)) {
    // Split the run at everyday words ("Conan O'Brien Needs A Friend" → "Conan O'Brien", "Friend"); a name is a piece
    // of 2 or 3 words. Longer pieces are usually a title written in capitals, not a name.
    const words = m[0].split(/\s+/).map((w) => w.replace(/[’']s$/, ""));
    let piece = [];
    const pieces = [];
    for (const w of [...words, ""]) {
      const plain = norm(w);
      if (!w || NOT_NAMES.has(plain) || showWords.has(plain) || plain.replace(/[^a-z]/g, "").length < 2) {
        if (piece.length) pieces.push(piece);
        piece = [];
      } else piece.push(w);
    }
    for (const p of pieces) {
      // A first name is a word, not an initial.
      if (p.length >= 2 && p.length <= 3 && /^\p{Lu}\p{Ll}/u.test(p[0])) out.push(p.join(" "));
    }
  }
  return [...new Set(out)];
}

/** From the episodes you loved ([{ ref, title, show, show_id }]), the names that come up, most episodes first:
 *  [{ name, episodes: [ref], shows: [showId] }]. */
export function namesFromEpisodes(episodes = [], max = 8) {
  const by = new Map();
  for (const e of episodes) {
    for (const name of namesIn(e?.title, e?.show)) {
      const k = norm(name);
      const got = by.get(k) || { name, episodes: [], shows: [] };
      if (!got.episodes.includes(e.ref)) got.episodes.push(e.ref);
      if (e.show_id && !got.shows.includes(e.show_id)) got.shows.push(e.show_id);
      by.set(k, got);
    }
  }
  // Keeps the order episodes came in (newest first) among names heard as often.
  return [...by.values()].sort((a, b) => b.episodes.length - a.episodes.length).slice(0, max);
}
