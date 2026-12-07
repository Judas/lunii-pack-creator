import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  addSeason, mergeWithPrevious, moveEpisode, planStats, removeSeason, splitSeasonAt, updateEpisode, updateSeason,
} from "../../../../packages/core/src/project/edit.ts";
import { coverLine, episodeLine, seasonLine } from "../../../../packages/core/src/texts.ts";
import type { PackEpisode, PackPlan } from "../../../../packages/core/src/model.ts";
import type { CardPreviewSpec, Project, Settings } from "../shared/api.ts";
import { api, formatDuration, formatSize, play } from "./api.ts";
import { BuildDialog } from "./BuildDialog.tsx";
import { SettingsDialog } from "./SettingsDialog.tsx";

type Selection = { kind: "cover" } | { kind: "menu" } | { kind: "season"; index: number } | { kind: "episode"; guid: string };
type DropTarget = { season: number; index: number } | null;

export function Review({ initial, notice, onClose }: { initial: Project; notice: string | null; onClose: () => void }) {
  const [project, setProject] = useState(initial);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [selection, setSelection] = useState<Selection>({ kind: "cover" });
  const [banner, setBanner] = useState(notice);
  const [showSettings, setShowSettings] = useState(false);
  const [showBuild, setShowBuild] = useState(false);
  const [dragGuid, setDragGuid] = useState<string | null>(null);
  const [drop, setDrop] = useState<DropTarget>(null);
  const [refreshing, setRefreshing] = useState(false);
  const plan = project.plan;

  useEffect(() => void api().getSettings().then(setSettings), []);

  // Autosave, debounced.
  const saveTimer = useRef<number | undefined>(undefined);
  /** Applies an edit to the latest plan (never a stale copy), then autosaves. */
  const edit = useCallback((fn: (plan: PackPlan) => PackPlan) => {
    setProject((p) => {
      const updated = { ...p, plan: fn(p.plan) };
      clearTimeout(saveTimer.current);
      saveTimer.current = window.setTimeout(() => void api().saveProject(updated), 400);
      return updated;
    });
  }, []);

  const stats = useMemo(() => planStats(plan), [plan]);
  const multiSeason = stats.seasons > 1;
  const estimatedBytes = settings ? (stats.durationSec * settings.bitrate * 1000) / 8 : 0;

  async function refresh() {
    setRefreshing(true);
    try {
      const { project: p, added } = await api().refreshProject(project.id);
      setProject(p);
      setBanner(added ? `${added} new episode(s) added, marked NEW.` : "No new episodes in the feed.");
    } catch (e) {
      setBanner(`Could not check the feed: ${(e as Error).message}`);
    } finally {
      setRefreshing(false);
    }
  }

  // ----- drag and drop -----
  const onRowDragOver = (e: React.DragEvent, season: number, index: number) => {
    if (!dragGuid) return;
    e.preventDefault();
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const after = e.clientY > rect.top + rect.height / 2;
    setDrop({ season, index: index + (after ? 1 : 0) });
  };
  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    if (dragGuid && drop) edit((p) => moveEpisode(p, dragGuid, drop.season, drop.index));
    setDragGuid(null);
    setDrop(null);
  };

  const selectedEpisode = selection.kind === "episode" ? findEpisode(plan, selection.guid) : undefined;

  return (
    <div className="review">
      <header className="topbar">
        <button className="ghost" onClick={onClose}>← Projects</button>
        <div className="topbar-title">
          <input className="pack-title" value={plan.title} onChange={(e) => { const title = e.target.value; edit((p) => ({ ...p, title })); }} aria-label="Pack title" />
          <span className="muted">{project.feedUrl}</span>
        </div>
        <button className="ghost" onClick={refresh} disabled={refreshing}>{refreshing ? "Checking…" : "Check for new episodes"}</button>
        <button className="ghost" onClick={() => setShowSettings(true)}>Settings</button>
        <button className="primary" onClick={() => setShowBuild(true)} disabled={stats.episodes === 0}>Build pack</button>
      </header>

      {banner && (
        <div className="banner">
          {banner}
          <button className="icon ghost" onClick={() => setBanner(null)}>✕</button>
        </div>
      )}

      <div className="review-body">
        <main className="tree" onDragEnd={() => { setDragGuid(null); setDrop(null); }}>
          <div className={`tree-row special ${selection.kind === "cover" ? "selected" : ""}`} onClick={() => setSelection({ kind: "cover" })}>
            <span className="badge">Cover</span>
            <span className="row-title">{plan.title}</span>
          </div>
          {multiSeason && (
            <div className={`tree-row special ${selection.kind === "menu" ? "selected" : ""}`} onClick={() => setSelection({ kind: "menu" })}>
              <span className="badge">Menu</span>
              <span className="row-title">{settings?.texts.seasonMenu}</span>
            </div>
          )}

          {plan.seasons.map((season, si) => {
            const included = season.episodes.filter((e) => !e.excluded).length;
            const allIncluded = included === season.episodes.length;
            return (
              <section key={si} className="season">
                <div
                  className={`season-head ${selection.kind === "season" && selection.index === si ? "selected" : ""}`}
                  onClick={() => setSelection({ kind: "season", index: si })}
                >
                  <SeasonThumb imagePath={season.imagePath} imageUrl={season.imageUrl ?? plan.imageUrl} />
                  <div className="season-title">
                    <input
                      value={season.title}
                      onChange={(e) => { const title = e.target.value; edit((p) => updateSeason(p, si, { title })); }}
                      onClick={(e) => e.stopPropagation()}
                      aria-label="Season title"
                    />
                    <span className="muted">
                      {included} episode{included === 1 ? "" : "s"}
                      {!allIncluded && ` · ${season.episodes.length - included} left out`}
                      {!multiSeason && plan.seasons.length === 1 && " · single season: no season menu on the device"}
                    </span>
                  </div>
                  <div className="season-actions" onClick={(e) => e.stopPropagation()}>
                    <button
                      className="ghost small"
                      title={allIncluded ? "Leave out every episode of this season" : "Include every episode of this season"}
                      onClick={() => edit((p) => setSeasonIncluded(p, si, !allIncluded))}
                    >
                      {allIncluded ? "Untick all" : "Tick all"}
                    </button>
                    {si > 0 && (
                      <button className="ghost small" onClick={() => edit((p) => mergeWithPrevious(p, si))} title="Append these episodes to the season above">
                        Merge up
                      </button>
                    )}
                    {season.episodes.length === 0 && plan.seasons.length > 1 && (
                      <button className="ghost small" onClick={() => edit((p) => removeSeason(p, si))}>Delete</button>
                    )}
                  </div>
                </div>

                <ol className="episodes" onDrop={onDrop} onDragOver={(e) => {
                  if (dragGuid && season.episodes.length === 0) { e.preventDefault(); setDrop({ season: si, index: 0 }); }
                }}>
                  {season.episodes.length === 0 && (
                    <li className={`empty-drop ${drop?.season === si ? "active" : ""}`}>Drag episodes here</li>
                  )}
                  {season.episodes.map((ep, ei) => (
                    <EpisodeRow
                      key={ep.guid}
                      ep={ep}
                      first={ei === 0}
                      selected={selection.kind === "episode" && selection.guid === ep.guid}
                      dropBefore={drop?.season === si && drop.index === ei}
                      dropAfter={drop?.season === si && drop.index === season.episodes.length && ei === season.episodes.length - 1}
                      dragging={dragGuid === ep.guid}
                      onSelect={() => setSelection({ kind: "episode", guid: ep.guid })}
                      onChange={(patch) => edit((p) => updateEpisode(p, ep.guid, patch))}
                      onSplit={() => edit((p) => splitSeasonAt(p, ep.guid))}
                      onPlay={() => settings && api().previewVoice(episodeLine(settings.texts, ep)).then(play)}
                      onDragStart={() => setDragGuid(ep.guid)}
                      onDragOver={(e) => onRowDragOver(e, si, ei)}
                    />
                  ))}
                </ol>
              </section>
            );
          })}
          <button className="ghost add-season" onClick={() => edit(addSeason)}>+ Add a season</button>
        </main>

        <aside className="inspector">
          <Inspector
            plan={plan}
            selection={selection}
            settings={settings}
            episode={selectedEpisode}
            onPlan={edit}
          />
          <div className="totals">
            <div><strong>{stats.seasons}</strong> season{stats.seasons === 1 ? "" : "s"}</div>
            <div><strong>{stats.episodes}</strong> episodes</div>
            <div><strong>{formatDuration(stats.durationSec)}</strong> of audio</div>
            <div title="Episodes at the chosen bitrate, before title clips and cards">
              ≈ <strong>{formatSize(estimatedBytes)}</strong>{stats.unknownDuration > 0 && " +"}
            </div>
          </div>
        </aside>
      </div>

      {showSettings && settings && (
        <SettingsDialog
          settings={settings}
          onClose={() => setShowSettings(false)}
          onSave={async (s) => { await api().saveSettings(s); setSettings(s); setShowSettings(false); }}
        />
      )}
      {showBuild && <BuildDialog project={project} onClose={() => setShowBuild(false)} />}
    </div>
  );
}

