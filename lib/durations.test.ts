import { describe, expect, it } from "vitest";
import { audioDurationMinutes, durationFlags, syncAudioDurations } from "./durations";
import type { Participant, ResearchFile } from "./types";

const p = (id: string, durationMinutes: number | null, durationSource: Participant["durationSource"] = "manual"): Participant => ({
  id, label: id.toUpperCase(), mode: "online", durationMinutes, durationSource,
});

const audio = (participantId: string | null, durationSec: number | null): ResearchFile => ({
  id: crypto.randomUUID(), filename: "a.mp3", kind: "audio", sizeBytes: 1, blobPathname: "x",
  participantId, status: "ready", error: null, statusChangedAt: "", durationSec,
  segments: [], tableText: null, speakerRoles: {}, reviewed: false, uploadedAt: "",
});

describe("durationFlags", () => {
  it("needs at least 3 timed sessions", () => {
    expect(durationFlags([p("p1", 10), p("p2", 60)]).size).toBe(0);
  });

  it("flags sessions under 50% or over 150% of the average of the other sessions", () => {
    const flags = durationFlags([p("p1", 40), p("p2", 44), p("p3", 12), p("p4", 100), p("p5", null)]);
    expect(flags.get("p3")).toBe("Much shorter than average (avg 61 min)");
    expect(flags.get("p4")).toBe("Much longer than average (avg 32 min)");
    expect(flags.has("p1")).toBe(false);
    expect(flags.has("p5")).toBe(false);
  });
});

describe("audio durations", () => {
  it("sums a participant's audio, rounded to minutes, at least 1", () => {
    const files = [audio("p1", 1500), audio("p1", 330), audio("p2", 20), audio("p1", null)];
    expect(audioDurationMinutes("p1", files)).toBe(31);
    expect(audioDurationMinutes("p2", files)).toBe(1);
    expect(audioDurationMinutes("p3", files)).toBeNull();
  });

  it("updates audio-sourced and empty durations but never manual ones", () => {
    const files = [audio("p1", 1800), audio("p2", 600)];
    const synced = syncAudioDurations([p("p1", null, null), p("p2", 45, "manual"), p("p3", 20, "audio")], files);
    expect(synced.map((x) => [x.durationMinutes, x.durationSource])).toEqual([
      [30, "audio"],
      [45, "manual"],
      [null, null],
    ]);
  });
});
