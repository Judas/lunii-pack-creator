import { readFile } from "node:fs/promises";
import { availableParallelism } from "node:os";
import { join } from "node:path";
import { cachePath, download, mapLimit } from "./download/download.ts";
import { registerCardFont, renderCard, renderThumbnail } from "./media/cards.ts";
import { toLuniiMp3, type AudioOptions } from "./media/ffmpeg.ts";
import type { PackPlan } from "./model.ts";
import { buildStoryGraph, type Card, type PackAssets } from "./pack/graph.ts";
import { validateStory } from "./pack/validate.ts";
import { AssetStore, writePackZip } from "./pack/zip.ts";
import { TitleVoice } from "./tts/tts.ts";
import { packablePlan } from "./project/edit.ts";
import { coverLine, DEFAULT_TEXTS, episodeLine, seasonLine, type Texts } from "./texts.ts";

export { DEFAULT_TEXTS, type Texts };

export type Stage = "artwork" | "download" | "audio" | "voice" | "cards" | "zip";
export interface BuildProgress {
  stage: Stage;
  done: number;
  total: number;
  detail?: string;
}

export interface BuildOptions {
  out: string;
  cacheDir: string;
  /** sherpa-onnx Piper voice folder and model file name. */
  voice: { dir: string; model: string; speed?: number };
  fontPath: string;
  texts?: Partial<Texts>;
  audio?: AudioOptions;
  /** Season art overrides: season index → local image path. */
  seasonImages?: Record<number, string>;
  downloadConcurrency?: number;
  signal?: AbortSignal;
  onProgress?: (p: BuildProgress) => void;
}

