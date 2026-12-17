import { describe, expect, it } from "vitest";
import { applyFileUpdate, isDuplicateUpload, markStale, parseFileUpdate, UpdateError } from "./fileUpdates";
import type { ResearchFile } from "./types";

const file = (extra: Partial<ResearchFile> = {}): ResearchFile => ({
  id: "f1", filename: "session.mp3", kind: "audio", sizeBytes: 100, blobPathname: "x",
  participantId: "p1", status: "ready", error: null, statusChangedAt: "2026-10-09T10:00:00.000Z",
  durationSec: 60, segments: [{ id: "a1", speaker: "Speaker 1", text: "hi", startSec: 0, endSec: 1 }],
  tableText: null, speakerRoles: { "Speaker 1": "participant" }, reviewed: true,
  uploadedAt: "2026-10-09T10:00:00.000Z", ...extra,
});

const ids = ["p1", "p2"];

describe("applyFileUpdate", () => {
  it("assigns participants, Study-wide only for tables, and only known ids", () => {
    expect(applyFileUpdate(file(), { participantId: "p2" }, ids).participantId).toBe("p2");
    expect(applyFileUpdate(file(), { participantId: null }, ids).participantId).toBeNull();
    expect(applyFileUpdate(file({ kind: "table" }), { participantId: "study" }, ids).participantId).toBe("study");
    expect(() => applyFileUpdate(file(), { participantId: "study" }, ids)).toThrow(UpdateError);
    expect(() => applyFileUpdate(file(), { participantId: "p9" }, ids)).toThrow("Unknown participant");
  });

  it("edits segment text keeping the original once, and reverts", () => {
    const edited = applyFileUpdate(file(), { segmentId: "a1", text: "hello" }, ids);
    expect(edited.segments[0]).toMatchObject({ text: "hello", originalText: "hi" });
    const again = applyFileUpdate(edited, { segmentId: "a1", text: "hello there" }, ids);
    expect(again.segments[0]).toMatchObject({ text: "hello there", originalText: "hi" });
    const reverted = applyFileUpdate(again, { segmentId: "a1", revert: true }, ids);
    expect(reverted.segments[0]).toEqual({ id: "a1", speaker: "Speaker 1", text: "hi", startSec: 0, endSec: 1 });
    const backToOriginal = applyFileUpdate(edited, { segmentId: "a1", text: "hi" }, ids);
    expect(backToOriginal.segments[0].originalText).toBeUndefined();
    expect(() => applyFileUpdate(file(), { segmentId: "zz", text: "x" }, ids)).toThrow("Unknown segment");
    expect(() => applyFileUpdate(file(), { segmentId: "a1", text: "   " }, ids)).toThrow("Text can't be empty");
  });

  it("only marks reviewed when a speaker is the participant", () => {
    const noParticipant = file({ reviewed: false, speakerRoles: { "Speaker 1": "moderator" } });
    expect(() => applyFileUpdate(noParticipant, { reviewed: true }, ids)).toThrow("Mark at least one speaker as the participant");
    expect(applyFileUpdate(file({ reviewed: false }), { reviewed: true }, ids).reviewed).toBe(true);
    const roles = applyFileUpdate(noParticipant, { speakerRoles: { "Speaker 1": "participant", Ghost: "other" } }, ids);
    expect(roles.speakerRoles).toEqual({ "Speaker 1": "participant" });
  });
});

describe("applyFileUpdate speaker roles and review", () => {
  it("un-reviews a transcript once no speaker is the participant, but keeps it reviewed otherwise", () => {
    const reviewed = file();
    const noParticipant = applyFileUpdate(reviewed, { speakerRoles: { "Speaker 1": "moderator" } }, ids);
    expect(noParticipant.reviewed).toBe(false);
    expect(applyFileUpdate(reviewed, { speakerRoles: {} }, ids).reviewed).toBe(false);
    expect(applyFileUpdate(reviewed, { speakerRoles: { "Speaker 1": "participant" } }, ids).reviewed).toBe(true);
    const table = file({ kind: "table", segments: [], speakerRoles: {}, reviewed: true });
    expect(applyFileUpdate(table, { speakerRoles: {} }, ids).reviewed).toBe(true);
  });
});

describe("markStale", () => {
  it("fails uploaded or processing files older than 10 minutes", () => {
    const now = new Date("2026-10-09T10:20:00.000Z");
    const changed = markStale([
      file({ id: "old-processing", status: "processing", statusChangedAt: "2026-10-09T10:05:00.000Z" }),
      file({ id: "old-uploaded", status: "uploaded", statusChangedAt: "2026-10-09T10:00:00.000Z" }),
      file({ id: "fresh", status: "processing", statusChangedAt: "2026-10-09T10:15:00.000Z" }),
      file({ id: "ready", status: "ready", statusChangedAt: "2026-10-09T09:00:00.000Z" }),
    ], now);
    expect(changed.map((f) => [f.id, f.status, f.error])).toEqual([
      ["old-processing", "failed", "Processing timed out — retry"],
      ["old-uploaded", "failed", "Processing never started — retry"],
    ]);
  });
});

describe("isDuplicateUpload", () => {
  it("matches the same name and size, ignoring case", () => {
    const existing = [{ filename: "Session1.mp3", sizeBytes: 1000 }];
    expect(isDuplicateUpload("session1.MP3", 1000, existing)).toBe(true);
    expect(isDuplicateUpload("session1.mp3", 999, existing)).toBe(false);
  });
});

describe("parseFileUpdate", () => {
  it("accepts each of the five FileUpdate shapes", () => {
    expect(parseFileUpdate({ participantId: "p1" })).toEqual({ participantId: "p1" });
    expect(parseFileUpdate({ participantId: null })).toEqual({ participantId: null });
    expect(parseFileUpdate({ speakerRoles: { "Speaker 1": "participant" } })).toEqual({
      speakerRoles: { "Speaker 1": "participant" },
    });
    expect(parseFileUpdate({ segmentId: "a1", text: "hello" })).toEqual({ segmentId: "a1", text: "hello" });
    expect(parseFileUpdate({ segmentId: "a1", revert: true })).toEqual({ segmentId: "a1", revert: true });
    expect(parseFileUpdate({ reviewed: true })).toEqual({ reviewed: true });
    expect(parseFileUpdate({ reviewed: false })).toEqual({ reviewed: false });
  });

  it("rejects anything that isn't exactly one of those shapes", () => {
    expect(parseFileUpdate(null)).toBeNull();
    expect(parseFileUpdate({})).toBeNull();
    expect(parseFileUpdate([])).toBeNull();
    expect(parseFileUpdate({ reviewed: "yes" })).toBeNull();
    expect(parseFileUpdate({ segmentId: "a1" })).toBeNull();
    expect(parseFileUpdate({ segmentId: "a1", revert: false })).toBeNull();
    expect(parseFileUpdate({ participantId: 5 })).toBeNull();
    expect(parseFileUpdate({ speakerRoles: [] })).toBeNull();
    expect(parseFileUpdate({ reviewed: true, extra: 1 })).toBeNull();
  });
});
