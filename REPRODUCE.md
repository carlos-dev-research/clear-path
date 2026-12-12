# REPRODUCE.md: run the demo from a fresh clone

Everything needed is in this repo, except the SQLite database (rebuilt by the agent on first start) and the API keys.

## Requirements

| What | Version used | Notes |
|---|---|---|
| [Bun](https://bun.sh) | 1.4.5 | Runs everything; `bun:sqlite` is built in |
| Anthropic API key | – | Claude reads the articles |
| Tavily API key | – | Finds the articles |
| Google Maps API key | – | Optional, strongly recommended: places intersections. Enable the **Geocoding API** only (see [README](README.md#google-geocoding-optional-recommended)) |
| ffmpeg | 8.0 | Only for `bun run capture` |
| OS | Linux (tested) | macOS should work the same way |

Dependency versions are pinned in `bun.lock`. In December 2026 they were: `hono` 4.13.26, `@anthropic-ai/sdk` 1.20.0, `@tavily/core` 1.1.0, `zod` 4.6.7, `typescript` 7.0.2, `playwright` 1.66.0 (dev only).

## Steps

```bash
git clone https://github.com/carlos-dev-research/clear-path.git
cd clear-path

bun install --frozen-lockfile        # exact versions from bun.lock
cp .env.example .env                 # add ANTHROPIC_API_KEY, TAVILY_API_KEY, GOOGLE_MAPS_API_KEY
bun test && bun run typecheck        # should pass with no keys
bun run dev                          # http://localhost:3000; the agent builds the map in ~5–10 minutes
```

Then run the two scripts in [DEMO.md](DEMO.md), which are the acceptance test.

## Check that it works

With the server running (no browser needed):

```bash
#!/usr/bin/env bash
set -e
BASE=${BASE:-http://localhost:3000}

for p in / /map.html /app.js /media/demo.mp4 /api/health /api/area; do
  echo "$p -> $(curl -s -o /dev/null -w '%{http_code}' "$BASE$p")"        # expect 200
done

curl -s "$BASE/api/health"; echo                                           # model, area, fixtures
echo "events on the map: $(curl -s "$BASE/api/events" | grep -o '"type":"Feature"' | wc -l)"
echo "last runs:"; curl -s "$BASE/api/runs?limit=3" | grep -o '"message":"[^"]*"'
```

## Demo without network or credits

```bash
FIXTURES=record bun run dev    # one good session: saves every Tavily and Claude response to fixtures/
FIXTURES=replay bun run dev    # later: replays them, no Tavily or Claude calls
```

No fixtures are committed yet: `fixtures/` is empty until you record a session. Replay works best from the same database state you recorded with, because the search queries rotate based on each zone's scan count. Map tiles and geocoding still need internet; geocoding results are cached in the database.

## Known risks for reproducing later

- **The news moves on.** Tavily searches the last week. Run long after the G20 (Dec 14–15, 2026), the agent will find different or no closures. Record fixtures while the news is fresh, or use the media in [docs/media/](docs/media/).
- **Models can be retired.** Extraction uses `claude-haiku-5-5` (`CLAUDE_MODEL` in `.env`). If it's rejected, set a current model. With Opus 5 / 5.5, Sonnet 5.5 or Fable 5.1 / 5.2 the code also sends the `server-side-fallback-2026-07-01` beta; remove the `betas`/`fallbacks` options in [src/agent/extract.ts](src/agent/extract.ts) if the API rejects them.
- **Interchange coordinates are hand-curated.** The highway interchanges in [config/areas/miami-dade.json](config/areas/miami-dade.json) were computed once from OpenStreetMap road geometry.
- **Localhost only.** There is no auth. `POST /api/scan` lets anyone spend your credits, so don't expose the server publicly.

## Demo media

If the code can't be run any more, the recordings in [docs/media/](docs/media/) show the demo working: `demo.mp4`, `demo-map.mp4`, `demo.gif`, `sample-popup.png` and the numbered screenshots. [docs/ClearPath-landing.pdf](docs/ClearPath-landing.pdf) is the landing page as a PDF.
