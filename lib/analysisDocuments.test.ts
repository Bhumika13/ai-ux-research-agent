import { describe, expect, it } from "vitest";
import { formatPosition, toAnalysisDocuments } from "./analysisDocuments";
import type { Participant, ResearchFile } from "./types";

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

describe("formatPosition", () => {
  it("formats timestamps, pages, and lines", () => {
    expect(formatPosition({ id: "x", speaker: "A", text: "", startSec: 765 })).toBe("[12:45]");
    expect(formatPosition({ id: "x", speaker: "A", text: "", startSec: 3725 })).toBe("[1:02:05]");
    expect(formatPosition({ id: "x", speaker: "A", text: "", page: 3 })).toBe("[p.3]");
    expect(formatPosition({ id: "x", speaker: "A", text: "", line: 40 })).toBe("[line 40]");
    expect(formatPosition({ id: "x", speaker: "A", text: "" })).toBe("");
  });
});

describe("toAnalysisDocuments", () => {
  it("builds one interview per participant from ready files using role names and edited text", () => {
    const people = [participant("p2", "P2"), participant("p1", "P1")];
    const files = [
      file({
        id: "f1", participantId: "p1", filename: "s1.mp3", uploadedAt: "2026-10-09T10:00:00.000Z",
        segments: [
          { id: "a1", speaker: "Speaker 1", text: "How was it?", startSec: 5 },
          { id: "a2", speaker: "Speaker 2", text: "Fine thanks", originalText: "Fine tanks", startSec: 9 },
        ],
        speakerRoles: { "Speaker 1": "moderator", "Speaker 2": "participant" },
      }),
      file({
        id: "f2", participantId: "p1", kind: "transcript", filename: "notes.txt", uploadedAt: "2026-10-09T11:00:00.000Z",
        segments: [{ id: "s1", speaker: "Notes", text: "Looked tired", line: 1 }], speakerRoles: { Notes: "other" },
      }),
      file({ id: "f3", participantId: "p2", reviewed: false }),
      file({ id: "f4", kind: "table", participantId: "study", filename: "sus.csv", tableText: "a | b", segments: [] }),
    ];
    const docs = toAnalysisDocuments(people, files);
    expect(docs.map((d) => [d.filename, d.type])).toEqual([["P1", "interview"], ["P2", "interview"], ["sus.csv", "survey"]]);
    expect(docs[0].content).toBe(
      "--- s1.mp3 ---\n[00:05] Moderator: How was it?\n[00:09] Participant: Fine thanks\n\n--- notes.txt ---\n[line 1] Notes: Looked tired",
    );
    expect(docs[1].content).toContain("Participant: hi");
    expect(docs[2].content).toBe("a | b");
  });
});
