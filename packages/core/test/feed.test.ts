import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseFeed, parseDuration } from "../src/feed/parse.ts";
import { groupFeed } from "../src/feed/group.ts";
import { cleanTitle } from "../src/feed/titles.ts";
import { resolveFeedUrl } from "../src/feed/resolve.ts";

const xml = readFileSync(new URL("./fixtures/seasons.xml", import.meta.url), "utf8");

describe("parseFeed", () => {
  const feed = parseFeed(xml);
  it("reads channel and audio items only", () => {
    expect(feed.title).toBe("Les Petits Savants");
    expect(feed.description).toBe("Un podcast & des sciences");
    expect(feed.imageUrl).toBe("https://ex.com/cover.jpg");
    expect(feed.episodes.map((e) => e.guid)).toEqual(["g10-1", "trailer", "g2-2", "g2-1"]);
  });
  it("reads itunes fields", () => {
    const e = feed.episodes.find((x) => x.guid === "g2-2")!;
    expect(e).toMatchObject({ season: 2, episode: 2, imageUrl: "https://ex.com/s2.jpg", durationSec: 750 });
  });
});

describe("groupFeed", () => {
  const plan = groupFeed(parseFeed(xml));
  it("sorts seasons numerically and episodes by number", () => {
    expect(plan.seasons.map((s) => s.key)).toEqual([2, 10]);
    const included = plan.seasons[0].episodes.filter((e) => !e.excluded);
    expect(included.map((e) => e.title)).toEqual(["Le soleil", "La lune"]);
    expect(included.map((e) => e.number)).toEqual(["00", "01"]);
    expect(plan.seasons[1].episodes[0].title).toBe("Retour");
  });
  it("keeps trailers unticked and unnumbered, and uses season art", () => {
    expect(plan.seasons[0].episodes.find((e) => e.guid === "trailer")).toMatchObject({ excluded: true, number: "" });
    expect(plan.seasons[0].imageUrl).toBe("https://ex.com/s2.jpg");
    expect(plan.seasons[1].imageUrl).toBe("https://ex.com/cover.jpg");
  });
  it("picks the image most episodes of a season use, not a one-off promo image", () => {
    // OLMA's feed mixes artwork between seasons; the majority image still beats the promo's logo.
    const olma = parseFeed(readFileSync(new URL("./fixtures/olma-feed.xml", import.meta.url), "utf8"));
    const seasons = groupFeed(olma).seasons;
    expect(seasons[0].imageUrl).not.toContain("radio-france-avatar");
    expect(seasons[1].imageUrl).toContain("fi-olma-s2-1400");
  });
  it("orders same-timestamp parts by title", () => {
    const same = "<pubDate>Mon, 01 Sep 2025 08:00:00 GMT</pubDate>";
    const parts = `<rss><channel><title>P</title>
      <item><title>Conte (partie 1/2)</title><guid>a</guid>${same}<enclosure url="a.mp3"/></item>
      <item><title>Conte (partie 2/2)</title><guid>b</guid>${same}<enclosure url="b.mp3"/></item>
      <item><title>Avant</title><guid>c</guid><pubDate>Sun, 31 Aug 2025 08:00:00 GMT</pubDate><enclosure url="c.mp3"/></item>
    </channel></rss>`;
    expect(groupFeed(parseFeed(parts)).seasons[0].episodes.map((e) => e.guid)).toEqual(["c", "a", "b"]);
  });
  it("orders multi-part episodes by part even when part 2 was posted first", () => {
    const parts = `<rss><channel><title>P</title>
      <item><title>Conte (partie 1/2)</title><guid>a</guid><pubDate>Mon, 16 Nov 2026 17:04:00 +0100</pubDate><enclosure url="a.mp3"/></item>
      <item><title>Conte (partie 2/2)   </title><guid>b</guid><pubDate>Mon, 16 Nov 2026 17:03:00 +0100</pubDate><enclosure url="b.mp3"/></item>
    </channel></rss>`;
    expect(groupFeed(parseFeed(parts)).seasons[0].episodes.map((e) => e.guid)).toEqual(["a", "b"]);
  });
  it("puts everything in one season when the feed has no season tags", () => {
    const flat = parseFeed(xml.replace(/<itunes:season>\d+<\/itunes:season>/g, ""));
    expect(groupFeed(flat).seasons).toHaveLength(1);
  });
});

describe("cleanTitle", () => {
  it.each([
    ["Saison 2 - Épisode 3 : Les volcans", "Les volcans"],
    ["S01E04 - Les étoiles", "Les étoiles"],
    ["#12 Les trous noirs", "Les trous noirs"],
    ["Ep. 7 – Les atomes", "Les atomes"],
    ["Olma - Les pôles", "Les pôles"],
    ["Les pôles | Olma", "Les pôles"],
    ["1984, l'année", "1984, l'année"],
    ["Épisode 3", "Épisode 3"],
  ])("%s → %s", (input, out) => expect(cleanTitle(input, "Olma")).toBe(out));
});

it("parseDuration", () => {
  expect(parseDuration("1:02:03")).toBe(3723);
  expect(parseDuration("95")).toBe(95);
});

describe("resolveFeedUrl", () => {
  it("passes RSS URLs through", async () => {
    expect(await resolveFeedUrl(" https://ex.com/feed.xml ")).toBe("https://ex.com/feed.xml");
  });
  it("resolves Apple Podcasts URLs", async () => {
    const fake = (async (url: string) => {
      expect(url).toContain("id=1534554872");
      return new Response(JSON.stringify({ results: [{ feedUrl: "https://ex.com/rss" }] }));
    }) as typeof fetch;
    expect(await resolveFeedUrl("https://podcasts.apple.com/fr/podcast/olma/id1534554872?uo=4", fake)).toBe("https://ex.com/rss");
  });
  it("explains when Apple has no public feed", async () => {
    const fake = (async () => new Response(JSON.stringify({ results: [{}] }))) as typeof fetch;
    await expect(resolveFeedUrl("https://podcasts.apple.com/fr/podcast/x/id1", fake)).rejects.toThrow(/No public RSS/);
  });
});
