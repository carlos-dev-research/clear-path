import { describe, expect, test } from "bun:test";
import { confidence, confidenceLabel, domainWeight, recency } from "../src/agent/score.ts";

const now = new Date("2026-12-12T12:00:00Z");
const at = (hoursAgo: number) => new Date(now.getTime() - hoursAgo * 3_600_000).toISOString();
const W = { "miamidade.gov": 1, "nbcmiami.com": 0.8 };

describe("domainWeight", () => {
  test("exact, subdomain, defaults", () => {
    expect(domainWeight("miamidade.gov", W)).toBe(1);
    expect(domainWeight("www.nbcmiami.com", W)).toBe(0.8);
    expect(domainWeight("news.nbcmiami.com", W)).toBe(0.8);
    expect(domainWeight("youtube.com", W)).toBe(0.3);
    expect(domainWeight("fdot.gov", {})).toBe(1);
    expect(domainWeight("randomblog.net", W)).toBe(0.5);
  });
});

describe("confidence (noisy-OR)", () => {
  test("single fresh source equals its weight", () => {
    expect(confidence([{ domain: "nbcmiami.com", weight: 0.8, reportedAt: at(0) }], now)).toBeCloseTo(0.8);
  });

  test("independent domains combine", () => {
    const c = confidence([
      { domain: "nbcmiami.com", weight: 0.8, reportedAt: at(0) },
      { domain: "local10.com", weight: 0.8, reportedAt: at(0) },
    ], now);
    expect(c).toBeCloseTo(1 - 0.2 * 0.2);
  });

  test("same domain counts once, keeping the best signal", () => {
    const c = confidence([
      { domain: "nbcmiami.com", weight: 0.8, reportedAt: at(24) },
      { domain: "nbcmiami.com", weight: 0.8, reportedAt: at(0) },
      { domain: "nbcmiami.com", weight: 0.8, reportedAt: at(0) },
    ], now);
    expect(c).toBeCloseTo(0.8);
  });

  test("decays with age (tau 12h)", () => {
    expect(recency(12)).toBeCloseTo(Math.exp(-1));
    const old = confidence([{ domain: "miamidade.gov", weight: 1, reportedAt: at(12) }], now);
    expect(old).toBeCloseTo(Math.exp(-1));
  });

  test("future publish dates do not exceed the weight", () => {
    expect(confidence([{ domain: "a.com", weight: 0.5, reportedAt: at(-5) }], now)).toBeCloseTo(0.5);
  });

  test("labels", () => {
    expect(confidenceLabel(0.85)).toBe("high");
    expect(confidenceLabel(0.5)).toBe("medium");
    expect(confidenceLabel(0.2)).toBe("low");
  });
});