function findEpisode(plan: PackPlan, guid: string): { ep: PackEpisode; season: number } | undefined {
  for (const [si, s] of plan.seasons.entries()) {
    const ep = s.episodes.find((e) => e.guid === guid);
    if (ep) return { ep, season: si };
  }
}

function setSeasonIncluded(plan: PackPlan, si: number, included: boolean): PackPlan {
  return updateSeason(plan, si, { episodes: plan.seasons[si].episodes.map((e) => ({ ...e, excluded: !included })) });
}

function EpisodeRow(props: {
  ep: PackEpisode;
  first: boolean;
  selected: boolean;
  dropBefore: boolean;
  dropAfter: boolean;
  dragging: boolean;
  onSelect: () => void;
  onChange: (patch: Partial<PackEpisode>) => void;
  onSplit: () => void;
  onPlay: () => void;
  onDragStart: () => void;
  onDragOver: (e: React.DragEvent) => void;
}) {
  const { ep } = props;
  const cls = ["tree-row", "episode", props.selected && "selected", ep.excluded && "excluded", props.dragging && "dragging",
    props.dropBefore && "drop-before", props.dropAfter && "drop-after"].filter(Boolean).join(" ");
  return (
    <li
      className={cls}
      draggable
      onDragStart={(e) => { e.dataTransfer.effectAllowed = "move"; props.onDragStart(); }}
      onDragOver={props.onDragOver}
      onClick={props.onSelect}
    >
      <span className="handle" title="Drag to move">⋮⋮</span>
      <input
        type="checkbox"
        checked={!ep.excluded}
        onChange={(e) => props.onChange({ excluded: !e.target.checked })}
        onClick={(e) => e.stopPropagation()}
        title={ep.excluded ? "Left out of the pack" : "In the pack"}
      />
      <span className="num">{ep.number || "–"}</span>
      <input
        className="row-title"
        value={ep.title}
        onChange={(e) => props.onChange({ title: e.target.value })}
        onFocus={props.onSelect}
        aria-label="Episode title"
      />
      {ep.isNew && <span className="badge new">NEW</span>}
      <span className="muted duration">{ep.durationSec ? formatDuration(ep.durationSec) : ""}</span>
      <button className="icon ghost" title="Play the spoken title" onClick={(e) => { e.stopPropagation(); props.onPlay(); }}>▶</button>
      <button
        className="icon ghost"
        title="Start a new season with this episode"
        disabled={props.first}
        onClick={(e) => { e.stopPropagation(); props.onSplit(); }}
      >
        ✂
      </button>
    </li>
  );
}

