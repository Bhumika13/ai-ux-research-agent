import { afterEach, describe, expect, it, vi } from "vitest";
import {
  averageDuration,
  formatResearchPeriod,
  participantCountFromSessions,
  participantCountFromTables,
  participantSheetCount,
  sessionSummary,
} from "./studyHeader";
import type { Participant, ResearchFile } from "./types";

const p = (mode: Participant["mode"], durationMinutes: number | null): Participant => ({
  id: crypto.randomUUID(), label: "P", mode, durationMinutes, durationSource: "manual",
});

const sessionFile = (
  id: string,
  participantId: string | null,
  kind: ResearchFile["kind"] = "transcript",
  status: ResearchFile["status"] = "ready",
): ResearchFile => ({
  id,
  filename: `${id}.txt`,
  kind,
  sizeBytes: 1,
  blobPathname: null,
  participantId,
  status,
  error: null,
  statusChangedAt: "2026-11-04T00:00:00.000Z",
  durationSec: null,
  segments: [],
  tableText: null,
  speakerRoles: {},
  reviewed: true,
  uploadedAt: "2026-11-04T00:00:00.000Z",
});

afterEach(() => vi.unstubAllEnvs());

describe("formatResearchPeriod", () => {
  it("formats in UTC so dates never shift a day in western time zones", () => {
    vi.stubEnv("TZ", "America/Los_Angeles");
    expect(formatResearchPeriod("2026-10-01", "2026-10-10")).toBe("1 Oct 2026 – 10 Oct 2026");
    expect(formatResearchPeriod("2026-10-01", null)).toBe("From 1 Oct 2026");
    expect(formatResearchPeriod(null, null)).toBeNull();
  });
});

describe("sessionSummary and averageDuration", () => {
  it("counts sessions by mode and averages known durations", () => {
    const people = [p("online", 40), p("online", 50), p("in-person", null), p(null, 30)];
    expect(sessionSummary(people)).toBe("4 sessions · 2 online, 1 in person");
    expect(sessionSummary([p("online", 40)])).toBe("1 session · 1 online");
    expect(sessionSummary([], 5)).toBe("5 sessions in uploaded files");
    expect(sessionSummary([p("online", 40)], 5)).toBe("5 sessions in uploaded files");
    expect(averageDuration(people)).toBe(40);
    expect(averageDuration([p("online", null)])).toBeNull();
  });

  it("counts unique participant worksheets across uploaded workbooks", () => {
    expect(participantSheetCount([
      "--- Sheet: Participant 1 ---\n--- Sheet: Participant 2 ---",
      "--- Sheet: Participant 2 ---\n--- Sheet: Particpant 5 ---",
    ])).toBe(3);
    expect(participantSheetCount([
      "--- Sheet: Session 1 ---\n--- Sheet: Session 2 ---",
      "--- Sheet: Session 2 ---\n--- Sheet: Session 5 ---",
    ])).toBe(3);
    expect(participantSheetCount(["SUS (SDIS) | 80"])).toBe(0);
  });

  it("counts unique participant IDs in CSV table rows", () => {
    expect(participantCountFromTables([
      "Participant ID | Task | Result\nP1 | 1 | Done\nP1 | 2 | Done\nP2 | 1 | Failed\nP3 | 1 | Done",
    ])).toBe(3);
    expect(participantCountFromTables([
      "--- Sheet: Participant 1 ---\n--- Sheet: Participant 2 ---",
      "Participant | Response\nP3 | Yes\nP4 | No",
    ])).toBe(4);
    expect(participantCountFromTables([
      "--- Sheet: Session 1 ---\nTask | Result\nA | Done\n\n--- Sheet: Session 2 ---\nTask | Result\nB | Done",
    ])).toBe(2);
    expect(participantCountFromTables([
      "Session | Task | Result\nSession 1 | A | Done\nSession 2 | B | Failed\nSession 1 | C | Done",
    ])).toBe(2);
  });

  it("counts one participant per ready session and avoids double-counting assigned session files", () => {
    expect(participantCountFromSessions([
      sessionFile("p1-audio", "p1", "audio"),
      sessionFile("p1-transcript", "p1", "transcript"),
      sessionFile("p2-transcript", "p2"),
      sessionFile("unassigned-transcript", null),
      sessionFile("study-document", "study"),
      sessionFile("table", null, "table"),
      sessionFile("processing", "p3", "transcript", "processing"),
    ])).toBe(3);
  });
});
