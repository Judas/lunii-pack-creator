import type { Api } from "../shared/api.ts";

declare global {
  interface Window {
    api: Api;
  }
}
export const api = (): Api => window.api;

export const formatDuration = (sec: number) => {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  return h > 0 ? `${h} h ${String(m).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
};

export const formatSize = (bytes: number) =>
  bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(bytes / 1e6))} MB`;

/** Plays a data URL; stops whatever was playing before. */
let current: HTMLAudioElement | undefined;
export function play(src: string) {
  current?.pause();
  current = new Audio(src);
  void current.play();
}
