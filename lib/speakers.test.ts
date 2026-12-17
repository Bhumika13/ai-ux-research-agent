import { describe, expect, it } from "vitest";
import { defaultSpeakerRoles, parseSpeakerLines } from "./speakers";

const rows = (text: string, page?: number) =>
  parseSpeakerLines(text, page === undefined ? {} : { page }).map((s) => [s.speaker, s.text, s.line ?? s.page]);

describe("parseSpeakerLines", () => {
  it("splits prefixed lines into speaker segments and joins continuation lines", () => {
    expect(rows("Interviewer: How was it?\nParticipant: Fine.\n  It was ok.\nInterviewer: Thanks")).toEqual([
      ["Interviewer", "How was it?", 1],
      ["Participant", "Fine. It was ok.", 2],
      ["Interviewer", "Thanks", 4],
    ]);
  });

  it("treats text without any prefix as Notes paragraphs", () => {
    expect(rows("First note line\ncontinues here\n\nSecond paragraph")).toEqual([
      ["Notes", "First note line continues here", 1],
      ["Notes", "Second paragraph", 4],
    ]);
  });

  it("keeps text before the first prefix as Notes", () => {
    expect(rows("Session 1 notes\nP1: hello")).toEqual([
      ["Notes", "Session 1 notes", 1],
      ["P1", "hello", 2],
    ]);
  });

  it("does not treat timestamps, URLs, or long phrases as speakers", () => {
    expect(rows("12:45 started\nhttps://example.com/x\nThis is what I really think: no\nModerator: ok")).toEqual([
      ["Notes", "12:45 started https://example.com/x This is what I really think: no", 1],
      ["Moderator", "ok", 4],
    ]);
  });

  it("records the page instead of the line when a page is given", () => {
    const [segment] = parseSpeakerLines("P2: hi", { page: 3 });
    expect(segment).toEqual({ id: "s1", speaker: "P2", text: "hi", page: 3 });
  });

  it("drops empty segments, numbers ids in order, and handles CRLF", () => {
    const segments = parseSpeakerLines("Participant:\r\n\r\nModerator: one\r\nP1: two");
    expect(segments.map((s) => [s.id, s.speaker, s.text])).toEqual([
      ["s1", "Moderator", "one"],
      ["s2", "P1", "two"],
    ]);
  });
});

describe("defaultSpeakerRoles", () => {
  it("suggests roles from common speaker names and leaves others unset", () => {
    const segments = parseSpeakerLines(
      "Interviewer: a\nParticipant: b\nP3: c\nModerator 2: d\nAlex: e\nfree text",
    );
    expect(defaultSpeakerRoles(segments)).toEqual({
      Interviewer: "moderator",
      Participant: "participant",
      P3: "participant",
      "Moderator 2": "moderator",
    });
    expect(defaultSpeakerRoles(parseSpeakerLines("just notes"))).toEqual({ Notes: "other" });
  });
});
