import { area, env } from "../config.ts";
import { db, type ZoneRow } from "../db/index.ts";
import { bboxAround, inBbox } from "../lib/geo.ts";
import { logError } from "../lib/log.ts";
import { cleanLocationText, inheritQuadrant, normalizeRoad, quadrantConflict } from "../lib/text.ts";
import { nowIso } from "../lib/time.ts";
import type { Geometry, LngLat, ObservationLocation, Precision } from "../types.ts";

const FAILURE_RETRY_MS = 24 * 3_600_000;
const NOMINATIM_GAP_MS = 1100; // Nominatim policy is 1 req/s; keep a little margin.

type BBox = [number, number, number, number];
type Level = "intersection" | "place" | "road" | "area";
interface Hit { point: LngLat; level: Level; name?: string | null }

/** Global queue: every Nominatim request in the process waits its turn. */
class RateLimiter {
  private tail: Promise<void> = Promise.resolve();
  private last = 0;
  constructor(private gapMs: number) {}
  schedule<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.tail.then(async () => {
      const wait = this.last + this.gapMs - Date.now();
      if (wait > 0) await Bun.sleep(wait);
      this.last = Date.now();
      return fn();
    });
    this.tail = run.then(() => undefined, () => undefined);
    return run;
  }
}
const g = globalThis as unknown as { __nominatimQueue?: RateLimiter };
const nominatimQueue = (g.__nominatimQueue ??= new RateLimiter(NOMINATIM_GAP_MS)); // survives --hot reloads

/** A provider returned no usable answer for reasons unrelated to the query: don't cache. */
class TransientError extends Error {}

interface CacheRow { lat: number | null; lng: number | null; ok: number; created_at: string; level: string | null; display_name: string | null }

