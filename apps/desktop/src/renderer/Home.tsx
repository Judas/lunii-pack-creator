import { useEffect, useState } from "react";
import type { Project, ProjectSummary } from "../shared/api.ts";
import { api } from "./api.ts";

export function Home({ onOpen }: { onOpen: (p: Project, notice?: string) => void }) {
  const [url, setUrl] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [projects, setProjects] = useState<ProjectSummary[]>([]);

  const refreshList = () => api().listProjects().then(setProjects);
  useEffect(() => void refreshList(), []);

  async function load(e: React.FormEvent) {
    e.preventDefault();
    if (!url.trim()) return;
    setLoading(true);
    setError(null);
    try {
      const { project, added, existed } = await api().loadFeed(url);
      onOpen(project, existed ? (added ? `${added} new episode(s) added to this existing project.` : "You already had this podcast: project reopened.") : undefined);
    } catch (err) {
      setError((err as Error).message.replace(/^Error invoking remote method '\w+': (Error: )?/, ""));
    } finally {
      setLoading(false);
    }
  }

  async function open(id: string) {
    onOpen(await api().openProject(id));
  }

  async function remove(p: ProjectSummary) {
    if (!confirm(`Remove "${p.title}" from your projects? Downloaded files stay in the cache.`)) return;
    await api().deleteProject(p.id);
    await refreshList();
  }

  return (
    <div className="home">
      <header className="home-hero">
        <h1>Lunii Pack Creator</h1>
        <p>Turn a podcast into a story pack: seasons, episodes, title cards and voice, ready for STUdio or Lunii.QT.</p>
        <form className="url-form" onSubmit={load}>
          <input
            autoFocus
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="Paste an RSS feed link or an Apple Podcasts link"
            disabled={loading}
          />
          <button className="primary" disabled={loading || !url.trim()}>
            {loading ? "Loading…" : "Load podcast"}
          </button>
        </form>
        {error && <p className="error">{error}</p>}
      </header>

      {projects.length > 0 && (
        <section className="recent">
          <h2>Your projects</h2>
          <div className="project-grid">
            {projects.map((p) => (
              <div key={p.id} className="project-card" onClick={() => open(p.id)} role="button" tabIndex={0}>
                {p.imageUrl ? <img src={p.imageUrl} alt="" /> : <div className="img-placeholder" />}
                <div className="project-meta">
                  <strong>{p.title}</strong>
                  <span>{p.episodes} episodes · {new Date(p.updatedAt).toLocaleDateString()}</span>
                </div>
                <button className="icon ghost" title="Remove project" onClick={(e) => { e.stopPropagation(); void remove(p); }}>
                  ✕
                </button>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
