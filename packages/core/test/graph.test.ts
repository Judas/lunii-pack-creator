import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildStoryGraph, type PackAssets } from "../src/pack/graph.ts";
import { follow, validateStory } from "../src/pack/validate.ts";
import type { StoryJson } from "../src/pack/story-json.ts";

const olma: StoryJson = JSON.parse(readFileSync(new URL("./fixtures/olma-story.json", import.meta.url), "utf8"));

/** Reads the season/episode arrangement back out of a STUdio pack laid out like OLMA. */
function extractAssets(story: StoryJson): PackAssets {
  const cover = story.stageNodes.find((s) => s.squareOne)!;
  const menu = follow(story, cover.okTransition)!;
  const seasonsAction = story.actionNodes.find((a) => a.id === menu.okTransition!.actionNode)!;
  const stage = (id: string) => story.stageNodes.find((s) => s.uuid === id)!;
  const card = (s: typeof cover) => ({ name: s.name, image: s.image!, audio: s.audio! });
  return {
    title: story.title, description: story.description,
    cover: card(cover), seasonMenu: card(menu),
    seasons: seasonsAction.options.map((sid) => {
      const season = stage(sid);
      const eps = story.actionNodes.find((a) => a.id === season.okTransition!.actionNode)!;
      return {
        card: card(season),
        episodes: eps.options.map((eid) => {
          const ep = stage(eid);
          return { card: card(ep), story: follow(story, ep.okTransition)!.audio! };
        }),
      };
    }),
  };
}

/** Every node's ok/home destination, by node name: a layout fingerprint independent of ids. */
function transitions(story: StoryJson): Map<string, string> {
  const out = new Map<string, string>();
  for (const s of story.stageNodes) {
    const ok = follow(story, s.okTransition);
    const home = follow(story, s.homeTransition);
    out.set(`${s.type}:${s.name}`, `ok=${ok ? `${ok.type}:${ok.name}` : "-"} home=${home ? `${home.type}:${home.name}` : "-"}`);
  }
  return out;
}

describe("buildStoryGraph", () => {
  const rebuilt = buildStoryGraph(extractAssets(olma));

  it("produces a valid graph", () => {
    expect(validateStory(rebuilt)).toEqual([]);
  });

  it("has the same node counts as the hand-made OLMA pack", () => {
    expect(rebuilt.stageNodes.length).toBe(olma.stageNodes.length); // 114
    expect(rebuilt.actionNodes.length).toBe(olma.actionNodes.length); // 59
  });

  it("reproduces every OLMA transition", () => {
    const expected = transitions(olma);
    const actual = transitions(rebuilt);
    expect(actual.size).toBe(expected.size);
    const mismatches = [...expected].filter(([node, t]) => actual.get(node) !== t);
    // OLMA was wired by hand: a few nodes have no home link or a -1 option index. Only those may differ.
    for (const [node, t] of mismatches) {
      expect(t, node).toMatch(/home=-$/);
      expect(actual.get(node)!.replace(/home=.*$/, ""), node).toBe(t.replace(/home=.*$/, ""));
    }
    console.log("OLMA hand-wiring slips:", mismatches.map(([n]) => n));
  });

  it("matches OLMA control settings, except OLMA's hand-edited cards", () => {
    const byName = new Map(rebuilt.stageNodes.map((s) => [`${s.type}:${s.name}`, s]));
    const diffs = olma.stageNodes.filter(
      (s) => JSON.stringify(s.controlSettings) !== JSON.stringify(byName.get(`${s.type}:${s.name}`)!.controlSettings),
    );
    expect(diffs.map((d) => d.name)).toEqual(["Episode 18 - Les volcans", "Episode 06 - Les galaxies", "Episode 14 - Neandertal"]);
  });

  it("is deterministic", () => {
    expect(buildStoryGraph(extractAssets(olma))).toEqual(rebuilt);
  });
});

describe("single season", () => {
  const card = (n: string) => ({ name: n, image: `${n}.png`, audio: `${n}.mp3` });
  const pack: PackAssets = {
    title: "Solo", description: "", cover: card("cover"), seasonMenu: card("menu"),
    seasons: [{ card: card("s1"), episodes: ["e0", "e1", "e2"].map((e) => ({ card: card(e), story: `${e}-story.mp3` })) }],
  };
  const story = buildStoryGraph(pack);

  it("skips the season menu and season card", () => {
    expect(validateStory(story)).toEqual([]);
    expect(story.stageNodes.map((s) => s.name)).not.toContain("menu");
    expect(story.stageNodes.map((s) => s.name)).not.toContain("s1");
    expect(follow(story, story.stageNodes[0].okTransition)!.name).toBe("e0");
  });

  it("chains episodes and returns to the first card after the last one", () => {
    const stories = story.stageNodes.filter((s) => s.type === "story");
    expect(stories.map((s) => follow(story, s.okTransition)!.name)).toEqual(["e1", "e2", "e0"]);
    expect(stories.every((s) => follow(story, s.homeTransition)!.name === "e0")).toBe(true);
  });
});
