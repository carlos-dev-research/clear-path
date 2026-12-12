# ClearPath

Live disruption map, built by an AI agent. A scheduled agent scans an area zone by zone with **Tavily**, **Claude** extracts structured events, and a conflation pipeline merges reports from many sources into scored events on a **Leaflet + OpenStreetMap** map that updates every 3 seconds.

Demo case: G20 Summit road closures in Miami-Dade (Dec 10–16, 2026).

| Doc | For |
|---|---|
| [SPEC.md](SPEC.md) | **Source of truth:** every rule, number, schema and endpoint |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Diagrams of the flow, linking to SPEC |
| [DEMO.md](DEMO.md) | Demo script (acceptance test) and how the media are recorded |
| [REPRODUCE.md](REPRODUCE.md) | Versions, smoke test and risks for running it later |

## Demo

![The landing page, then the agent building the map](docs/media/demo.gif)

**Video (~55 s):** [docs/media/demo.mp4](docs/media/demo.mp4). A tour of the landing page, then **Open the live map**: the agent scans Doral, the airport, Downtown and Coconut Grove, and closures appear as it goes (scanning sped up 10×). It ends on a closure with its sources.

| Landing page | After 4 zones | A closure and its sources |
|---|---|---|
| ![](docs/media/01-landing.png) | ![](docs/media/07-after-zone-4.png) | ![](docs/media/sample-popup.png) |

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

---

ClearPath summarizes public reports automatically and may be incomplete or wrong. Always confirm with official sources before traveling. Map data © OpenStreetMap contributors.
