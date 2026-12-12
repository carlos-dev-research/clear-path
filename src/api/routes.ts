import { Hono } from "hono";
import { confidenceLabel } from "../agent/score.ts";
import { currentRun, trigger } from "../agent/scheduler.ts";
import { area, env } from "../config.ts";
import { db, getEvent, getZones } from "../db/index.ts";
import type { EventRow } from "../types.ts";

const STATUSES = new Set(["scheduled", "active", "expired"]);

export function toFeature(e: EventRow) {
  const { geometry_json, ...props } = e;
  return {
    type: "Feature" as const,
    id: e.id,
    geometry: geometry_json ? JSON.parse(geometry_json) : null,
    properties: { ...props, confidenceLabel: confidenceLabel(e.confidence) },
  };
}

const maxCursor = () => db.query<{ c: number | null }, []>("SELECT MAX(id) AS c FROM changes").get()?.c ?? 0;

export const api = new Hono();

api.get("/health", (c) => c.json({ ok: true, model: env.model, area: area.id, fixtures: env.fixtures }));

api.get("/area", (c) => {
  const scanned = new Map(getZones().map((z) => [z.id, z]));
  return c.json({
    ...area,
    zones: area.zones.map((z) => ({ ...z, last_scanned_at: scanned.get(z.id)?.last_scanned_at ?? null })),
    scanning: currentRun().zoneId,
  });
});

api.get("/events", (c) => {
  const wanted = (c.req.query("status") ?? "active,scheduled").split(",").filter((s) => STATUSES.has(s));
  const cursor = maxCursor(); // read first so nothing written meanwhile is missed by the poller
  const rows = wanted.length
    ? db.query<EventRow, string[]>(`SELECT * FROM events WHERE status IN (${wanted.map(() => "?").join(",")})`).all(...wanted)
    : [];
  return c.json({ type: "FeatureCollection", cursor, features: rows.map(toFeature) });
});

api.get("/events/:id", (c) => {
  const e = getEvent(Number(c.req.param("id")));
  if (!e) return c.json({ error: "not found" }, 404);
  const observations = db.query(`
    SELECT o.id, o.type, o.title, o.summary, o.evidence, o.starts_at, o.ends_at, o.extracted_at,
      s.url, s.domain, s.title AS source_title, s.published_at
    FROM observations o JOIN sources s ON s.id = o.source_id WHERE o.event_id = ? ORDER BY o.id`).all(e.id);
  return c.json({ ...toFeature(e), observations });
});

api.get("/changes", (c) => {
  const since = Number(c.req.query("since") ?? 0) || 0;
  const rows = db.query<{ id: number; event_id: number }, [number]>(
    "SELECT id, event_id FROM changes WHERE id > ? ORDER BY id LIMIT 1000").all(since);
  const ids: number[] = [];
  let cursor = since;
  for (const r of rows) {
    if (!ids.includes(r.event_id)) {
      if (ids.length >= 200) break;
      ids.push(r.event_id);
    }
    cursor = r.id;
  }
  const events = ids.length
    ? db.query<EventRow, number[]>(`SELECT * FROM events WHERE id IN (${ids.map(() => "?").join(",")})`).all(...ids)
    : [];
  return c.json({ cursor, events: events.map(toFeature) });
});

api.get("/runs", (c) => {
  const limit = Math.min(100, Math.max(1, Number(c.req.query("limit") ?? 15) || 15));
  const runs = db.query(`SELECT r.*, z.name AS zone_name FROM runs r LEFT JOIN zones z ON z.id = r.zone_id
    ORDER BY r.id DESC LIMIT ?`).all(limit);
  return c.json({ runs, current: currentRun() });
});

api.post("/scan", async (c) => {
  const body = await c.req.json<{ zoneId?: string }>().catch(() => ({}) as { zoneId?: string });
  if (body.zoneId && !area.zones.some((z) => z.id === body.zoneId)) return c.json({ error: "unknown zone" }, 400);
  const started = trigger(body.zoneId);
  if (!started) return c.json({ error: "a run is already in progress", ...currentRun() }, 409);
  return c.json({ runId: started.runId });
});
