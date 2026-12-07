// Checks a generated pack zip without dependencies:
//  - readable front to back like STUdio (stored entries, no data descriptors, CRCs match)
//  - story.json present, every transition and asset reference resolves
// Usage: node scripts/check-pack.mjs pack.zip [minEpisodes]
import { readFileSync } from "node:fs";
import { crc32 } from "node:zlib";

const [file, minEpisodes = "1"] = process.argv.slice(2);
const zip = readFileSync(file);
const entries = new Map();
let p = 0;
while (zip.readUInt32LE(p) === 0x04034b50) {
  const flags = zip.readUInt16LE(p + 6);
  const method = zip.readUInt16LE(p + 8);
  const crc = zip.readUInt32LE(p + 14);
  const size = zip.readUInt32LE(p + 18);
  const name = zip.subarray(p + 30, p + 30 + zip.readUInt16LE(p + 26)).toString("utf8");
  const start = p + 30 + zip.readUInt16LE(p + 26) + zip.readUInt16LE(p + 28);
  const data = zip.subarray(start, start + size);
  if (flags & 0x08) throw new Error(`${name}: uses a data descriptor (STUdio rejects this)`);
  if (method !== 0) throw new Error(`${name}: not stored (method ${method})`);
  if ((crc32(data) >>> 0) !== crc) throw new Error(`${name}: CRC mismatch`);
  entries.set(name, data);
  p = start + size;
}
if (zip.readUInt32LE(p) !== 0x02014b50) throw new Error("No central directory after the last entry");

const story = JSON.parse(entries.get("story.json")?.toString() ?? "null");
if (!story) throw new Error("story.json missing");
if (!entries.has("thumbnail.png")) throw new Error("thumbnail.png missing");
const stages = new Map(story.stageNodes.map((s) => [s.uuid, s]));
const actions = new Map(story.actionNodes.map((a) => [a.id, a]));
for (const s of story.stageNodes) {
  for (const t of [s.okTransition, s.homeTransition]) {
    if (!t) continue;
    const a = actions.get(t.actionNode);
    if (!a || !stages.has(a.options[t.optionIndex])) throw new Error(`${s.name}: broken transition`);
  }
  for (const f of [s.image, s.audio]) if (f && !entries.has(`assets/${f}`)) throw new Error(`${s.name}: missing asset ${f}`);
}
const episodes = story.stageNodes.filter((s) => s.type === "story").length;
if (episodes < Number(minEpisodes)) throw new Error(`Only ${episodes} episode(s), expected at least ${minEpisodes}`);
console.log(`OK ${file}: ${entries.size} entries, ${story.stageNodes.length} stage nodes, ${episodes} episodes`);
