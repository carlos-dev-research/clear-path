# REPRODUCE.md: run the demo later, from a fresh clone

Setup is in the [README](README.md#run-it). This page adds what you need to reproduce the demo later: versions, a smoke test and known risks.

## Versions used (December 2026)

Bun 1.4.5 on Linux; ffmpeg 8.0 (only for `bun run capture`). Dependencies are pinned in `bun.lock` (`bun install --frozen-lockfile`): `hono` 4.13.26, `@anthropic-ai/sdk` 1.20.0, `@tavily/core` 1.1.0, `zod` 4.6.7, `typescript` 7.0.2, `playwright` 1.66.0 (dev only).

## Smoke test

With the server running:

```bash
BASE=${BASE:-http://localhost:3000}
for p in / /map.html /app.js /media/demo.mp4 /api/health /api/area; do
  echo "$p -> $(curl -s -o /dev/null -w '%{http_code}' "$BASE$p")"   # expect 200
done
echo "events: $(curl -s "$BASE/api/events" | grep -o '"type":"Feature"' | wc -l)"
curl -s "$BASE/api/runs?limit=3" | grep -o '"message":"[^"]*"'
```

Then run the two scripts in [DEMO.md](DEMO.md), which are the acceptance test.

## Known risks

- **The news moves on.** Tavily searches the last week, so long after the G20 (Dec 14–15, 2026) the agent finds different closures or none. Record fixtures while the news is fresh ([SPEC §12](SPEC.md#12-fixtures-demo-reliability); none are committed yet), or use the recordings in [docs/media/](docs/media/) and [docs/ClearPath-landing.pdf](docs/ClearPath-landing.pdf).
- **Models get retired.** If `CLAUDE_MODEL` is rejected, set a current model. If the API rejects the refusal-fallback beta ([SPEC §8](SPEC.md#8-claude-extraction)), remove `betas`/`fallbacks` in [src/agent/extract.ts](src/agent/extract.ts).
- **Interchange coordinates are hand-curated** in [config/areas/miami-dade.json](config/areas/miami-dade.json), computed once from OpenStreetMap geometry.
- **Localhost only.** There is no auth, and `POST /api/scan` spends your credits, so don't expose the server publicly.
