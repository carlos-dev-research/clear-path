import { describe, expect, test } from "bun:test";
import { findMatch, morePrecise, typesCompatible, widenWindow, windowsOverlap, type Locatable } from "../src/agent/conflate.ts";

const base: Locatable = {
  type: "road_closure", startsAt: "2026-12-14T12:00:00Z", endsAt: "2026-12-15T23:00:00Z",
  geometry: { type: "Point", coordinates: [-80.3553, 25.8195] }, precision: "intersection",
  roadKey: "nw 36 st", crossKey: "nw 87 ave",
};
const ev = (over: Partial<Locatable> & { id: number }) => ({ ...base, ...over });

describe("conflate", () => {
  test("type compatibility", () => {
    expect(typesCompatible("road_closure", "detour")).toBe(true);
    expect(typesCompatible("lane_closure", "road_closure")).toBe(true);
    expect(typesCompatible("flooding", "road_closure")).toBe(false);
    expect(typesCompatible("flooding", "flooding")).toBe(true);
  });

  test("time overlap with open-ended windows", () => {
    expect(windowsOverlap("2026-12-14T00:00:00Z", "2026-12-14T05:00:00Z", "2026-12-14T04:00:00Z", null)).toBe(true);
    expect(windowsOverlap("2026-12-14T00:00:00Z", "2026-12-14T05:00:00Z", "2026-12-14T06:00:00Z", "2026-12-14T07:00:00Z")).toBe(false);
    expect(windowsOverlap(null, null, "2026-12-14T06:00:00Z", null)).toBe(true);
  });

  test("matches by distance within 300 m", () => {
    const near = ev({ id: 1, roadKey: "other", crossKey: "x", geometry: { type: "Point", coordinates: [-80.3553, 25.8210] } }); // ~170 m
    const far = ev({ id: 2, roadKey: "other", crossKey: "x", geometry: { type: "Point", coordinates: [-80.3553, 25.8300] } });
    expect(findMatch(base, [far, near])?.id).toBe(1);
    expect(findMatch(base, [far])).toBeNull();
  });

  test("matches a point near a segment", () => {
    const seg = ev({ id: 3, roadKey: "x", crossKey: "y", geometry: { type: "LineString", coordinates: [[-80.37, 25.8197], [-80.34, 25.8197]] } });
    expect(findMatch(base, [seg])?.id).toBe(3);
  });

  test("matches by road and cross key even when far apart", () => {
    const keyed = ev({ id: 4, geometry: { type: "Point", coordinates: [-80.30, 25.80] } });
    expect(findMatch(base, [keyed])?.id).toBe(4);
  });

  test("rejects incompatible type or non-overlapping time", () => {
    expect(findMatch(base, [ev({ id: 5, type: "flooding" })])).toBeNull();
    expect(findMatch(base, [ev({ id: 6, startsAt: "2026-12-20T00:00:00Z", endsAt: "2026-12-21T00:00:00Z" })])).toBeNull();
  });

  test("approximate locations never match by distance", () => {
    const approx = ev({ id: 7, roadKey: null, crossKey: null, precision: "approx" });
    expect(findMatch({ ...base, roadKey: null, crossKey: null }, [approx])).toBeNull();
  });

  test("picks the nearest of several matches", () => {
    const a = ev({ id: 8, roadKey: "a", geometry: { type: "Point", coordinates: [-80.3553, 25.8215] } });
    const b = ev({ id: 9, roadKey: "b", geometry: { type: "Point", coordinates: [-80.3553, 25.8200] } });
    expect(findMatch(base, [a, b])?.id).toBe(9);
  });

  test("merge helpers", () => {
    expect(morePrecise("segment", "intersection")).toBe(true);
    expect(morePrecise("road", "place")).toBe(false);
    expect(widenWindow("2026-12-14T12:00:00Z", null, "2026-12-14T10:00:00Z", "2026-12-15T00:00:00Z"))
      .toEqual({ startsAt: "2026-12-14T10:00:00.000Z", endsAt: "2026-12-15T00:00:00Z" });
  });
});
