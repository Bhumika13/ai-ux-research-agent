import { describe, expect, it } from "vitest";
import { legacyDocumentToFile } from "./legacy";

describe("legacyDocumentToFile", () => {
  it("turns an old interview into an untagged, unreviewed transcript with suggested roles", () => {
    const f = legacyDocumentToFile({ id: "d1", filename: "interview-1.txt", type: "interview", content: "Interviewer: hi\nParticipant: hello", uploadedAt: "2026-09-01T00:00:00.000Z" });
    expect(f).toMatchObject({ id: "d1", kind: "transcript", participantId: null, status: "ready", reviewed: false, blobPathname: null });
    expect(f.speakerRoles).toEqual({ Interviewer: "moderator", Participant: "participant" });
    expect(f.segments).toHaveLength(2);
  });

  it("turns an old survey into a reviewed table", () => {
    const f = legacyDocumentToFile({ id: "d2", filename: "survey.csv", type: "survey", content: "q | a", uploadedAt: "2026-09-01T00:00:00.000Z" });
    expect(f).toMatchObject({ kind: "table", tableText: "q | a", reviewed: true, segments: [] });
  });
});
