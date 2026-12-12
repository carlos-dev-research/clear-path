export type LngLat = [number, number];

export type Geometry =
  | { type: "Point"; coordinates: LngLat }
  | { type: "LineString"; coordinates: LngLat[] };

export type Precision = "segment" | "intersection" | "place" | "road" | "approx";

export const EVENT_TYPES = [
  "road_closure", "lane_closure", "detour", "flooding", "power_outage",
  "weather_alert", "security_zone", "shelter", "other",
] as const;
export type EventType = (typeof EVENT_TYPES)[number];

export type EventStatus = "scheduled" | "active" | "expired";
export type ChangeKind = "created" | "updated" | "expired" | "activated";

export interface Zone {
  id: string;
  name: string;
  city?: string; // city used in geocoding queries when the article names none
  center: [number, number]; // [lat, lng] as in the area file
  radiusKm: number;
  priority: number;
}

export interface Area {
  id: string;
  name: string;
  timezone: string;
  bbox: [number, number, number, number]; // [minLng, minLat, maxLng, maxLat]
  center: [number, number];
  zoom: number;
  focus?: string;
  zones: Zone[];
  queryTemplates: string[];
  authoritativeDomains: string[];
  domainWeights: Record<string, number>;
  roadAliases: Record<string, string>;
  /** Highway interchanges: geocoders can't find these as intersections. Coordinates from OSM geometry. */
  interchanges?: { roads: [string, string]; at: [number, number] }[];
}

export interface ObservationLocation {
  kind: "segment" | "intersection" | "place" | "road" | "area";
  road?: string;
  cross_from?: string;
  cross_to?: string;
  place?: string;
  city?: string;
  direction?: "NB" | "SB" | "EB" | "WB" | "both";
}

/** One structured report extracted by Claude from one source. Times are UTC ISO or null. */
export interface Observation {
  source_id: string;
  type: EventType;
  title: string;
  summary: string;
  severity: 1 | 2 | 3;
  location: ObservationLocation;
  starts_at: string | null;
  ends_at: string | null;
  recurrence_note?: string;
  evidence: string;
}

export interface EventRow {
  id: number;
  type: EventType;
  title: string;
  summary: string;
  severity: number;
  status: EventStatus;
  geometry_json: string | null;
  precision: Precision;
  road_key: string | null;
  cross_key: string | null;
  starts_at: string | null;
  ends_at: string | null;
  recurrence_note: string | null;
  confidence: number;
  source_count: number;
  first_seen_at: string;
  last_confirmed_at: string;
  updated_at: string;
  version: number;
}

/** A page found by discovery, ready for extraction. */
export interface SourceDoc {
  id: string;
  url: string;
  domain: string;
  title: string | null;
  publishedAt: string | null;
  content: string;
  contentHash: string;
}
