import { describe, expect, it } from "vitest";
import { getBlockers } from "./readiness";
import type { Participant, ResearchFile, StudySetup } from "./types";

const participant = (id: string, label: string, extra: Partial<Participant> = {}): Participant => ({
  id, label, mode: "online", durationMinutes: 30, durationSource: "manual", ...extra,
});

const file = (extra: Partial<ResearchFile> = {}): ResearchFile => ({
  id: "f1", filename: "session.mp3", kind: "audio", sizeBytes: 100, blobPathname: "x",
  participantId: "p1", status: "ready", error: null, statusChangedAt: "2026-10-09T10:00:00.000Z",
  durationSec: 60, segments: [{ id: "a1", speaker: "Speaker 1", text: "hi", startSec: 0, endSec: 1 }],
  tableText: null, speakerRoles: { "Speaker 1": "participant" }, reviewed: true,
  uploadedAt: "2026-10-09T10:00:00.000Z", ...extra,
});

const study: StudySetup = { startDate: "2026-10-01", endDate: "2026-10-10", methodology: "usability-test", methodologyOther: "" };
const messages = (...args: Parameters<typeof getBlockers>) => getBlockers(...args).map((b) => b.message);

describe("getBlockers", () => {
  it("is empty for a complete study", () => {
    expect(getBlockers(study, [participant("p1", "P1")], [file()])).toEqual([]);
  });

  it("requires complete, consistent study setup", () => {
    expect(messages(null, [participant("p1", "P1")], [file()])).toEqual([
      "Add the research start date", "Add the research end date", "Choose a methodology",
    ]);
    expect(messages({ ...study, endDate: "2026-09-30" }, [participant("p1", "P1")], [file()]))
      .toEqual(["The research end date is before the start date"]);
    expect(messages({ ...study, methodology: "other" }, [participant("p1", "P1")], [file()]))
      .toEqual(["Describe the methodology (you chose Other)"]);
  });

  it("requires at least one file", () => {
    expect(messages(study, [], [])).toEqual(["Upload at least one research file"]);
  });

  it("blocks untagged, unfinished, and failed files but not unreviewed files", () => {
    const files = [
      file({ id: "a", participantId: null }),
      file({ id: "b", participantId: null }),
      file({ id: "c", status: "processing" }),
      file({ id: "d", status: "failed", filename: "session2.mp3" }),
      file({ id: "e", reviewed: false, filename: "p1.mp3" }),
      file({ id: "t", kind: "table", reviewed: true, participantId: "study", filename: "sus.csv" }),
    ];
    expect(messages(study, [participant("p1", "P1")], files)).toEqual([
      "2 files need a participant",
      "1 file is still processing",
      "session2.mp3 failed — retry or remove it",
    ]);
  });

  it("counts a file tagged with a participant that no longer exists as untagged", () => {
    const files = [file(), file({ id: "g", participantId: "deleted-id" })];
    expect(messages(study, [participant("p1", "P1")], files)).toEqual(["1 file needs a participant"]);
  });

  it("requires mode for participants with files and files for every participant, but not duration", () => {
    const people = [
      participant("p1", "P1", { mode: null, durationMinutes: null }),
      participant("p2", "P2"),
    ];
    expect(messages(study, people, [file()])).toEqual([
      "P1: choose online or in person",
      "P2 has no files — add files or remove P2",
    ]);
  });

  it("allows all participant durations to be blank", () => {
    const people = [participant("p1", "P1", { durationMinutes: null, durationSource: null })];
    expect(getBlockers(study, people, [file()])).toEqual([]);
  });
});
