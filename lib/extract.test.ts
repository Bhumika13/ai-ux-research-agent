import { describe, expect, it } from "vitest";
import { extractTranscriptSegments } from "./extract";

describe("extractTranscriptSegments", () => {
  it("reads .txt and .md as UTF-8 speaker lines", async () => {
    const segments = await extractTranscriptSegments("notes.md", Buffer.from("Moderator: Hi\nP1: Café is fine", "utf8"));
    expect(segments.map((s) => [s.speaker, s.text])).toEqual([["Moderator", "Hi"], ["P1", "Café is fine"]]);
  });
});
