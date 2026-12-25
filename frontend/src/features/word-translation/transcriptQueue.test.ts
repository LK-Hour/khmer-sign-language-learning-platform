import { describe, expect, it } from "vitest";

import { TranscriptQueue } from "./transcriptQueue";

describe("TranscriptQueue", () => {
  it("releases words in signing order even when answers arrive out of order", () => {
    const q = new TranscriptQueue<string>();
    const a = q.reserve();
    const b = q.reserve();
    const c = q.reserve();
    expect(q.settle(c, "c")).toEqual([]);
    expect(q.settle(b, null)).toEqual([]); // "not sure": nothing, but no longer blocks
    expect(q.settle(a, "a")).toEqual(["a", "c"]);
    expect(q.pending).toBe(0);
  });

  it("ignores answers for cleared or already settled slots", () => {
    const q = new TranscriptQueue<string>();
    const old = q.reserve();
    q.clear();
    expect(q.settle(old, "old")).toEqual([]);
    const fresh = q.reserve();
    expect(q.settle(fresh, "new")).toEqual(["new"]);
    expect(q.settle(fresh, "again")).toEqual([]);
  });
});
