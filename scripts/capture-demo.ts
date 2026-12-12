/// <reference lib="dom" />
/**
 * Records the demo: a tour of the landing page, a click on "Open the live map", the agent
 * scanning the first zones of an empty map while events appear, and one event's popup.
 *
 *   bun run capture              # 4 zones (default)
 *   bun run capture --zones 6
 *
 * Starts its own server on a fresh database (data/demo.db) and port 3100, so your own
 * map in data/clearpath.db is never touched. Spends real Tavily / Claude / Google credits.
 * Writes screenshots, sample-popup.png, demo.mp4, demo-map.mp4 and demo.gif to docs/media/
 * (OUT to change). Needs ffmpeg.
 */
import { mkdirSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright";

const argZones = Bun.argv.indexOf("--zones");
const ZONES = argZones > 0 ? Number(Bun.argv[argZones + 1]) || 4 : 4;
const OUT = Bun.env.OUT ?? "docs/media";
const PORT = 3100;
const BASE = `http://localhost:${PORT}`;
const DB = join("data", "demo.db");
const SIZE = { width: 1440, height: 900 };
const SPEEDUP = 10; // the scanning part plays this much faster in the video
const MAX_WAIT_MS = 8 * 60_000;

mkdirSync(OUT, { recursive: true });
// Old numbered screenshots would mix with the new ones if the number of zones changed.
for (const f of readdirSync(OUT)) if (/^\d\d-.*\.png$/.test(f)) rmSync(join(OUT, f));
for (const s of ["", "-wal", "-shm"]) rmSync(DB + s, { force: true });
const videoDir = join(OUT, ".raw-video");
rmSync(videoDir, { recursive: true, force: true });

// ---------- our own server on an empty map ----------

const server = Bun.spawn(["bun", "run", "src/server.ts"], {
  // No scheduler: the agent must not start before the map is on screen. The script starts each scan.
  env: { ...Bun.env, DB_PATH: DB, PORT: String(PORT), NO_SCHEDULER: "1" },
  stdout: "inherit", stderr: "inherit",
});
const stopServer = () => server.kill();
process.on("SIGINT", () => { stopServer(); process.exit(130); });

for (let i = 0; ; i++) {
  if (await fetch(`${BASE}/api/health`).then((r) => r.ok, () => false)) break;
  if (i > 50) { stopServer(); throw new Error("server did not start"); }
  await Bun.sleep(200);
}

/** Same as clicking "Scan now": the zone picker takes the most important zone not yet scanned. */
async function scanNextZone(): Promise<void> {
  await fetch(`${BASE}/api/scan`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
}
const scanning = async () =>
  ((await (await fetch(`${BASE}/api/runs?limit=1`)).json()) as { current: { runId: number | null } }).current.runId !== null;

// ---------- record ----------

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: SIZE, recordVideo: { dir: videoDir, size: SIZE } });
const page = await context.newPage();
const t0 = Date.now();
const at = () => (Date.now() - t0) / 1000;

let shot = 0;
async function screenshot(name: string): Promise<void> {
  const file = join(OUT, `${String(++shot).padStart(2, "0")}-${name}.png`);
  await page.screenshot({ path: file });
  console.log(`[capture] ${at().toFixed(0)}s ${file}`);
}

// ---------- 1. the landing page, at reading speed ----------

await page.goto(`${BASE}/`);
await page.waitForLoadState("networkidle").catch(() => undefined); // fonts and the hero video
await page.waitForTimeout(3500);
await screenshot("landing");
const tour: [string, number][] = [[".problem", 4500], [".how", 5500], [".proof", 4500], [".ready", 3500], [".cta", 1500]];
for (const [section, ms] of tour) {
  await page.locator(section).evaluate((el) => el.scrollIntoView({ behavior: "smooth", block: "center" }));
  await page.waitForTimeout(ms);
  if (section === ".how") await screenshot("landing-how-it-works");
}
const open = page.locator(".cta .btn");
await open.hover();
await page.waitForTimeout(700);
await Promise.all([page.waitForURL(/map\.html/), open.click()]);

// ---------- 2. the agent builds the map (sped up in the video) ----------

