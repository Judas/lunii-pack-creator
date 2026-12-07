/**
 * Turns user input into an RSS feed URL.
 * Accepts a direct feed URL or an Apple Podcasts page URL (…/id123456789).
 */
export async function resolveFeedUrl(input: string, fetchImpl: typeof fetch = fetch): Promise<string> {
  const trimmed = input.trim();
  const apple = trimmed.match(/podcasts\.apple\.com\/.*?\bid(\d+)/i);
  if (!apple) return trimmed;
  const res = await fetchImpl(`https://itunes.apple.com/lookup?id=${apple[1]}&entity=podcast`);
  if (!res.ok) throw new Error(`Apple lookup failed: HTTP ${res.status}`);
  const json = (await res.json()) as { results?: { feedUrl?: string }[] };
  const feedUrl = json.results?.find((r) => r.feedUrl)?.feedUrl;
  if (!feedUrl) throw new Error(`No public RSS feed found for Apple Podcasts id ${apple[1]}`);
  return feedUrl;
}
