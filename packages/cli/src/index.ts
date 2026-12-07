#!/usr/bin/env node
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { buildPack, groupFeed, packablePlan, parseFeed, renumber, resolveFeedUrl, type PackPlan } from "../../core/src/index.ts";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");

const HELP = `Usage:
  lunii-pack plan  <rss-url|apple-url|feed.xml> [-o plan.json]   arrange episodes, print or save the plan
  lunii-pack build <rss-url|apple-url|feed.xml|plan.json> -o pack.zip [options]

Options:
  -o, --out <file>          output file
  --limit <n>               keep only the first n episodes of each season (quick tests)
  --exclude <regex>         drop episodes whose title matches (case-insensitive)
  --season-image <i=path>   custom art for season i (1-based), repeatable
  --bitrate <kbps>          episode MP3 bitrate (default 64)
  --no-normalize            skip loudness normalization
  --cache <dir>             cache folder (default .cache/build)`;

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    out: { type: "string", short: "o" },
    limit: { type: "string" },
    exclude: { type: "string" },
    "season-image": { type: "string", multiple: true },
    bitrate: { type: "string" },
    "no-normalize": { type: "boolean" },
    cache: { type: "string" },
    help: { type: "boolean", short: "h" },
  },
});

async function loadPlan(input: string): Promise<PackPlan> {
  if (input.endsWith(".json")) return JSON.parse(await readFile(input, "utf8"));
  const xml = existsSync(input) ? await readFile(input, "utf8") : await (await fetch(await resolveFeedUrl(input))).text();
  return groupFeed(parseFeed(xml));
}

function applyFilters(plan: PackPlan): PackPlan {
  const exclude = values.exclude ? new RegExp(values.exclude, "i") : undefined;
  const limit = values.limit ? Number(values.limit) : undefined;
  const seasons = plan.seasons
    .map((s) => ({ ...s, episodes: s.episodes.map((e) => (exclude?.test(e.title) ? { ...e, excluded: true } : e)) }))
    .map((s) => {
      let kept = 0;
      return { ...s, episodes: s.episodes.map((e) => (!e.excluded && limit != null && kept++ >= limit ? { ...e, excluded: true } : e)) };
    });
  return renumber({ ...plan, seasons });
}

function printPlan(full: PackPlan) {
  const plan = packablePlan(full);
  console.log(`${plan.title}: ${plan.seasons.length} season(s)`);
  for (const s of plan.seasons) {
    console.log(`  ${s.title} (${s.episodes.length} episodes)`);
    for (const e of s.episodes) console.log(`    ${e.number}  ${e.title}`);
  }
}

async function main() {
  const [cmd, input] = positionals;
  if (values.help || !cmd || !input) return console.log(HELP);
  const plan = applyFilters(await loadPlan(input));

  if (cmd === "plan") {
    if (values.out) {
      await writeFile(values.out, JSON.stringify(plan, null, 2));
      console.log(`Plan written to ${values.out}. Edit it, then run: build ${values.out} -o pack.zip`);
    } else printPlan(plan);
    return;
  }
  if (cmd !== "build") return console.log(HELP);
  if (!values.out) throw new Error("build needs -o pack.zip");

  const seasonImages: Record<number, string> = {};
  for (const s of values["season-image"] ?? []) {
    const [i, path] = s.split("=");
    seasonImages[Number(i) - 1] = resolve(path);
  }
  printPlan(plan);
  const ac = new AbortController();
  process.on("SIGINT", () => ac.abort());
  let last = "";
  const t0 = Date.now();
  const result = await buildPack(plan, {
    out: resolve(values.out),
    cacheDir: resolve(values.cache ?? join(root, ".cache/build")),
    voice: { dir: join(root, ".cache/voices/vits-piper-fr_FR-siwis-medium"), model: "fr_FR-siwis-medium.onnx" },
    fontPath: join(root, "resources/fonts/Quicksand-Bold.ttf"),
    audio: { bitrate: values.bitrate ? Number(values.bitrate) : undefined, normalize: !values["no-normalize"] },
    seasonImages,
    signal: ac.signal,
    onProgress: (p) => {
      const line = `[${p.stage}] ${p.done}/${p.total}`;
      if (line !== last) process.stdout.write(`\r${line.padEnd(30)}${(p.detail ?? "").slice(0, 60).padEnd(60)}`);
      last = line;
    },
  });
  console.log(`\nDone in ${Math.round((Date.now() - t0) / 1000)}s: ${result.out} (${result.episodes} episodes)`);
  for (const w of result.warnings) console.warn(`⚠ ${w}`);
}

main().catch((e) => {
  console.error(`\nError: ${e.message}`);
  process.exit(1);
});
