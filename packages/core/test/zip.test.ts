import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { crc32 } from "node:zlib";
import { expect, it } from "vitest";
import { AssetStore, writePackZip } from "../src/pack/zip.ts";

/**
 * Reads local headers front to back, like STUdio's streaming ZipArchiveInputStream:
 * sizes must be known from the header itself, so data descriptors are not allowed.
 */
function readStreaming(zip: Buffer) {
  const entries: { name: string; flags: number; method: number; data: Buffer; crc: number }[] = [];
  let p = 0;
  while (zip.readUInt32LE(p) === 0x04034b50) {
    const flags = zip.readUInt16LE(p + 6);
    const method = zip.readUInt16LE(p + 8);
    const crc = zip.readUInt32LE(p + 14);
    const size = zip.readUInt32LE(p + 18);
    const nameLen = zip.readUInt16LE(p + 26);
    const extraLen = zip.readUInt16LE(p + 28);
    const name = zip.subarray(p + 30, p + 30 + nameLen).toString("utf8");
    const start = p + 30 + nameLen + extraLen;
    entries.push({ name, flags, method, crc, data: zip.subarray(start, start + size) });
    p = start + size;
  }
  expect(zip.readUInt32LE(p)).toBe(0x02014b50); // central directory follows the last entry
  return entries;
}

it("writes a zip STUdio can stream: stored entries, sizes and CRC in local headers", async () => {
  const dir = await mkdtemp(join(tmpdir(), "lpc-zip-"));
  const audio = join(dir, "episode.mp3");
  await writeFile(audio, Buffer.alloc(300_000, 7)); // bigger than one read chunk
  const store = new AssetStore();
  const mp3 = await store.addFile(audio);
  const png = store.addBuffer(Buffer.from("fake png"), ".png");
  const out = join(dir, "pack.zip");
  await writePackZip(out, { format: "v1" }, Buffer.from("thumb"), store);

  const entries = readStreaming(await readFile(out));
  expect(entries.map((e) => e.name)).toEqual(["assets/", `assets/${mp3}`, `assets/${png}`, "thumbnail.png", "story.json"]);
  for (const e of entries) {
    expect(e.flags & 0x08, `${e.name} uses a data descriptor`).toBe(0);
    expect(e.method, `${e.name} is not stored`).toBe(0);
    expect(crc32(e.data) >>> 0, `${e.name} CRC`).toBe(e.crc);
  }
  expect(entries[1].data.length).toBe(300_000);
  expect(JSON.parse(entries[4].data.toString())).toEqual({ format: "v1" });
});
