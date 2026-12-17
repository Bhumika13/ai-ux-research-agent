import { describe, expect, it } from "vitest";
import { audioContentTypeFor, fileKindFor } from "./fileKinds";

describe("fileKindFor", () => {
  it("maps accepted extensions to kinds, ignoring case", () => {
    expect(fileKindFor("Session 1.MP3")).toBe("audio");
    expect(fileKindFor("call.m4a")).toBe("audio");
    expect(fileKindFor("p1.wav")).toBe("audio");
    expect(fileKindFor("notes.md")).toBe("transcript");
    expect(fileKindFor("transcript.docx")).toBe("transcript");
    expect(fileKindFor("t.txt")).toBe("transcript");
    expect(fileKindFor("notes_p5.pdf")).toBe("pdf");
    expect(fileKindFor("sus.csv")).toBe("table");
    expect(fileKindFor("export.xlsx")).toBe("table");
  });

  it("rejects anything else", () => {
    expect(fileKindFor("setup.exe")).toBeNull();
    expect(fileKindFor("no-extension")).toBeNull();
    expect(fileKindFor("archive.mp3.zip")).toBeNull();
  });
});

describe("audioContentTypeFor", () => {
  it("derives the served audio type from the extension only", () => {
    expect(audioContentTypeFor("Session 1.MP3")).toBe("audio/mpeg");
    expect(audioContentTypeFor("p1.wav")).toBe("audio/wav");
    expect(audioContentTypeFor("call.m4a")).toBe("audio/mp4");
    expect(audioContentTypeFor("page.html")).toBeNull();
    expect(audioContentTypeFor("notes.txt")).toBeNull();
  });
});
