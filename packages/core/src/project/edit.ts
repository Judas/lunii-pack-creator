/**
 * Pure edits on a PackPlan, used by the review screen. Every function returns a new,
 * renumbered plan and leaves its input untouched.
 */
import type { Feed, PackEpisode, PackPlan, PackSeason } from "../model.ts";
import { groupFeed, renumber } from "../feed/group.ts";

const clone = (plan: PackPlan): PackPlan => ({ ...plan, seasons: plan.seasons.map((s) => ({ ...s, episodes: [...s.episodes] })) });

function locate(plan: PackPlan, guid: string): { s: number; e: number } {
  for (const [s, season] of plan.seasons.entries()) {
    const e = season.episodes.findIndex((x) => x.guid === guid);
    if (e >= 0) return { s, e };
  }
  throw new Error(`Episode not found: ${guid}`);
}

/** The plan as it goes into the pack: no excluded episodes, no empty seasons. */
export function packablePlan(plan: PackPlan): PackPlan {
  const p = renumber(plan);
  return {
    ...p,
    seasons: p.seasons
      .map((s) => ({ ...s, episodes: s.episodes.filter((e) => !e.excluded) }))
      .filter((s) => s.episodes.length > 0),
  };
}

export function updateEpisode(plan: PackPlan, guid: string, patch: Partial<PackEpisode>): PackPlan {
  const p = clone(plan);
  const { s, e } = locate(p, guid);
  p.seasons[s].episodes[e] = { ...p.seasons[s].episodes[e], ...patch };
  return renumber(p);
}

export function updateSeason(plan: PackPlan, index: number, patch: Partial<PackSeason>): PackPlan {
  const p = clone(plan);
  p.seasons[index] = { ...p.seasons[index], ...patch };
  return renumber(p);
}

/** Moves an episode to position `toIndex` of season `toSeason`. */
export function moveEpisode(plan: PackPlan, guid: string, toSeason: number, toIndex: number): PackPlan {
  const p = clone(plan);
  const { s, e } = locate(p, guid);
  const [ep] = p.seasons[s].episodes.splice(e, 1);
  const target = p.seasons[toSeason].episodes;
  // Moving down inside the same season: the removal shifted the target index.
  const idx = s === toSeason && toIndex > e ? toIndex - 1 : toIndex;
  target.splice(Math.max(0, Math.min(idx, target.length)), 0, ep);
  return renumber(p);
}

const nextSeasonTitle = (plan: PackPlan) => `Saison ${String(plan.seasons.length + 1).padStart(2, "0")}`;

/** Starts a new season at this episode: it and everything after it move to a new season right after. */
export function splitSeasonAt(plan: PackPlan, guid: string): PackPlan {
  const p = clone(plan);
  const { s, e } = locate(p, guid);
  if (e === 0) return renumber(p);
  const moved = p.seasons[s].episodes.splice(e);
  p.seasons.splice(s + 1, 0, {
    key: Math.max(...p.seasons.map((x) => x.key)) + 1,
    number: "",
    title: nextSeasonTitle(plan),
    imageUrl: p.seasons[s].imageUrl,
    imagePath: p.seasons[s].imagePath,
    episodes: moved,
  });
  return renumber(p);
}

/** Appends season `index` to the season before it. */
export function mergeWithPrevious(plan: PackPlan, index: number): PackPlan {
  if (index <= 0) return renumber(plan);
  const p = clone(plan);
  const [season] = p.seasons.splice(index, 1);
  p.seasons[index - 1].episodes.push(...season.episodes);
  return renumber(p);
}

export function addSeason(plan: PackPlan): PackPlan {
  const p = clone(plan);
  p.seasons.push({
    key: Math.max(0, ...p.seasons.map((x) => x.key)) + 1,
    number: "",
    title: nextSeasonTitle(plan),
    imageUrl: plan.imageUrl,
    episodes: [],
  });
  return renumber(p);
}

/** Removes an empty season. Seasons with episodes must be merged instead. */
export function removeSeason(plan: PackPlan, index: number): PackPlan {
  if (plan.seasons[index].episodes.length > 0 || plan.seasons.length === 1) return plan;
  const p = clone(plan);
  p.seasons.splice(index, 1);
  return renumber(p);
}

/**
 * Adds feed episodes the plan doesn't know yet. They are arranged like a fresh import and
 * appended to the season with the same key when it exists, else to the last season, marked isNew.
 */
export function mergeNewEpisodes(plan: PackPlan, feed: Feed): { plan: PackPlan; added: number } {
  const known = new Set(plan.seasons.flatMap((s) => s.episodes.map((e) => e.guid)));
  const fresh = groupFeed(feed);
  const p = clone(plan);
  let added = 0;
  for (const s of fresh.seasons) {
    const news = s.episodes.filter((e) => !known.has(e.guid)).map((e) => ({ ...e, isNew: true }));
    if (news.length === 0) continue;
    const target = p.seasons.find((x) => x.key === s.key) ?? p.seasons[p.seasons.length - 1];
    target.episodes.push(...news);
    added += news.length;
  }
  return { plan: renumber(p), added };
}

export interface PlanStats {
  seasons: number;
  episodes: number;
  excluded: number;
  durationSec: number;
  /** Episodes without a duration in the feed (size estimate is a lower bound then). */
  unknownDuration: number;
}

export function planStats(plan: PackPlan): PlanStats {
  const packable = packablePlan(plan);
  const eps = packable.seasons.flatMap((s) => s.episodes);
  return {
    seasons: packable.seasons.length,
    episodes: eps.length,
    excluded: plan.seasons.reduce((n, s) => n + s.episodes.filter((e) => e.excluded).length, 0),
    durationSec: eps.reduce((n, e) => n + (e.durationSec ?? 0), 0),
    unknownDuration: eps.filter((e) => e.durationSec == null).length,
  };
}
