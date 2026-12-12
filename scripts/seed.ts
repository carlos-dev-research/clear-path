/** Scan every zone once (or one with --zone <id>). --dry prints observations and writes nothing but the run row. */
import { runPipeline } from "../src/agent/pipeline.ts";
import { area } from "../src/config.ts";
import { createRun } from "../src/db/index.ts";
import { nowIso } from "../src/lib/time.ts";

const args = Bun.argv.slice(2);
const zoneArg = args.includes("--zone") ? args[args.indexOf("--zone") + 1] : undefined;
const dry = args.includes("--dry");
const zones = zoneArg ? area.zones.filter((z) => z.id === zoneArg) : area.zones;
if (!zones.length) {
  console.error(`unknown zone "${zoneArg}". Zones: ${area.zones.map((z) => z.id).join(", ")}`);
  process.exit(1);
}

for (const z of zones) {
  const runId = createRun(z.id, nowIso());
  const r = await runPipeline(z.id, runId, { dry });
  if (dry) console.log(JSON.stringify(r.observations, null, 2));
  console.log(`[run ${runId}][${z.id}] ${r.status}: ${r.observations.length} observations, ${r.created} new, ${r.updated} updated`);
}
