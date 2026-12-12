import { Database } from "bun:sqlite";
import { mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { area, env } from "../config.ts";
import type { ChangeKind, EventRow } from "../types.ts";

function open(path: string): Database {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const db = new Database(path, { create: true });
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA busy_timeout = 5000;");
  db.exec(readFileSync(join(import.meta.dir, "schema.sql"), "utf8"));
  // Columns added after the first release; CREATE TABLE IF NOT EXISTS won't add them to an old DB.
  try { db.exec("ALTER TABLE geocode_cache ADD COLUMN level TEXT"); } catch { /* already there */ }
  return db;
}

export const db = open(env.dbPath);

/** Keep the zones table in step with the area file, without losing scan history. */
export function syncZones(): void {
  const upsert = db.prepare(`
    INSERT INTO zones (id, name, lat, lng, radius_km, priority) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET name = excluded.name, lat = excluded.lat, lng = excluded.lng,
      radius_km = excluded.radius_km, priority = excluded.priority`);
  db.transaction(() => {
    for (const z of area.zones) upsert.run(z.id, z.name, z.center[0], z.center[1], z.radiusKm, z.priority);
  })();
}
syncZones();

export interface ZoneRow {
  id: string; name: string; lat: number; lng: number; radius_km: number;
  priority: number; last_scanned_at: string | null; scan_count: number;
}

export const getZones = () => db.query<ZoneRow, []>("SELECT * FROM zones").all();
export const getZone = (id: string) => db.query<ZoneRow, [string]>("SELECT * FROM zones WHERE id = ?").get(id);

export const getEvent = (id: number) => db.query<EventRow, [number]>("SELECT * FROM events WHERE id = ?").get(id);

export function addChange(eventId: number, kind: ChangeKind, at: string): void {
  db.query("INSERT INTO changes (event_id, kind, at) VALUES (?, ?, ?)").run(eventId, kind, at);
}

export function createRun(zoneId: string, startedAt: string): number {
  const r = db.query<{ id: number }, [string, string]>(
    "INSERT INTO runs (zone_id, started_at) VALUES (?, ?) RETURNING id").get(zoneId, startedAt);
  return r!.id;
}

export interface RunPatch {
  tavily_calls?: number; sources_new?: number; observations?: number;
  events_created?: number; events_updated?: number;
  status?: "running" | "ok" | "error" | "skipped_budget"; message?: string | null; finished_at?: string;
}

export function updateRun(id: number, patch: RunPatch): void {
  const keys = Object.keys(patch) as (keyof RunPatch)[];
  if (!keys.length) return;
  const sql = `UPDATE runs SET ${keys.map((k) => `${k} = ?`).join(", ")} WHERE id = ?`;
  db.query(sql).run(...keys.map((k) => patch[k] ?? null), id);
}

export function markZoneScanned(zoneId: string, at: string): void {
  db.query("UPDATE zones SET last_scanned_at = ?, scan_count = scan_count + 1 WHERE id = ?").run(at, zoneId);
}

export function creditsUsed(day: string): number {
  return db.query<{ tavily_credits: number }, [string]>("SELECT tavily_credits FROM budget WHERE day = ?").get(day)
    ?.tavily_credits ?? 0;
}

export function addCredits(day: string, credits: number): void {
  db.query(`INSERT INTO budget (day, tavily_credits) VALUES (?, ?)
    ON CONFLICT(day) DO UPDATE SET tavily_credits = tavily_credits + excluded.tavily_credits`).run(day, credits);
}
