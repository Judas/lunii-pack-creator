/** A podcast episode as read from the feed. */
export interface FeedEpisode {
  guid: string;
  title: string;
  pubDate?: Date;
  season?: number;
  episode?: number;
  episodeType?: "full" | "trailer" | "bonus" | string;
  audioUrl: string;
  audioBytes?: number;
  imageUrl?: string;
  durationSec?: number;
  /** Position in the feed (0 = first item in the XML). */
  feedIndex: number;
}

export interface Feed {
  title: string;
  description: string;
  imageUrl?: string;
  episodes: FeedEpisode[];
}

/** One episode as it will appear in the pack. */
export interface PackEpisode {
  guid: string;
  title: string;
  /** Number shown on the card and spoken, e.g. "00". */
  number: string;
  audioUrl: string;
  imageUrl?: string;
  durationSec?: number;
  /** Unticked in the review step: kept in the project, left out of the pack. */
  excluded?: boolean;
  /** Appeared in the feed since the project was created. */
  isNew?: boolean;
}

export interface PackSeason {
  /** Season number from the feed, or the index when unknown. */
  key: number;
  title: string;
  number: string;
  imageUrl?: string;
  /** Local image chosen by the user; wins over imageUrl. */
  imagePath?: string;
  episodes: PackEpisode[];
}

/** The arranged pack before any media is produced. */
export interface PackPlan {
  title: string;
  description: string;
  imageUrl?: string;
  seasons: PackSeason[];
}
