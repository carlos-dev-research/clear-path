import { readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import type { Area } from "./types.ts";

export const ROOT = join(import.meta.dir, "..");

const num = (v: string | undefined, d: number) => (v && !Number.isNaN(Number(v)) ? Number(v) : d);
const fixtures = Bun.env.FIXTURES;

// Keys are optional here so the app (and replay demos) can start without them;
// the clients complain only when they are actually used.
export const env = {
  anthropicKey: Bun.env.ANTHROPIC_API_KEY ?? "",
  tavilyKey: Bun.env.TAVILY_API_KEY ?? "",
  model: Bun.env.CLAUDE_MODEL || "claude-haiku-5-5",
  area: Bun.env.AREA || "miami-dade",
  port: num(Bun.env.PORT, 3000),
  scanIntervalSec: num(Bun.env.SCAN_INTERVAL_SEC, 20),
  maxTavilyCallsPerRun: num(Bun.env.MAX_TAVILY_CALLS_PER_RUN, 4),
  tavilyDailyCreditCap: num(Bun.env.TAVILY_DAILY_CREDIT_CAP, 1500),
  geocoderUserAgent: Bun.env.GEOCODER_USER_AGENT || "clear-path-hackathon/0.1",
  // Optional: with a key, Google geocodes (handles intersections); without, Nominatim does.
  googleMapsKey: Bun.env.GOOGLE_MAPS_API_KEY ?? "",
  fixtures: (fixtures === "record" || fixtures === "replay" ? fixtures : "off") as "off" | "record" | "replay",
  dbPath: Bun.env.DB_PATH || join(ROOT, "data", "clearpath.db"),
};

const latLng = z.tuple([z.number(), z.number()]);
const AreaSchema = z.object({
  id: z.string(),
  name: z.string(),
  timezone: z.string(),
  bbox: z.tuple([z.number(), z.number(), z.number(), z.number()]),
  center: latLng,
  zoom: z.number(),
  focus: z.string().optional(),
  zones: z.array(z.object({
    id: z.string(), name: z.string(), city: z.string().optional(), center: latLng,
    radiusKm: z.number().positive(), priority: z.number(),
  })).min(1),
  queryTemplates: z.array(z.string()).min(1),
  authoritativeDomains: z.array(z.string().regex(/^[a-z0-9.-]+$/, "bare domains only")),
  domainWeights: z.record(z.string(), z.number()),
  roadAliases: z.record(z.string(), z.string()),
  interchanges: z.array(z.object({ roads: z.tuple([z.string(), z.string()]), at: latLng })).optional(),
});

export function loadArea(id: string): Area {
  const raw = readFileSync(join(ROOT, "config", "areas", `${id}.json`), "utf8");
  return AreaSchema.parse(JSON.parse(raw));
}

export const area: Area = loadArea(env.area);
