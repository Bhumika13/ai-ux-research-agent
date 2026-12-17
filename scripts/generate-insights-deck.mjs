// Saves a copy of the generated insights deck locally by hitting the app's
// own /api/export-deck route (the same one the Insights page's download
// button uses). Requires the dev server running locally (`npm run dev`).
//
// Run with: node scripts/generate-insights-deck.mjs
import fs from "node:fs";
import path from "node:path";

const BASE_URL = process.env.DECK_BASE_URL ?? "http://localhost:3000";
const outDir = path.join(process.cwd(), "output");
const outPath = path.join(outDir, "insights-deck.pptx");

const response = await fetch(`${BASE_URL}/api/export-deck`);
if (!response.ok) {
  const body = await response.json().catch(() => ({}));
  throw new Error(body.error ?? `Export failed with status ${response.status}`);
}

const buffer = Buffer.from(await response.arrayBuffer());
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(outPath, buffer);
console.log(`Wrote ${outPath}`);
