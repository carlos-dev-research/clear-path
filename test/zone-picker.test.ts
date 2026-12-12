import { describe, expect, test } from "bun:test";
import { pickZone } from "../src/agent/zone-picker.ts";

const now = new Date("2026-12-12T12:00:00Z");
const minsAgo = (m: number) => new Date(now.getTime() - m * 60_000).toISOString();

describe("pickZone", () => {
  test("never-scanned zones first, highest priority among them", () => {
    const zones = [
      { id: "a", priority: 3, last_scanned_at: minsAgo(500) },
      { id: "b", priority: 1, last_scanned_at: null },
      { id: "c", priority: 2, last_scanned_at: null },
    ];
    expect(pickZone(zones, now)?.id).toBe("c");
  });

  test("priority × staleness", () => {
    const zones = [
      { id: "doral", priority: 3, last_scanned_at: minsAgo(10) },   // 30
      { id: "kendall", priority: 1, last_scanned_at: minsAgo(20) }, // 20
      { id: "beach", priority: 2, last_scanned_at: minsAgo(18) },   // 36
    ];
    expect(pickZone(zones, now, () => 0)?.id).toBe("beach");
  });

  test("jitter is at most 10%", () => {
    const zones = [
      { id: "a", priority: 1, last_scanned_at: minsAgo(100) },
      { id: "b", priority: 1, last_scanned_at: minsAgo(80) },
    ];
    for (const r of [0, 0.5, 0.999]) expect(pickZone(zones, now, () => r)?.id).toBe("a");
  });

  test("empty list", () => {
    expect(pickZone([], now)).toBeNull();
  });
});
