import { createCanvas, GlobalFonts, loadImage, type SKRSContext2D } from "@napi-rs/canvas";

export const CARD_W = 320;
export const CARD_H = 240;
const FONT = "LPC Card";

let fontLoaded = false;
export function registerCardFont(ttfPath: string) {
  if (!fontLoaded) fontLoaded = GlobalFonts.registerFromPath(ttfPath, FONT) != null;
}

export interface CardSpec {
  title: string;
  /** Big number in the top-right corner ("03"). */
  number?: string;
  /** Background image bytes (JPEG/PNG). Without one, the card is white text on black. */
  background?: Buffer;
}

function wrap(ctx: SKRSContext2D, text: string, maxWidth: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/)) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width <= maxWidth || !line) line = test;
    else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/** Largest font size (from max down to min) at which `text` fits in maxLines. */
function fit(ctx: SKRSContext2D, text: string, maxWidth: number, maxLines: number, max: number, min: number) {
  for (let size = max; size >= min; size--) {
    ctx.font = `${size}px "${FONT}"`;
    const lines = wrap(ctx, text, maxWidth);
    if (lines.length <= maxLines && lines.every((l) => ctx.measureText(l).width <= maxWidth)) return { size, lines };
  }
  ctx.font = `${min}px "${FONT}"`;
  const lines = wrap(ctx, text, maxWidth).slice(0, maxLines);
  lines[maxLines - 1] = lines[maxLines - 1]?.replace(/\s*\S*$/, "…") ?? "";
  return { size: min, lines };
}

/** Draws `img` scaled to cover the whole canvas, centered (like CSS object-fit: cover). */
function drawCover(ctx: SKRSContext2D, img: { width: number; height: number }, w: number, h: number) {
  const scale = Math.max(w / img.width, h / img.height);
  const dw = img.width * scale;
  const dh = img.height * scale;
  ctx.drawImage(img as never, (w - dw) / 2, (h - dh) / 2, dw, dh);
}

/** Renders a 320×240 PNG card in the OLMA style. */
export async function renderCard(spec: CardSpec): Promise<Buffer> {
  const canvas = createCanvas(CARD_W, CARD_H);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, CARD_W, CARD_H);
  ctx.fillStyle = "#fff";
  ctx.textBaseline = "alphabetic";

  if (!spec.background) {
    // Plain card: centered white text, like "Choisis la saison à écouter".
    const label = spec.number ? `${spec.number}\n${spec.title}` : spec.title;
    const { size, lines } = fit(ctx, label.replace("\n", " "), CARD_W - 32, 4, 44, 18);
    const lh = size * 1.2;
    const top = (CARD_H - lh * lines.length) / 2 + size * 0.9;
    ctx.textAlign = "center";
    lines.forEach((l, i) => ctx.fillText(l, CARD_W / 2, top + i * lh));
    return canvas.toBuffer("image/png");
  }

  drawCover(ctx, await loadImage(spec.background), CARD_W, CARD_H);
  // Darken the bottom for the title, and the top-right corner for the number.
  const g = ctx.createLinearGradient(0, CARD_H * 0.45, 0, CARD_H);
  g.addColorStop(0, "rgba(0,0,0,0)");
  g.addColorStop(1, "rgba(0,0,0,0.7)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, CARD_W, CARD_H);

  ctx.fillStyle = "#fff";
  ctx.shadowColor = "rgba(0,0,0,0.8)";
  ctx.shadowBlur = 6;
  if (spec.number) {
    const r = ctx.createRadialGradient(CARD_W, 0, 10, CARD_W, 0, 110);
    r.addColorStop(0, "rgba(0,0,0,0.45)");
    r.addColorStop(1, "rgba(0,0,0,0)");
    ctx.save();
    ctx.shadowBlur = 0;
    ctx.fillStyle = r;
    ctx.fillRect(0, 0, CARD_W, CARD_H);
    ctx.restore();
    ctx.font = `44px "${FONT}"`;
    ctx.textAlign = "right";
    ctx.fillText(spec.number, CARD_W - 12, 48);
  }
  const { size, lines } = fit(ctx, spec.title, CARD_W - 24, 3, 28, 15);
  const lh = size * 1.18;
  ctx.textAlign = "left";
  lines.forEach((l, i) => ctx.fillText(l, 12, CARD_H - 12 - (lines.length - 1 - i) * lh));
  return canvas.toBuffer("image/png");
}

/** Square pack thumbnail from the podcast artwork. */
export async function renderThumbnail(art: Buffer | undefined, title: string, size = 512): Promise<Buffer> {
  const canvas = createCanvas(size, size);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, size, size);
  if (art) drawCover(ctx, await loadImage(art), size, size);
  else {
    ctx.fillStyle = "#fff";
    ctx.textAlign = "center";
    const { size: fs, lines } = fit(ctx, title, size - 48, 4, 72, 24);
    lines.forEach((l, i) => ctx.fillText(l, size / 2, size / 2 + (i - (lines.length - 1) / 2) * fs * 1.2 + fs / 3));
  }
  return canvas.toBuffer("image/png");
}
