import { writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import { sampleArt } from "../src/editor.ts";
const publicDir = fileURLToPath(new URL("../public/", import.meta.url));
const pixels = sampleArt()
  .map((c, i) =>
    c
      ? `<rect x="${828 + (i % 32) * 8}" y="${180 + Math.floor(i / 32) * 8}" width="8" height="8" fill="${c}"/>`
      : "",
  )
  .join("");
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630"><rect width="1200" height="630" fill="#111319"/><g fill="#c9ff70"><path d="M75 64h18v18H75zM75 88h18v18H75zM99 88h18v18H99z"/><path opacity=".55" d="M99 64h18v18H99z"/></g><g font-family="Arial,sans-serif"><text x="135" y="98" font-size="34" font-weight="700" fill="#f2f2ef">pixel<tspan fill="#9a9eae" font-weight="400">/studio</tspan></text><text x="75" y="255" font-size="72" font-weight="700" letter-spacing="-3" fill="#f2f2ef">Small pixels.</text><text x="75" y="343" font-size="72" font-weight="700" letter-spacing="-3" fill="#c9ff70">Big possibilities.</text><text x="79" y="405" font-size="23" fill="#9a9eae">A small canvas for your next big idea.</text><text x="79" y="545" font-size="20" fill="#c9ff70">DRAW · COLLABORATE · CREATE</text><text x="79" y="580" font-size="17" fill="#9a9eae">pixelart.micutu.com</text></g><rect x="795" y="115" width="320" height="370" rx="14" fill="#191c24" stroke="#343846"/><path d="M795 155h320" stroke="#343846"/><circle cx="817" cy="135" r="4" fill="#646b7d"/><circle cx="832" cy="135" r="4" fill="#646b7d"/><circle cx="847" cy="135" r="4" fill="#646b7d"/><rect x="816" y="170" width="278" height="278" fill="#202b27"/>${pixels}</svg>`;
await writeFile(publicDir + "/og-image.svg", svg);
const browser = await chromium.launch();
try {
  const page = await browser.newPage({
    viewport: { width: 1200, height: 630 },
    deviceScaleFactor: 1,
  });
  await page.setContent("<style>html,body{margin:0}</style>" + svg);
  await page.screenshot({ path: publicDir + "/og-image.png" });
} finally {
  await browser.close();
}
