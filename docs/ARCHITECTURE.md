# How ClearPath works

A visual walkthrough. Every rule, number and threshold lives in [SPEC.md](../SPEC.md); this page links to it instead of repeating it.

## The big picture

```mermaid
flowchart LR
    N["County, DOT, police and<br/>local news pages"] -.-> T["Tavily<br/>search + extract"]
    subgraph Server["ClearPath server (Bun, one laptop)"]
        S["Scheduler"] --> P["Pipeline"] --> DB[("SQLite")]
        DB --> A["HTTP API (Hono)"]
    end
    T --> P
    C["Claude<br/>reads the articles"] --> P
    G["Google Geocoding<br/>words → coordinates"] --> P
    A -- "changes since cursor<br/>(polled every 3 s)" --> B["Browser<br/>Leaflet + OpenStreetMap"]
```

Three loops run at once:

1. **Build:** on first start the agent scans every zone of the area once ([SPEC §6](../SPEC.md#6-scheduler--zone-picker)).
2. **Update:** then it keeps rescanning one zone at a time, most important and most stale first, and expires events whose time has passed ([§4.4](../SPEC.md#44-lifecycle)).
3. **Serve:** the browser asks "what changed since last time?" every 3 s and animates only those events ([§11](../SPEC.md#11-ui-public)).

The area (Miami-Dade) is configuration, not code: [`config/areas/miami-dade.json`](../config/areas/miami-dade.json) ([§5](../SPEC.md#5-area-configuration)).

## One run: from articles to map

```mermaid
flowchart TD
    Z["Zone, e.g. Doral"] --> D["Discover<br/>Tavily search ×3 + extract ×1"]
    D -->|"new or changed articles"| X["Extract<br/>Claude → observations (words, no coordinates)"]
    X --> GC["Geocode<br/>interchange list → Google → zone center"]
    GC --> CF{"Conflate<br/>same event already on the map?"}
    CF -->|yes| U["Merge as another source"]
    CF -->|no| NE["Create event"]
    U --> SC["Score confidence"]
    NE --> SC
    SC --> CH["Publish: row in the changes log"]
```

| Step | Who | Rules | Code |
|---|---|---|---|
| Discover | Tavily `search` finds articles for the zone; `extract` pulls full text of the best trusted ones | [§6](../SPEC.md#6-scheduler--zone-picker) | [discover.ts](../src/agent/discover.ts) |
| Extract | Claude turns up to 5 articles per call into typed observations with an evidence quote. Article text is data, not instructions | [§8](../SPEC.md#8-claude-extraction) | [extract.ts](../src/agent/extract.ts) |
| Geocode | Location words become a point or line, never from the LLM | [§7](../SPEC.md#7-geocoding-chain) | [geocode.ts](../src/agent/geocode.ts) |
| Conflate | Same type family + overlapping time + same place → one event | [§4.3](../SPEC.md#43-conflation-match-rule) | [conflate.ts](../src/agent/conflate.ts) |
| Score | Noisy-OR over domains, weighted by trust and how recently the source was seen | [§4.1–4.2](../SPEC.md#42-confidence-noisy-or-with-recency-decay) | [score.ts](../src/agent/score.ts) |
| Publish | Every create, update or status flip writes a `changes` row in the same transaction | [§4](../SPEC.md#4-data-philosophy-the-google-like-algorithm) | [pipeline.ts](../src/agent/pipeline.ts) |

## The update loop

```mermaid
sequenceDiagram
    participant S as Scheduler
    participant L as Lifecycle sweep
    participant Z as Zone picker
    participant P as Pipeline
    participant DB as SQLite
    loop each tick, then wait SCAN_INTERVAL_SEC
        S->>L: expire / activate events whose time came
        L->>DB: status flips + changes rows
        S->>Z: which zone next?
        Z-->>S: priority × minutes since last scan
        S->>P: run(zone)
        P->>DB: new events, merges, changes rows
    end
```

One run at a time (**Scan now** returns 409 while one runs), a daily Tavily credit cap, and failures that are logged and skipped: [§6](../SPEC.md#6-scheduler--zone-picker).

## Serving the map

```mermaid
sequenceDiagram
    participant B as Browser (app.js)
    participant API as Hono API
    B->>API: GET /api/area, GET /api/events
    API-->>B: zones + GeoJSON + cursor = last change id
    loop every 3 s
        B->>API: GET /api/changes?since=cursor
        API-->>B: latest state of changed events + new cursor
        B->>B: add / move / flash / fade out markers
        B->>API: GET /api/runs?limit=5
        API-->>B: agent activity feed
    end
```

The `changes` table is append-only and its `id` is the cursor, so each poll stays tiny however big the map gets. Endpoints: [§10](../SPEC.md#10-http-api-hono). Map styling: [§11](../SPEC.md#11-ui-public).

## Geocoding chain

```mermaid
flowchart TD
    L["Location words"] --> CL["Clean text"]
    CL --> SEG{"road + from + to?"}
    SEG -->|yes| TWO["Both crossings"] -->|"both found"| LINE["Line (segment)"]
    TWO -->|"one found"| PT1["Point (intersection)"]
    SEG -->|no| X{"road + cross?"}
    X -->|yes| IC["Interchange list,<br/>then Google 'road & cross'"] -->|found| PT1
    X -->|no| PL{"place?"}
    IC -->|not found| PL
    PL -->|yes| GP["Google place"] -->|found| PT2["Point (place),<br/>or neighborhood (approx)"]
    PL -->|no| RD{"road?"}
    GP -->|not found| RD
    RD -->|yes| GR["Google road"] -->|found| PT3["Point on the road"]
    RD -->|no| ZC["Zone center (approx, hollow)"]
    GR -->|not found| ZC
```

Without a Google key the same chain runs on Nominatim, without the intersection steps. Guards, cache and limits: [§7](../SPEC.md#7-geocoding-chain).

## Data model

```mermaid
erDiagram
    zones ||--o{ runs : "scanned by"
    zones ||--o{ sources : "found in"
    sources ||--o{ observations : "yields"
    runs ||--o{ observations : "extracted in"
    events ||--o{ observations : "supported by"
    events ||--o{ changes : "logged in"
```

Plus `geocode_cache` and `budget`. Full schema: [§9](../SPEC.md#9-database-schema-srcdbschemasql).
