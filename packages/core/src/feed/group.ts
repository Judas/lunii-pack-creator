import type { Feed, FeedEpisode, PackPlan, PackSeason } from "../model.ts";
import { cleanTitle, pad, titleNumber } from "./titles.ts";

export interface GroupOptions {
  /** Keep trailers and bonus episodes (default false). */
  includeExtras?: boolean;
  /** First displayed episode number in each season (OLMA uses 0). */
  firstNumber?: number;
  /** Season title template, {n} = season number. */
  seasonTitle?: string;
  titleRules?: string[];
  /** Detect seasons from title numbering restarts when the feed has no season tags (default true). */
  inferSeasons?: boolean;
}

const DAY = 24 * 3600 * 1000;
const collator = new Intl.Collator("fr", { numeric: true, sensitivity: "base" });

/**
 * Sort order inside a season: itunes:episode, then publication date, then a natural title sort
 * (multi-part episodes often share a timestamp: "partie 1/2", "partie 2/2"), then feed order.
 */
export function compareEpisodes(a: FeedEpisode, b: FeedEpisode): number {
  if (a.episode != null && b.episode != null && a.episode !== b.episode) return a.episode - b.episode;
  const ta = a.pubDate?.getTime();
  const tb = b.pubDate?.getTime();
  // Batches published the same day are often stamped minutes apart in reverse order:
  // within 24 h, trust the number in the title ("Episode 6" before "Episode 10").
  const na = titleNumber(a.title);
  const nb = titleNumber(b.title);
  if (na != null && nb != null && na !== nb && (ta == null || tb == null || Math.abs(ta - tb) < DAY)) return na - nb;
  if (ta != null && tb != null && ta !== tb) return ta - tb;
  const byTitle = collator.compare(a.title, b.title);
  if (byTitle !== 0) return byTitle;
  // Feeds list newest first, so a higher feed index is older.
  return b.feedIndex - a.feedIndex;
}

const PART = /\s*[(\[]?\s*(?:partie|part|épisode|ep\.?)?\s*(\d+)\s*\/\s*\d+\s*[)\]]?\s*$/i;

/** "Conte (partie 2/2)" → { base: "Conte", part: 2 }. */
export function splitPart(title: string): { base: string; part?: number } {
  const m = title.trim().match(PART);
  return m ? { base: title.trim().slice(0, m.index).trim().toLowerCase(), part: Number(m[1]) } : { base: title.trim().toLowerCase() };
}

/**
 * Publishers sometimes post part 2 a minute before part 1. After sorting, reorder each run of
 * neighbours that share a base title and carry an "N/M" marker by part number.
 */
export function fixPartOrder(eps: FeedEpisode[]): FeedEpisode[] {
  const out = [...eps];
  let i = 0;
  while (i < out.length) {
    const { base, part } = splitPart(out[i].title);
    let j = i + 1;
    if (part != null) while (j < out.length && splitPart(out[j].title).base === base && splitPart(out[j].title).part != null) j++;
    if (j - i > 1) {
      const run = out.slice(i, j).sort((a, b) => splitPart(a.title).part! - splitPart(b.title).part!);
      out.splice(i, run.length, ...run);
    }
    i = j;
  }
  return out;
}

/**
 * For feeds without season tags: walk episodes oldest first and start a new season when the
 * number in the title restarts ("Episode 32" … then "Episode 1"). Unnumbered episodes stay
 * in the current season. Returns a season index per guid.
 */
export function inferSeasons(eps: FeedEpisode[]): Map<string, number> {
  const out = new Map<string, number>();
  let season = 1;
  let last: number | undefined;
  for (const e of [...eps].sort(compareEpisodes)) {
    const n = titleNumber(e.title);
    if (n != null) {
      if (last != null && n <= 1 && last >= 3) season++;
      last = n;
    }
    out.set(e.guid, season);
  }
  return out;
}

/** Season art: the image most episodes of the season use (one-off promo images lose). */
export function seasonArtwork(eps: FeedEpisode[]): string | undefined {
  const counts = new Map<string, number>();
  for (const e of eps) if (e.imageUrl) counts.set(e.imageUrl, (counts.get(e.imageUrl) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
}

export function isExtra(e: FeedEpisode): boolean {
  return e.episodeType === "trailer" || e.episodeType === "bonus";
}

/** Arranges a feed into seasons and ordered episodes: the default the user then reviews. */
export function groupFeed(feed: Feed, opts: GroupOptions = {}): PackPlan {
  const first = opts.firstNumber ?? 0;
  const seasonTpl = opts.seasonTitle ?? "Saison {n}";
  const kept = feed.episodes;

  const tagged = kept.some((e) => e.season != null);
  const inferred = tagged || opts.inferSeasons === false ? undefined : inferSeasons(kept);
  const bySeason = new Map<number, FeedEpisode[]>();
  for (const e of kept) {
    const key = e.season ?? inferred?.get(e.guid) ?? 1;
    if (!bySeason.has(key)) bySeason.set(key, []);
    bySeason.get(key)!.push(e);
  }

  const seasons: PackSeason[] = [...bySeason.keys()]
    .sort((a, b) => a - b) // numeric, so season 10 comes after season 2
    .map((key, i) => {
      const eps = fixPartOrder(bySeason.get(key)!.sort(compareEpisodes));
      const width = Math.max(2, String(eps.length - 1 + first).length);
      return {
        key,
        number: pad(i + 1),
        title: seasonTpl.replace("{n}", pad(i + 1)),
        imageUrl: seasonArtwork(eps) ?? feed.imageUrl,
        episodes: eps.map((e, j) => ({
          guid: e.guid,
          title: cleanTitle(e.title, feed.title, opts.titleRules),
          number: pad(j + first, width),
          audioUrl: e.audioUrl,
          imageUrl: e.imageUrl,
          durationSec: e.durationSec,
          ...(isExtra(e) && !opts.includeExtras ? { excluded: true } : {}),
        })),
      };
    });

  return renumber({ title: feed.title, description: feed.description, imageUrl: feed.imageUrl, seasons }, first);
}

/**
 * Numbers included episodes 00, 01, … in each season (excluded ones get ""), and seasons 01, 02, …
 * among seasons that keep at least one episode. Call after any edit.
 */
export function renumber(plan: PackPlan, firstNumber = 0): PackPlan {
  let seasonNo = 0;
  return {
    ...plan,
    seasons: plan.seasons.map((s) => {
      const count = s.episodes.filter((e) => !e.excluded).length;
      const width = Math.max(2, String(count - 1 + firstNumber).length);
      let j = firstNumber;
      return {
        ...s,
        number: count > 0 ? pad(++seasonNo) : "",
        episodes: s.episodes.map((e) => ({ ...e, number: e.excluded ? "" : pad(j++, width) })),
      };
    }),
  };
}
