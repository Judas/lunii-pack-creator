import { app, BrowserWindow, dialog, ipcMain, shell, utilityProcess, type UtilityProcess } from "electron";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import {
  DEFAULT_TEXTS, groupFeed, mergeNewEpisodes, packablePlan, parseFeed, resolveFeedUrl,
} from "../../../../packages/core/src/index.ts";
import type { Api, BuildEvent, CardPreviewSpec, Project, ProjectSummary, Settings } from "../shared/api.ts";

const VOICE = "vits-piper-fr_FR-siwis-medium";

// Test hook: isolate scripted runs from real projects.
if (process.env.LPC_USER_DATA) app.setPath("userData", process.env.LPC_USER_DATA);

/** Where bundled resources live: repo folders in development, the installer's resources folder when packaged. */
function resourcePaths() {
  if (app.isPackaged) {
    const r = process.resourcesPath;
    const ffmpeg = join(r, "bin", process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg");
    return { voiceDir: join(r, "voices", VOICE), fontPath: join(r, "fonts", "Quicksand-Bold.ttf"), ffmpeg };
  }
  const root = resolve(app.getAppPath(), "../..");
  return { voiceDir: join(root, ".cache/voices", VOICE), fontPath: join(root, "resources/fonts/Quicksand-Bold.ttf"), ffmpeg: undefined };
}

const userDir = (...p: string[]) => join(app.getPath("userData"), ...p);
const projectFile = (id: string) => userDir("projects", `${id}.json`);

// ---------- worker ----------

let worker: UtilityProcess | undefined;
let nextId = 1;
const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
let window: BrowserWindow | undefined;

function startWorker() {
  const res = resourcePaths();
  worker = utilityProcess.fork(join(__dirname, "worker.cjs"), [], {
    serviceName: "Lunii pack builder",
    env: { ...process.env, ...(res.ffmpeg && existsSync(res.ffmpeg) ? { LPC_FFMPEG: res.ffmpeg } : {}) },
  });
  worker.on("message", (msg: { id?: number; result?: unknown; error?: string; event?: BuildEvent }) => {
    if (msg.event) return window?.webContents.send("buildEvent", msg.event);
    const p = pending.get(msg.id!);
    if (!p) return;
    pending.delete(msg.id!);
    if (msg.error) p.reject(new Error(msg.error));
    else p.resolve(msg.result);
  });
  worker.on("exit", (code) => {
    for (const p of pending.values()) p.reject(new Error(`Background process stopped (code ${code})`));
    pending.clear();
    window?.webContents.send("buildEvent", { type: "error", message: "The background process stopped unexpectedly.", cancelled: false });
    worker = undefined;
  });
  void call({ type: "init", paths: { cacheDir: userDir("cache"), voiceDir: res.voiceDir, voiceModel: "fr_FR-siwis-medium.onnx", fontPath: res.fontPath } });
}

function call<T>(msg: Record<string, unknown>): Promise<T> {
  if (!worker) startWorker();
  const id = nextId++;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
    worker!.postMessage({ id, ...msg });
  });
}

// ---------- storage ----------

async function readJson<T>(path: string, fallback: T): Promise<T> {
  try {
    return JSON.parse(await readFile(path, "utf8")) as T;
  } catch {
    return fallback;
  }
}

async function writeJson(path: string, data: unknown) {
  await mkdir(join(path, ".."), { recursive: true });
  await writeFile(path, JSON.stringify(data, null, 2));
}

const defaultSettings = (): Settings => ({
  outDir: join(app.getPath("documents"), "Lunii packs"),
  texts: DEFAULT_TEXTS,
  bitrate: 64,
  normalize: true,
  voiceSpeed: 1,
});

async function getSettings(): Promise<Settings> {
  const saved = await readJson<Partial<Settings>>(userDir("settings.json"), {});
  const d = defaultSettings();
  return { ...d, ...saved, texts: { ...d.texts, ...saved.texts } };
}

async function fetchFeed(feedUrl: string) {
  const res = await fetch(feedUrl, { headers: { "User-Agent": "LuniiPackCreator/0.1" } });
  if (!res.ok) throw new Error(`Could not load the feed (HTTP ${res.status})`);
  return parseFeed(await res.text());
}

