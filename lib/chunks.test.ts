import { describe, expect, it } from "vitest";
import { firstChunkSpeakerNames, mergeChunks, pickReferenceClips } from "./chunks";

const seg = (speaker: string, start: number, end: number, text = "hi") => ({ speaker, start, end, text });

describe("firstChunkSpeakerNames", () => {
  it("names speakers in order of first appearance", () => {
    const names = firstChunkSpeakerNames([seg("B", 0, 1), seg("A", 1, 2), seg("B", 2, 3)]);
    expect([...names]).toEqual([["B", "Speaker 1"], ["A", "Speaker 2"]]);
  });
});

describe("pickReferenceClips", () => {
  it("uses each speaker's longest segment of at least 2s, capped at 8s, max 4 speakers", () => {
    const segments = [seg("A", 0, 1.5), seg("A", 10, 13), seg("B", 20, 40), seg("C", 50, 51)];
    const names = firstChunkSpeakerNames(segments);
    expect(pickReferenceClips(segments, names)).toEqual([
      { name: "Speaker 1", start: 10, duration: 3 },
      { name: "Speaker 2", start: 20, duration: 8 },
    ]);
  });
});

describe("mergeChunks", () => {
  it("offsets timestamps, renames chunk-1 speakers, keeps matched names, and suffixes unknown labels", () => {
    const merged = mergeChunks([
      { index: 1, offsetSec: 600, segments: [seg("Speaker 1", 1, 2, "later"), seg("C", 3, 4, "new voice")] },
      { index: 0, offsetSec: 0, segments: [seg("A", 0.5, 1.25, "first"), seg("B", 2, 3, " ")] },
    ]);
    expect(merged).toEqual([
      { id: "a1", speaker: "Speaker 1", text: "first", startSec: 0.5, endSec: 1.25 },
      { id: "a2", speaker: "Speaker 1", text: "later", startSec: 601, endSec: 602 },
      { id: "a3", speaker: "C (part 2)", text: "new voice", startSec: 603, endSec: 604 },
    ]);
  });
});
