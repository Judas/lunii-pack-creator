import { useEffect, useState } from "react";
import type { BuildProgress, Stage } from "../../../../packages/core/src/build.ts";
import type { Project } from "../shared/api.ts";
import { api } from "./api.ts";

const STAGES: { id: Stage; label: string; weight: number }[] = [
  { id: "artwork", label: "Artwork", weight: 1 },
  { id: "download", label: "Downloading episodes", weight: 45 },
  { id: "audio", label: "Converting audio", weight: 35 },
  { id: "voice", label: "Recording titles", weight: 8 },
  { id: "cards", label: "Drawing cards", weight: 3 },
  { id: "zip", label: "Writing the pack", weight: 8 },
];

type State =
  | { step: "ready" }
  | { step: "running" }
  | { step: "done"; out: string; episodes: number; warnings: string[] }
  | { step: "error"; message: string; cancelled: boolean };

export function BuildDialog({ project, onClose }: { project: Project; onClose: () => void }) {
  const [out, setOut] = useState("");
  const [state, setState] = useState<State>({ step: "ready" });
  const [progress, setProgress] = useState<Partial<Record<Stage, BuildProgress>>>({});

  useEffect(() => void api().defaultOutput(project).then(setOut), [project]);
  useEffect(
    () =>
      api().onBuildEvent((e) => {
        if (e.type === "progress") setProgress((p) => ({ ...p, [e.progress.stage]: e.progress }));
        else if (e.type === "done") setState({ step: "done", out: e.out, episodes: e.episodes, warnings: e.warnings });
        else setState({ step: "error", message: e.message, cancelled: e.cancelled });
      }),
    [],
  );

  async function start() {
    setProgress({});
    setState({ step: "running" });
    try {
      await api().startBuild(project.id, out);
    } catch (e) {
      setState({ step: "error", message: (e as Error).message, cancelled: false });
    }
  }

  const fraction = (s: Stage) => {
    const p = progress[s];
    return p && p.total > 0 ? Math.min(1, p.done / p.total) : 0;
  };
  const overall = STAGES.reduce((n, s) => n + s.weight * fraction(s.id), 0) / STAGES.reduce((n, s) => n + s.weight, 0);
  const running = state.step === "running";

  return (
    <div className="modal-backdrop">
      <div className="modal build">
        <h2>Build the pack</h2>

        {state.step === "ready" && (
          <>
            <label>Save as</label>
            <div className="row">
              <input className="grow" value={out} onChange={(e) => setOut(e.target.value)} />
              <button onClick={async () => { const p = await api().pickOutput(out); if (p) setOut(p); }}>Change…</button>
            </div>
            <p className="muted small">
              Episodes are downloaded once and kept in the cache, so rebuilding after an edit is quick.
            </p>
          </>
        )}

        {(running || state.step === "done" || state.step === "error") && (
          <>
            <div className="overall"><div style={{ width: `${Math.round(overall * 100)}%` }} /></div>
            <ul className="stages">
              {STAGES.map((s) => {
                const p = progress[s.id];
                const f = fraction(s.id);
                return (
                  <li key={s.id} className={f >= 1 ? "done" : p ? "active" : ""}>
                    <span className="stage-label">{f >= 1 ? "✓" : p ? "•" : "○"} {s.label}</span>
                    <span className="muted">{p ? `${p.done}/${p.total}` : ""}</span>
                    {p && f < 1 && <span className="muted stage-detail">{p.detail}</span>}
                  </li>
                );
              })}
            </ul>
          </>
        )}

        {state.step === "done" && (
          <div className="result ok">
            <strong>Pack ready: {state.episodes} episodes.</strong>
            <code>{state.out}</code>
            <p className="small">
              To put it on your Lunii: open Lunii.QT, plug the device in, and import this zip. A FLAM needs firmware 2.x for this.
            </p>
            {state.warnings.map((w) => <p key={w} className="warning small">⚠ {w}</p>)}
          </div>
        )}
        {state.step === "error" && (
          <div className={`result ${state.cancelled ? "" : "error"}`}>
            {state.cancelled ? "Build cancelled. What was already downloaded is kept." : state.message}
          </div>
        )}

        <div className="modal-actions">
          {state.step === "ready" && <><button className="ghost" onClick={onClose}>Cancel</button><button className="primary" onClick={start} disabled={!out}>Start</button></>}
          {running && <button onClick={() => api().cancelBuild()}>Stop</button>}
          {state.step === "done" && <><button onClick={() => api().showInFolder(state.out)}>Show in folder</button><button className="primary" onClick={onClose}>Close</button></>}
          {state.step === "error" && <><button className="ghost" onClick={onClose}>Close</button><button className="primary" onClick={start}>Try again</button></>}
        </div>
      </div>
    </div>
  );
}
