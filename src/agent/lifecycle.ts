import { addChange, db } from "../db/index.ts";
import type { EventRow, EventStatus } from "../types.ts";

export const TTL_HOURS = 12;

/**
 * Status rules from SPEC §4.4. For events with no end, the TTL counts from the later of
 * last confirmation and start, so a closure announced days ahead doesn't expire the moment it begins.
 */
export function computeStatus(
  startsAt: string | null, endsAt: string | null, lastConfirmedAt: string, now: Date, ttlHours = TTL_HOURS,
): EventStatus {
  const t = now.getTime();
  if (startsAt && Date.parse(startsAt) > t) return "scheduled";
  if (endsAt) return Date.parse(endsAt) <= t ? "expired" : "active";
  const anchor = Math.max(Date.parse(lastConfirmedAt), startsAt ? Date.parse(startsAt) : -Infinity);
  return t - anchor < ttlHours * 3_600_000 ? "active" : "expired";
}

/** Flip statuses that changed with time and log each flip to `changes`. Returns flips made. */
export function sweep(now = new Date()): number {
  const rows = db.query<EventRow, []>("SELECT * FROM events WHERE status != 'expired'").all();
  const at = now.toISOString();
  let flips = 0;
  db.transaction(() => {
    for (const e of rows) {
      const status = computeStatus(e.starts_at, e.ends_at, e.last_confirmed_at, now);
      if (status === e.status) continue;
      db.query("UPDATE events SET status = ?, updated_at = ?, version = version + 1 WHERE id = ?").run(status, at, e.id);
      addChange(e.id, status === "expired" ? "expired" : status === "active" ? "activated" : "updated", at);
      flips++;
    }
  })();
  return flips;
}
