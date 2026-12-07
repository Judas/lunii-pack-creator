import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, open, rename, rm } from "node:fs/promises";
import { dirname, extname } from "node:path";
import { crc32 } from "node:zlib";

interface Entry {
  path?: string;
  data?: Buffer;
  crc: number;
  size: number;
}

/** Content-addressed asset store: same bytes → same name, like STUdio's exports. */
export class AssetStore {
  readonly files = new Map<string, Entry>();

  /** Reads the file once to get its name (SHA-1), CRC-32 and size. */
  async addFile(path: string): Promise<string> {
    const hash = createHash("sha1");
    let crc = 0;
    let size = 0;
    for await (const chunk of createReadStream(path)) {
      hash.update(chunk as Buffer);
      crc = crc32(chunk as Buffer, crc);
      size += (chunk as Buffer).length;
    }
    const name = `${hash.digest("hex")}${extname(path).toLowerCase()}`;
    this.files.set(name, { path, crc, size });
    return name;
  }

  addBuffer(data: Buffer, ext: string): string {
    const name = `${createHash("sha1").update(data).digest("hex")}${ext}`;
    this.files.set(name, { data, crc: crc32(data), size: data.length });
    return name;
  }

  names(): Set<string> {
    return new Set(this.files.keys());
  }
}

const MAX32 = 0xffffffff;

/** MS-DOS date/time fields used by zip headers. */
function dosDateTime(d = new Date()): { time: number; date: number } {
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2),
    date: ((Math.max(1980, d.getFullYear()) - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

/**
 * Writes a STUdio pack zip: story.json, thumbnail.png, assets/.
 *
 * Every entry is STORED with its CRC-32 and size in the local header and no data descriptor.
 * STUdio reads packs with commons-compress's streaming ZipArchiveInputStream, which rejects
 * stored entries that use data descriptors ("Unsupported feature data descriptor"); yazl
 * writes those for any file streamed from disk. Packs must stay under 4 GiB (no ZIP64).
 */
export async function writePackZip(out: string, storyJson: unknown, thumbnail: Buffer, assets: AssetStore): Promise<void> {
  await mkdir(dirname(out), { recursive: true });
  const story = Buffer.from(JSON.stringify(storyJson, null, 2));
  const entries: [string, Entry | null][] = [
    ["assets/", null],
    ...[...assets.files].map(([name, e]) => [`assets/${name}`, e] as [string, Entry]),
    ["thumbnail.png", { data: thumbnail, crc: crc32(thumbnail), size: thumbnail.length }],
    ["story.json", { data: story, crc: crc32(story), size: story.length }],
  ];
  if (entries.length > 0xffff) throw new Error(`Too many files for a zip without ZIP64 (${entries.length})`);

  const { time, date } = dosDateTime();
  const tmp = `${out}.part`;
  const fh = await open(tmp, "w");
  let offset = 0;
  const write = async (buf: Buffer) => {
    await fh.write(buf);
    offset += buf.length;
  };
  const central: Buffer[] = [];

  try {
    for (const [name, e] of entries) {
      const nameBuf = Buffer.from(name, "utf8");
      const utf8 = /[^\x20-\x7e]/.test(name) ? 0x0800 : 0;
      const crc = e?.crc ?? 0;
      const size = e?.size ?? 0;
      if (offset > MAX32 || size > MAX32) throw new Error("Pack larger than 4 GiB is not supported");

      const local = Buffer.alloc(30);
      local.writeUInt32LE(0x04034b50, 0);
      local.writeUInt16LE(10, 4); // version needed: 1.0 (stored)
      local.writeUInt16LE(utf8, 6); // flags: no data descriptor (bit 3 clear)
      local.writeUInt16LE(0, 8); // method: stored
      local.writeUInt16LE(time, 10);
      local.writeUInt16LE(date, 12);
      local.writeUInt32LE(crc >>> 0, 14);
      local.writeUInt32LE(size, 18); // compressed size
      local.writeUInt32LE(size, 22); // uncompressed size
      local.writeUInt16LE(nameBuf.length, 26);
      local.writeUInt16LE(0, 28);

      const cd = Buffer.alloc(46);
      cd.writeUInt32LE(0x02014b50, 0);
      cd.writeUInt16LE(20, 4); // version made by
      cd.writeUInt16LE(10, 6);
      cd.writeUInt16LE(utf8, 8);
      cd.writeUInt16LE(0, 10);
      cd.writeUInt16LE(time, 12);
      cd.writeUInt16LE(date, 14);
      cd.writeUInt32LE(crc >>> 0, 16);
      cd.writeUInt32LE(size, 20);
      cd.writeUInt32LE(size, 24);
      cd.writeUInt16LE(nameBuf.length, 28);
      cd.writeUInt32LE(e ? 0 : 0x10, 38); // external attrs: MS-DOS directory flag for "assets/"
      cd.writeUInt32LE(offset, 42);
      central.push(cd, nameBuf);

      await write(local);
      await write(nameBuf);
      if (e?.data) await write(e.data);
      else if (e?.path) {
        let copied = 0;
        for await (const chunk of createReadStream(e.path)) {
          await write(chunk as Buffer);
          copied += (chunk as Buffer).length;
        }
        if (copied !== size) throw new Error(`${e.path} changed while building the pack`);
      }
    }

    const cdOffset = offset;
    const cdBuf = Buffer.concat(central);
    await write(cdBuf);
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(entries.length, 8);
    end.writeUInt16LE(entries.length, 10);
    end.writeUInt32LE(cdBuf.length, 12);
    end.writeUInt32LE(cdOffset, 16);
    await write(end);
    await fh.close();
  } catch (err) {
    await fh.close().catch(() => {});
    await rm(tmp, { force: true });
    throw err;
  }
  await rename(tmp, out);
}
