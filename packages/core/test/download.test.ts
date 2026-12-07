import { createServer, type Server } from "node:http";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { download } from "../src/download/download.ts";

const body = Buffer.alloc(200_000, 0).map((_, i) => i % 251);
let server: Server | undefined;
afterEach(() => server?.close());

async function serve(handler: Parameters<typeof createServer>[1]): Promise<string> {
  server = createServer(handler);
  await new Promise<void>((r) => server!.listen(0, "127.0.0.1", r));
  const { port } = server.address() as { port: number };
  return `http://127.0.0.1:${port}/episode.mp3`;
}

describe("download", () => {
  it("resumes after the connection drops mid-file", async () => {
    let requests = 0;
    const ranges: (string | undefined)[] = [];
    const url = await serve((req, res) => {
      requests++;
      ranges.push(req.headers.range);
      const start = Number(/bytes=(\d+)-/.exec(req.headers.range ?? "")?.[1] ?? 0);
      const chunk = body.subarray(start);
      res.writeHead(start ? 206 : 200, { "Content-Length": chunk.length });
      if (requests === 1) {
        res.write(chunk.subarray(0, 50_000), () => setTimeout(() => res.destroy(), 20));
      } else res.end(chunk);
    });
    const dest = join(await mkdtemp(join(tmpdir(), "lpc-dl-")), "ep.mp3");
    await download(url, dest, { retryDelaysMs: [10] });
    expect(Buffer.compare(await readFile(dest), body)).toBe(0);
    expect(requests).toBe(2);
    expect(ranges[1]).toMatch(/^bytes=\d+-$/);
  });

  it("does not retry a 404", async () => {
    let requests = 0;
    const url = await serve((_req, res) => (requests++, res.writeHead(404).end()));
    const dest = join(await mkdtemp(join(tmpdir(), "lpc-dl-")), "ep.mp3");
    await expect(download(url, dest, { retryDelaysMs: [10, 10] })).rejects.toThrow(/HTTP 404/);
    expect(requests).toBe(1);
  });
});
