import { useState } from "react";
import type { Project } from "../shared/api.ts";
import { Home } from "./Home.tsx";
import { Review } from "./Review.tsx";

export function App() {
  const [project, setProject] = useState<Project | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  return project ? (
    <Review key={project.id} initial={project} notice={notice} onClose={() => { setProject(null); setNotice(null); }} />
  ) : (
    <Home onOpen={(p, n) => { setProject(p); setNotice(n ?? null); }} />
  );
}