export async function buildPack(fullPlan: PackPlan, opts: BuildOptions): Promise<{ out: string; episodes: number; warnings: string[] }> {
  const plan = packablePlan(fullPlan);
  const texts = { ...DEFAULT_TEXTS, ...opts.texts };
  const { signal } = opts;
  const report = (p: BuildProgress) => opts.onProgress?.(p);
  const dirs = { img: join(opts.cacheDir, "images"), dl: join(opts.cacheDir, "downloads"), audio: join(opts.cacheDir, "audio"), voice: join(opts.cacheDir, "voice") };
  const episodes = plan.seasons.flatMap((s) => s.episodes);
  if (episodes.length === 0) throw new Error("Nothing to build: no episode selected");
  const warnings: string[] = [];

  // 1. Artwork (podcast + seasons). A failed image download falls back to a plain card.
  const imageUrls = [...new Set([plan.imageUrl, ...plan.seasons.map((s) => s.imageUrl)].filter((u): u is string => !!u))];
  const images = new Map<string, Buffer>();
  let artDone = 0;
  await mapLimit(imageUrls, 4, async (url) => {
    try {
      images.set(url, await readFile(await download(url, cachePath(dirs.img, url, ".jpg"), { signal })));
    } catch (e) {
      warnings.push(`Artwork not downloaded (${url}): ${(e as Error).message}`);
    }
    report({ stage: "artwork", done: ++artDone, total: imageUrls.length });
  });
  const seasonArt = async (i: number) => {
    const local = opts.seasonImages?.[i] ?? plan.seasons[i].imagePath;
    return local ? readFile(local) : images.get(plan.seasons[i].imageUrl ?? plan.imageUrl ?? "");
  };

  // 2. Episodes download, 3. conversion to Lunii MP3. Conversion starts as soon as a file is in.
  let downloaded = 0;
  let converted = 0;
  const cpu = Math.max(1, Math.floor(availableParallelism() / 2));
  const audioSuffix = `-${opts.audio?.bitrate ?? 64}k${opts.audio?.normalize === false ? "" : "-norm"}.mp3`;
  const convertQueue: Promise<string>[] = [];
  let running = 0;
  const waiters: (() => void)[] = [];
  const slot = async () => {
    while (running >= cpu) await new Promise<void>((r) => waiters.push(r));
    running++;
  };
  const release = () => {
    running--;
    waiters.shift()?.();
  };
  const storyFiles = new Map<string, Promise<string>>();
  await mapLimit(episodes, opts.downloadConcurrency ?? 3, async (ep) => {
    const raw = await download(ep.audioUrl, cachePath(dirs.dl, ep.audioUrl, ".mp3"), {
      signal,
      onProgress: (p) => report({ stage: "download", done: downloaded, total: episodes.length, detail: `${ep.title} ${p.total ? Math.round((100 * p.received) / p.total) + "%" : ""}` }),
    });
    report({ stage: "download", done: ++downloaded, total: episodes.length, detail: ep.title });
    const job = (async () => {
      await slot();
      try {
        const out = cachePath(dirs.audio, ep.audioUrl).replace(/\.[^.]+$/, audioSuffix);
        await toLuniiMp3(raw, out, opts.audio, signal);
        report({ stage: "audio", done: ++converted, total: episodes.length, detail: ep.title });
        return out;
      } finally {
        release();
      }
    })();
    convertQueue.push(job);
    storyFiles.set(ep.guid, job);
  });
  await Promise.all(convertQueue);

  // 4. Voice for every card.
  const voice = await TitleVoice.create(opts.voice.dir, opts.voice.model, dirs.voice, opts.voice.speed);
  const lines = [
    coverLine(texts, plan.title),
    texts.seasonMenu,
    ...plan.seasons.map((s) => seasonLine(texts, s)),
    ...episodes.map((e) => episodeLine(texts, e)),
  ];
  const spoken = new Map<string, string>();
  for (const [i, line] of lines.entries()) {
    signal?.throwIfAborted();
    if (!spoken.has(line)) spoken.set(line, await voice.speak(line));
    report({ stage: "voice", done: i + 1, total: lines.length, detail: line });
  }

  // 5. Cards and assets.
  registerCardFont(opts.fontPath);
  const store = new AssetStore();
  const totalCards = 2 + plan.seasons.length + episodes.length;
  let cards = 0;
  const card = async (name: string, line: string, image: Buffer): Promise<Card> => {
    report({ stage: "cards", done: ++cards, total: totalCards, detail: name });
    return { name, image: store.addBuffer(image, ".png"), audio: await store.addFile(spoken.get(line)!) };
  };
  const coverArt = images.get(plan.imageUrl ?? "");
  const assets: PackAssets = {
    title: plan.title,
    description: plan.description,
    cover: await card(plan.title, lines[0], await renderCard({ title: plan.title, background: coverArt })),
    seasonMenu: await card(texts.seasonMenu, lines[1], await renderCard({ title: texts.seasonMenu })),
    seasons: [],
  };
  for (const [si, season] of plan.seasons.entries()) {
    const art = await seasonArt(si);
    const seasonLine = lines[2 + si];
    const episodesAssets = [];
    for (const ep of season.episodes) {
      const line = episodeLine(texts, ep);
      episodesAssets.push({
        card: await card(`Episode ${ep.number} - ${ep.title}`, line, await renderCard({ title: ep.title, number: ep.number, background: art })),
        story: await store.addFile(await storyFiles.get(ep.guid)!),
      });
    }
    assets.seasons.push({
      card: await card(season.title, seasonLine, await renderCard({ title: season.title, background: art })),
      episodes: episodesAssets,
    });
  }

  // 6. Graph, checks, zip.
  const story = buildStoryGraph(assets);
  const problems = validateStory(story, store.names());
  if (problems.length) throw new Error(`Generated pack is inconsistent:\n${problems.join("\n")}`);
  report({ stage: "zip", done: 0, total: 1 });
  await writePackZip(opts.out, story, await renderThumbnail(coverArt, plan.title), store);
  report({ stage: "zip", done: 1, total: 1 });
  return { out: opts.out, episodes: episodes.length, warnings };
}