await page.waitForFunction(() => document.querySelectorAll(".leaflet-tile-container img:not(.leaflet-tile-loaded)").length === 0,
  undefined, { timeout: 20_000 }).catch(() => undefined);
await page.waitForTimeout(1500);
const fastFrom = at();
const deadline = Date.now() + MAX_WAIT_MS;
for (let zone = 1; zone <= ZONES && Date.now() < deadline; zone++) {
  await scanNextZone();
  await page.waitForSelector("#feed li.running", { timeout: 15_000 }).catch(() => undefined);
  if (zone === 1) {
    await page.waitForTimeout(2500);
    await screenshot("agent-starts");
  }
  while ((await scanning()) && Date.now() < deadline) await page.waitForTimeout(1500);
  console.log(`[capture] ${at().toFixed(0)}s zone ${zone}/${ZONES} done`);
  await page.waitForTimeout(3500); // next poll picks up the changes, and the new markers flash
  await screenshot(`after-zone-${zone}`);
}
const fastTo = at();

// End on one sample: the best-corroborated event, opened in place so the screen doesn't move.
const sample = await page.evaluate(() => {
  type Entry = {
    feature: { properties: { source_count: number; confidence: number; precision: string; title: string } };
    layer: { openPopup: () => void };
  };
  // `state` is a top-level const in app.js: reachable by name through a global eval, not as window.state.
  const s = (0, eval)("state") as { features: Map<number, Entry> };
  const best = [...s.features.values()]
    .filter((e) => e.feature.properties.precision !== "approx")
    .sort((a, b) => b.feature.properties.source_count - a.feature.properties.source_count
      || b.feature.properties.confidence - a.feature.properties.confidence)[0];
  best?.layer.openPopup();
  return best?.feature.properties.title ?? null;
});
if (sample) {
  await page.waitForSelector(".leaflet-popup .sources a", { timeout: 8000 }).catch(() => undefined);
  await page.waitForTimeout(4500);
  await screenshot("sample-event");
  // The popup alone, legible at small sizes: the landing page's "every pin shows its sources" image.
  const popupFile = join(OUT, "sample-popup.png");
  await page.locator(".leaflet-popup-content-wrapper").screenshot({ path: popupFile }).catch(() => undefined);
  console.log(`[capture] sample: ${sample}`);
}

const video = page.video();
await context.close();
await browser.close();
stopServer();
const raw = await video!.path();

// ---------- MP4 + GIF: landing and popup at normal speed, the scanning sped up ----------

async function ffmpeg(args: string[]): Promise<void> {
  const p = Bun.spawn(["ffmpeg", "-y", "-loglevel", "error", ...args], { stdout: "inherit", stderr: "inherit" });
  if ((await p.exited) !== 0) throw new Error(`ffmpeg failed: ${args.join(" ")}`);
}

const mp4 = join(OUT, "demo.mp4");
const gif = join(OUT, "demo.gif");
await ffmpeg(["-i", raw, "-filter_complex",
  `[0:v]trim=0:${fastFrom},setpts=PTS-STARTPTS[a];` +
  `[0:v]trim=${fastFrom}:${fastTo},setpts=(PTS-STARTPTS)/${SPEEDUP}[b];` +
  `[0:v]trim=start=${fastTo},setpts=PTS-STARTPTS[c];[a][b][c]concat=n=3:v=1[v]`,
  "-map", "[v]", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "26", "-movflags", "+faststart", mp4]);
// The landing page's hero shows only the map part: otherwise it would play a video of itself.
await ffmpeg(["-ss", String(fastFrom), "-i", mp4, "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "26",
  "-movflags", "+faststart", join(OUT, "demo-map.mp4")]);
// README GIF: 720 px, 64 colors, only changed pixels re-encoded, which keeps it small.
await ffmpeg(["-i", mp4, "-vf",
  "fps=6,scale=720:-1:flags=lanczos,split[a][b];" +
  "[a]palettegen=max_colors=64:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle", gif]);
rmSync(videoDir, { recursive: true, force: true });
console.log(`[capture] ${mp4}\n[capture] ${gif}\n[capture] demo map kept in ${DB}`);
