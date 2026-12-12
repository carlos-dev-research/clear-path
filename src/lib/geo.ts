import type { Geometry, LngLat } from "../types.ts";

const R = 6_371_000;
const rad = (d: number) => (d * Math.PI) / 180;

export function haversineM(a: LngLat, b: LngLat): number {
  const dLat = rad(b[1] - a[1]);
  const dLng = rad(b[0] - a[0]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[1])) * Math.cos(rad(b[1])) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** Distance from p to segment ab. Equirectangular projection is plenty accurate at city scale. */
export function pointToSegmentM(p: LngLat, a: LngLat, b: LngLat): number {
  const k = Math.cos(rad(p[1]));
  const toXY = (q: LngLat) => [rad(q[0]) * k * R, rad(q[1]) * R] as const;
  const [px, py] = toXY(p);
  const [ax, ay] = toXY(a);
  const [bx, by] = toXY(b);
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function pointToGeometryM(p: LngLat, g: Geometry): number {
  if (g.type === "Point") return haversineM(p, g.coordinates);
  const c = g.coordinates;
  if (c.length === 1 && c[0]) return haversineM(p, c[0]);
  let best = Infinity;
  for (let i = 0; i + 1 < c.length; i++) best = Math.min(best, pointToSegmentM(p, c[i]!, c[i + 1]!));
  return best;
}

const vertices = (g: Geometry): LngLat[] => (g.type === "Point" ? [g.coordinates] : g.coordinates);

/** Min distance between two geometries (vertex-to-geometry both ways; fine for short segments). */
export function geometryDistanceM(a: Geometry, b: Geometry): number {
  let best = Infinity;
  for (const v of vertices(a)) best = Math.min(best, pointToGeometryM(v, b));
  for (const v of vertices(b)) best = Math.min(best, pointToGeometryM(v, a));
  return best;
}

export function inBbox(p: LngLat, bbox: [number, number, number, number]): boolean {
  return p[0] >= bbox[0] && p[0] <= bbox[2] && p[1] >= bbox[1] && p[1] <= bbox[3];
}

/** Square bbox around a [lat, lng] center. */
export function bboxAround(center: [number, number], radiusKm: number): [number, number, number, number] {
  const dLat = radiusKm / 111.32;
  const dLng = radiusKm / (111.32 * Math.cos(rad(center[0])));
  return [center[1] - dLng, center[0] - dLat, center[1] + dLng, center[0] + dLat];
}
