import { describe, expect, test } from "bun:test";
import { domainOf, normalizeRoad, inheritQuadrant, quadrantConflict } from "../src/lib/text.ts";

const aliases = {
  "sr 836": "dolphin expy", "sr 821": "florida turnpike", "sr 91": "florida turnpike",
  turnpike: "florida turnpike", "homestead extension of florida turnpike": "florida turnpike",
};

describe("normalizeRoad", () => {
  test("street, direction and ordinal forms", () => {
    expect(normalizeRoad("NW 36th St")).toBe(normalizeRoad("northwest 36 street"));
    expect(normalizeRoad("NW 36th St")).toBe("nw 36 st");
    expect(normalizeRoad("Northwest 87th Ave.")).toBe("nw 87 ave");
    expect(normalizeRoad("N.W. 87th Avenue")).toBe("nw 87 ave");
  });

  test("turnpike aliases", () => {
    expect(normalizeRoad("SR 821", aliases)).toBe("florida turnpike");
    expect(normalizeRoad("SR-91", aliases)).toBe("florida turnpike");
    expect(normalizeRoad("State Road 821", aliases)).toBe("florida turnpike");
    expect(normalizeRoad("Florida's Turnpike", aliases)).toBe("florida turnpike");
    expect(normalizeRoad("the Turnpike", aliases)).toBe("florida turnpike");
  });

  test("other highways", () => {
    expect(normalizeRoad("SR 836", aliases)).toBe("dolphin expy");
    expect(normalizeRoad("Dolphin Expressway", aliases)).toBe("dolphin expy");
    expect(normalizeRoad("Interstate 95")).toBe(normalizeRoad("I-95"));
    expect(normalizeRoad("U.S. 1")).toBe(normalizeRoad("US-1"));
  });

  test("empty input", () => {
    expect(normalizeRoad("")).toBeNull();
    expect(normalizeRoad(undefined)).toBeNull();
  });

  test("domainOf strips www", () => {
    expect(domainOf("https://www.cbsnews.com/miami/news/x")).toBe("cbsnews.com");
  });
});

import { cleanLocationText } from "../src/lib/text.ts";

describe("cleanLocationText", () => {
  test("drops parentheses and alternatives, numbers ordinal words", () => {
    expect(cleanLocationText("Dolphin Expressway (SR 836)")).toBe("Dolphin Expressway");
    expect(cleanLocationText("Southern Boulevard/President Donald J. Trump Highway (Exit 97)")).toBe("Southern Boulevard");
    expect(cleanLocationText("Southern Boulevard / Exit 97")).toBe("Southern Boulevard");
    expect(cleanLocationText("Southeast second Street")).toBe("Southeast 2nd Street");
    expect(cleanLocationText("6200 NW 87th Avenue (designated protest area)")).toBe("6200 NW 87th Avenue");
    expect(cleanLocationText("  ")).toBeNull();
  });
});

describe("quadrants", () => {
  test("a bare numbered cross street borrows the road's quadrant", () => {
    expect(inheritQuadrant("94th Avenue", "NW 41st Street")).toBe("NW 94th Avenue");
    expect(inheritQuadrant("94th Avenue", "Northwest 41st Street")).toBe("NW 94th Avenue");
    expect(inheritQuadrant("SW 94th Avenue", "NW 41st Street")).toBe("SW 94th Avenue");
    expect(inheritQuadrant("Florida's Turnpike", "NW 41st Street")).toBe("Florida's Turnpike");
    expect(inheritQuadrant("94th Avenue", "Florida's Turnpike")).toBe("94th Avenue");
  });

  test("rejects a result naming the same street in another quadrant", () => {
    const bad = "SW 41st St & SW 94th Ave, Olympia Heights, FL 33165, USA";
    expect(quadrantConflict(["NW 41st Street", "94th Avenue"], bad)).toBe(true);
    expect(quadrantConflict(["NW 41st Street", "NW 94th Avenue"], "NW 94th Ave & NW 41st St, Doral, FL")).toBe(false);
    expect(quadrantConflict(["NW 41st Street", "Florida's Turnpike"], "NW 41st St, Doral, FL, USA")).toBe(false);
  });
});
