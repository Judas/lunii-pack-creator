import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseFeed } from "../src/feed/parse.ts";
import { groupFeed } from "../src/feed/group.ts";
import {
  addSeason, mergeNewEpisodes, mergeWithPrevious, moveEpisode, packablePlan, planStats, removeSeason, splitSeasonAt, updateEpisode,
} from "../src/project/edit.ts";

const feed = parseFeed(readFileSync(new URL("./fixtures/olma-feed.xml", import.meta.url), "utf8"));
const base = groupFeed(feed);
const titles = (p: typeof base, s: number) => p.seasons[s].episodes.map((e) => e.title);
const guidOf = (p: typeof base, title: string) => p.seasons.flatMap((s) => s.episodes).find((e) => e.title === title)!.guid;

describe("review edits on the OLMA feed", () => {
  it("reproduces the user's hand-made OLMA arrangement in two edits", () => {
    let p = updateEpisode(base, guidOf(base, "Retrouvez tous les épisodes sur l’appli Radio France"), { excluded: true });
    p = moveEpisode(p, guidOf(p, "Olma, le teaser"), 1, 0);
    expect(titles(p, 0)[0]).toBe("Retrouvez tous les épisodes sur l’appli Radio France");
    const packable = packablePlan(p);
    expect(packable.seasons[0].episodes[0]).toMatchObject({ title: "Bienvenue au Svalbard !", number: "00" });
    expect(packable.seasons[0].episodes).toHaveLength(34);
    expect(packable.seasons[1].episodes[0]).toMatchObject({ title: "Olma, le teaser", number: "00" });
    expect(packable.seasons[1].episodes[20]).toMatchObject({ title: "L’arbre de vie (Epilogue)", number: "20" });
    expect(base.seasons[1].episodes[0].title).toBe("Opération Canopée"); // input untouched
  });

  it("excluded episodes get no number and don't shift the others", () => {
    const p = updateEpisode(base, guidOf(base, "Retrouvez tous les épisodes sur l’appli Radio France"), { excluded: true });
    expect(p.seasons[0].episodes.slice(0, 3).map((e) => e.number)).toEqual(["", "00", "01"]);
  });

  it("moves an episode down within a season", () => {
    const g = guidOf(base, "Le système solaire");
    const p = moveEpisode(base, g, 0, 6);
    expect(titles(p, 0).indexOf("Le système solaire")).toBe(5);
  });

  it("splits and merges seasons", () => {
    const split = splitSeasonAt(base, guidOf(base, "Les atomes"));
    expect(split.seasons).toHaveLength(3);
    expect(titles(split, 1)[0]).toBe("Les atomes");
    expect(split.seasons.map((s) => s.number)).toEqual(["01", "02", "03"]);
    expect(split.seasons[1].episodes[0].number).toBe("00");
    const merged = mergeWithPrevious(split, 1);
    expect(titles(merged, 0)).toEqual(titles(base, 0));
  });

  it("adds and removes empty seasons only", () => {
    const p = addSeason(base);
    expect(p.seasons).toHaveLength(3);
    expect(removeSeason(p, 2).seasons).toHaveLength(2);
    expect(removeSeason(p, 0).seasons).toHaveLength(3);
    expect(packablePlan(p).seasons).toHaveLength(2);
  });

  it("merges new feed episodes into the right season", () => {
    const old = { ...feed, episodes: feed.episodes.filter((e) => !e.title.includes("Paysans et guerriers")) };
    const plan = groupFeed(old);
    const { plan: merged, added } = mergeNewEpisodes(plan, feed);
    expect(added).toBe(1);
    const last = merged.seasons[1].episodes.at(-1)!;
    expect(last).toMatchObject({ title: "Paysans et guerriers", isNew: true });
    expect(mergeNewEpisodes(merged, feed).added).toBe(0);
  });

  it("computes totals", () => {
    const s = planStats(base);
    expect(s).toMatchObject({ seasons: 2, episodes: 56, excluded: 0 });
    expect(s.durationSec).toBeGreaterThan(56 * 60);
  });
});
