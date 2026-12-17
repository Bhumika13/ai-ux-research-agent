import { describe, expect, it } from "vitest";
import { createLimiter, mapLimit } from "./limit";

describe("mapLimit", () => {
  it("keeps result order and never runs more than the limit at once", async () => {
    let running = 0;
    let peak = 0;
    const results = await mapLimit([30, 10, 20, 5, 15], 2, async (ms, i) => {
      running++;
      peak = Math.max(peak, running);
      await new Promise((r) => setTimeout(r, ms));
      running--;
      return i * 10;
    });
    expect(results).toEqual([0, 10, 20, 30, 40]);
    expect(peak).toBe(2);
  });

  it("rejects when any item rejects", async () => {
    await expect(mapLimit([1, 2], 2, async (n) => { if (n === 2) throw new Error("boom"); return n; })).rejects.toThrow("boom");
  });
});

describe("createLimiter", () => {
  it("runs jobs added at any time with at most the limit in flight, and a failure frees its slot", async () => {
    const run = createLimiter(2);
    let running = 0;
    let peak = 0;
    const job = (ms: number, value: number, fail = false) => async () => {
      running++;
      peak = Math.max(peak, running);
      await new Promise((r) => setTimeout(r, ms));
      running--;
      if (fail) throw new Error(`job ${value} failed`);
      return value;
    };
    const first = [run(job(20, 1)), run(job(5, 2, true)), run(job(10, 3))];
    await new Promise((r) => setTimeout(r, 1));
    const later = run(job(5, 4));
    await expect(first[1]).rejects.toThrow("job 2 failed");
    expect(await Promise.all([first[0], first[2], later])).toEqual([1, 3, 4]);
    expect(peak).toBe(2);
    expect(running).toBe(0);
  });
});
