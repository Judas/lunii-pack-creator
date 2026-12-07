// Generates build-resources/icon.png (1024×1024): an open book with sound waves on a deep
// teal rounded square ("stories you listen to"). electron-builder derives .ico/.icns from it.
import { createCanvas } from "@napi-rs/canvas";
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const out = join(dirname(fileURLToPath(import.meta.url)), "../build-resources/icon.png");
const S = 1024;
const c = createCanvas(S, S);
const g = c.getContext("2d");
const rr = (x, y, w, h, r) => {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
};
const bg = g.createLinearGradient(0, 0, S, S);
bg.addColorStop(0, "#1f6f78");
bg.addColorStop(1, "#134a52");
g.fillStyle = bg;
rr(64, 64, S - 128, S - 128, 220);
g.fill();

// Open book: two pages meeting at a spine, slightly curved tops.
g.fillStyle = "#fffaf0";
const page = (dir) => {
  const spine = 430;
  g.beginPath();
  g.moveTo(spine, 360);
  g.quadraticCurveTo(spine + dir * 120, 300, spine + dir * 250, 330);
  g.lineTo(spine + dir * 250, 700);
  g.quadraticCurveTo(spine + dir * 120, 670, spine, 730);
  g.closePath();
  g.fill();
};
page(-1);
page(1);
// Spine shadow.
g.strokeStyle = "rgba(19,74,82,0.35)";
g.lineWidth = 10;
g.beginPath();
g.moveTo(430, 365);
g.lineTo(430, 725);
g.stroke();
// Text lines on the left page.
g.strokeStyle = "rgba(19,74,82,0.28)";
g.lineWidth = 16;
g.lineCap = "round";
for (const y of [430, 490, 550, 610]) {
  g.beginPath();
  g.moveTo(230, y + 10);
  g.lineTo(390, y - 4);
  g.stroke();
}
// Sound waves coming out of the right page.
g.strokeStyle = "#ffb347";
g.lineWidth = 36;
for (const [r, a] of [[110, 0.55], [190, 0.55], [270, 0.5]]) {
  g.beginPath();
  g.arc(640, 530, r, -a, a);
  g.stroke();
}
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, c.toBuffer("image/png"));
console.log(`wrote ${out}`);
