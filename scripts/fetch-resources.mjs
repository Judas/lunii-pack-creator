// Downloads the binary resources the app needs into .cache/ (idempotent).
//   node scripts/fetch-resources.mjs                         voice only (development)
//   node scripts/fetch-resources.mjs --win                   voice + Windows ffmpeg.exe
//   node scripts/fetch-resources.mjs --ffmpeg=linux-x64,…    voice + ffmpeg for those platforms
// Uses `tar`, which reads .zip, .tar.xz and .tar.bz2 on macOS and Windows 10+ (bsdtar).
import { execFileSync } from "node:child_process";
import { chmodSync, copyFileSync, createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const cache = join(root, ".cache");

export const VOICE = {
  name: "vits-piper-fr_FR-siwis-medium",
  url: "https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/vits-piper-fr_FR-siwis-medium.tar.bz2",
};

// ffmpeg per packaged platform ("<os>-<cpu>", as in Node). Windows and Linux: LGPL builds with
// libmp3lame from FFmpeg-Builds. macOS: the static builds redistributed by the ffmpeg-static
// project (FFmpeg-Builds has none for macOS).
const FFB = "https://github.com/FFmpeg-Builds/FFmpeg-Builds/releases/download/latest";
const FFS = "https://github.com/eugeneware/ffmpeg-static/releases/download/b6.1.1";
export const FFMPEG = {
  "win32-x64": { url: `${FFB}/ffmpeg-n8.1-latest-win64-lgpl-8.1.zip`, archive: "ffmpeg-win64-lgpl.zip", bin: "ffmpeg.exe" },
  "linux-x64": { url: `${FFB}/ffmpeg-n8.1-latest-linux64-lgpl-8.1.tar.xz`, archive: "ffmpeg-linux64-lgpl.tar.xz", bin: "ffmpeg" },
  "darwin-x64": { url: `${FFS}/ffmpeg-darwin-x64.gz`, license: `${FFS}/darwin-x64.LICENSE`, archive: "ffmpeg-darwin-x64.gz", bin: "ffmpeg" },
  "darwin-arm64": { url: `${FFS}/ffmpeg-darwin-arm64.gz`, license: `${FFS}/darwin-arm64.LICENSE`, archive: "ffmpeg-darwin-arm64.gz", bin: "ffmpeg" },
};
export const ffmpegDir = (platform) => join(cache, "resources", `${platform}-ffmpeg`);

// On Windows, Git Bash puts GNU tar first on PATH, and it can't read .zip: use the system bsdtar.
const TAR = process.platform === "win32" ? join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe") : "tar";

export const voiceDir = join(cache, "voices", VOICE.name);

async function download(url, dest) {
  mkdirSync(dirname(dest), { recursive: true });
  console.log(`Downloading ${url}`);
  const res = await fetch(url, { redirect: "follow" });
  if (!res.ok || !res.body) throw new Error(`HTTP ${res.status} for ${url}`);
  await pipeline(Readable.fromWeb(res.body), createWriteStream(`${dest}.part`));
  renameSync(`${dest}.part`, dest);
}

export async function fetchVoice() {
  if (existsSync(join(voiceDir, "tokens.txt"))) return;
  const archive = join(cache, "dl", `${VOICE.name}.tar.bz2`);
  if (!existsSync(archive)) await download(VOICE.url, archive);
  mkdirSync(join(cache, "voices"), { recursive: true });
  execFileSync(TAR, ["-xf", archive, "-C", join(cache, "voices")], { stdio: "inherit" });
}

/** Unpacks ffmpeg and its LICENSE.txt into ffmpegDir(platform) and returns that folder. */
export async function fetchFfmpeg(platform) {
  const spec = FFMPEG[platform];
  if (!spec) throw new Error(`No ffmpeg build configured for ${platform}`);
  const dir = ffmpegDir(platform);
  if (existsSync(join(dir, spec.bin))) return dir;
  const archive = join(cache, "dl", spec.archive);
  if (!existsSync(archive)) await download(spec.url, archive);
  mkdirSync(dir, { recursive: true });
  if (spec.license) {
    // Single gzipped binary plus a separate license file.
    writeFileSync(join(dir, spec.bin), gunzipSync(readFileSync(archive)));
    const license = join(cache, "dl", `${spec.archive}.LICENSE`);
    if (!existsSync(license)) await download(spec.license, license);
    copyFileSync(license, join(dir, "LICENSE.txt"));
  } else {
    // FFmpeg-Builds archive: <top>/bin/ffmpeg[.exe] and <top>/LICENSE.txt.
    const tmp = join(cache, "dl", "ffmpeg-extract");
    rmSync(tmp, { recursive: true, force: true });
    mkdirSync(tmp, { recursive: true });
    execFileSync(TAR, ["-xf", archive, "-C", tmp], { stdio: "inherit" });
    const top = join(tmp, readdirSync(tmp)[0]);
    renameSync(join(top, "bin", spec.bin), join(dir, spec.bin));
    renameSync(join(top, "LICENSE.txt"), join(dir, "LICENSE.txt"));
    rmSync(tmp, { recursive: true, force: true });
  }
  chmodSync(join(dir, spec.bin), 0o755);
  return dir;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await fetchVoice();
  const arg = process.argv.find((a) => a.startsWith("--ffmpeg="));
  const platforms = [...(arg ? arg.slice("--ffmpeg=".length).split(",") : []), ...(process.argv.includes("--win") ? ["win32-x64"] : [])];
  for (const p of platforms) await fetchFfmpeg(p);
  console.log("Resources ready in .cache/");
}
