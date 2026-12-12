CREATE TABLE IF NOT EXISTS zones (
  id TEXT PRIMARY KEY, name TEXT NOT NULL,
  lat REAL NOT NULL, lng REAL NOT NULL, radius_km REAL NOT NULL,
  priority INTEGER NOT NULL DEFAULT 1,
  last_scanned_at TEXT, scan_count INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS sources (
  id TEXT PRIMARY KEY,                -- sha1(url)
  url TEXT UNIQUE NOT NULL, domain TEXT NOT NULL, title TEXT,
  published_at TEXT, fetched_at TEXT NOT NULL,
  content_hash TEXT NOT NULL, zone_id TEXT REFERENCES zones(id)
);

CREATE TABLE IF NOT EXISTS observations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source_id TEXT NOT NULL REFERENCES sources(id),
  run_id INTEGER REFERENCES runs(id),
  type TEXT NOT NULL, title TEXT NOT NULL, summary TEXT NOT NULL, severity INTEGER NOT NULL,
  location_json TEXT NOT NULL, starts_at TEXT, ends_at TEXT, recurrence_note TEXT,
  evidence TEXT NOT NULL, extracted_at TEXT NOT NULL,
  event_id INTEGER REFERENCES events(id)
);

CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  type TEXT NOT NULL, title TEXT NOT NULL, summary TEXT NOT NULL, severity INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('scheduled','active','expired')),
  geometry_json TEXT,                 -- GeoJSON Point | LineString
  precision TEXT NOT NULL,            -- segment | intersection | place | road | approx
  road_key TEXT, cross_key TEXT,      -- normalized names for conflation
  starts_at TEXT, ends_at TEXT, recurrence_note TEXT,
  confidence REAL NOT NULL, source_count INTEGER NOT NULL,
  first_seen_at TEXT NOT NULL, last_confirmed_at TEXT NOT NULL, updated_at TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS changes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,      -- cursor for the UI
  event_id INTEGER NOT NULL REFERENCES events(id),
  kind TEXT NOT NULL CHECK (kind IN ('created','updated','expired','activated')),
  at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  zone_id TEXT REFERENCES zones(id),
  started_at TEXT NOT NULL, finished_at TEXT,
  tavily_calls INTEGER DEFAULT 0, sources_new INTEGER DEFAULT 0,
  observations INTEGER DEFAULT 0, events_created INTEGER DEFAULT 0, events_updated INTEGER DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'running',   -- running | ok | error | skipped_budget
  message TEXT
);

CREATE TABLE IF NOT EXISTS geocode_cache (
  query TEXT PRIMARY KEY, lat REAL, lng REAL, display_name TEXT,
  provider TEXT, ok INTEGER NOT NULL, created_at TEXT NOT NULL,
  level TEXT                          -- intersection | place | road: what the provider actually matched
);

CREATE TABLE IF NOT EXISTS budget (day TEXT PRIMARY KEY, tavily_credits REAL NOT NULL DEFAULT 0);

CREATE INDEX IF NOT EXISTS idx_events_status ON events(status);
CREATE INDEX IF NOT EXISTS idx_events_road ON events(road_key);
CREATE INDEX IF NOT EXISTS idx_changes_id ON changes(id);
