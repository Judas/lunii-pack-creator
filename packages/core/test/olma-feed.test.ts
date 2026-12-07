import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { parseFeed } from "../src/feed/parse.ts";
import { groupFeed } from "../src/feed/group.ts";
import type { StoryJson } from "../src/pack/story-json.ts";
import { follow } from "../src/pack/validate.ts";

const feed = parseFeed(readFileSync(new URL("./fixtures/olma-feed.xml", import.meta.url), "utf8"));
const olma: StoryJson = JSON.parse(readFileSync(new URL("./fixtures/olma-story.json", import.meta.url), "utf8"));
const norm = (t: string) => t.toLowerCase().normalize("NFD").replace(/[^a-z0-9]/g, "");

/** Episode titles per season in the hand-made pack ("Episode 03 - La lune" → "La lune"). */
function handMadeSeasons(): string[][] {
  const cover = olma.stageNodes.find((s) => s.squareOne)!;
  const menu = follow(olma, cover.okTransition)!;
  const seasons = olma.actionNodes.find((a) => a.id === menu.okTransition!.actionNode)!.options;
  return seasons.map((sid) => {
    const season = olma.stageNodes.find((s) => s.uuid === sid)!;
    const eps = olma.actionNodes.find((a) => a.id === season.okTransition!.actionNode)!.options;
    return eps.map((id) => olma.stageNodes.find((s) => s.uuid === id)!.name.replace(/^Episode \d+ - /, ""));
  });
}

it("rebuilds OLMA's seasons from the raw feed, up to the user's two editorial changes", () => {
  const generated = groupFeed(feed).seasons.map((s) => s.episodes.map((e) => norm(e.title)));
  const expected = handMadeSeasons().map((s) => s.map(norm));

  // The user's edits: dropped the Radio France promo, moved the teaser to the top of season 2.
  const promo = generated[0].shift();
  const teaser = generated[0].shift()!;
  generated[1].unshift(teaser);

  expect(promo).toContain("appliradiofrance");
  expect(generated).toEqual(expected);
});
