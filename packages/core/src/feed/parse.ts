import { XMLParser } from "fast-xml-parser";
import type { Feed, FeedEpisode } from "../model.ts";

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@",
  textNodeName: "#text",
  isArray: (name) => name === "item",
  // Real feeds escape every "&" and apostrophe, so the default cap of 1000 expansions is far too low.
  // Nesting depth stays at 10, which is what defends against entity-expansion bombs.
  processEntities: {
    enabled: true,
    maxExpansionDepth: 10,
    maxTotalExpansions: 5_000_000,
    maxExpandedLength: 100_000_000,
  },
  htmlEntities: true,
});

const text = (v: unknown): string | undefined => {
  if (v == null) return undefined;
  if (typeof v === "string") return v.trim();
  if (typeof v === "number") return String(v);
  if (Array.isArray(v)) return text(v[0]);
  if (typeof v === "object" && "#text" in (v as object)) return text((v as Record<string, unknown>)["#text"]);
  return undefined;
};

const int = (v: unknown): number | undefined => {
  const s = text(v);
  if (!s) return undefined;
  const n = parseInt(s, 10);
  return Number.isFinite(n) ? n : undefined;
};

const href = (v: unknown): string | undefined => {
  if (!v) return undefined;
  if (Array.isArray(v)) return href(v[0]);
  if (typeof v === "object") return (v as Record<string, string>)["@href"] ?? (v as Record<string, string>)["@url"];
  return undefined;
};

/** "1:02:03", "62:03" or "3723" → seconds. */
export function parseDuration(v: unknown): number | undefined {
  const s = text(v);
  if (!s) return undefined;
  const parts = s.split(":").map(Number);
  if (parts.some((p) => !Number.isFinite(p))) return undefined;
  return parts.reduce((acc, p) => acc * 60 + p, 0);
}

export function parseFeed(xml: string): Feed {
  const doc = parser.parse(xml);
  const channel = doc?.rss?.channel;
  if (!channel) throw new Error("Not an RSS feed (no rss/channel element)");
  const items: Record<string, unknown>[] = channel.item ?? [];

  const episodes: FeedEpisode[] = [];
  items.forEach((item, feedIndex) => {
    const enclosure = Array.isArray(item.enclosure) ? item.enclosure[0] : (item.enclosure as Record<string, string> | undefined);
    const audioUrl = enclosure?.["@url"];
    if (!audioUrl) return; // not an audio episode
    const pub = text(item.pubDate);
    const pubDate = pub ? new Date(pub) : undefined;
    episodes.push({
      guid: text(item.guid) ?? audioUrl,
      title: text(item.title) ?? text(item["itunes:title"]) ?? `Episode ${feedIndex + 1}`,
      pubDate: pubDate && !isNaN(pubDate.getTime()) ? pubDate : undefined,
      season: int(item["itunes:season"]) ?? int(item["podcast:season"]),
      episode: int(item["itunes:episode"]) ?? int(item["podcast:episode"]),
      episodeType: text(item["itunes:episodeType"])?.toLowerCase(),
      audioUrl,
      audioBytes: int(enclosure?.["@length"]) || undefined,
      imageUrl: href(item["itunes:image"]),
      durationSec: parseDuration(item["itunes:duration"]),
      feedIndex,
    });
  });

  return {
    title: text(channel.title) ?? "Podcast",
    description: text(channel.description) ?? text(channel["itunes:summary"]) ?? "",
    imageUrl: href(channel["itunes:image"]) ?? text(channel.image?.url),
    episodes,
  };
}
