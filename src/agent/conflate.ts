import { geometryDistanceM } from "../lib/geo.ts";
import type { EventType, Geometry, Precision } from "../types.ts";

export const MATCH_RADIUS_M = 300;

/** The fields conflation compares, for both incoming observations and existing events. */
export interface Locatable {
  type: EventType;
  startsAt: string | null;
  endsAt: string | null;
  geometry: Geometry | null;
  precision: Precision;
  roadKey: string | null;
  crossKey: string | null;
}

const ROAD_FAMILY = new Set<EventType>(["road_closure", "lane_closure", "detour"]);

export function typesCompatible(a: EventType, b: EventType): boolean {
  return a === b || (ROAD_FAMILY.has(a) && ROAD_FAMILY.has(b));
}

/** Open-ended windows (null start or end) extend to infinity on that side. */
export function windowsOverlap(aStart: string | null, aEnd: string | null, bStart: string | null, bEnd: string | null): boolean {
  const t = (s: string | null, open: number) => (s ? Date.parse(s) : open);
  return t(aStart, -Infinity) <= t(bEnd, Infinity) && t(bStart, -Infinity) <= t(aEnd, Infinity);
}

/** Distance in meters if the two locations match, else null. */
export function locationMatch(a: Locatable, b: Locatable, radiusM = MATCH_RADIUS_M): number | null {
  if (a.roadKey && a.crossKey && a.roadKey === b.roadKey && a.crossKey === b.crossKey) {
    return a.geometry && b.geometry ? geometryDistanceM(a.geometry, b.geometry) : 0;
  }
  // Approximate points sit on a zone center, so distance says nothing about them.
  if (!a.geometry || !b.geometry || a.precision === "approx" || b.precision === "approx") return null;
  const d = geometryDistanceM(a.geometry, b.geometry);
  return d < radiusM ? d : null;
}

/** The nearest existing event the observation corroborates, if any. */
export function findMatch<E extends Locatable>(obs: Locatable, events: E[], radiusM = MATCH_RADIUS_M): E | null {
  let best: E | null = null;
  let bestD = Infinity;
  for (const e of events) {
    if (!typesCompatible(obs.type, e.type)) continue;
    if (!windowsOverlap(obs.startsAt, obs.endsAt, e.startsAt, e.endsAt)) continue;
    const d = locationMatch(obs, e, radiusM);
    if (d !== null && d < bestD) {
      best = e;
      bestD = d;
    }
  }
  return best;
}

const PRECISION_RANK: Record<Precision, number> = { segment: 4, intersection: 3, place: 3, road: 2, approx: 1 };
export const morePrecise = (a: Precision, b: Precision) => PRECISION_RANK[a] > PRECISION_RANK[b];

/** Widen the window to cover both; a known bound beats an unknown one. */
export function widenWindow(aStart: string | null, aEnd: string | null, bStart: string | null, bEnd: string | null) {
  const pick = (x: string | null, y: string | null, f: (a: number, b: number) => number) =>
    !x ? y : !y ? x : new Date(f(Date.parse(x), Date.parse(y))).toISOString();
  return { startsAt: pick(aStart, bStart, Math.min), endsAt: pick(aEnd, bEnd, Math.max) };
}