function SeasonThumb({ imagePath, imageUrl }: { imagePath?: string; imageUrl?: string }) {
  const [src, setSrc] = useState<string>();
  useEffect(() => {
    if (imagePath) void api().previewCard({ title: "", imagePath }).then(setSrc);
    else setSrc(imageUrl);
  }, [imagePath, imageUrl]);
  return src ? <img className="season-thumb" src={src} alt="" /> : <div className="season-thumb" />;
}

/** Right panel: the card exactly as it will look on the device, its spoken text, and per-item actions. */
function Inspector({ plan, selection, settings, episode, onPlan }: {
  plan: PackPlan;
  selection: Selection;
  settings: Settings | null;
  episode?: { ep: PackEpisode; season: number };
  onPlan: (fn: (p: PackPlan) => PackPlan) => void;
}) {
  const texts = settings?.texts;
  let spec: CardPreviewSpec | undefined;
  let spoken = "";
  let heading = "";
  if (texts) {
    if (selection.kind === "cover") {
      spec = { title: plan.title, imageUrl: plan.imageUrl };
      spoken = coverLine(texts, plan.title);
      heading = "Cover";
    } else if (selection.kind === "menu") {
      spec = { title: texts.seasonMenu };
      spoken = texts.seasonMenu;
      heading = "Season menu";
    } else if (selection.kind === "season" && plan.seasons[selection.index]) {
      const s = plan.seasons[selection.index];
      spec = { title: s.title, imageUrl: s.imageUrl ?? plan.imageUrl, imagePath: s.imagePath };
      spoken = seasonLine(texts, s);
      heading = `Season ${s.number}`;
    } else if (episode) {
      const s = plan.seasons[episode.season];
      spec = { title: episode.ep.title, number: episode.ep.number, imageUrl: s.imageUrl ?? plan.imageUrl, imagePath: s.imagePath };
      spoken = episode.ep.excluded ? "" : episodeLine(texts, episode.ep);
      heading = episode.ep.excluded ? "Episode (left out)" : `Episode ${episode.ep.number}`;
    }
  }
  const card = useCardPreview(spec);

  const seasonIndex = selection.kind === "season" ? selection.index : episode?.season;
  const season = seasonIndex != null ? plan.seasons[seasonIndex] : undefined;

  async function chooseImage() {
    if (seasonIndex == null) return;
    const path = await api().pickImage();
    if (path) onPlan((p) => updateSeason(p, seasonIndex, { imagePath: path }));
  }

  return (
    <div className="inspector-body">
      <h3>{heading}</h3>
      <div className="card-frame">{card ? <img src={card} alt="Card preview" /> : <div className="card-loading" />}</div>
      <div className="spoken">
        <button className="icon" onClick={() => spoken && api().previewVoice(spoken).then(play)} title="Play">▶</button>
        <span>{spoken ? `« ${spoken} »` : "Not in the pack: tick it to give it a number and a voice."}</span>
      </div>

      {season && (
        <div className="inspector-section">
          <label>Season artwork, used on its episode cards</label>
          <div className="row">
            <button onClick={chooseImage}>Choose image…</button>
            {season.imagePath && (
              <button className="ghost" onClick={() => onPlan((p) => updateSeason(p, seasonIndex!, { imagePath: undefined }))}>
                Use feed artwork
              </button>
            )}
          </div>
        </div>
      )}

      {episode && (
        <div className="inspector-section">
          <label>Move to season</label>
          <select
            value={episode.season}
            onChange={(e) => {
              const to = Number(e.target.value);
              const guid = episode.ep.guid;
              onPlan((p) => moveEpisode(p, guid, to, p.seasons[to].episodes.length));
            }}
          >
            {plan.seasons.map((s, i) => <option key={i} value={i}>{s.title}</option>)}
          </select>
          <p className="muted small">Or drag the row. Moved episodes go to the end of the season.</p>
        </div>
      )}

      {selection.kind === "cover" && (
        <div className="inspector-section">
          <label>Description (shown in STUdio)</label>
          <textarea rows={4} value={plan.description} onChange={(e) => { const description = e.target.value; onPlan((p) => ({ ...p, description })); }} />
        </div>
      )}
    </div>
  );
}

const cardCache = new Map<string, string>();
function useCardPreview(spec?: CardPreviewSpec) {
  const key = spec ? JSON.stringify(spec) : "";
  const [src, setSrc] = useState<string | undefined>(cardCache.get(key));
  useEffect(() => {
    if (!spec) return;
    if (cardCache.has(key)) return setSrc(cardCache.get(key));
    let live = true;
    // Debounce while typing a title.
    const t = setTimeout(() => {
      void api().previewCard(spec).then((s) => {
        cardCache.set(key, s);
        if (live) setSrc(s);
      });
    }, 150);
    return () => { live = false; clearTimeout(t); };
  }, [key]);
  return src;
}
