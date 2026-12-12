import { area } from "../config.ts";
import { addChange, db, getZone, markZoneScanned, updateRun, type ZoneRow } from "../db/index.ts";
import { log, logError } from "../lib/log.ts";
import { normalizePlace, normalizeRoad } from "../lib/text.ts";
import { nowIso } from "../lib/time.ts";
import type { EventRow, Geometry, Observation, SourceDoc } from "../types.ts";
import { findMatch, morePrecise, widenWindow, type Locatable } from "./conflate.ts";
import { budgetLeft, discover } from "./discover.ts";
import { extract } from "./extract.ts";
import { geocode, type Located } from "./geocode.ts";
import { computeStatus } from "./lifecycle.ts";
import { confidence, domainWeight, type Support } from "./score.ts";

export interface RunSummary {
  runId: number;
  zoneId: string;
  status: "ok" | "error" | "skipped_budget";
  observations: Observation[];
  created: number;
  updated: number;
}

/** Normalized keys used for road + cross-street matching (§4.3). */
export function locationKeys(o: Observation): { roadKey: string | null; crossKey: string | null } {
  const l = o.location;
  const road = normalizeRoad(l.road, area.roadAliases);
  if (road) return { roadKey: road, crossKey: normalizeRoad(l.cross_from ?? l.cross_to, area.roadAliases) };
  const place = normalizePlace(l.place);
  return place ? { roadKey: `place:${place}`, crossKey: "place" } : { roadKey: null, crossKey: null };
}

const toLocatable = (e: EventRow): Locatable & { row: EventRow } => ({
  row: e, type: e.type, startsAt: e.starts_at, endsAt: e.ends_at,
  geometry: e.geometry_json ? (JSON.parse(e.geometry_json) as Geometry) : null,
  precision: e.precision, roadKey: e.road_key, crossKey: e.cross_key,
});

function supportsFor(eventId: number): Support[] {
  return db.query<{ domain: string; reported_at: string }, [number]>(`
    -- Age counts from when discovery last saw the source, not its publish date: closures are
    -- announced days ahead, and an official page that is still up is still current.
    SELECT s.domain, COALESCE(s.fetched_at, o.extracted_at) AS reported_at
    FROM observations o JOIN sources s ON s.id = o.source_id WHERE o.event_id = ?`).all(eventId)
    .map((r) => ({ domain: r.domain, weight: domainWeight(r.domain, area.domainWeights), reportedAt: r.reported_at }));
}

/** Write one observation and fold it into an event. Everything in one transaction with its `changes` row. */
function conflateOne(o: Observation, src: SourceDoc, at: Located, runId: number): "created" | "updated" {
  const now = new Date();
  const ts = now.toISOString();
  const keys = locationKeys(o);
  const incoming: Locatable = {
    type: o.type, startsAt: o.starts_at, endsAt: o.ends_at, geometry: at.geometry,
    precision: at.precision, roadKey: keys.roadKey, crossKey: keys.crossKey,
  };
  const weight = domainWeight(src.domain, area.domainWeights);

  return db.transaction(() => {
    const obsId = db.query<{ id: number }, (string | number | null)[]>(`
      INSERT INTO observations (source_id, run_id, type, title, summary, severity, location_json, starts_at, ends_at,
        recurrence_note, evidence, extracted_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`)
      .get(src.id, runId, o.type, o.title, o.summary, o.severity, JSON.stringify(o.location), o.starts_at, o.ends_at,
        o.recurrence_note ?? null, o.evidence, ts)!.id;

    const open = db.query<EventRow, []>("SELECT * FROM events WHERE status != 'expired'").all().map(toLocatable);
    const match = findMatch(incoming, open);
    let eventId: number;
    let kind: "created" | "updated";

    if (match) {
      const e = match.row;
      const prevMax = Math.max(0, ...supportsFor(e.id).map((s) => s.weight));
      const win = weight >= prevMax ? widenWindow(e.starts_at, e.ends_at, o.starts_at, o.ends_at)
        : { startsAt: e.starts_at, endsAt: e.ends_at };
      const better = morePrecise(at.precision, e.precision);
      const lead = weight > prevMax; // the best source so far gets to word the event
      db.query(`UPDATE events SET title = ?, summary = ?, severity = ?, starts_at = ?, ends_at = ?, recurrence_note = ?,
          geometry_json = ?, precision = ?, road_key = COALESCE(road_key, ?), cross_key = COALESCE(cross_key, ?),
          last_confirmed_at = ?, updated_at = ?, version = version + 1 WHERE id = ?`)
        .run(lead ? o.title : e.title, lead ? o.summary : e.summary, Math.max(e.severity, o.severity),
          win.startsAt, win.endsAt, e.recurrence_note ?? o.recurrence_note ?? null,
          better ? JSON.stringify(at.geometry) : e.geometry_json, better ? at.precision : e.precision,
          keys.roadKey, keys.crossKey, ts, ts, e.id);
      eventId = e.id;
      kind = "updated";
    } else {
      eventId = db.query<{ id: number }, (string | number | null)[]>(`
        INSERT INTO events (type, title, summary, severity, status, geometry_json, precision, road_key, cross_key,
          starts_at, ends_at, recurrence_note, confidence, source_count, first_seen_at, last_confirmed_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?, ?) RETURNING id`)
        .get(o.type, o.title, o.summary, o.severity, computeStatus(o.starts_at, o.ends_at, ts, now),
          JSON.stringify(at.geometry), at.precision, keys.roadKey, keys.crossKey, o.starts_at, o.ends_at,
          o.recurrence_note ?? null, ts, ts, ts)!.id;
      kind = "created";
    }

    db.query("UPDATE observations SET event_id = ? WHERE id = ?").run(eventId, obsId);
    const supports = supportsFor(eventId);
    const sourceCount = db.query<{ n: number }, [number]>(
      "SELECT COUNT(DISTINCT source_id) AS n FROM observations WHERE event_id = ?").get(eventId)!.n;
    const e = db.query<EventRow, [number]>("SELECT * FROM events WHERE id = ?").get(eventId)!;
    db.query("UPDATE events SET confidence = ?, source_count = ?, status = ? WHERE id = ?")
      .run(confidence(supports, now), sourceCount, computeStatus(e.starts_at, e.ends_at, e.last_confirmed_at, now), eventId);
    addChange(eventId, kind, ts);
    return kind;
  })();
}

