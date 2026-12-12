export const nowIso = (): string => new Date().toISOString();

/** Parse any ISO-ish string (with offset) into a UTC ISO string; null when unparseable. */
export function toUtcIso(s: string | null | undefined): string | null {
  if (!s) return null;
  const t = Date.parse(s);
  return Number.isNaN(t) ? null : new Date(t).toISOString();
}

export function hoursBetween(fromIso: string, to: Date): number {
  return (to.getTime() - Date.parse(fromIso)) / 3_600_000;
}

/** e.g. "Saturday, December 12, 2026 at 2:15 PM (GMT-05:00)" for prompt context. */
export function describeInTz(d: Date, timeZone: string): string {
  const local = new Intl.DateTimeFormat("en-US", {
    timeZone, weekday: "long", year: "numeric", month: "long", day: "numeric",
    hour: "numeric", minute: "2-digit",
  }).format(d);
  const offset = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "longOffset" })
    .formatToParts(d).find((p) => p.type === "timeZoneName")?.value ?? "UTC";
  return `${local} (${offset})`;
}

/** Calendar day in the area timezone, used as the budget key. */
export function dayInTz(d: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}
