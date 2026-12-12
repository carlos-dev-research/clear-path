# DEMO.md: demo script (acceptance test)

Setup: build the map first (`bun run reset && bun run dev`, then wait until every zone in the activity feed shows ✅, about 5–10 minutes), and keep the server running. Open http://localhost:3000 and click **Open the live map** (or go straight to http://localhost:3000/map.html).

---

## Demo 1: The live map 🗺️

**Goal:** show one map built by the agent from many scattered sources.

1. **Overview.** The whole of Miami-Dade, with closures (red), lane closures and detours (orange) and security zones (black). The sidebar shows the agent's activity and the event list, sorted by severity, then confidence.
2. **The headline closure.** In the event list, click **Florida's Turnpike … closed** (the G20 motorcade closures).
   - Expected: the map flies to the Turnpike and opens the popup: time window in Miami time, a **high** confidence badge, and **several sources** (miamidade.gov, the Sheriff's Office, local TV), each with its evidence quote.
   - Say: "Several sites published this closure; ClearPath merged them into one event, and the more independent sources agree, the higher the confidence."
3. **A street closure in Doral.** Click a closure on an NW street near Trump National Doral.
   - Expected: a point at the intersection, or a line along the closed segment, on the actual street.
4. **Scheduled vs active.** Switch the status filter to **Scheduled**: the summit closures that haven't started yet, drawn dashed. Switch back to **Both**.
5. *(Optional)* Open **Unmapped / approximate**: area-wide notices (e.g. "Coconut Grove: temporary closures") pinned at their neighborhood, drawn hollow.

**Pass:** at least one event shows `source_count ≥ 2` with links to the original articles, and Doral and Turnpike closures sit on their real streets.

---

## Demo 2: The agent at work 🤖

**Goal:** show the map updating live, with no reload.

1. Click **Scan now**.
   - Expected: the activity feed shows **🔎 Scanning <zone>…** and the zone's circle pulses on the map.
2. Wait 20–60 s.
   - Expected: the feed line turns into **✅ <zone>: N sources → N observations → N new, N updated**. New or updated markers flash, with no page reload.
3. Say: "Tavily found the articles, Claude read them, Google placed them, and the map picked up the change within 3 seconds."

**Pass:** the feed reports the finished run and the map updates without a reload.

---

## Recording the demo media

```bash
bun run capture              # 3–4 minutes; spends about 16 Tavily credits (4 per zone) plus a little Claude and Google
bun run capture --zones 6    # scan more zones before stopping
```

[`scripts/capture-demo.ts`](scripts/capture-demo.ts) needs no running server: it starts its own on an **empty** demo database (`data/demo.db`, port 3100, scheduler off), so your own map is never touched. A headless Chromium tours the landing page, clicks **Open the live map**, starts one scan per zone (like **Scan now**) while events appear, and ends on the best-corroborated event's popup. Output in [`docs/media/`](docs/media/):

| File | What |
|---|---|
| `01-landing.png`, `02-landing-how-it-works.png` | The landing page |
| `03-agent-starts.png` | Empty map, first scan starting |
| `04…07-after-zone-N.png` | The map after each zone finishes |
| `08-sample-event.png` | Popup of the event with the most sources |
| `sample-popup.png` | That popup alone (used on the landing page and README) |
| `demo.mp4` | The whole clip (~55 s): landing and popup at normal speed, scanning 10× faster |
| `demo-map.mp4` | Only the map part, for the landing page's hero |
| `demo.gif` | The same clip for the README (720 px) |

Needs `ffmpeg` on the PATH and, once per machine, `bunx playwright install chromium`.
