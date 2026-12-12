/** One line per stage: `[run 12][doral] discover: 4 sources (2 new)`. */
export function log(runId: number | null, zoneId: string | null, stage: string, msg: string): void {
  const prefix = `${runId !== null ? `[run ${runId}]` : ""}${zoneId ? `[${zoneId}]` : ""}`;
  console.log(`${prefix}${prefix ? " " : ""}${stage}: ${msg}`);
}

export function logError(runId: number | null, zoneId: string | null, stage: string, err: unknown): void {
  const msg = err instanceof Error ? err.message : String(err);
  const prefix = `${runId !== null ? `[run ${runId}]` : ""}${zoneId ? `[${zoneId}]` : ""}`;
  console.error(`${prefix}${prefix ? " " : ""}${stage}: ERROR ${msg}`);
}
