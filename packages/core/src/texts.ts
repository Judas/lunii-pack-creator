/** Spoken/card texts. Pure: shared by the build and the review screen's previews. */
export interface Texts {
  /** Spoken on the cover. {podcast} */
  cover: string;
  /** Season menu card text and voice. */
  seasonMenu: string;
  /** Spoken on a season card. {n} {title} */
  season: string;
  /** Spoken on an episode card. {n} {title} */
  episode: string;
}

export const DEFAULT_TEXTS: Texts = {
  cover: "{podcast}",
  seasonMenu: "Choisis la saison à écouter",
  season: "{title}",
  episode: "Épisode {n}. {title}",
};

export const fillTemplate = (tpl: string, vars: Record<string, string>) => tpl.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? "");

/** "03" → "3" so the voice says "trois", not "zéro trois". */
export const spokenNumber = (n: string) => (n === "" ? "" : String(Number(n)));

export const coverLine = (texts: Texts, podcast: string) => fillTemplate(texts.cover, { podcast });
export const seasonLine = (texts: Texts, s: { number: string; title: string }) =>
  fillTemplate(texts.season, { n: spokenNumber(s.number), title: s.title });
export const episodeLine = (texts: Texts, e: { number: string; title: string }) =>
  fillTemplate(texts.episode, { n: spokenNumber(e.number), title: e.title });
