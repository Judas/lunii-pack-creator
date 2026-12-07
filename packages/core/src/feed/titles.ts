/**
 * Default prefixes stripped from episode titles: "S01E03 -", "Épisode 3 :",
 * "Ep. 12 –", "#12 ", "12. ", "[Saison 2]" …  Users can add their own rules.
 */
export const DEFAULT_TITLE_RULES: string[] = [
  String.raw`^\s*\[[^\]]*\]\s*`,
  String.raw`^\s*S\d+\s*[E-]\s*\d+\s*[-–—:.|]?\s*`,
  String.raw`^\s*(saison|season)\s*\d+\s*[-–—:.,|]?\s*`,
  String.raw`^\s*(é|e)p(isode|\.)?\s*n?°?\s*\d+\s*[-–—:.,|]?\s*`,
  String.raw`^\s*#\d+\s*[-–—:.|]?\s*`,
  String.raw`^\s*\d{1,3}\s*[-–—:.|)]\s*`,
];

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Strips the podcast name and numbering prefixes; keeps the original if nothing is left. */
export function cleanTitle(title: string, podcastTitle?: string, rules: string[] = DEFAULT_TITLE_RULES): string {
  let t = title.replace(/\s+/g, " ").trim();
  if (podcastTitle) {
    // Only with a separator: "Olma - Les pôles" → "Les pôles", but "Olma, le teaser" stays.
    t = t.replace(new RegExp(`^\\s*${escapeRe(podcastTitle.trim())}\\s*[-–—:|]\\s*`, "i"), "");
    t = t.replace(new RegExp(`\\s*[-–—:|(]\\s*${escapeRe(podcastTitle.trim())}\\s*\\)?\\s*$`, "i"), "");
  }
  // Apply rules repeatedly, since prefixes stack ("Saison 2 - Épisode 3 : …").
  for (let pass = 0; pass < 3; pass++) {
    const before = t;
    for (const r of rules) t = t.replace(new RegExp(r, "i"), "");
    if (t === before) break;
  }
  t = t.trim();
  if (t.length === 0) return title.trim();
  return t.charAt(0).toLocaleUpperCase("fr") + t.slice(1);
}

/** The number a publisher put in the title ("Episode 12 : …", "Ep.3", "#4"), if any. */
export function titleNumber(title: string): number | undefined {
  const m = title.match(/^\s*(?:(?:é|e)p(?:isode|\.)?\s*n?°?|#)\s*(\d+)/i);
  return m ? Number(m[1]) : undefined;
}

export const pad = (n: number, width = 2) => String(n).padStart(width, "0");