/** Cached lookup (failures too, retried after 24 h). Transient errors are logged and not cached. */
async function cached(key: string, provider: string, fetcher: () => Promise<(Hit & { name: string }) | null>): Promise<Hit | null> {
  const fullKey = `${provider}:${key}`;
  const hit = db.query<CacheRow, [string]>("SELECT lat, lng, ok, created_at, level, display_name FROM geocode_cache WHERE query = ?").get(fullKey);
  if (hit && (hit.ok || Date.now() - Date.parse(hit.created_at) < FAILURE_RETRY_MS)) {
    return hit.ok && hit.lat !== null && hit.lng !== null
      ? { point: [hit.lng, hit.lat], level: (hit.level as Level | null) ?? "place", name: hit.display_name }
      : null;
  }
  let res: (Hit & { name: string }) | null;
  try {
    res = await fetcher();
  } catch (err) {
    logError(null, null, "geocode", err);
    return null;
  }
  db.query(`INSERT OR REPLACE INTO geocode_cache (query, lat, lng, display_name, provider, ok, created_at, level)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(fullKey, res?.point[1] ?? null, res?.point[0] ?? null, res?.name ?? null,
    provider, res ? 1 : 0, nowIso(), res?.level ?? null);
  return res;
}

// ---------- Google Geocoding API ----------

interface GoogleResult {
  formatted_address: string;
  types: string[];
  geometry: { location: { lat: number; lng: number } };
}

/** What Google matched, or null for matches too coarse to map (a whole city, a ZIP code). */
function googleLevel(types: string[]): Level | null {
  if (types.includes("intersection")) return "intersection";
  if (types.some((t) => ["street_address", "premise", "subpremise", "point_of_interest", "establishment", "airport", "park"].includes(t))) return "place";
  if (types.includes("route")) return "road";
  // A neighborhood is too coarse to map an event precisely, but it is the right neighborhood.
  if (types.some((t) => ["neighborhood", "sublocality", "sublocality_level_1", "colloquial_area"].includes(t))) return "area";
  return null;
}

function google(q: string): Promise<Hit | null> {
  return cached(q, "google", async () => {
    const [minLng, minLat, maxLng, maxLat] = area.bbox;
    const url = new URL("https://maps.googleapis.com/maps/api/geocode/json");
    url.search = new URLSearchParams({
      address: q,
      bounds: `${minLat},${minLng}|${maxLat},${maxLng}`, // a bias only: results are still bbox-checked
      components: "country:US",
      key: env.googleMapsKey,
    }).toString();
    const res = await fetch(url);
    // Never echo the URL: it carries the key.
    if (!res.ok) throw new TransientError(`google HTTP ${res.status}`);
    const body = (await res.json()) as { status: string; error_message?: string; results: GoogleResult[] };
    if (body.status === "ZERO_RESULTS") return null;
    if (body.status !== "OK") throw new TransientError(`google ${body.status}${body.error_message ? `: ${body.error_message}` : ""}`);
    // "SR 826 & NW 36th St" can come back as the address "826 NW 36th St": a route number read as a house number.
    const routeNumbers = new Set([...q.matchAll(/\b(?:sr|us|i|cr)[- ]?(\d+)/gi)].map((m) => m[1]));
    for (const r of body.results) {
      const level = googleLevel(r.types);
      const houseNumber = r.formatted_address.match(/^(\d+)\s/)?.[1];
      if (houseNumber && routeNumbers.has(houseNumber)) continue;
      const point: LngLat = [r.geometry.location.lng, r.geometry.location.lat];
      if (level && inBbox(point, area.bbox)) return { point, level, name: r.formatted_address };
    }
    return null;
  });
}

// ---------- Nominatim (fallback when no Google key) ----------

function nominatim(q: string, viewbox: BBox, level: Level): Promise<Hit | null> {
  return cached(`${q}|${viewbox.map((n) => n.toFixed(3)).join(",")}`, "nominatim", async () => {
    const url = new URL("https://nominatim.openstreetmap.org/search");
    url.search = new URLSearchParams({
      q, format: "jsonv2", limit: "3", countrycodes: "us", bounded: "1", viewbox: viewbox.join(","),
    }).toString();
    const res = await nominatimQueue.schedule(() => fetch(url, { headers: { "User-Agent": env.geocoderUserAgent } }));
    if (res.status === 403) throw new TransientError("nominatim HTTP 403: set GEOCODER_USER_AGENT with a real contact");
    if (!res.ok) throw new TransientError(`nominatim HTTP ${res.status}`);
    const rows = (await res.json()) as { lat: string; lon: string; display_name: string }[];
    for (const r of rows) {
      const point: LngLat = [Number(r.lon), Number(r.lat)];
      if (inBbox(point, area.bbox)) return { point, level, name: r.display_name };
    }
    return null;
  });
}

// ---------- chain ----------

export interface Located {
  geometry: Geometry;
  precision: Precision;
}

const useGoogle = () => Boolean(env.googleMapsKey);

/** All keys a road name can match: "SR 826 Palmetto Expressway" -> itself, "sr 826" and "palmetto expy". */
function roadKeys(name: string): Set<string> {
  const keys = new Set<string>();
  const add = (s: string | undefined) => {
    const k = s ? normalizeRoad(s, area.roadAliases) : null;
    if (k) keys.add(k);
  };
  add(name);
  const m = name.match(/^\s*((?:sr|us|i|cr|state road)[- ]?\d+)\s+(.+)$/i);
  if (m) {
    add(m[1]);
    add(m[2]);
  }
  return keys;
}

/** Known highway interchange for two road names, in either order. */
export function findInterchange(a: string, b: string): LngLat | null {
  const ka = roadKeys(a);
  const kb = roadKeys(b);
  for (const i of area.interchanges ?? []) {
    const [x, y] = i.roads.map((r) => normalizeRoad(r, area.roadAliases));
    if ((ka.has(x!) && kb.has(y!)) || (kb.has(x!) && ka.has(y!))) return [i.at[1], i.at[0]];
  }
  return null;
}

/** Location text -> geometry, most precise first (SPEC §7). Always returns something. */
export async function geocode(loc: ObservationLocation, zone: ZoneRow): Promise<Located> {
  const zoneCity = area.zones.find((z) => z.id === zone.id)?.city ?? "Miami";
  const city = cleanLocationText(loc.city) ?? zoneCity;
  const road = cleanLocationText(loc.road);
  const crossFrom = cleanLocationText(loc.cross_from);
  const crossTo = cleanLocationText(loc.cross_to);
  const place = cleanLocationText(loc.place);
  const suffix = `${city}, FL`;
  const zoneBox = bboxAround([zone.lat, zone.lng], Math.max(zone.radius_km * 1.5, 3));
  const pt = (c: LngLat, precision: Precision): Located => ({ geometry: { type: "Point", coordinates: c }, precision });

  // Nominatim has no intersection search, so without Google we go straight to the road.
  const intersection = async (r: string, rawCross: string): Promise<Hit | null> => {
    const known = findInterchange(r, rawCross);
    if (known) return { point: known, level: "intersection" };
    if (!useGoogle()) return null;
    const c = inheritQuadrant(rawCross, r);
    const h = await google(`${r} & ${c}, ${suffix}`);
    // Checked on cached rows too, so a wrong-quadrant answer cached earlier stops being used.
    if (h?.name && quadrantConflict([r, c], h.name)) return null;
    return h && h.level === "intersection" ? h : null;
  };
  const placeLookup = (p: string) => (useGoogle() ? google(`${p}, ${suffix}`) : nominatim(`${p}, ${suffix}`, area.bbox, "place"));
  const roadLookup = (r: string) => (useGoogle() ? google(`${r}, ${suffix}`) : nominatim(`${r}, ${suffix}`, zoneBox, "road"));

  if (road && crossFrom && crossTo) {
    const [a, b] = await Promise.all([intersection(road, crossFrom), intersection(road, crossTo)]);
    if (a && b) return { geometry: { type: "LineString", coordinates: [a.point, b.point] }, precision: "segment" };
    if (a || b) return pt((a ?? b)!.point, "intersection");
  }
  const cross = crossFrom ?? crossTo;
  if (road && cross) {
    const h = await intersection(road, cross);
    if (h) return pt(h.point, "intersection");
  }
  if (place) {
    const h = await placeLookup(place);
    if (h) return pt(h.point, h.level === "road" ? "road" : h.level === "area" ? "approx" : "place");
  }
  if (road) {
    const h = await roadLookup(road);
    if (h && h.level !== "area") return pt(h.point, "road");
  }
  return pt([zone.lng, zone.lat], "approx");
}