/** One full run for one zone. Never throws: errors end up on the `runs` row. */
export async function runPipeline(zoneId: string, runId: number, opts: { dry?: boolean } = {}): Promise<RunSummary> {
  const summary: RunSummary = { runId, zoneId, status: "ok", observations: [], created: 0, updated: 0 };
  const zone: ZoneRow | null = getZone(zoneId);
  try {
    if (!zone) throw new Error(`unknown zone ${zoneId}`);
    if (budgetLeft() <= 0) {
      // Still counts as a scan so the rotation moves on instead of retrying this zone.
      if (!opts.dry) markZoneScanned(zoneId, nowIso());
      summary.status = "skipped_budget";
      updateRun(runId, { status: "skipped_budget", message: "Tavily daily credit cap reached", finished_at: nowIso() });
      log(runId, zoneId, "discover", "skipped: daily Tavily credit cap reached");
      return summary;
    }
    const found = await discover(zone, zone.scan_count, runId, !opts.dry);
    updateRun(runId, { tavily_calls: found.calls, sources_new: found.sources.length });

    const { observations, failed } = await extract(found.sources, runId, zoneId);
    summary.observations = observations;
    updateRun(runId, { observations: observations.length });

    if (!opts.dry) {
      const byId = new Map(found.sources.map((s) => [s.id, s]));
      for (const o of observations) {
        try {
          const located = await geocode(o.location, zone);
          const kind = conflateOne(o, byId.get(o.source_id)!, located, runId);
          kind === "created" ? summary.created++ : summary.updated++;
          updateRun(runId, { events_created: summary.created, events_updated: summary.updated });
        } catch (err) {
          logError(runId, zoneId, "conflate", err);
        }
      }
      log(runId, zoneId, "conflate", `${summary.created} new, ${summary.updated} updated`);
      const done = db.prepare("UPDATE sources SET content_hash = ? WHERE id = ?");
      for (const s of found.sources) if (!failed.has(s.id)) done.run(s.contentHash, s.id);
    }
    if (found.budgetExceeded && !found.sources.length) summary.status = "skipped_budget";
    updateRun(runId, {
      status: summary.status, finished_at: nowIso(),
      message: `${found.found} sources → ${observations.length} observations → ${summary.created} new, ${summary.updated} updated`,
    });
  } catch (err) {
    logError(runId, zoneId, "run", err);
    summary.status = "error";
    updateRun(runId, { status: "error", message: err instanceof Error ? err.message : String(err), finished_at: nowIso() });
  }
  // A failed zone still counts as scanned, so one broken zone can't stall the rotation.
  if (zone && !opts.dry && summary.status !== "skipped_budget") markZoneScanned(zoneId, nowIso());
  return summary;
}
