import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir, rename, stat } from "node:fs/promises";
import { dirname, extname, join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

export interface DownloadProgress {
  url: string;
  received: number;
  total?: number;
}

const extFromUrl = (url: string, fallback: string) => {
  const e = extname(new URL(url).pathname).toLowerCase();
  return /^\.[a-z0-9]{2,4}$/.test(e) ? e : fallback;
};

/** Cache path for a URL: <dir>/<sha1(url)>.<ext>. */
export function cachePath(dir: string, url: string, fallbackExt = ".bin"): string {
  return join(dir, createHash("sha1").update(url).digest("hex") + extFromUrl(url, fallbackExt));
}

type DownloadOptions = { signal?: AbortSignal; onProgress?: (p: DownloadProgress) => void; retryDelaysMs?: number[] };

class HttpError extends Error {
  constructor(readonly status: number, url: string) {
    super(`Download failed (HTTP ${status}): ${url}`);
  }
}

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => (clearTimeout(t), reject(signal.reason)), { once: true });
  });

/**
 * Downloads a URL to `dest`, resuming a partial `.part` file with an HTTP Range request.
 * Skips the download when `dest` already exists. Follows redirects (tracking prefixes).
 * Network errors, 5xx and 429 are retried (resuming from what was received); 4xx are not.
 */
export async function download(url: string, dest: string, opts: DownloadOptions = {}): Promise<string> {
  const delays = opts.retryDelaysMs ?? [1000, 3000, 10000];
  for (let attempt = 0; ; attempt++) {
    try {
      return await downloadOnce(url, dest, opts);
    } catch (err) {
      if (opts.signal?.aborted) throw err;
      const retryable = !(err instanceof HttpError) || err.status >= 500 || err.status === 429;
      if (!retryable || attempt >= delays.length) {
        if (err instanceof HttpError) throw err;
        const cause = (err as { cause?: { code?: string; message?: string } }).cause;
        throw new Error(`Download failed (${cause?.code ?? cause?.message ?? (err as Error).message}): ${url}`, { cause: err });
      }
      await sleep(delays[attempt], opts.signal);
    }
  }
}

async function downloadOnce(url: string, dest: string, opts: DownloadOptions): Promise<string> {
  if (await stat(dest).catch(() => null)) return dest;
  await mkdir(dirname(dest), { recursive: true });
  const part = `${dest}.part`;
  const have = (await stat(part).catch(() => null))?.size ?? 0;

  const res = await fetch(url, {
    signal: opts.signal,
    redirect: "follow",
    headers: { "User-Agent": "LuniiPackCreator/0.1", ...(have > 0 ? { Range: `bytes=${have}-` } : {}) },
  });
  if (!res.ok || !res.body) throw new HttpError(res.status, url);
  const resumed = res.status === 206;
  const length = Number(res.headers.get("content-length")) || undefined;
  const total = length != null ? length + (resumed ? have : 0) : undefined;

  let received = resumed ? have : 0;
  const body = Readable.fromWeb(res.body as never);
  body.on("data", (chunk: Buffer) => {
    received += chunk.length;
    opts.onProgress?.({ url, received, total });
  });
  await pipeline(body, createWriteStream(part, { flags: resumed ? "a" : "w" }), { signal: opts.signal });
  await rename(part, dest);
  return dest;
}

/** Runs async jobs with a concurrency limit, preserving result order. */
export async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T, i: number) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}
