import { useState } from "react";
import { DEFAULT_TEXTS, type Texts } from "../../../../packages/core/src/texts.ts";
import type { Settings } from "../shared/api.ts";
import { api, play } from "./api.ts";

const TEXT_FIELDS: { key: keyof Texts; label: string; hint: string }[] = [
  { key: "cover", label: "Cover", hint: "{podcast}" },
  { key: "seasonMenu", label: "Season menu", hint: "also written on the menu card" },
  { key: "season", label: "Season card", hint: "{n} {title}" },
  { key: "episode", label: "Episode card", hint: "{n} {title}" },
];

export function SettingsDialog({ settings, onSave, onClose }: { settings: Settings; onSave: (s: Settings) => void; onClose: () => void }) {
  const [s, setS] = useState(settings);
  const setText = (k: keyof Texts, v: string) => setS({ ...s, texts: { ...s.texts, [k]: v } });

  return (
    <div className="modal-backdrop">
      <div className="modal settings">
        <h2>Settings</h2>

        <h4>What the voice says</h4>
        {TEXT_FIELDS.map((f) => (
          <div key={f.key} className="field">
            <label>{f.label} <span className="muted small">{f.hint}</span></label>
            <input value={s.texts[f.key]} onChange={(e) => setText(f.key, e.target.value)} />
          </div>
        ))}
        <div className="row">
          <button className="ghost small" onClick={() => setS({ ...s, texts: DEFAULT_TEXTS })}>Reset texts</button>
        </div>

        <div className="field">
          <label>Voice speed: {s.voiceSpeed.toFixed(2)}×</label>
          <div className="row">
            <input className="grow" type="range" min={0.7} max={1.3} step={0.05} value={s.voiceSpeed}
              onChange={(e) => setS({ ...s, voiceSpeed: Number(e.target.value) })} />
            <button className="small" onClick={async () => { await api().saveSettings(s); play(await api().previewVoice("Épisode 3. La lune")); }}>
              ▶ Test
            </button>
          </div>
        </div>

        <h4>Audio</h4>
        <div className="field">
          <label>Episode quality</label>
          <select value={s.bitrate} onChange={(e) => setS({ ...s, bitrate: Number(e.target.value) })}>
            <option value={48}>48 kbit/s: smallest, fine for speech</option>
            <option value={64}>64 kbit/s: recommended</option>
            <option value={96}>96 kbit/s: for music-heavy podcasts</option>
            <option value={128}>128 kbit/s: largest</option>
          </select>
        </div>
        <label className="check">
          <input type="checkbox" checked={s.normalize} onChange={(e) => setS({ ...s, normalize: e.target.checked })} />
          Even out the volume between episodes
        </label>

        <h4>Output</h4>
        <div className="field">
          <label>Default folder for packs</label>
          <div className="row">
            <input className="grow" value={s.outDir} onChange={(e) => setS({ ...s, outDir: e.target.value })} />
            <button onClick={async () => { const p = await api().pickFolder(); if (p) setS({ ...s, outDir: p }); }}>Choose…</button>
          </div>
        </div>

        <div className="modal-actions">
          <button className="ghost" onClick={onClose}>Cancel</button>
          <button className="primary" onClick={() => onSave(s)}>Save</button>
        </div>
      </div>
    </div>
  );
}
