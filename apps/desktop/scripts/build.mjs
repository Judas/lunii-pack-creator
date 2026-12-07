// Bundles the Electron main, preload and worker with esbuild, and the renderer with Vite.
import { build as esbuild } from "esbuild";
import { build as vite } from "vite";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { rmSync } from "node:fs";

const here = dirname(fileURLToPath(import.meta.url));
const app = join(here, "..");
rmSync(join(app, "dist"), { recursive: true, force: true });

const common = {
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node22",
  sourcemap: "inline",
  // Native modules stay as files next to the app; electron is provided at runtime.
  external: ["electron", "sherpa-onnx-node", "@napi-rs/canvas"],
  logLevel: "warning",
};
await esbuild({ ...common, entryPoints: { main: join(app, "src/main/main.ts") }, outExtension: { ".js": ".cjs" }, outdir: join(app, "dist") });
await esbuild({ ...common, entryPoints: { worker: join(app, "src/main/worker.ts") }, outExtension: { ".js": ".cjs" }, outdir: join(app, "dist") });
await esbuild({ ...common, entryPoints: { preload: join(app, "src/main/preload.ts") }, outExtension: { ".js": ".cjs" }, outdir: join(app, "dist") });
if (!process.argv.includes("--no-renderer")) await vite({ configFile: join(app, "vite.config.mts"), logLevel: "warn" });
console.log("built apps/desktop/dist");
