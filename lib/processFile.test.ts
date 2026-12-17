import { describe, expect, it } from "vitest";
import OpenAI from "openai";
import { assertHasSegments, ProcessingError, processingErrorMessage } from "./processFile";

describe("assertHasSegments", () => {
  it("rejects a recording with no speech and a document with no text", () => {
    expect(() => assertHasSegments([], "audio")).toThrow("No speech was found in this recording");
    expect(() => assertHasSegments([], "pdf")).toThrow("This file has no readable text");
    expect(() => assertHasSegments([{ id: "a1", speaker: "A", text: "hi" }], "audio")).not.toThrow();
  });
});

describe("processingErrorMessage", () => {
  it("explains failures in plain words", () => {
    expect(processingErrorMessage(new ProcessingError("Custom"), "audio")).toBe("Custom");
    const apiError = new OpenAI.APIError(429, undefined, "rate limited", new Headers());
    expect(processingErrorMessage(apiError, "audio")).toBe("Transcription failed (Azure OpenAI error 429) — retry");
    expect(processingErrorMessage(new Error("x"), "pdf")).toBe("Could not read this PDF");
    expect(processingErrorMessage(new Error("x"), "audio")).toBe("Audio could not be decoded");
    expect(processingErrorMessage(new Error("x"), "table")).toBe("Could not read this spreadsheet");
    expect(processingErrorMessage(new Error("x"), "transcript")).toBe("Could not read this document");
  });
});
