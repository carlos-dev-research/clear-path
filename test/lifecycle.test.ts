import { describe, expect, test } from "bun:test";
import { computeStatus } from "../src/agent/lifecycle.ts";

const now = new Date("2026-12-14T12:00:00Z");
const h = (n: number) => new Date(now.getTime() + n * 3_600_000).toISOString();

describe("computeStatus", () => {
  test("scheduled, active, expired by window", () => {
    expect(computeStatus(h(2), h(5), h(0), now)).toBe("scheduled");
    expect(computeStatus(h(-2), h(5), h(-30), now)).toBe("active");
    expect(computeStatus(h(-5), h(-1), h(0), now)).toBe("expired");
  });

  test("open-ended events live for 12h after confirmation or start", () => {
    expect(computeStatus(null, null, h(-11), now)).toBe("active");
    expect(computeStatus(null, null, h(-13), now)).toBe("expired");
    expect(computeStatus(h(-1), null, h(-48), now)).toBe("active");
  });
});
