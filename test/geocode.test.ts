import { describe, expect, test } from "bun:test";
import { findInterchange } from "../src/agent/geocode.ts";

describe("findInterchange", () => {
  test("matches aliases and spelling variants in either order", () => {
    const p = findInterchange("Florida's Turnpike", "Dolphin Expressway");
    expect(p).toEqual([-80.38572, 25.78198]);
    expect(findInterchange("SR 836", "Homestead Extension of Florida's Turnpike")).toEqual(p);
    expect(findInterchange("Palmetto Expressway", "Northwest 36th Street")).toEqual([-80.32127, 25.80933]);
    expect(findInterchange("SR 826 Palmetto Expressway", "NW 36th Street")).toEqual([-80.32127, 25.80933]);
  });

  test("unknown pairs return null", () => {
    expect(findInterchange("Florida's Turnpike", "Southern Boulevard")).toBeNull();
  });
});
