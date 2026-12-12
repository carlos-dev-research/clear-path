export interface PickableZone {
  id: string;
  priority: number;
  last_scanned_at: string | null;
}

/** Never-scanned zones first (highest priority first), then max priority × staleness with a little jitter. */
export function pickZone<Z extends PickableZone>(zones: Z[], now: Date, rand: () => number = Math.random): Z | null {
  const fresh = zones.filter((z) => !z.last_scanned_at).sort((a, b) => b.priority - a.priority);
  if (fresh[0]) return fresh[0];
  let best: Z | null = null;
  let bestScore = -Infinity;
  for (const z of zones) {
    const minutes = (now.getTime() - Date.parse(z.last_scanned_at!)) / 60_000;
    const score = z.priority * minutes * (1 + 0.1 * rand());
    if (score > bestScore) {
      best = z;
      bestScore = score;
    }
  }
  return best;
}
