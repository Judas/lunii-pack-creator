import { contextBridge, ipcRenderer } from "electron";
import { CHANNELS, type Api, type BuildEvent } from "../shared/api.ts";

const api: Record<string, unknown> = {};
for (const ch of CHANNELS) api[ch] = (...args: unknown[]) => ipcRenderer.invoke(ch, ...args);
api.onBuildEvent = (cb: (e: BuildEvent) => void) => {
  const listener = (_: unknown, e: BuildEvent) => cb(e);
  ipcRenderer.on("buildEvent", listener);
  return () => ipcRenderer.removeListener("buildEvent", listener);
};
contextBridge.exposeInMainWorld("api", api as unknown as Api);
