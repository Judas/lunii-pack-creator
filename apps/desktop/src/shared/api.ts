import type { BuildProgress, PackPlan, Texts } from "../../../../packages/core/src/index.ts";

export interface Project {
  id: string;
  feedUrl: string;
  plan: PackPlan;
  createdAt: string;
  updatedAt: string;
  lastBuild?: { out: string; at: string };
}

export interface ProjectSummary {
  id: string;
  title: string;
  imageUrl?: string;
  episodes: number;
  updatedAt: string;
}

export interface Settings {
  outDir: string;
  texts: Texts;
  bitrate: number;
  normalize: boolean;
  voiceSpeed: number;
}

export interface CardPreviewSpec {
  title: string;
  number?: string;
  imageUrl?: string;
  imagePath?: string;
}

export type BuildEvent =
  | { type: "progress"; progress: BuildProgress }
  | { type: "done"; out: string; episodes: number; warnings: string[] }
  | { type: "error"; message: string; cancelled: boolean };

/** Everything the renderer can ask the main process (exposed as window.api by the preload). */
export interface Api {
  loadFeed(input: string): Promise<{ project: Project; added: number; existed: boolean }>;
  refreshProject(id: string): Promise<{ project: Project; added: number }>;
  listProjects(): Promise<ProjectSummary[]>;
  openProject(id: string): Promise<Project>;
  saveProject(project: Project): Promise<void>;
  deleteProject(id: string): Promise<void>;
  getSettings(): Promise<Settings>;
  saveSettings(settings: Settings): Promise<void>;
  pickImage(): Promise<string | null>;
  pickOutput(defaultPath: string): Promise<string | null>;
  pickFolder(): Promise<string | null>;
  defaultOutput(project: Project): Promise<string>;
  previewCard(spec: CardPreviewSpec): Promise<string>;
  previewVoice(text: string): Promise<string>;
  startBuild(projectId: string, out: string): Promise<void>;
  cancelBuild(): Promise<void>;
  onBuildEvent(cb: (e: BuildEvent) => void): () => void;
  showInFolder(path: string): Promise<void>;
}

export const CHANNELS = [
  "loadFeed", "refreshProject", "listProjects", "openProject", "saveProject", "deleteProject",
  "getSettings", "saveSettings", "pickImage", "pickOutput", "pickFolder", "defaultOutput",
  "previewCard", "previewVoice", "startBuild", "cancelBuild", "showInFolder",
] as const satisfies readonly (Exclude<keyof Api, "onBuildEvent">)[];
