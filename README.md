# ClearPath

Live disruption map, built by an AI agent. A scheduled agent scans an area zone by zone with **Tavily**, **Claude** extracts structured events, and a conflation pipeline merges reports from many sources into scored events on a **Leaflet + OpenStreetMap** map that updates every 3 seconds.

Demo case: G20 Summit road closures in Miami-Dade (Dec 10–16, 2026). How it works, step by step: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). Full design: [SPEC.md](SPEC.md).

## Demo

![The landing page, then the agent building the map](docs/media/demo.gif)

**Video (~55 s):** [docs/media/demo.mp4](docs/media/demo.mp4). A tour of the landing page, then **Open the live map**: the agent scans Doral, the airport, Downtown and Coconut Grove, and closures appear as it goes (scanning sped up 10×). It ends on a closure with its sources.

| Landing page | After 4 zones | A closure and its sources |
|---|---|---|
| ![](docs/media/01-landing.png) | ![](docs/media/07-after-zone-4.png) | ![](docs/media/sample-popup.png) |

The demo script and acceptance test are in [DEMO.md](DEMO.md). `bun run capture` records screenshots, a video and a GIF into [docs/media/](docs/media/). To run from a fresh clone, with pinned versions, a smoke test and known risks, see [REPRODUCE.md](REPRODUCE.md).

## Run it

```bash
cp .env.example .env      # set ANTHROPIC_API_KEY, TAVILY_API_KEY, and GOOGLE_MAPS_API_KEY (optional, better locations)
bun install
bun run dev               # http://localhost:3000 (landing page) and /map.html (the map)
```

On first start the agent seeds the map by scanning every zone once, with 1 s between runs (about 5–10 minutes for all 10 zones). After that it rescans one zone at a time, waiting `SCAN_INTERVAL_SEC` (20 s) between runs.

| Command | What it does |
|---|---|
| `bun run seed` | Scan every zone once (`--zone doral` for one, `--dry` to print observations without writing events) |
| `bun run reset` | Delete the local database |
| `bun test` / `bun run typecheck` | Unit tests / strict type check |
| `bun run capture` | Record the demo screenshots, video and GIF (see [DEMO.md](DEMO.md)) |
| `FIXTURES=record bun run dev` | Save Tavily and Claude responses to `fixtures/` (none committed yet) |
| `FIXTURES=replay bun run dev` | Demo from `fixtures/` with no Tavily or Claude calls |

## Google geocoding (optional, recommended)

Without a key, locations come from free Nominatim, which can't find intersections, so many closures land on the zone center.

1. Go to https://console.cloud.google.com/, create a project, and enable billing (the free monthly credit covers a hackathon easily).
2. **APIs & Services → Library →** enable **Geocoding API**.
3. **APIs & Services → Credentials → Create credentials → API key.**
4. Edit the key: **API restrictions → Restrict key → Geocoding API**. Leave application restrictions as **None** (the key is used by the server, not the browser).
5. Put it in `.env` as `GOOGLE_MAPS_API_KEY=...` and restart `bun run dev`.

## How it works

```
Discover (Tavily) → Extract (Claude, structured outputs) → Geocode (Google, or Nominatim fallback; cached)
  → Conflate (300 m or same road + cross street) → Score (noisy-OR × recency) → Lifecycle → Publish (changes log)
```

Claude never outputs coordinates. All geometry comes from the geocoder, checked against the area bbox.

---

ClearPath summarizes public reports automatically and may be incomplete or wrong. Always confirm with official sources before traveling. Map data © OpenStreetMap contributors.
