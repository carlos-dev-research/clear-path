import { env } from "../config.ts";
import { createRun, db, getZones } from "../db/index.ts";
import { log, logError } from "../lib/log.ts";
import { nowIso } from "../lib/time.ts";
import { sweep } from "./lifecycle.ts";
import { runPipeline } from "./pipeline.ts";
import { pickZone } from "./zone-picker.ts";

const SEED_GAP_MS = 1000;

/** Owns the tick loop and the single-run lock. State lives on globalThis so `bun --hot` reloads don't fork it. */
interface State {
  timer: ReturnType<typeof setTimeout> | null;
  busy: boolean;
  currentRunId: number | null;
  currentZoneId: string | null;
}
const g = globalThis as unknown as { __scheduler?: State };
const state: State = (g.__scheduler ??= { timer: null, busy: false, currentRunId: null, currentZoneId: null });

export const currentRun = () => ({ runId: state.currentRunId, zoneId: state.currentZoneId });

/** Start a run now. Returns null if one is already in progress. */
export function trigger(zoneId?: string): { runId: number; done: Promise<unknown> } | null {
  if (state.busy) return null;
  const zones = getZones();
  const zone = zoneId ? zones.find((z) => z.id === zoneId) : pickZone(zones, new Date());
  if (!zone) throw new Error(`unknown zone ${zoneId}`);
  state.busy = true;
  const runId = createRun(zone.id, nowIso());
  state.currentRunId = runId;
  state.currentZoneId = zone.id;
  log(runId, zone.id, "run", `start (${zone.name})`);
  const done = runPipeline(zone.id, runId)
    .catch((err) => logError(runId, zone.id, "run", err))
    .finally(() => {
      state.busy = false;
      state.currentRunId = null;
      state.currentZoneId = null;
    });
  return { runId, done };
}

async function tick(): Promise<void> {
  try {
    const flips = sweep();
    if (flips) log(null, null, "lifecycle", `${flips} status changes`);
    await trigger()?.done;
  } catch (err) {
    logError(null, null, "scheduler", err);
  }
  // While some zone was never scanned we are still seeding the general map: go fast.
  const seeding = getZones().some((z) => !z.last_scanned_at);
  state.timer = setTimeout(tick, seeding ? SEED_GAP_MS : env.scanIntervalSec * 1000);
}

export function startScheduler(): void {
  if (state.timer) clearTimeout(state.timer);
  // Runs left 'running' by a previous process will never finish.
  if (!state.busy) db.query("UPDATE runs SET status = 'error', message = 'interrupted', finished_at = ? WHERE status = 'running'").run(nowIso());
  log(null, null, "scheduler", `every ${env.scanIntervalSec}s, fixtures=${env.fixtures}`);
  state.timer = setTimeout(tick, 1000);
}
