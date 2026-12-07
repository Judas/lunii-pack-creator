import { createHash } from "node:crypto";
import type { ActionNode, ControlSettings, Position, StageNode, StoryJson } from "./story-json.ts";

/** An image + audio pair, as asset file names inside assets/. */
export interface Card {
  name: string;
  image: string;
  audio: string;
}
export interface EpisodeAssets {
  card: Card;
  /** Episode audio file name. */
  story: string;
}
export interface SeasonAssets {
  card: Card;
  episodes: EpisodeAssets[];
}
export interface PackAssets {
  title: string;
  description: string;
  cover: Card;
  /** "Choose a season" card. Only used when there are 2+ seasons. */
  seasonMenu: Card;
  seasons: SeasonAssets[];
}

const ctrl = (wheel: boolean, ok: boolean, home: boolean, pause: boolean, autoplay: boolean): ControlSettings => ({
  wheel, ok, home, pause, autoplay,
});
const COVER = ctrl(true, true, false, false, false);
const MENU = ctrl(true, true, true, false, true);
const CARD = ctrl(true, true, true, false, false);
const STORY = ctrl(false, false, true, true, true);

/** Deterministic UUID from a path, so rebuilding the same podcast gives the same ids. */
export function stableUuid(seed: string): string {
  const h = createHash("sha1").update(seed).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-${((parseInt(h[16], 16) & 3) | 8).toString(16)}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/**
 * Builds the fixed OLMA layout:
 *   cover → [season menu →] season card → episode card → episode audio
 * After an episode ends: next episode card; after a season's last episode: next season card;
 * after the very last episode: back to the root menu. Home always goes to the root menu.
 * With a single season, the season menu and season card are skipped.
 */
export function buildStoryGraph(pack: PackAssets, seed = pack.title): StoryJson {
  const id = (path: string) => stableUuid(`${seed}/${path}`);
  const stages: StageNode[] = [];
  const actions: ActionNode[] = [];
  const pos = (x: number, y: number): Position => ({ x: x * 400, y: y * 160 });
  const multiSeason = pack.seasons.length > 1;

  const coverId = id("cover");
  const rootAction = id("action/root");
  const seasonsAction = id("action/seasons");
  const epsAction = (s: number) => id(`action/season/${s}`);

  // Root menu = what "home" returns to: season menu, or the episode list of the only season.
  const rootOptions: string[] = [];
  const home = { actionNode: rootAction, optionIndex: 0 };

  stages.push({
    uuid: coverId, type: "cover", name: pack.title, position: pos(0, 0),
    image: pack.cover.image, audio: pack.cover.audio,
    okTransition: { actionNode: rootAction, optionIndex: 0 }, homeTransition: null,
    controlSettings: COVER, squareOne: true,
  });

  if (multiSeason) {
    const menuId = id("season-menu");
    rootOptions.push(menuId);
    stages.push({
      uuid: menuId, type: "stage", name: pack.seasonMenu.name, position: pos(2, 0),
      image: pack.seasonMenu.image, audio: pack.seasonMenu.audio,
      okTransition: { actionNode: seasonsAction, optionIndex: 0 }, homeTransition: home,
      controlSettings: MENU,
    });
    actions.push({ id: seasonsAction, name: "Action node", position: pos(3, 0), options: [] });
  }

  pack.seasons.forEach((season, s) => {
    const seasonCardId = id(`season/${s}`);
    const yBase = s * (season.episodes.length + 2);
    if (multiSeason) {
      actions.find((a) => a.id === seasonsAction)!.options.push(seasonCardId);
      stages.push({
        uuid: seasonCardId, type: "stage", name: season.card.name, position: pos(4, yBase),
        image: season.card.image, audio: season.card.audio,
        okTransition: { actionNode: epsAction(s), optionIndex: 0 }, homeTransition: home,
        controlSettings: CARD,
      });
    }
    const epsOptions: string[] = [];
    actions.push({ id: epsAction(s), name: "Action node", position: pos(5, yBase), options: epsOptions });

    season.episodes.forEach((ep, e) => {
      const cardId = id(`season/${s}/episode/${e}`);
      const storyId = id(`season/${s}/episode/${e}/story`);
      const storyActionId = storyId.slice(0, 24) + "555555555555"; // STUdio's story-node convention
      epsOptions.push(cardId);

      let next: { actionNode: string; optionIndex: number };
      if (e + 1 < season.episodes.length) next = { actionNode: epsAction(s), optionIndex: e + 1 };
      else if (s + 1 < pack.seasons.length) next = { actionNode: seasonsAction, optionIndex: s + 1 };
      else next = home;

      stages.push({
        uuid: cardId, type: "stage", name: ep.card.name, position: pos(6, yBase + e),
        image: ep.card.image, audio: ep.card.audio,
        okTransition: { actionNode: storyActionId, optionIndex: 0 }, homeTransition: home,
        controlSettings: CARD,
      });
      actions.push({
        id: storyActionId, type: "story.storyaction", groupId: storyId, name: `${ep.card.name}.storyaction`,
        position: pos(7, yBase + e), options: [storyId],
      });
      stages.push({
        uuid: storyId, type: "story", name: ep.card.name, position: null,
        image: null, audio: ep.story,
        okTransition: next, homeTransition: home,
        controlSettings: STORY, groupId: storyId,
      });
    });
  });

  // Single season: the root action *is* the episode list, so reuse it instead of a 1-option hop.
  if (!multiSeason) {
    const eps = actions.find((a) => a.id === epsAction(0))!;
    stages[0].okTransition = { actionNode: eps.id, optionIndex: 0 };
    for (const st of stages) {
      if (st.homeTransition?.actionNode === rootAction) st.homeTransition = { actionNode: eps.id, optionIndex: 0 };
      if (st.okTransition?.actionNode === rootAction) st.okTransition = { actionNode: eps.id, optionIndex: 0 };
    }
  } else {
    actions.unshift({ id: rootAction, name: "Action node", position: pos(1, 0), options: rootOptions });
  }

  return {
    format: "v1", title: pack.title, version: 1, description: pack.description,
    nightModeAvailable: false, stageNodes: stages, actionNodes: actions,
  };
}
