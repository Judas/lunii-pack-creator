import { spawn } from "node:child_process";
import { mkdir, rename, stat } from "node:fs/promises";
import { dirname } from "node:path";

/** ffmpeg binary: LPC_FFMPEG env var (bundled build sets it), else ffmpeg on PATH. */
export const ffmpegPath = () => process.env.LPC_FFMPEG || "ffmpeg";

export interface AudioOptions {
  /** MP3 bitrate in kbit/s (default 64: speech, mono). */
  bitrate?: number;
  /** EBU R128 loudness normalization so episodes play at the same volume (default true). */
  normalize?: boolean;
}

export function runFfmpeg(args: string[], signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const p = spawn(ffmpegPath(), ["-hide_banner", "-loglevel", "error", "-y", ...args], { signal });
    let err = "";
    p.stderr.on("data", (d) => (err += d));
    p.on("error", (e) =>
      reject((e as NodeJS.ErrnoException).code === "ENOENT" ? new Error("ffmpeg not found (install it or set LPC_FFMPEG)") : e),
    );
    p.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg exited with ${code}: ${err.trim()}`))));
  });
}

/**
 * Converts any audio file to what STUdio and the Lunii expect: MP3, mono, 44.1 kHz,
 * no embedded cover art or tags. Writes atomically and skips work when `out` exists.
 */
export async function toLuniiMp3(input: string, out: string, opts: AudioOptions = {}, signal?: AbortSignal): Promise<string> {
  if (await stat(out).catch(() => null)) return out;
  await mkdir(dirname(out), { recursive: true });
  const tmp = `${out}.tmp.mp3`;
  const filters = opts.normalize === false ? [] : ["-af", "loudnorm=I=-16:TP=-1.5:LRA=11"];
  await runFfmpeg(
    ["-i", input, "-map", "0:a:0", "-vn", "-map_metadata", "-1", ...filters,
     "-ac", "1", "-ar", "44100", "-c:a", "libmp3lame", "-b:a", `${opts.bitrate ?? 64}k`, "-id3v2_version", "0", tmp],
    signal,
  );
  await rename(tmp, out);
  return out;
}