const safeName = (s: string) => s.replace(/[<>:"/\\|?*\u0000-\u001f]/g, "").replace(/\s+/g, " ").trim().slice(0, 80) || "pack";

// ---------- IPC ----------

const handlers: Omit<Api, "onBuildEvent"> = {
  async loadFeed(input) {
    const feedUrl = await resolveFeedUrl(input);
    const id = createHash("sha1").update(feedUrl).digest("hex").slice(0, 12);
    const feed = await fetchFeed(feedUrl);
    const existing = await readJson<Project | null>(projectFile(id), null);
    if (existing) {
      const { plan, added } = mergeNewEpisodes(existing.plan, feed);
      const project = { ...existing, plan, updatedAt: new Date().toISOString() };
      await writeJson(projectFile(id), project);
      return { project, added, existed: true };
    }
    const now = new Date().toISOString();
    const project: Project = { id, feedUrl, plan: groupFeed(feed), createdAt: now, updatedAt: now };
    await writeJson(projectFile(id), project);
    return { project, added: 0, existed: false };
  },
  async refreshProject(id) {
    const project = await handlers.openProject(id);
    const { plan, added } = mergeNewEpisodes(project.plan, await fetchFeed(project.feedUrl));
    const updated = { ...project, plan, updatedAt: new Date().toISOString() };
    await writeJson(projectFile(id), updated);
    return { project: updated, added };
  },
  async listProjects() {
    const dir = userDir("projects");
    const files = existsSync(dir) ? (await readdir(dir)).filter((f) => f.endsWith(".json")) : [];
    const list: ProjectSummary[] = [];
    for (const f of files) {
      const p = await readJson<Project | null>(join(dir, f), null);
      if (!p) continue;
      const packable = packablePlan(p.plan);
      list.push({
        id: p.id, title: p.plan.title, imageUrl: p.plan.imageUrl, updatedAt: p.updatedAt,
        episodes: packable.seasons.reduce((n, s) => n + s.episodes.length, 0),
      });
    }
    return list.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  },
  async openProject(id) {
    const p = await readJson<Project | null>(projectFile(id), null);
    if (!p) throw new Error("Project not found");
    return p;
  },
  async saveProject(project) {
    await writeJson(projectFile(project.id), { ...project, updatedAt: new Date().toISOString() });
  },
  async deleteProject(id) {
    await rm(projectFile(id), { force: true });
  },
  getSettings,
  async saveSettings(settings) {
    await writeJson(userDir("settings.json"), settings);
  },
  async pickImage() {
    const r = await dialog.showOpenDialog(window!, {
      title: "Choose a season image",
      properties: ["openFile"],
      filters: [{ name: "Images", extensions: ["png", "jpg", "jpeg", "webp"] }],
    });
    return r.canceled ? null : r.filePaths[0];
  },
  async pickOutput(defaultPath) {
    const r = await dialog.showSaveDialog(window!, { title: "Save the pack", defaultPath, filters: [{ name: "STUdio pack", extensions: ["zip"] }] });
    return r.canceled || !r.filePath ? null : r.filePath;
  },
  async pickFolder() {
    const r = await dialog.showOpenDialog(window!, { title: "Output folder", properties: ["openDirectory", "createDirectory"] });
    return r.canceled ? null : r.filePaths[0];
  },
  async defaultOutput(project) {
    return join((await getSettings()).outDir, `${safeName(project.plan.title)}.zip`);
  },
  previewCard: (spec: CardPreviewSpec) => call<string>({ type: "previewCard", spec }),
  async previewVoice(text) {
    return call<string>({ type: "previewVoice", text, speed: (await getSettings()).voiceSpeed });
  },
  async startBuild(projectId, out) {
    const project = await handlers.openProject(projectId);
    await call({ type: "build", plan: project.plan, out, settings: await getSettings() });
    await writeJson(projectFile(projectId), { ...project, lastBuild: { out, at: new Date().toISOString() } });
  },
  async cancelBuild() {
    await call({ type: "cancel" });
  },
  async showInFolder(path) {
    shell.showItemInFolder(path);
  },
};

for (const [name, fn] of Object.entries(handlers)) {
  ipcMain.handle(name, (_e, ...args: unknown[]) => (fn as (...a: unknown[]) => unknown)(...args));
}

// ---------- window ----------

function createWindow() {
  window = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 960,
    minHeight: 600,
    title: "Lunii Pack Creator",
    backgroundColor: "#f6f5f2",
    webPreferences: { preload: join(__dirname, "preload.cjs"), contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  window.setMenuBarVisibility(false);
  // External links open in the browser, never inside the app.
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) void shell.openExternal(url);
    return { action: "deny" };
  });
  if (process.env.LPC_DEV_URL) void window.loadURL(process.env.LPC_DEV_URL);
  else void window.loadFile(join(__dirname, "renderer", "index.html"));
  if (process.env.LPC_SMOKE) window.webContents.once("did-finish-load", () => void runSmoke(process.env.LPC_SMOKE!));
}

/**
 * Test hook (also in packaged builds, to check them): runs scripted UI steps from the JSON file
 * named by LPC_SMOKE, saves screenshots, then quits. Inert unless that variable is set.
 * Each step: { "js"?: string (run in the page), "wait"?: ms, "shot"?: png path }.
 */
async function runSmoke(file: string) {
  // "{{dir}}" in the steps file = the folder the file is in (for shots and output paths).
  const dir = JSON.stringify(dirname(resolve(file))).slice(1, -1);
  const steps = JSON.parse((await readFile(file, "utf8")).replaceAll("{{dir}}", dir)) as { js?: string; wait?: number; shot?: string }[];
  const log: string[] = [];
  for (const step of steps) {
    try {
      if (step.js) log.push(`js → ${JSON.stringify(await window!.webContents.executeJavaScript(step.js))}`);
      if (step.wait) await new Promise((r) => setTimeout(r, step.wait));
      if (step.shot) await writeFile(step.shot, (await window!.webContents.capturePage()).toPNG());
    } catch (e) {
      log.push(`error: ${(e as Error).message}`);
    }
  }
  await writeFile(`${file}.log`, log.join("\n"));
  app.quit();
}

app.whenReady().then(() => {
  startWorker();
  createWindow();
  app.on("activate", () => BrowserWindow.getAllWindows().length === 0 && createWindow());
});
app.on("window-all-closed", () => {
  worker?.kill();
  if (process.platform !== "darwin") app.quit();
});
