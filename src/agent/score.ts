export const TAU_HOURS = 12;
const SOCIAL = ["facebook.com", "x.com", "twitter.com", "youtube.com", "instagram.com", "tiktok.com"];

/** Weight for a domain: exact or parent-domain match in the area table, else defaults (§4.1). */
export function domainWeight(domain: string, weights: Record<string, number>): number {
  const d = domain.toLowerCase().replace(/^www\./, "");
  const parts = d.split(".");
  for (let i = 0; i < parts.length - 1; i++) {
    const w = weights[parts.slice(i).join(".")];
    if (w !== undefined) return w;
  }
  if (SOCIAL.some((s) => d === s || d.endsWith(`.${s}`))) return 0.3;
  if (d.endsWith(".gov")) return 1.0;
  return 0.5;
}

export interface Support {
  domain: string;
  weight: number;
  reportedAt: string; // when the source says it was published (or when we saw it)
}

export const recency = (ageHours: number, tau = TAU_HOURS) => Math.exp(-Math.max(0, ageHours) / tau);

/** Noisy-OR over sources, counting each domain once (its best signal) so one outlet can't inflate it. */
export function confidence(supports: Support[], now: Date, tau = TAU_HOURS): number {
  const best = new Map<string, number>();
  for (const s of supports) {
    const age = (now.getTime() - Date.parse(s.reportedAt)) / 3_600_000;
    const p = s.weight * recency(Number.isNaN(age) ? 0 : age, tau);
    best.set(s.domain, Math.max(best.get(s.domain) ?? 0, p));
  }
  let miss = 1;
  for (const p of best.values()) miss *= 1 - p;
  return 1 - miss;
}

export const confidenceLabel = (c: number): "high" | "medium" | "low" => (c >= 0.8 ? "high" : c >= 0.5 ? "medium" : "low");
