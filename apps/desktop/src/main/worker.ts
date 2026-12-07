/**
 * Background process (Electron utilityProcess) for everything slow or native:
 * pack builds, card previews and voice previews. Keeps the window responsive.
 */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  buildPack, cachePath, download, registerCardFont, renderCard, TitleVoice, type PackPlan,
} from "../../../../packages/core/src/index.ts";
import type { CardPreviewSpec, Settings } from "../shared/api.ts";

interface Paths {
  cacheDir: string;
  voiceDir: string;
  voiceModel: string;
  fontPath: string;
}

type Request =
  | { id: number; type: "init"; paths: Paths }
  | { id: number; type: "previewCard"; spec: CardPreviewSpec }
  | { id: number; type: "previewVoice"; text: string; speed: number }
  | { id: number; type: "build"; plan: PackPlan; out: string; settings: Settings }
  | { id: number; type: "cancel" };

const port = process.parentPort;
let paths: Paths;
let voice: { speed: number; v: Promise<TitleVoice> } | undefined;
let build: AbortController | undefined;

const send = (msg: unknown) => port.postMessage(msg);

const getVoice = (speed: number) => {
  if (!voice || voice.speed !== speed)
    voice = { speed, v: TitleVoice.create(paths.voiceDir, paths.voiceModel, join(paths.cacheDir, "voice"), speed) };
  return voice.v;
};

async function background(spec: CardPreviewSpec): Promise<Buffer | undefined> {
  if (spec.imagePath) return readFile(spec.imagePath);
  if (!spec.imageUrl) return undefined;
  try {
    return await readFile(await download(spec.imageUrl, cachePath(join(paths.cacheDir, "images"), spec.imageUrl, ".jpg")));
  } catch {
    return undefined;
  }
}

async function handle(req: Request): Promise<unknown> {
  switch (req.type) {
    case "init":
      paths = req.paths;
      registerCardFont(paths.fontPath);
      return true;
    case "previewCard": {
      const png = await renderCard({ title: req.spec.title, number: req.spec.number, background: await background(req.spec) });
      return `data:image/png;base64,${png.toString("base64")}`;
    }
    case "previewVoice": {
      const mp3 = await (await getVoice(req.speed)).speak(req.text);
      return `data:audio/mpeg;base64,${(await readFile(mp3)).toString("base64")}`;
    }
    case "cancel":
      build?.abort();
      return true;
    case "build": {
      if (build) throw new Error("A build is already running");
      build = new AbortController();
      const { settings } = req;
      // Runs in the background; progress and the result are pushed as events.
      buildPack(req.plan, {
        out: req.out,
        cacheDir: paths.cacheDir,
        voice: { dir: paths.voiceDir, model: paths.voiceModel, speed: settings.voiceSpeed },
        fontPath: paths.fontPath,
        texts: settings.texts,
        audio: { bitrate: settings.bitrate, normalize: settings.normalize },
        signal: build.signal,
        onProgress: (progress) => send({ event: { type: "progress", progress } }),
      })
        .then((r) => send({ event: { type: "done", out: r.out, episodes: r.episodes, warnings: r.warnings } }))
        .catch((e: Error) =>
          send({ event: { type: "error", message: e.message, cancelled: build?.signal.aborted ?? false } }),
        )
        .finally(() => (build = undefined));
      return true;
    }
  }
}

port.on("message", async ({ data }: { data: Request }) => {
  try {
    send({ id: data.id, result: await handle(data) });
  } catch (e) {
    send({ id: data.id, error: (e as Error).message });
  }
});
