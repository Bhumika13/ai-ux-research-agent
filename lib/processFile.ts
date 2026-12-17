import { readFile, rm } from "node:fs/promises";
import path from "node:path";
import OpenAI from "openai";
import { transcribeAudioFile } from "./audio";
import { downloadBlob } from "./blobs";
import { extractPdfSegments, extractTranscriptSegments } from "./extract";
import { ProcessingError } from "./processingError";
import { defaultSpeakerRoles } from "./speakers";
import { parseCsvToText, parseXlsxToText } from "./tables";
import type { FileKind, ResearchFile, Segment } from "./types";

export { ProcessingError };

export function assertHasSegments(segments: Segment[], kind: FileKind): void {
  if (segments.length > 0) return;
  throw new ProcessingError(kind === "audio" ? "No speech was found in this recording" : "This file has no readable text");
}

export function processingErrorMessage(error: unknown, kind: FileKind): string {
  if (error instanceof ProcessingError) return error.message;
  if (error instanceof OpenAI.APIError) return `Transcription failed (Azure OpenAI error ${error.status ?? "unknown"}) — retry`;
  switch (kind) {
    case "pdf":
      return "Could not read this PDF";
    case "audio":
      return "Audio could not be decoded";
    case "table":
      return "Could not read this spreadsheet";
    default:
      return "Could not read this document";
  }
}

// Downloads the original from Blob and returns the file with its transcript
// or table filled in and status "ready". Throws on failure; the caller stores
// the failure message.
export async function processFile(file: ResearchFile): Promise<ResearchFile> {
  if (!file.blobPathname) throw new ProcessingError("This file has no stored original to process — remove it and upload again");
  const local = await downloadBlob(file.blobPathname);
  const ready = (patch: Partial<ResearchFile>): ResearchFile => ({
    ...file, ...patch, status: "ready", error: null, statusChangedAt: new Date().toISOString(),
  });
  try {
    switch (file.kind) {
      case "audio": {
        const { durationSec, segments } = await transcribeAudioFile(local);
        assertHasSegments(segments, "audio");
        return ready({ durationSec, segments, speakerRoles: {}, reviewed: false });
      }
      case "transcript": {
        const segments = await extractTranscriptSegments(file.filename, await readFile(local));
        assertHasSegments(segments, "transcript");
        return ready({ segments, speakerRoles: defaultSpeakerRoles(segments), reviewed: false });
      }
      case "pdf": {
        const segments = await extractPdfSegments(await readFile(local));
        assertHasSegments(segments, "pdf");
        return ready({ segments, speakerRoles: defaultSpeakerRoles(segments), reviewed: false });
      }
      case "table": {
        const data = await readFile(local);
        const tableText = file.filename.toLowerCase().endsWith(".xlsx")
          ? await parseXlsxToText(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer)
          : parseCsvToText(data.toString("utf8"));
        if (!tableText.trim()) throw new ProcessingError("This spreadsheet is empty");
        return ready({ tableText, reviewed: true });
      }
    }
  } finally {
    await rm(path.dirname(local), { recursive: true, force: true });
  }
}
