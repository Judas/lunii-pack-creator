// Builds an installable app with electron-builder. All targets build from macOS.
//   node scripts/package.mjs                 Windows x64 NSIS installer (same as --target=win)
//   node scripts/package.mjs --target=win|mac-arm64|mac-x64|linux
//   node scripts/package.mjs --mac-dir       unpacked macOS app for this Mac, to test packaged mode locally
//
// main/preload/worker are bundled by esbuild, so the packaged app only needs dist/ plus the
// native modules (sherpa-onnx-node, @napi-rs/canvas) for the *target* OS, installed into a
// staging folder with `npm install --os --cpu`.
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build as builder, Platform, Arch } from "electron-builder";
import { fetchFfmpeg, fetchVoice, voiceDir, VOICE } from "../../../scripts/fetch-resources.mjs";

const app = join(dirname(fileURLToPath(import.meta.url)), "..");
const root = join(app, "../..");
const TARGETS = {
  win: { os: "win32", cpu: "x64", canvas: "win32-x64-msvc", sherpa: "win-x64", builder: () => Platform.WINDOWS.createTarget("nsis", Arch.x64) },
  "mac-arm64": { os: "darwin", cpu: "arm64", canvas: "darwin-arm64", sherpa: "darwin-arm64", builder: () => Platform.MAC.createTarget("dmg", Arch.arm64) },
  "mac-x64": { os: "darwin", cpu: "x64", canvas: "darwin-x64", sherpa: "darwin-x64", builder: () => Platform.MAC.createTarget("dmg", Arch.x64) },
  linux: { os: "linux", cpu: "x64", canvas: "linux-x64-gnu", sherpa: "linux-x64", builder: () => Platform.LINUX.createTarget("AppImage", Arch.x64) },
};
const macDir = process.argv.includes("--mac-dir");
const name = macDir ? `mac-${process.arch}` : (process.argv.find((a) => a.startsWith("--target="))?.slice(9) ?? "win");
if (!TARGETS[name]) throw new Error(`Unknown target ${name}; use one of ${Object.keys(TARGETS).join(", ")}`);
const target = { ...TARGETS[name], label: macDir ? "mac" : name };
if (macDir) target.builder = () => Platform.MAC.createTarget("dir", Arch[process.arch]);
const pkgVersion = (p) => JSON.parse(readFileSync(join(root, "node_modules", p, "package.json"), "utf8")).version;
const appPkg = JSON.parse(readFileSync(join(app, "package.json"), "utf8"));
const run = (cmd, args, cwd) => execFileSync(cmd, args, { cwd, stdio: "inherit", shell: process.platform === "win32" });

// 1. Resources and bundles.
await fetchVoice();
const ffmpegDir = await fetchFfmpeg(`${target.os}-${target.cpu}`);
run("node", [join(app, "scripts/build.mjs")], app);

// 2. Staging app folder with only the runtime dependencies, for the target OS.
const staging = join(app, "release", `staging-${target.label}`);
rmSync(staging, { recursive: true, force: true });
mkdirSync(staging, { recursive: true });
cpSync(join(app, "dist"), join(staging, "dist"), { recursive: true });
writeFileSync(
  join(staging, "package.json"),
  JSON.stringify(
    {
      name: "lunii-pack-creator",
      productName: "Lunii Pack Creator",
      version: appPkg.version,
      description: "Turns podcasts into Lunii story packs",
      author: "Lunii Pack Creator",
      license: "GPL-3.0-or-later",
      main: "dist/main.cjs",
      dependencies: {
        "sherpa-onnx-node": pkgVersion("sherpa-onnx-node"),
        "@napi-rs/canvas": pkgVersion("@napi-rs/canvas"),
      },
    },
    null,
    2,
  ),
);
run("npm", ["install", "--omit=dev", "--ignore-scripts", "--no-audit", "--no-fund", "--no-package-lock", `--os=${target.os}`, `--cpu=${target.cpu}`, ...(target.os === "linux" ? ["--libc=glibc"] : [])], staging);
for (const native of [`sherpa-onnx-${target.sherpa}`, `@napi-rs/canvas-${target.canvas}`]) {
  if (!existsSync(join(staging, "node_modules", native))) throw new Error(`Native package missing in staging: ${native}`);
}

// 3. electron-builder.
const extraResources = [
  { from: voiceDir, to: `voices/${VOICE.name}` },
  { from: join(root, "resources/fonts"), to: "fonts" },
  { from: join(root, "resources/THIRD_PARTY_NOTICES.txt"), to: "THIRD_PARTY_NOTICES.txt" },
  { from: join(root, "LICENSE"), to: "LICENSE.txt" },
  { from: ffmpegDir, to: "bin" },
];
await builder({
  targets: target.builder(),
  projectDir: staging,
  config: {
    appId: "app.lunii-pack-creator",
    productName: "Lunii Pack Creator",
    electronVersion: pkgVersion("electron"),
    directories: { output: join(app, "release", target.label), buildResources: join(app, "build-resources") },
    files: ["dist/**", "package.json", "node_modules/**"],
    asar: true,
    // Chromium UI strings: English and French are enough (saves ~45 MB).
    electronLanguages: ["en-US", "fr"],
    compression: "maximum",
    publish: null,
    // Native addons and their DLLs/dylibs must live on disk, not inside app.asar.
    asarUnpack: ["node_modules/sherpa-onnx-*/**", "node_modules/@napi-rs/**"],
    // Newer NSIS bundle: ships native arm64 macOS binaries (the legacy one is Intel-only).
    toolsets: { nsis: "1.2.1", appimage: "1.0.3" },
    npmRebuild: false,
    nodeGypRebuild: false,
    extraResources,
    icon: join(app, "build-resources/icon.png"),
    win: { target: "nsis", artifactName: "Lunii-Pack-Creator-Setup-${version}.${ext}" },
    nsis: {
      oneClick: false,
      perMachine: false,
      allowToChangeInstallationDirectory: true,
      deleteAppDataOnUninstall: false,
      shortcutName: "Lunii Pack Creator",
      license: join(root, "LICENSE"),
    },
    // Not signed or notarized: macOS users have to clear the quarantine flag (see README).
    mac: { identity: null, category: "public.app-category.utilities", artifactName: "Lunii-Pack-Creator-${version}-mac-${arch}.${ext}" },
    dmg: { writeUpdateInfo: false },
    linux: { target: "AppImage", category: "AudioVideo", artifactName: "Lunii-Pack-Creator-${version}-linux-x86_64.${ext}" },
  },
});
console.log(`Done: apps/desktop/release/${target.label}`);
